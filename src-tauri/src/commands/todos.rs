use chrono::{NaiveDate, Utc};
use rusqlite::params;
use tauri::State;
use uuid::Uuid;

use crate::{
    database::Database,
    error::AppError,
    models::{CreateTodoInput, TodoItem, UpdateTodoInput},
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
        completed: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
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

#[tauri::command]
pub fn todo_items_list(
    date: String,
    database: State<'_, Database>,
) -> Result<Vec<TodoItem>, AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut statement = connection.prepare("SELECT id,date,title,details,completed,created_at,updated_at FROM todo_items WHERE date = ?1 ORDER BY completed, created_at")?;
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
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute("INSERT INTO todo_items (id,date,title,details,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,0,?5,?5)", params![id, input.date, title, details, now])?;
    Ok(TodoItem {
        id,
        date: input.date,
        title,
        details,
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
    if input.date.is_none() && title.is_none() && !details_provided && input.completed.is_none() {
        return Err(AppError::Validation("Provide a task change.".into()));
    }
    let now = Utc::now().to_rfc3339();
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let changed = connection.execute("UPDATE todo_items SET date = COALESCE(?1,date), title = COALESCE(?2,title), details = CASE WHEN ?3 THEN ?4 ELSE details END, completed = COALESCE(?5,completed), updated_at = ?6 WHERE id = ?7", params![input.date, title, details_provided, details, input.completed, now, input.id])?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    connection.query_row("SELECT id,date,title,details,completed,created_at,updated_at FROM todo_items WHERE id = ?1", [&input.id], row_to_item).map_err(AppError::from)
}

#[tauri::command]
pub fn todo_item_delete(id: String, database: State<'_, Database>) -> Result<(), AppError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Task id is required.".into()));
    }
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute("DELETE FROM todo_items WHERE id = ?1", [id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{update_todo_in_database, validate_date};
    use crate::{
        database::{migrations::apply_migrations, Database},
        error::AppError,
        models::UpdateTodoInput,
    };
    use rusqlite::{params, Connection};
    use std::sync::Mutex;

    #[test]
    fn todo_dates_require_exact_valid_iso_dates() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-02-30").is_err());
        assert!(validate_date("2026-1-018").is_err());
        assert!(validate_date("2026/11/18").is_err());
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
}
