use chrono::{NaiveDate, Utc};
use rusqlite::{OptionalExtension, params};
use tauri::State;
use uuid::Uuid;

use crate::{
    database::Database,
    error::AppError,
    models::{CreateHabitInput, Habit, HabitEntry, SaveHabitEntryInput, UpdateHabitInput},
};

fn validate_name(name: &str) -> Result<String, AppError> {
    let clean = name.trim();
    if clean.is_empty() || clean.chars().count() > 80 {
        return Err(AppError::Validation(
            "Name must be between 1 and 80 characters.".into(),
        ));
    }
    Ok(clean.to_owned())
}

fn validate_target(target: Option<f64>) -> Result<(), AppError> {
    if target.is_some_and(|value| !value.is_finite() || value <= 0.0) {
        return Err(AppError::Validation(
            "Target must be a positive number.".into(),
        ));
    }
    Ok(())
}

fn validate_color(color: &str) -> Result<(), AppError> {
    let valid = color.len() == 7
        && color.starts_with('#')
        && color
            .chars()
            .skip(1)
            .all(|character| character.is_ascii_hexdigit());
    if !valid {
        return Err(AppError::Validation(
            "Color must be a six-digit hex value.".into(),
        ));
    }
    Ok(())
}

fn validate_date(date: &str) -> Result<(), AppError> {
    let valid = date.len() == 10
        && NaiveDate::parse_from_str(date, "%Y-%m-%d")
            .is_ok_and(|parsed| parsed.format("%Y-%m-%d").to_string() == date);
    if !valid {
        return Err(AppError::Validation(
            "Date must use YYYY-MM-DD format.".into(),
        ));
    }
    Ok(())
}

fn lock_database(
    database: &Database,
) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, AppError> {
    database.0.lock().map_err(|_| AppError::StateUnavailable)
}

