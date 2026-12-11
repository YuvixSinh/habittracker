use chrono::{NaiveDate, Utc};
use rusqlite::{OptionalExtension, params};
use tauri::State;
use uuid::Uuid;

use crate::{
    database::Database,
    error::AppError,
    models::{MoodEntry, SaveMoodEntryInput},
};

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

fn validate_score(score: u8) -> Result<(), AppError> {
    if !(1..=10).contains(&score) {
        return Err(AppError::Validation(
            "Mood and energy scores must be from 1 to 10.".into(),
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn mood_entries_list(
    date: String,
    database: State<'_, Database>,
) -> Result<Vec<MoodEntry>, AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut statement = connection.prepare("SELECT id, date, hour, mood, energy, note, activity, created_at, updated_at FROM mood_entries WHERE date = ?1 ORDER BY hour")?;
    let rows = statement.query_map([date], |row| {
        Ok(MoodEntry {
            id: row.get(0)?,
            date: row.get(1)?,
            hour: row.get(2)?,
            mood: row.get(3)?,
            energy: row.get(4)?,
            note: row.get(5)?,
            activity: row.get(6)?,
            created_at: row.get(7)?,
            updated_at: row.get(8)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

#[tauri::command]
pub fn mood_entries_list_range(
    start_date: String,
    end_date: String,
    database: State<'_, Database>,
) -> Result<Vec<MoodEntry>, AppError> {
    validate_date(&start_date)?;
    validate_date(&end_date)?;
    if start_date > end_date {
        return Err(AppError::Validation(
            "Start date must be before end date.".into(),
        ));
    }
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut statement = connection.prepare("SELECT id, date, hour, mood, energy, note, activity, created_at, updated_at FROM mood_entries WHERE date BETWEEN ?1 AND ?2 ORDER BY date, hour")?;
    let rows = statement.query_map(params![start_date, end_date], |row| {
        Ok(MoodEntry {
            id: row.get(0)?,
            date: row.get(1)?,
            hour: row.get(2)?,
            mood: row.get(3)?,
            energy: row.get(4)?,
            note: row.get(5)?,
            activity: row.get(6)?,
            created_at: row.get(7)?,
            updated_at: row.get(8)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

#[tauri::command]
pub fn mood_entry_upsert(
    input: SaveMoodEntryInput,
    database: State<'_, Database>,
) -> Result<MoodEntry, AppError> {
    validate_date(&input.date)?;
    if input.hour > 23 {
        return Err(AppError::Validation(
            "Hour must be between 0 and 23.".into(),
        ));
    }
    validate_score(input.mood)?;
    validate_score(input.energy)?;
    if input
        .note
        .as_ref()
        .is_some_and(|note| note.chars().count() > 500)
    {
        return Err(AppError::Validation(
            "Note must be 500 characters or fewer.".into(),
        ));
    }
    if input
        .activity
        .as_ref()
        .is_some_and(|activity| activity.chars().count() > 40)
    {
        return Err(AppError::Validation(
            "Activity must be 40 characters or fewer.".into(),
        ));
    }
    let note = input
        .note
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    let activity = input
        .activity
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let existing: Option<(String, String)> = connection
        .query_row(
            "SELECT id, created_at FROM mood_entries WHERE date = ?1 AND hour = ?2",
            params![input.date, input.hour],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (id, created_at) =
        existing.unwrap_or_else(|| (Uuid::new_v4().to_string(), Utc::now().to_rfc3339()));
    let updated_at = Utc::now().to_rfc3339();
    connection.execute(
        "INSERT INTO mood_entries (id,date,hour,mood,energy,note,activity,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(date,hour) DO UPDATE SET mood=excluded.mood, energy=excluded.energy, note=excluded.note, activity=excluded.activity, updated_at=excluded.updated_at",
        params![id, input.date, input.hour, input.mood, input.energy, note, activity, created_at, updated_at],
    )?;
    Ok(MoodEntry {
        id,
        date: input.date,
        hour: input.hour,
        mood: input.mood,
        energy: input.energy,
        note,
        activity,
        created_at,
        updated_at,
    })
}

#[tauri::command]
pub fn mood_entry_delete(
    date: String,
    hour: u8,
    database: State<'_, Database>,
) -> Result<(), AppError> {
    validate_date(&date)?;
    if hour > 23 {
        return Err(AppError::Validation(
            "Hour must be between 0 and 23.".into(),
        ));
    }
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute(
        "DELETE FROM mood_entries WHERE date = ?1 AND hour = ?2",
        params![date, hour],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_date;
    use crate::database::migrations::apply_migrations;
    use rusqlite::{Connection, params};

    #[test]
    fn mood_table_migrates_and_date_hour_is_unique() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection.execute("INSERT INTO mood_entries (id,date,hour,mood,energy,created_at,updated_at) VALUES ('one','2026-11-18',9,5,6,'now','now')", []).unwrap();
        assert!(connection.execute("INSERT INTO mood_entries (id,date,hour,mood,energy,created_at,updated_at) VALUES ('two','2026-11-18',9,7,7,'now','now')", []).is_err());
        connection.execute("INSERT INTO mood_entries (id,date,hour,mood,energy,created_at,updated_at) VALUES ('three','2026-11-18',10,7,7,'now','now')", []).unwrap();
    }

    #[test]
    fn mood_upsert_updates_same_date_hour_without_duplicate() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        for (id, mood) in [("one", 4), ("two", 8)] {
            connection.execute("INSERT INTO mood_entries (id,date,hour,mood,energy,created_at,updated_at) VALUES (?1,'2026-11-18',9,?2,6,'created','updated') ON CONFLICT(date,hour) DO UPDATE SET mood=excluded.mood", params![id,mood]).unwrap();
        }
        let (count, mood): (i64, i64) = connection
            .query_row(
                "SELECT COUNT(*), MAX(mood) FROM mood_entries WHERE date='2026-11-18' AND hour=9",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!((count, mood), (1, 8));
    }

    #[test]
    fn mood_dates_require_exact_local_date_format() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-1-18").is_err());
        assert!(validate_date("2026-11-8").is_err());
        assert!(validate_date("2026-02-30").is_err());
    }
}
