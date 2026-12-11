use crate::{
    database::Database,
    error::AppError,
    models::{CreateDailyCaptureInput, DailyCapture, UpdateDailyCaptureInput},
};
use chrono::{NaiveDate, Utc};
use rusqlite::params;
use tauri::State;
use uuid::Uuid;

fn validate_date(value: &str) -> Result<(), AppError> {
    let valid = value.len() == 10
        && NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .is_ok_and(|parsed| parsed.format("%Y-%m-%d").to_string() == value);
    if !valid {
        return Err(AppError::Validation(
            "Date must use YYYY-MM-DD format.".into(),
        ));
    }
    Ok(())
}
fn clean_kind(value: &str) -> Result<String, AppError> {
    if matches!(value, "thought" | "moment" | "reminder") {
        Ok(value.to_owned())
    } else {
        Err(AppError::Validation(
            "Capture type must be thought, moment, or reminder.".into(),
        ))
    }
}
fn clean_content(value: &str) -> Result<String, AppError> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 500 {
        return Err(AppError::Validation(
            "Capture must be between 1 and 500 characters.".into(),
        ));
    }
    Ok(value.to_owned())
}
fn row_to_capture(row: &rusqlite::Row<'_>) -> rusqlite::Result<DailyCapture> {
    Ok(DailyCapture {
        id: row.get(0)?,
        date: row.get(1)?,
        kind: row.get(2)?,
        content: row.get(3)?,
        completed: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}
#[tauri::command]
pub fn daily_captures_list(
    date: String,
    database: State<'_, Database>,
) -> Result<Vec<DailyCapture>, AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut statement = connection.prepare("SELECT id,date,kind,content,completed,created_at,updated_at FROM daily_captures WHERE date=?1 ORDER BY created_at")?;
    let rows = statement.query_map([date], row_to_capture)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}
#[tauri::command]
pub fn daily_capture_create(
    input: CreateDailyCaptureInput,
    database: State<'_, Database>,
) -> Result<DailyCapture, AppError> {
    validate_date(&input.date)?;
    let kind = clean_kind(&input.kind)?;
    let content = clean_content(&input.content)?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute("INSERT INTO daily_captures (id,date,kind,content,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,0,?5,?5)", params![id,input.date,kind,content,now])?;
    Ok(DailyCapture {
        id,
        date: input.date,
        kind,
        content,
        completed: false,
        created_at: now.clone(),
        updated_at: now,
    })
}
#[tauri::command]
pub fn daily_capture_update(
    input: UpdateDailyCaptureInput,
    database: State<'_, Database>,
) -> Result<DailyCapture, AppError> {
    if input.id.trim().is_empty() {
        return Err(AppError::Validation("Capture id is required.".into()));
    }
    let content = input.content.as_deref().map(clean_content).transpose()?;
    if content.is_none() && input.completed.is_none() {
        return Err(AppError::Validation("Provide a capture change.".into()));
    }
    let now = Utc::now().to_rfc3339();
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let changed = connection.execute("UPDATE daily_captures SET content=COALESCE(?1,content), completed=COALESCE(?2,completed), updated_at=?3 WHERE id=?4", params![content,input.completed,now,input.id])?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    connection.query_row("SELECT id,date,kind,content,completed,created_at,updated_at FROM daily_captures WHERE id=?1", [&input.id], row_to_capture).map_err(AppError::from)
}
#[tauri::command]
pub fn daily_capture_delete(id: String, database: State<'_, Database>) -> Result<(), AppError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Capture id is required.".into()));
    }
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute("DELETE FROM daily_captures WHERE id=?1", [id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_date;

    #[test]
    fn daily_capture_dates_require_exact_valid_iso_dates() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-02-30").is_err());
        assert!(validate_date("2026-1-018").is_err());
        assert!(validate_date("2026/11/18").is_err());
    }
}
