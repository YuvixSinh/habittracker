use chrono::{NaiveDate, Utc};
use rusqlite::{OptionalExtension, params};
use tauri::State;
use uuid::Uuid;

use crate::{
    database::Database,
    error::AppError,
    models::{JournalEntry, SaveJournalEntryInput},
};

const MAX_CONTENT_CHARS: usize = 100_000;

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

fn validate_content(content: &str) -> Result<(), AppError> {
    if content.chars().count() > MAX_CONTENT_CHARS {
        return Err(AppError::Validation(
            "Journal entries must be 100,000 characters or fewer.".into(),
        ));
    }
    if content.trim().is_empty() {
        return Err(AppError::Validation(
            "Journal entry content cannot be blank.".into(),
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn journal_entry_get(
    date: String,
    database: State<'_, Database>,
) -> Result<Option<JournalEntry>, AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection
        .query_row(
            "SELECT id, date, content, created_at, updated_at FROM journal_entries WHERE date = ?1",
            [date],
            |row| {
                Ok(JournalEntry {
                    id: row.get(0)?,
                    date: row.get(1)?,
                    content: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            },
        )
        .optional()
        .map_err(AppError::from)
}

#[tauri::command]
pub fn journal_entry_upsert(
    input: SaveJournalEntryInput,
    database: State<'_, Database>,
) -> Result<JournalEntry, AppError> {
    validate_date(&input.date)?;
    validate_content(&input.content)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let existing: Option<(String, String)> = connection
        .query_row(
            "SELECT id, created_at FROM journal_entries WHERE date = ?1",
            [&input.date],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (id, created_at) =
        existing.unwrap_or_else(|| (Uuid::new_v4().to_string(), Utc::now().to_rfc3339()));
    let updated_at = Utc::now().to_rfc3339();
    connection.execute(
        "INSERT INTO journal_entries (id,date,content,created_at,updated_at) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(date) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at",
        params![id, input.date, input.content, created_at, updated_at],
    )?;
    Ok(JournalEntry {
        id,
        date: input.date,
        content: input.content,
        created_at,
        updated_at,
    })
}

#[tauri::command]
pub fn journal_entry_delete(date: String, database: State<'_, Database>) -> Result<(), AppError> {
    validate_date(&date)?;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    connection.execute("DELETE FROM journal_entries WHERE date = ?1", [date])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{validate_content, validate_date};
    use crate::database::migrations::apply_migrations;
    use rusqlite::{Connection, params};

    #[test]
    fn journal_date_and_content_are_validated() {
        assert!(validate_date("2026-11-18").is_ok());
        assert!(validate_date("2026-1-18").is_err());
        assert!(validate_date("2026-11-8").is_err());
        assert!(validate_date("2026-02-30").is_err());
        assert!(validate_date("18-11-2026").is_err());
        assert!(validate_content("A journal note").is_ok());
        assert!(validate_content(" \n ").is_err());
        assert!(validate_content(&"😀".repeat(100_000)).is_ok());
        assert!(validate_content(&"😀".repeat(100_001)).is_err());
        assert!(validate_content(&"x".repeat(100_001)).is_err());
    }

    #[test]
    fn journal_migration_creates_unique_date_table() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection.execute("INSERT INTO journal_entries (id,date,content,created_at,updated_at) VALUES ('one','2026-11-18','first','now','now')", []).unwrap();
        assert!(connection.execute("INSERT INTO journal_entries (id,date,content,created_at,updated_at) VALUES ('two','2026-11-18','second','now','now')", []).is_err());
    }

    #[test]
    fn journal_upsert_replaces_same_day_and_delete_removes_it() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        for (id, content) in [("one", "first"), ("two", "second")] {
            connection.execute("INSERT INTO journal_entries (id,date,content,created_at,updated_at) VALUES (?1,'2026-11-18',?2,'created','updated') ON CONFLICT(date) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at", params![id,content]).unwrap();
        }
        let (count, content): (i64, String) = connection
            .query_row(
                "SELECT COUNT(*), MAX(content) FROM journal_entries WHERE date='2026-11-18'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!((count, content.as_str()), (1, "second"));
        connection
            .execute(
                "DELETE FROM journal_entries WHERE date = ?1",
                ["2026-11-18"],
            )
            .unwrap();
        let count: i64 = connection
            .query_row("SELECT COUNT(*) FROM journal_entries", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
