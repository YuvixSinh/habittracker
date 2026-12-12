use chrono::{NaiveDate, NaiveTime, Utc};
use rusqlite::{OptionalExtension, params};
use tauri::State;
use uuid::Uuid;

use crate::{
    commands::calendar_events::sync_todo_calendar_event,
    database::Database,
    error::AppError,
    models::{CreateTodoInput, OptionalField, TodoItem, UpdateTodoInput},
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

fn clean_title(title: &str) -> Result<String, AppError> {
    let clean = title.trim();
    if clean.is_empty() || clean.chars().count() > 160 {
        return Err(AppError::Validation(
            "Task must be between 1 and 160 characters.".into(),
        ));
    }
    Ok(clean.to_owned())
}

fn row_to_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<TodoItem> {
    Ok(TodoItem {
        id: row.get(0)?,
        date: row.get(1)?,
        title: row.get(2)?,
        details: row.get(3)?,
        start_time: row.get(4)?,
        end_time: row.get(5)?,
        completed: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn clean_details(details: Option<String>) -> Result<Option<String>, AppError> {
    let clean = details
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    if clean
        .as_ref()
        .is_some_and(|value| value.chars().count() > 2000)
    {
        return Err(AppError::Validation(
            "Task details must be 2,000 characters or fewer.".into(),
        ));
    }
    Ok(clean)
}

fn clean_schedule_time(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

pub(crate) fn validate_schedule_times(
    start_time: Option<&str>,
    end_time: Option<&str>,
) -> Result<(), AppError> {
    let invalid = || {
        AppError::Validation(
            "Task start and end times must both use HH:MM, with the end later than the start."
                .into(),
        )
    };
    match (start_time, end_time) {
        (None, None) => Ok(()),
        (Some(start), Some(end)) => {
            let start = parse_schedule_time(start).ok_or_else(invalid)?;
            let end = parse_schedule_time(end).ok_or_else(invalid)?;
            if end <= start {
                return Err(invalid());
            }
            Ok(())
        }
        _ => Err(invalid()),
    }
}

fn parse_schedule_time(value: &str) -> Option<NaiveTime> {
    if value.len() != 5 || value.as_bytes().get(2) != Some(&b':') {
        return None;
    }
    let parsed = NaiveTime::parse_from_str(value, "%H:%M").ok()?;
    (parsed.format("%H:%M").to_string() == value).then_some(parsed)
}

fn normalize_schedule_times(
    start_time: Option<String>,
    end_time: Option<String>,
) -> Result<(Option<String>, Option<String>), AppError> {
    let start_time = clean_schedule_time(start_time);
    let end_time = clean_schedule_time(end_time);
    validate_schedule_times(start_time.as_deref(), end_time.as_deref())?;
    Ok((start_time, end_time))
}

#[tauri::command]
pub fn todo_items_list(
    date: String,
    database: State<'_, Database>,
) -> Result<Vec<TodoItem>, AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut statement = connection.prepare("SELECT id,date,title,details,start_time,end_time,completed,created_at,updated_at FROM todo_items WHERE date = ?1 ORDER BY completed, COALESCE(start_time,'99:99'), created_at")?;
    let rows = statement.query_map([date], row_to_item)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

#[tauri::command]
pub fn todo_item_create(
    input: CreateTodoInput,
    database: State<'_, Database>,
) -> Result<TodoItem, AppError> {
    validate_date(&input.date)?;
    let title = clean_title(&input.title)?;
    let details = clean_details(input.details)?;
    let (start_time, end_time) = normalize_schedule_times(input.start_time, input.end_time)?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let transaction = connection.transaction()?;
    transaction.execute("INSERT INTO todo_items (id,date,title,details,start_time,end_time,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,?7,?7)", params![id, input.date, title, details, start_time, end_time, now])?;
    sync_todo_calendar_event(&transaction, &id).map_err(AppError::Database)?;
    transaction.commit()?;
    Ok(TodoItem {
        id,
        date: input.date,
        title,
        details,
        start_time,
        end_time,
        completed: false,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn todo_item_update(
    input: UpdateTodoInput,
    database: State<'_, Database>,
) -> Result<TodoItem, AppError> {
    update_todo_in_database(input, &database)
}

fn update_todo_in_database(
    input: UpdateTodoInput,
    database: &Database,
) -> Result<TodoItem, AppError> {
    if input.id.trim().is_empty() {
        return Err(AppError::Validation("Task id is required.".into()));
    }
    if let Some(date) = input.date.as_deref() {
        validate_date(date)?;
    }
    let title = input.title.as_deref().map(clean_title).transpose()?;
    let details_provided = input.details.is_some();
    let details = clean_details(input.details)?;
    let (start_time_provided, start_time) = match input.start_time {
        OptionalField::Missing => (false, None),
        OptionalField::Null => (true, None),
        OptionalField::Value(value) => (true, clean_schedule_time(Some(value))),
    };
    let (end_time_provided, end_time) = match input.end_time {
        OptionalField::Missing => (false, None),
        OptionalField::Null => (true, None),
        OptionalField::Value(value) => (true, clean_schedule_time(Some(value))),
    };
    if input.date.is_none()
        && title.is_none()
        && !details_provided
        && !start_time_provided
        && !end_time_provided
        && input.completed.is_none()
    {
        return Err(AppError::Validation("Provide a task change.".into()));
    }
    let now = Utc::now().to_rfc3339();
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let transaction = connection.transaction()?;
    let existing_times: Option<(Option<String>, Option<String>)> = transaction
        .query_row(
            "SELECT start_time,end_time FROM todo_items WHERE id=?1",
            [&input.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((existing_start, existing_end)) = existing_times else {
        return Err(AppError::NotFound);
    };
    let next_start = if start_time_provided {
        start_time.as_deref()
    } else {
        existing_start.as_deref()
    };
    let next_end = if end_time_provided {
        end_time.as_deref()
    } else {
        existing_end.as_deref()
    };
    validate_schedule_times(next_start, next_end)?;
    let changed = transaction.execute("UPDATE todo_items SET date = COALESCE(?1,date), title = COALESCE(?2,title), details = CASE WHEN ?3 THEN ?4 ELSE details END, start_time = CASE WHEN ?5 THEN ?6 ELSE start_time END, end_time = CASE WHEN ?7 THEN ?8 ELSE end_time END, completed = COALESCE(?9,completed), updated_at = ?10 WHERE id = ?11", params![input.date, title, details_provided, details, start_time_provided, start_time, end_time_provided, end_time, input.completed, now, input.id])?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    sync_todo_calendar_event(&transaction, &input.id).map_err(AppError::Database)?;
    let item = transaction.query_row("SELECT id,date,title,details,start_time,end_time,completed,created_at,updated_at FROM todo_items WHERE id = ?1", [&input.id], row_to_item).map_err(AppError::from)?;
    transaction.commit()?;
    Ok(item)
}

#[tauri::command]
pub fn todo_item_delete(id: String, database: State<'_, Database>) -> Result<(), AppError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Task id is required.".into()));
    }
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let transaction = connection.transaction()?;
    transaction.execute("DELETE FROM todo_items WHERE id = ?1", [&id])?;
    sync_todo_calendar_event(&transaction, &id).map_err(AppError::Database)?;
    transaction.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{update_todo_in_database, validate_date, validate_schedule_times};
    use crate::{
        database::{Database, migrations::apply_migrations},
        error::AppError,
        models::{OptionalField, UpdateTodoInput},
    };
    use rusqlite::{Connection, params};
    use std::sync::Mutex;

    #[test]
    fn todo_dates_require_exact_valid_iso_dates() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-02-30").is_err());
        assert!(validate_date("2026-1-018").is_err());
        assert!(validate_date("2026/11/18").is_err());
    }

    #[test]
    fn todo_schedule_times_require_a_paired_valid_same_day_range() {
        assert!(validate_schedule_times(None, None).is_ok());
        assert!(validate_schedule_times(Some("09:15"), Some("10:00")).is_ok());
        assert!(validate_schedule_times(Some("00:00"), Some("23:59")).is_ok());
        assert!(validate_schedule_times(Some("09:15"), None).is_err());
        assert!(validate_schedule_times(None, Some("10:00")).is_err());
        assert!(validate_schedule_times(Some("9:15"), Some("10:00")).is_err());
        assert!(validate_schedule_times(Some("24:00"), Some("24:30")).is_err());
        assert!(validate_schedule_times(Some("09:15"), Some("09:15")).is_err());
        assert!(validate_schedule_times(Some("10:00"), Some("09:59")).is_err());
    }

    #[test]
    fn todo_update_moves_task_date_without_changing_other_fields() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,details,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
                params!["task-1", "2026-11-18", "Read chapter", "Biology", true, "now"],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let task = update_todo_in_database(
            UpdateTodoInput {
                id: "task-1".into(),
                date: Some("2026-11-19".into()),
                title: None,
                details: None,
                start_time: OptionalField::Missing,
                end_time: OptionalField::Missing,
                completed: None,
            },
            &database,
        )
        .unwrap();

        assert_eq!(task.date, "2026-11-19");
        assert_eq!(task.title, "Read chapter");
        assert_eq!(task.details.as_deref(), Some("Biology"));
        assert!(task.completed);
    }

    #[test]
    fn todo_update_sets_and_clears_schedule_times() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES (?1,?2,?3,0,?4,?4)",
                params!["task-1", "2026-11-18", "Read chapter", "now"],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let task = update_todo_in_database(
            UpdateTodoInput {
                id: "task-1".into(),
                date: None,
                title: None,
                details: None,
                start_time: OptionalField::Value("09:15".into()),
                end_time: OptionalField::Value("10:00".into()),
                completed: None,
            },
            &database,
        )
        .unwrap();
        assert_eq!(task.start_time.as_deref(), Some("09:15"));
        assert_eq!(task.end_time.as_deref(), Some("10:00"));

        let task = update_todo_in_database(
            UpdateTodoInput {
                id: "task-1".into(),
                date: None,
                title: None,
                details: None,
                start_time: OptionalField::Null,
                end_time: OptionalField::Null,
                completed: None,
            },
            &database,
        )
        .unwrap();
        assert_eq!(task.start_time, None);
        assert_eq!(task.end_time, None);
        let connection = database.0.lock().unwrap();
        let link_state: (Option<String>, bool) = connection
            .query_row(
                "SELECT todo_id,is_deleted FROM calendar_events WHERE todo_id='task-1'",
                [],
                |row| Ok((row.get(0)?, row.get::<_, i64>(1)? != 0)),
            )
            .unwrap();
        assert_eq!(link_state, (Some("task-1".into()), true));
    }

    #[test]
    fn todo_update_rejects_invalid_schedule_without_changing_existing_times() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,start_time,end_time,completed,created_at,updated_at) VALUES (?1,?2,?3,'09:00','10:00',0,?4,?4)",
                params!["task-1", "2026-11-18", "Read chapter", "now"],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let error = update_todo_in_database(
            UpdateTodoInput {
                id: "task-1".into(),
                date: None,
                title: None,
                details: None,
                start_time: OptionalField::Value("10:30".into()),
                end_time: OptionalField::Missing,
                completed: None,
            },
            &database,
        )
        .unwrap_err();
        assert!(matches!(error, AppError::Validation(_)));

        let connection = database.0.lock().unwrap();
        let times: (Option<String>, Option<String>) = connection
            .query_row(
                "SELECT start_time,end_time FROM todo_items WHERE id='task-1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(times, (Some("09:00".into()), Some("10:00".into())));
    }

    #[test]
    fn todo_update_rejects_invalid_destination_date_without_moving_task() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES (?1,?2,?3,0,?4,?4)",
                params!["task-1", "2026-11-18", "Read chapter", "now"],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let error = update_todo_in_database(
            UpdateTodoInput {
                id: "task-1".into(),
                date: Some("2026-02-30".into()),
                title: None,
                details: None,
                start_time: OptionalField::Missing,
                end_time: OptionalField::Missing,
                completed: None,
            },
            &database,
        )
        .unwrap_err();

        assert!(matches!(error, AppError::Validation(_)));
        let connection = database.0.lock().unwrap();
        let date: String = connection
            .query_row("SELECT date FROM todo_items WHERE id='task-1'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(date, "2026-11-18");
    }

    #[test]
    fn update_todo_input_distinguishes_omitted_time_from_explicit_null() {
        let omitted: UpdateTodoInput = serde_json::from_str(r#"{"id":"task-1"}"#).unwrap();
        let cleared: UpdateTodoInput =
            serde_json::from_str(r#"{"id":"task-1","startTime":null,"endTime":null}"#).unwrap();
        assert_eq!(omitted.start_time, OptionalField::Missing);
        assert_eq!(omitted.end_time, OptionalField::Missing);
        assert_eq!(cleared.start_time, OptionalField::Null);
        assert_eq!(cleared.end_time, OptionalField::Null);
    }
}