#[tauri::command]
pub fn habit_list(database: State<'_, Database>) -> Result<Vec<Habit>, AppError> {
    let connection = lock_database(&database)?;
    let mut statement = connection.prepare(
        "SELECT id, name, target, unit, color, created_at, updated_at FROM habits ORDER BY created_at, name",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Habit {
            id: row.get(0)?,
            name: row.get(1)?,
            target: row.get(2)?,
            unit: row.get(3)?,
            color: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

#[tauri::command]
pub fn habit_create(
    input: CreateHabitInput,
    database: State<'_, Database>,
) -> Result<Habit, AppError> {
    let name = validate_name(&input.name)?;
    validate_target(input.target)?;
    if input
        .unit
        .as_ref()
        .is_some_and(|unit| unit.trim().chars().count() > 24)
    {
        return Err(AppError::Validation(
            "Unit must be 24 characters or fewer.".into(),
        ));
    }
    let color = input.color.unwrap_or_else(|| "#EFB366".into());
    validate_color(&color)?;
    let unit = input
        .unit
        .map(|unit| unit.trim().to_owned())
        .filter(|unit| !unit.is_empty());
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let connection = lock_database(&database)?;
    connection.execute(
        "INSERT INTO habits (id, name, target, unit, color, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, name, input.target, unit, color, now],
    )?;
    Ok(Habit {
        id,
        name,
        target: input.target,
        unit,
        color,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn habit_update(
    input: UpdateHabitInput,
    database: State<'_, Database>,
) -> Result<Habit, AppError> {
    let name = validate_name(&input.name)?;
    validate_target(input.target)?;
    validate_color(&input.color)?;
    if input
        .unit
        .as_ref()
        .is_some_and(|unit| unit.trim().chars().count() > 24)
    {
        return Err(AppError::Validation(
            "Unit must be 24 characters or fewer.".into(),
        ));
    }
    let unit = input
        .unit
        .as_deref()
        .map(str::trim)
        .filter(|unit| !unit.is_empty());
    let now = Utc::now().to_rfc3339();
    let connection = lock_database(&database)?;
    let changed = connection.execute(
        "UPDATE habits SET name = ?1, target = ?2, unit = ?3, color = ?4, updated_at = ?5 WHERE id = ?6",
        params![name, input.target, unit, input.color, now, input.id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    let habit = connection.query_row(
        "SELECT id, name, target, unit, color, created_at, updated_at FROM habits WHERE id = ?1",
        [&input.id],
        |row| {
            Ok(Habit {
                id: row.get(0)?,
                name: row.get(1)?,
                target: row.get(2)?,
                unit: row.get(3)?,
                color: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        },
    )?;
    Ok(habit)
}

#[tauri::command]
pub fn habit_delete(id: String, database: State<'_, Database>) -> Result<(), AppError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Habit id is required.".into()));
    }
    let connection = lock_database(&database)?;
    let deleted = connection.execute("DELETE FROM habits WHERE id = ?1", [id])?;
    if deleted == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

#[tauri::command]
pub fn habit_entries_list(
    start_date: String,
    end_date: String,
    database: State<'_, Database>,
) -> Result<Vec<HabitEntry>, AppError> {
    validate_date(&start_date)?;
    validate_date(&end_date)?;
    if start_date > end_date {
        return Err(AppError::Validation(
            "Start date must not be after end date.".into(),
        ));
    }
    let connection = lock_database(&database)?;
    let mut statement = connection.prepare(
        "SELECT id, habit_id, date, completed, value, updated_at FROM habit_entries WHERE date BETWEEN ?1 AND ?2 ORDER BY date, habit_id",
    )?;
    let rows = statement.query_map(params![start_date, end_date], |row| {
        Ok(HabitEntry {
            id: row.get(0)?,
            habit_id: row.get(1)?,
            date: row.get(2)?,
            completed: row.get(3)?,
            value: row.get(4)?,
            updated_at: row.get(5)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

#[tauri::command]
pub fn habit_entry_save_today(
    input: SaveHabitEntryInput,
    database: State<'_, Database>,
) -> Result<HabitEntry, AppError> {
    validate_date(&input.date)?;
    if input
        .value
        .is_some_and(|value| !value.is_finite() || value < 0.0)
    {
        return Err(AppError::Validation(
            "Value must be a non-negative number.".into(),
        ));
    }
    let connection = lock_database(&database)?;
    let habit = connection
        .query_row(
            "SELECT target FROM habits WHERE id = ?1",
            [&input.habit_id],
            |row| row.get::<_, Option<f64>>(0),
        )
        .optional()?
        .ok_or(AppError::NotFound)?;
    let completed = if let Some(target) = habit {
        input.value.is_some_and(|value| value >= target)
    } else {
        input.completed
    };
    let existing_id: Option<String> = connection
        .query_row(
            "SELECT id FROM habit_entries WHERE habit_id = ?1 AND date = ?2",
            params![input.habit_id, input.date],
            |row| row.get(0),
        )
        .optional()?;
    let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
    let now = Utc::now().to_rfc3339();
    connection.execute(
        "INSERT INTO habit_entries (id, habit_id, date, completed, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(habit_id, date) DO UPDATE SET completed = excluded.completed, value = excluded.value, updated_at = excluded.updated_at",
        params![id, input.habit_id, input.date, completed, input.value, now],
    )?;
    Ok(HabitEntry {
        id,
        habit_id: input.habit_id,
        date: input.date,
        completed,
        value: input.value,
        updated_at: now,
    })
}

#[tauri::command]
pub fn habit_entry_delete(
    habit_id: String,
    date: String,
    database: State<'_, Database>,
) -> Result<(), AppError> {
    validate_date(&date)?;
    if habit_id.trim().is_empty() {
        return Err(AppError::Validation("Habit id is required.".into()));
    }
    let connection = lock_database(&database)?;
    connection.execute(
        "DELETE FROM habit_entries WHERE habit_id = ?1 AND date = ?2",
        params![habit_id, date],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_date;
    use rusqlite::Connection;

    use crate::database::migrations::apply_migrations;

    #[test]
    fn habit_entry_date_is_unique_per_habit() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection.execute("INSERT INTO habits (id,name,color,created_at,updated_at) VALUES ('h1','Read','#EFB366','now','now')", []).unwrap();
        connection.execute("INSERT INTO habit_entries (id,habit_id,date,completed,updated_at) VALUES ('e1','h1','2026-11-18',1,'now')", []).unwrap();
        let duplicate = connection.execute("INSERT INTO habit_entries (id,habit_id,date,completed,updated_at) VALUES ('e2','h1','2026-11-18',0,'now')", []);
        assert!(duplicate.is_err());
    }

    #[test]
    fn habit_dates_require_exact_local_date_format() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-1-18").is_err());
        assert!(validate_date("2026-11-8").is_err());
        assert!(validate_date("2026-02-30").is_err());
    }

    #[test]
    fn migrations_are_safe_to_apply_twice() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        apply_migrations(&connection).unwrap();
        let version: i64 = connection
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(version, 3);
    }
}
