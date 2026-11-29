use std::{collections::HashSet, fs, path::Path};

use chrono::{DateTime, NaiveDate, SecondsFormat, Utc};
use rusqlite::{Connection, Transaction, params};
use serde::{Deserialize, Deserializer, Serialize};
use tauri::State;

use crate::{database::Database, error::AppError};

const BACKUP_VERSION: u32 = 5;
const MAX_JOURNAL_CHARS: usize = 100_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupEnvelope {
    app: String,
    version: u32,
    exported_at: String,
    data: BackupData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupData {
    habits: Vec<BackupHabit>,
    habit_entries: Vec<BackupHabitEntry>,
    mood_entries: Vec<BackupMoodEntry>,
    journal_entries: Vec<BackupJournalEntry>,
    #[serde(default)]
    todo_items: Vec<BackupTodoItem>,
    #[serde(default)]
    daily_captures: Vec<BackupDailyCapture>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupHabit {
    id: String,
    name: String,
    #[serde(deserialize_with = "deserialize_required_option")]
    target: Option<f64>,
    #[serde(deserialize_with = "deserialize_required_option")]
    unit: Option<String>,
    color: String,
    created_at: String,
    updated_at: String,
    #[serde(default)]
    starts_on: Option<String>,
    #[serde(default)]
    ends_on: Option<String>,
    #[serde(default)]
    archived_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupHabitEntry {
    id: String,
    habit_id: String,
    date: String,
    completed: bool,
    #[serde(deserialize_with = "deserialize_required_option")]
    value: Option<f64>,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupMoodEntry {
    id: String,
    date: String,
    hour: u8,
    mood: u8,
    energy: u8,
    #[serde(deserialize_with = "deserialize_required_option")]
    note: Option<String>,
    #[serde(default)]
    activity: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupJournalEntry {
    id: String,
    date: String,
    content: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupTodoItem {
    id: String,
    date: String,
    title: String,
    #[serde(default)]
    details: Option<String>,
    completed: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupDailyCapture {
    id: String,
    date: String,
    kind: String,
    content: String,
    completed: bool,
    created_at: String,
    updated_at: String,
}

fn deserialize_required_option<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub exported_at: String,
    pub habits_count: usize,
    pub habit_entries_count: usize,
    pub mood_entries_count: usize,
    pub journal_entries_count: usize,
}

fn validation_error(message: impl Into<String>) -> AppError {
    AppError::Validation(message.into())
}

fn file_error(action: &str, error: std::io::Error) -> AppError {
    AppError::Backup(format!("Could not {action}: {error}"))
}

fn validate_json_path(path: &str) -> Result<(), AppError> {
    if path.trim().is_empty() {
        return Err(validation_error("Choose a JSON backup file."));
    }
    let is_json = Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("json"));
    if !is_json {
        return Err(validation_error(
            "Backup files must use the .json extension.",
        ));
    }
    Ok(())
}

fn valid_date(value: &str) -> bool {
    value.len() == 10
        && NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .is_ok_and(|date| date.format("%Y-%m-%d").to_string() == value)
}

fn valid_timestamp(value: &str) -> bool {
    DateTime::parse_from_rfc3339(value).is_ok()
}

fn check_ids<'a>(ids: impl Iterator<Item = &'a str>, kind: &str) -> Result<(), AppError> {
    let mut seen = HashSet::new();
    for id in ids {
        if id.trim().is_empty() || !seen.insert(id) {
            return Err(validation_error(format!(
                "Backup contains a missing or duplicate {kind} id."
            )));
        }
    }
    Ok(())
}

fn validate_rows(data: &BackupData) -> Result<(), AppError> {
    check_ids(data.habits.iter().map(|row| row.id.as_str()), "habit")?;
    check_ids(
        data.habit_entries.iter().map(|row| row.id.as_str()),
        "habit entry",
    )?;
    check_ids(
        data.mood_entries.iter().map(|row| row.id.as_str()),
        "mood entry",
    )?;
    check_ids(
        data.journal_entries.iter().map(|row| row.id.as_str()),
        "journal entry",
    )?;
    check_ids(data.todo_items.iter().map(|row| row.id.as_str()), "to-do item")?;
    check_ids(data.daily_captures.iter().map(|row| row.id.as_str()), "daily capture")?;

    let habit_ids: HashSet<&str> = data.habits.iter().map(|row| row.id.as_str()).collect();
    for row in &data.habits {
        let valid_color = row.color.len() == 7
            && row.color.starts_with('#')
            && row
                .color
                .chars()
                .skip(1)
                .all(|character| character.is_ascii_hexdigit());
        if row.name.trim().is_empty()
            || row.name.chars().count() > 80
            || row
                .target
                .is_some_and(|value| !value.is_finite() || value <= 0.0)
            || row
                .unit
                .as_ref()
                .is_some_and(|unit| unit.chars().count() > 24)
            || !valid_color
            || row.starts_on.as_ref().is_some_and(|date| !valid_date(date))
            || row.ends_on.as_ref().is_some_and(|date| !valid_date(date))
            || row.archived_at.as_ref().is_some_and(|date| !valid_date(date))
            || row.starts_on.as_ref().zip(row.ends_on.as_ref()).is_some_and(|(start, end)| start > end)
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
        {
            return Err(validation_error("Backup contains an invalid habit record."));
        }
    }

    let mut habit_date_pairs = HashSet::new();
    for row in &data.habit_entries {
        if !habit_ids.contains(row.habit_id.as_str())
            || !valid_date(&row.date)
            || row
                .value
                .is_some_and(|value| !value.is_finite() || value < 0.0)
            || !valid_timestamp(&row.updated_at)
            || !habit_date_pairs.insert((row.habit_id.as_str(), row.date.as_str()))
        {
            return Err(validation_error(
                "Backup contains an invalid habit entry or duplicate habit/date pair.",
            ));
        }
    }

    let mut mood_date_hours = HashSet::new();
    for row in &data.mood_entries {
        if !valid_date(&row.date)
            || row.hour > 23
            || !(1..=10).contains(&row.mood)
            || !(1..=10).contains(&row.energy)
            || row
                .note
                .as_ref()
                .is_some_and(|note| note.chars().count() > 500)
            || row
                .activity
                .as_ref()
                .is_some_and(|activity| activity.chars().count() > 40)
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
            || !mood_date_hours.insert((row.date.as_str(), row.hour))
        {
            return Err(validation_error(
                "Backup contains an invalid mood entry or duplicate date/hour pair.",
            ));
        }
    }

    let mut journal_dates = HashSet::new();
    for row in &data.journal_entries {
        if !valid_date(&row.date)
            || row.content.trim().is_empty()
            || row.content.chars().count() > MAX_JOURNAL_CHARS
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
            || !journal_dates.insert(row.date.as_str())
        {
            return Err(validation_error(
                "Backup contains an invalid journal entry or duplicate date.",
            ));
        }
    }
    for row in &data.todo_items {
        if !valid_date(&row.date)
            || row.title.trim().is_empty()
            || row.title.chars().count() > 160
            || row.details.as_ref().is_some_and(|details| details.chars().count() > 2000)
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
        {
            return Err(validation_error("Backup contains an invalid to-do item."));
        }
    }
    for row in &data.daily_captures {
        if !valid_date(&row.date) || !matches!(row.kind.as_str(), "thought" | "moment" | "reminder") || row.content.trim().is_empty() || row.content.chars().count() > 500 || !valid_timestamp(&row.created_at) || !valid_timestamp(&row.updated_at) { return Err(validation_error("Backup contains an invalid daily capture.")); }
    }
    Ok(())
}

fn summary(backup: &BackupEnvelope) -> BackupSummary {
    BackupSummary {
        exported_at: backup.exported_at.clone(),
        habits_count: backup.data.habits.len(),
        habit_entries_count: backup.data.habit_entries.len(),
        mood_entries_count: backup.data.mood_entries.len(),
        journal_entries_count: backup.data.journal_entries.len(),
    }
}

fn parse_backup(json: &str) -> Result<BackupEnvelope, AppError> {
    let backup: BackupEnvelope = serde_json::from_str(json)
        .map_err(|error| validation_error(format!("Backup JSON is invalid: {error}")))?;
    if backup.app != "Daymark" {
        return Err(validation_error("This file is not a Daymark backup."));
    }
    if backup.version != 1 && backup.version != 2 && backup.version != 3 && backup.version != 4 && backup.version != BACKUP_VERSION {
        return Err(validation_error("This backup version is not supported."));
    }
    if !valid_timestamp(&backup.exported_at) {
        return Err(validation_error("Backup export date is invalid."));
    }
    validate_rows(&backup.data)?;
    Ok(backup)
}

fn load_backup(path: &str) -> Result<BackupEnvelope, AppError> {
    validate_json_path(path)?;
    let json = fs::read_to_string(path).map_err(|error| file_error("read backup file", error))?;
    parse_backup(&json)
}

fn read_backup_data(connection: &Connection) -> Result<BackupData, AppError> {
    let mut habits_statement = connection.prepare(
        "SELECT id, name, target, unit, color, created_at, updated_at, starts_on, ends_on, archived_at FROM habits ORDER BY id",
    )?;
    let habits = habits_statement
        .query_map([], |row| {
            Ok(BackupHabit {
                id: row.get(0)?,
                name: row.get(1)?,
                target: row.get(2)?,
                unit: row.get(3)?,
                color: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                starts_on: row.get(7)?,
                ends_on: row.get(8)?,
                archived_at: row.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut entries_statement = connection.prepare(
        "SELECT id, habit_id, date, completed, value, updated_at FROM habit_entries ORDER BY date, id",
    )?;
    let habit_entries = entries_statement
        .query_map([], |row| {
            Ok(BackupHabitEntry {
                id: row.get(0)?,
                habit_id: row.get(1)?,
                date: row.get(2)?,
                completed: row.get(3)?,
                value: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut mood_statement = connection.prepare(
        "SELECT id, date, hour, mood, energy, note, activity, created_at, updated_at FROM mood_entries ORDER BY date, hour",
    )?;
    let mood_entries = mood_statement
        .query_map([], |row| {
            Ok(BackupMoodEntry {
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
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut journal_statement = connection.prepare(
        "SELECT id, date, content, created_at, updated_at FROM journal_entries ORDER BY date",
    )?;
    let journal_entries = journal_statement
        .query_map([], |row| {
            Ok(BackupJournalEntry {
                id: row.get(0)?,
                date: row.get(1)?,
                content: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut todo_statement = connection.prepare(
        "SELECT id, date, title, details, completed, created_at, updated_at FROM todo_items ORDER BY date, created_at",
    )?;
    let todo_items = todo_statement
        .query_map([], |row| {
            Ok(BackupTodoItem {
                id: row.get(0)?,
                date: row.get(1)?,
                title: row.get(2)?,
                details: row.get(3)?,
                completed: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut capture_statement = connection.prepare("SELECT id,date,kind,content,completed,created_at,updated_at FROM daily_captures ORDER BY date, created_at")?;
    let daily_captures = capture_statement.query_map([], |row| Ok(BackupDailyCapture { id: row.get(0)?, date: row.get(1)?, kind: row.get(2)?, content: row.get(3)?, completed: row.get(4)?, created_at: row.get(5)?, updated_at: row.get(6)? }))?.collect::<Result<Vec<_>, _>>()?;

    Ok(BackupData {
        habits,
        habit_entries,
        mood_entries,
        journal_entries,
        todo_items,
        daily_captures,
    })
}

fn create_backup(connection: &Connection) -> Result<BackupEnvelope, AppError> {
    Ok(BackupEnvelope {
        app: "Daymark".into(),
        version: BACKUP_VERSION,
        exported_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        data: read_backup_data(connection)?,
    })
}

fn insert_backup(transaction: &Transaction<'_>, data: &BackupData) -> Result<(), AppError> {
    for row in &data.habits {
        transaction.execute(
            "INSERT INTO habits (id,name,target,unit,color,created_at,updated_at,starts_on,ends_on,archived_at) VALUES (?1,?2,?3,?4,?5,?6,?7,COALESCE(?8,substr(?6,1,10)),?9,?10)",
            params![row.id, row.name, row.target, row.unit, row.color, row.created_at, row.updated_at, row.starts_on, row.ends_on, row.archived_at],
        )?;
    }
    for row in &data.habit_entries {
        transaction.execute(
            "INSERT INTO habit_entries (id,habit_id,date,completed,value,updated_at) VALUES (?1,?2,?3,?4,?5,?6)",
            params![row.id, row.habit_id, row.date, row.completed, row.value, row.updated_at],
        )?;
    }
    for row in &data.mood_entries {
        transaction.execute(
            "INSERT INTO mood_entries (id,date,hour,mood,energy,note,activity,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![row.id, row.date, row.hour, row.mood, row.energy, row.note, row.activity, row.created_at, row.updated_at],
        )?;
    }
    for row in &data.journal_entries {
        transaction.execute(
            "INSERT INTO journal_entries (id,date,content,created_at,updated_at) VALUES (?1,?2,?3,?4,?5)",
            params![row.id, row.date, row.content, row.created_at, row.updated_at],
        )?;
    }
    for row in &data.todo_items {
        transaction.execute(
            "INSERT INTO todo_items (id,date,title,details,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![row.id, row.date, row.title, row.details, row.completed, row.created_at, row.updated_at],
        )?;
    }
    for row in &data.daily_captures {
        transaction.execute("INSERT INTO daily_captures (id,date,kind,content,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)", params![row.id,row.date,row.kind,row.content,row.completed,row.created_at,row.updated_at])?;
    }
    Ok(())
}

fn replace_data(connection: &mut Connection, data: &BackupData) -> Result<(), AppError> {
    let transaction = connection.transaction()?;
    transaction.execute("DELETE FROM habit_entries", [])?;
    transaction.execute("DELETE FROM mood_entries", [])?;
    transaction.execute("DELETE FROM journal_entries", [])?;
    transaction.execute("DELETE FROM todo_items", [])?;
    transaction.execute("DELETE FROM daily_captures", [])?;
    transaction.execute("DELETE FROM habits", [])?;
    insert_backup(&transaction, data)?;
    transaction.commit()?;
    Ok(())
}

#[tauri::command]
pub fn export_backup(
    destination_path: String,
    database: State<'_, Database>,
) -> Result<BackupSummary, AppError> {
    validate_json_path(&destination_path)?;
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let transaction = connection.transaction()?;
    let backup = create_backup(&transaction)?;
    transaction.commit()?;
    let backup_summary = summary(&backup);
    let json = serde_json::to_string_pretty(&backup)
        .map_err(|error| AppError::Backup(format!("Could not encode backup JSON: {error}")))?;
    fs::write(destination_path, json).map_err(|error| file_error("write backup file", error))?;
    Ok(backup_summary)
}

#[tauri::command]
pub fn validate_backup(path: String) -> Result<BackupSummary, AppError> {
    let backup = load_backup(&path)?;
    Ok(summary(&backup))
}

#[tauri::command]
pub fn import_backup_replace(
    path: String,
    database: State<'_, Database>,
) -> Result<BackupSummary, AppError> {
    let backup = load_backup(&path)?;
    let backup_summary = summary(&backup);
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    replace_data(&mut connection, &backup.data)?;
    Ok(backup_summary)
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;

    use crate::database::migrations::apply_migrations;

    use super::{
        BackupData, BackupEnvelope, create_backup, parse_backup, read_backup_data, replace_data,
        summary,
    };

    const STAMP: &str = "2026-11-18T10:00:00Z";

    fn sample_backup() -> BackupEnvelope {
        BackupEnvelope {
            app: "Daymark".into(),
            version: 1,
            exported_at: STAMP.into(),
            data: BackupData {
                habits: vec![super::BackupHabit {
                    id: "habit-1".into(),
                    name: "Read".into(),
                    target: None,
                    unit: None,
                    color: "#EFB366".into(),
                    created_at: STAMP.into(),
                    updated_at: STAMP.into(),
                    starts_on: Some("2026-11-18".into()),
                    ends_on: None,
                    archived_at: None,
                }],
                habit_entries: vec![super::BackupHabitEntry {
                    id: "habit-entry-1".into(),
                    habit_id: "habit-1".into(),
                    date: "2026-11-18".into(),
                    completed: true,
                    value: None,
                    updated_at: STAMP.into(),
                }],
                mood_entries: vec![super::BackupMoodEntry {
                    id: "mood-entry-1".into(),
                    date: "2026-11-18".into(),
                    hour: 9,
                    mood: 7,
                    energy: 6,
                    note: None,
                    activity: None,
                    created_at: STAMP.into(),
                    updated_at: STAMP.into(),
                }],
                journal_entries: vec![super::BackupJournalEntry {
                    id: "journal-entry-1".into(),
                    date: "2026-11-18".into(),
                    content: "A local note".into(),
                    created_at: STAMP.into(),
                    updated_at: STAMP.into(),
                }],
                todo_items: vec![],
                daily_captures: vec![],
            },
        }
    }

    fn sample_json() -> String {
        serde_json::to_string(&sample_backup()).unwrap()
    }

    fn database() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
    }

    fn insert_current_records(connection: &Connection) {
        connection.execute(
            "INSERT INTO habits (id,name,color,created_at,updated_at) VALUES ('old-habit','Old habit','#EFB366',?1,?1)",
            [STAMP],
        ).unwrap();
    }

    fn count(connection: &Connection, table: &str) -> i64 {
        connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap()
    }

    #[test]
    fn valid_export_contains_metadata_and_all_four_tables() {
        let mut connection = database();
        let seed = sample_backup();
        replace_data(&mut connection, &seed.data).unwrap();
        let backup = create_backup(&connection).unwrap();
        let json = serde_json::to_string(&backup).unwrap();
        let parsed: BackupEnvelope = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.app, "Daymark");
        assert_eq!(parsed.version, 5);
        assert!(super::valid_timestamp(&parsed.exported_at));
        assert_eq!(parsed.data.habits.len(), 1);
        assert_eq!(parsed.data.habit_entries.len(), 1);
        assert_eq!(parsed.data.mood_entries.len(), 1);
        assert_eq!(parsed.data.journal_entries.len(), 1);
        assert!(!json.contains("daymark.sqlite3"));
    }

    #[test]
    fn valid_backup_validation_returns_only_counts_and_export_date() {
        let backup = parse_backup(&sample_json()).unwrap();
        assert_eq!(
            summary(&backup),
            super::BackupSummary {
                exported_at: STAMP.into(),
                habits_count: 1,
                habit_entries_count: 1,
                mood_entries_count: 1,
                journal_entries_count: 1,
            }
        );
    }

    #[test]
    fn malformed_json_and_wrong_app_or_version_are_rejected() {
        assert!(parse_backup("{").is_err());
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["app"] = serde_json::json!("Other App");
        assert!(parse_backup(&value.to_string()).is_err());
        value["app"] = serde_json::json!("Daymark");
        value["version"] = serde_json::json!(99);
        assert!(parse_backup(&value.to_string()).is_err());
    }

    #[test]
    fn missing_unknown_or_mistyped_record_fields_are_rejected() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["data"]["habits"][0]
            .as_object_mut()
            .unwrap()
            .remove("unit");
        assert!(parse_backup(&value.to_string()).is_err());
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["data"]["habits"][0]["unexpected"] = serde_json::json!(1);
        assert!(parse_backup(&value.to_string()).is_err());
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["data"]["moodEntries"][0]["hour"] = serde_json::json!("nine");
        assert!(parse_backup(&value.to_string()).is_err());
    }

    #[test]
    fn whitespace_only_journal_entries_are_rejected() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["data"]["journalEntries"][0]["content"] = serde_json::json!(" \n\t ");
        assert!(parse_backup(&value.to_string()).is_err());
    }

    #[test]
    fn invalid_foreign_keys_and_duplicate_unique_pairs_are_rejected() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["data"]["habitEntries"][0]["habitId"] = serde_json::json!("missing");
        assert!(parse_backup(&value.to_string()).is_err());

        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        let mut duplicate = value["data"]["habitEntries"][0].clone();
        duplicate["id"] = serde_json::json!("habit-entry-2");
        value["data"]["habitEntries"]
            .as_array_mut()
            .unwrap()
            .push(duplicate);
        assert!(parse_backup(&value.to_string()).is_err());

        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        let mut duplicate = value["data"]["moodEntries"][0].clone();
        duplicate["id"] = serde_json::json!("mood-entry-2");
        value["data"]["moodEntries"]
            .as_array_mut()
            .unwrap()
            .push(duplicate);
        assert!(parse_backup(&value.to_string()).is_err());

        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        let mut duplicate = value["data"]["journalEntries"][0].clone();
        duplicate["id"] = serde_json::json!("journal-entry-2");
        value["data"]["journalEntries"]
            .as_array_mut()
            .unwrap()
            .push(duplicate);
        assert!(parse_backup(&value.to_string()).is_err());
    }

    #[test]
    fn replacement_import_round_trip_restores_all_four_tables() {
        let mut connection = database();
        insert_current_records(&connection);
        let backup = parse_backup(&sample_json()).unwrap();
        replace_data(&mut connection, &backup.data).unwrap();
        let restored = read_backup_data(&connection).unwrap();
        assert_eq!(restored.habits.len(), 1);
        assert_eq!(restored.habits[0].id, "habit-1");
        assert_eq!(restored.habit_entries.len(), 1);
        assert_eq!(restored.mood_entries.len(), 1);
        assert_eq!(restored.journal_entries[0].content, "A local note");
        assert_eq!(count(&connection, "habits"), 1);
    }

    #[test]
    fn failed_import_rolls_back_cleared_data_and_partial_inserts() {
        let mut connection = database();
        insert_current_records(&connection);
        connection.execute(
            "CREATE TRIGGER reject_mood BEFORE INSERT ON mood_entries BEGIN SELECT RAISE(ABORT, 'test failure'); END",
            [],
        ).unwrap();
        let backup = parse_backup(&sample_json()).unwrap();
        assert!(replace_data(&mut connection, &backup.data).is_err());
        assert_eq!(count(&connection, "habits"), 1);
        assert_eq!(count(&connection, "habit_entries"), 0);
        let old_name: String = connection
            .query_row("SELECT name FROM habits WHERE id='old-habit'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(old_name, "Old habit");
    }

    #[test]
    fn duplicate_primary_ids_are_rejected() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        let duplicate = value["data"]["habits"][0].clone();
        value["data"]["habits"]
            .as_array_mut()
            .unwrap()
            .push(duplicate);
        assert!(parse_backup(&value.to_string()).is_err());
    }

    #[test]
    fn backup_file_paths_must_end_in_json() {
        assert!(super::validate_json_path("daymark-test-backup.txt").is_err());
        assert!(super::validate_json_path("daymark-test-backup.JSON").is_ok());
    }
}
