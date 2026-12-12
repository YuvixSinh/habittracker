use std::{
    collections::{HashMap, HashSet},
    fs,
    fs::OpenOptions,
    io::{Read, Write},
    path::Path,
};

use chrono::{
    DateTime, Duration, Local, NaiveDate, NaiveDateTime, SecondsFormat, TimeZone, Timelike, Utc,
};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Deserializer, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use uuid::Uuid;

use crate::{
    commands::google_auth::GOOGLE_CALENDAR_OPERATION_LOCK, database::Database, error::AppError,
};

const BACKUP_VERSION: u32 = 8;
const MAX_JOURNAL_CHARS: usize = 100_000;
const MAX_BACKUP_BYTES: u64 = 64 * 1024 * 1024;
const MAX_STUDY_DATA_BYTES: usize = 16 * 1024 * 1024;
const MAX_BACKUP_RECORDS_PER_COLLECTION: usize = 250_000;
const MAX_BACKUP_RECORDS_TOTAL: usize = 500_000;
const MAX_STUDY_SESSIONS: usize = 100_000;
const MAX_STUDY_SUBJECTS: usize = 10_000;
const MAX_STUDY_SEGMENTS: usize = 250_000;
const MAX_BACKUP_ID_LENGTH: usize = 160;
const MAX_STUDY_ID_LENGTH: usize = MAX_BACKUP_ID_LENGTH;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
const MAX_DATE_MILLISECONDS: i64 = 8_640_000_000_000_000;
const MAX_LOCAL_GAP_SEARCH_MINUTES: i64 = 48 * 60;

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
    #[serde(default)]
    calendar_events: Vec<BackupCalendarEvent>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    google_calendar_fingerprint: Option<String>,
    #[serde(default)]
    study_data: Option<serde_json::Value>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start_time: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end_time: Option<String>,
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

/// Daymark-created events only. The optional opaque event ID is retained only
/// when it differs from the stable local ID, so a restore can reconcile the
/// same event without storing a calendar ID, account identifier, or sync token.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupCalendarEvent {
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    todo_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    google_event_id: Option<String>,
    title: String,
    #[serde(default)]
    details: Option<String>,
    #[serde(default)]
    location: Option<String>,
    start_at: String,
    end_at: String,
    all_day: bool,
    start_date: String,
    end_date: String,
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
    pub todo_items_count: usize,
    pub daily_captures_count: usize,
    pub calendar_events_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub calendar_binding_matches: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub study_data: Option<serde_json::Value>,
}

struct LoadedBackup {
    backup: BackupEnvelope,
    source_sha256: String,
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

fn is_google_event_id(value: &str) -> bool {
    (5..=1024).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'v').contains(&byte))
}

fn is_sha256_fingerprint(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn calendar_id_fingerprint(calendar_id: &str) -> String {
    Sha256::digest(calendar_id.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn connected_calendar_fingerprint(connection: &Connection) -> Result<Option<String>, AppError> {
    let calendar_id: Option<String> = connection
        .query_row(
            "SELECT calendar_id FROM google_calendar_sync_state WHERE id=1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(calendar_id.map(|calendar_id| calendar_id_fingerprint(&calendar_id)))
}

fn calendar_binding_matches(
    backup: &BackupEnvelope,
    connection: &Connection,
) -> Result<bool, AppError> {
    let Some(backup_fingerprint) = backup.data.google_calendar_fingerprint.as_deref() else {
        return Ok(false);
    };
    let connected_fingerprint = connected_calendar_fingerprint(connection)?;
    Ok(connected_fingerprint.as_deref() == Some(backup_fingerprint))
}

fn backup_google_event_id(row: &BackupCalendarEvent) -> Option<&str> {
    row.google_event_id
        .as_deref()
        .or_else(|| is_google_event_id(&row.id).then_some(row.id.as_str()))
}

fn check_ids<'a>(ids: impl Iterator<Item = &'a str>, kind: &str) -> Result<(), AppError> {
    let mut seen = HashSet::new();
    for id in ids {
        if id.trim().is_empty() || js_string_length(id) > MAX_BACKUP_ID_LENGTH || !seen.insert(id) {
            return Err(validation_error(format!(
                "Backup contains a missing or duplicate {kind} id."
            )));
        }
    }
    Ok(())
}

fn validate_rows(data: &BackupData) -> Result<(), AppError> {
    if data
        .google_calendar_fingerprint
        .as_deref()
        .is_some_and(|fingerprint| !is_sha256_fingerprint(fingerprint))
    {
        return Err(validation_error(
            "Backup contains an invalid Google Calendar fingerprint.",
        ));
    }
    let study_records = validate_study_data(data.study_data.as_ref())?;
    validate_record_counts(
        &[
            data.habits.len(),
            data.habit_entries.len(),
            data.mood_entries.len(),
            data.journal_entries.len(),
            data.todo_items.len(),
            data.daily_captures.len(),
            data.calendar_events.len(),
        ],
        study_records,
    )?;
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
    check_ids(
        data.todo_items.iter().map(|row| row.id.as_str()),
        "to-do item",
    )?;
    check_ids(
        data.daily_captures.iter().map(|row| row.id.as_str()),
        "daily capture",
    )?;
    check_ids(
        data.calendar_events.iter().map(|row| row.id.as_str()),
        "calendar event",
    )?;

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
            || row
                .archived_at
                .as_ref()
                .is_some_and(|date| !valid_date(date))
            || row
                .starts_on
                .as_ref()
                .zip(row.ends_on.as_ref())
                .is_some_and(|(start, end)| start > end)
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
            || row
                .details
                .as_ref()
                .is_some_and(|details| details.chars().count() > 2000)
            || crate::commands::todos::validate_schedule_times(
                row.start_time.as_deref(),
                row.end_time.as_deref(),
            )
            .is_err()
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
        {
            return Err(validation_error("Backup contains an invalid to-do item."));
        }
    }
    for row in &data.daily_captures {
        if !valid_date(&row.date)
            || !matches!(row.kind.as_str(), "thought" | "moment" | "reminder")
            || row.content.trim().is_empty()
            || row.content.chars().count() > 500
            || !valid_timestamp(&row.created_at)
            || !valid_timestamp(&row.updated_at)
        {
            return Err(validation_error(
                "Backup contains an invalid daily capture.",
            ));
        }
    }
    let todos_by_id: HashMap<&str, &BackupTodoItem> = data
        .todo_items
        .iter()
        .map(|row| (row.id.as_str(), row))
        .collect();
    let mut linked_todo_ids = HashSet::new();
    let mut calendar_event_ids = HashSet::new();
    for row in &data.calendar_events {
        if row.todo_id.as_deref().is_some_and(|todo_id| {
            !todos_by_id.contains_key(todo_id) || !linked_todo_ids.insert(todo_id)
        }) {
            return Err(validation_error(
                "Backup contains an invalid or duplicate to-do calendar link.",
            ));
        }
        if let Some(todo_id) = row.todo_id.as_deref()
            && !todos_by_id
                .get(todo_id)
                .is_some_and(|todo| backup_todo_event_matches(row, todo))
        {
            return Err(validation_error(
                "Backup contains a task calendar event that does not match its task schedule.",
            ));
        }
        if row
            .google_event_id
            .as_deref()
            .is_some_and(|id| !is_google_event_id(id))
        {
            return Err(validation_error(
                "Backup contains an invalid Daymark Google event ID.",
            ));
        }
        if data.google_calendar_fingerprint.is_some()
            && backup_google_event_id(row).is_some_and(|id| !calendar_event_ids.insert(id))
        {
            return Err(validation_error(
                "Backup contains duplicate Daymark Google event IDs.",
            ));
        }
        let valid_content = !row.title.trim().is_empty()
            && row.title.chars().count() <= 160
            && row
                .details
                .as_ref()
                .is_none_or(|details| details.chars().count() <= 2000)
            && row
                .location
                .as_ref()
                .is_none_or(|location| location.chars().count() <= 300)
            && valid_timestamp(&row.created_at)
            && valid_timestamp(&row.updated_at);
        let valid_span = if row.all_day {
            valid_date(&row.start_date)
                && valid_date(&row.end_date)
                && row.end_date > row.start_date
                && row.start_at == row.start_date
                && row.end_at == row.end_date
        } else {
            match (
                DateTime::parse_from_rfc3339(&row.start_at),
                DateTime::parse_from_rfc3339(&row.end_at),
            ) {
                (Ok(start), Ok(end)) => {
                    end > start
                        && end.timestamp_millis() - start.timestamp_millis()
                            <= 31 * 24 * 60 * 60 * 1000
                        && valid_date(&row.start_date)
                        && valid_date(&row.end_date)
                }
                _ => false,
            }
        };
        if !valid_content || !valid_span {
            return Err(validation_error(
                "Backup contains an invalid Daymark calendar event.",
            ));
        }
    }
    Ok(())
}

fn backup_todo_event_matches(event: &BackupCalendarEvent, todo: &BackupTodoItem) -> bool {
    let (Some(task_start), Some(task_end)) = (todo.start_time.as_deref(), todo.end_time.as_deref())
    else {
        return false;
    };
    if event.all_day
        || event.title != todo.title
        || event.details != todo.details
        || event.start_date != todo.date
        || event.end_date != todo.date
    {
        return false;
    }
    let (Ok(start), Ok(end), Ok(date)) = (
        DateTime::parse_from_rfc3339(&event.start_at),
        DateTime::parse_from_rfc3339(&event.end_at),
        NaiveDate::parse_from_str(&todo.date, "%Y-%m-%d"),
    ) else {
        return false;
    };
    start.date_naive() == date
        && end.date_naive() == date
        && start.second() == 0
        && start.nanosecond() == 0
        && end.second() == 0
        && end.nanosecond() == 0
        && start.format("%H:%M").to_string() == task_start
        && end.format("%H:%M").to_string() == task_end
}

fn validate_record_counts(
    collection_counts: &[usize],
    additional_study_records: usize,
) -> Result<(), AppError> {
    if collection_counts
        .iter()
        .any(|count| *count > MAX_BACKUP_RECORDS_PER_COLLECTION)
    {
        return Err(validation_error(
            "Backup contains more records in a collection than Daymark can safely restore.",
        ));
    }
    let total = collection_counts
        .iter()
        .try_fold(additional_study_records, |total, count| {
            total.checked_add(*count)
        })
        .ok_or_else(|| validation_error("Backup contains too many records to restore safely."))?;
    if total > MAX_BACKUP_RECORDS_TOTAL {
        return Err(validation_error(
            "Backup contains more than 500,000 records or study intervals.",
        ));
    }
    Ok(())
}

fn validate_study_data(study_data: Option<&serde_json::Value>) -> Result<usize, AppError> {
    let Some(value) = study_data else {
        return Ok(0);
    };
    if !value.is_object() {
        return Err(validation_error("Backup study data must be a JSON object."));
    }
    if contains_auth_material(value) {
        return Err(validation_error(
            "Study data cannot contain sign-in credentials or sync tokens.",
        ));
    }
    let encoded = serde_json::to_vec(value)
        .map_err(|error| validation_error(format!("Backup study data is invalid: {error}")))?;
    if encoded.len() > MAX_STUDY_DATA_BYTES {
        return Err(validation_error(
            "Backup study data must be 16 MB or smaller.",
        ));
    }

    let object = value.as_object().ok_or_else(invalid_study_data_error)?;
    if !only_study_fields(object, &["sessions", "subjects"]) {
        return Err(invalid_study_data_error());
    }
    let sessions = object
        .get("sessions")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(invalid_study_data_error)?;
    let subjects = object
        .get("subjects")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(invalid_study_data_error)?;
    if sessions.len() > MAX_STUDY_SESSIONS || subjects.len() > MAX_STUDY_SUBJECTS {
        return Err(invalid_study_data_error());
    }

    let mut total_segments = 0_usize;
    for session in sessions {
        let session = session.as_object().ok_or_else(invalid_study_data_error)?;
        if let Some(segments) = session.get("activeSegments") {
            let segments = segments.as_array().ok_or_else(invalid_study_data_error)?;
            total_segments = total_segments
                .checked_add(segments.len())
                .ok_or_else(invalid_study_data_error)?;
            if total_segments > MAX_STUDY_SEGMENTS {
                return Err(invalid_study_data_error());
            }
        }
    }
    let study_record_count = sessions
        .len()
        .checked_add(subjects.len())
        .and_then(|count| count.checked_add(total_segments))
        .ok_or_else(invalid_study_data_error)?;
    if study_record_count > MAX_BACKUP_RECORDS_TOTAL {
        return Err(invalid_study_data_error());
    }

    let mut used_session_ids = HashSet::new();
    for session in sessions {
        let session = session.as_object().ok_or_else(invalid_study_data_error)?;
        if !only_study_fields(
            session,
            &[
                "id",
                "startedAt",
                "endedAt",
                "durationSeconds",
                "durationMinutes",
                "taskId",
                "taskTitle",
                "notes",
                "subjectId",
                "subjectName",
                "subjectColor",
                "activeSegments",
            ],
        ) {
            return Err(invalid_study_data_error());
        }
        if let Some(id) = session.get("id") {
            let id = id
                .as_str()
                .filter(|id| !id.trim().is_empty())
                .ok_or_else(invalid_study_data_error)?;
            if js_string_length(id) > MAX_STUDY_ID_LENGTH {
                return Err(invalid_study_data_error());
            }
        }

        for (field, limit) in [
            ("taskId", MAX_STUDY_ID_LENGTH),
            ("taskTitle", 160),
            ("subjectId", MAX_STUDY_ID_LENGTH),
            ("subjectName", 36),
            ("notes", 1_000),
        ] {
            if !valid_optional_study_text(session.get(field), limit) {
                return Err(invalid_study_data_error());
            }
        }
        if !valid_optional_study_color(session.get("subjectColor")) {
            return Err(invalid_study_data_error());
        }

        let ended_at_text = session
            .get("endedAt")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(invalid_study_data_error)?;
        let ended_at = parse_study_timestamp(ended_at_text).ok_or_else(invalid_study_data_error)?;
        let zero_duration = serde_json::Value::from(0);
        let (raw_duration, multiplier) = match session
            .get("durationSeconds")
            .filter(|duration| !duration.is_null())
        {
            Some(duration) => (duration, 1.0),
            None => (
                session
                    .get("durationMinutes")
                    .filter(|duration| !duration.is_null())
                    .unwrap_or(&zero_duration),
                60.0,
            ),
        };
        let raw_duration = raw_duration
            .as_f64()
            .filter(|duration| duration.is_finite() && *duration >= 0.0)
            .ok_or_else(invalid_study_data_error)?;
        let duration_seconds = (raw_duration * multiplier).floor();
        if !duration_seconds.is_finite() || duration_seconds > MAX_SAFE_INTEGER {
            return Err(invalid_study_data_error());
        }
        let duration_seconds = duration_seconds as i64;

        let id_base = session
            .get("id")
            .and_then(serde_json::Value::as_str)
            .map(str::to_owned)
            .unwrap_or_else(|| format!("{ended_at_text}-{duration_seconds}"));
        let mut normalized_id = id_base.clone();
        let mut suffix = 2;
        while !used_session_ids.insert(normalized_id.clone()) {
            normalized_id = format!("{id_base}-{suffix}");
            suffix += 1;
        }
        if js_string_length(&normalized_id) > MAX_STUDY_ID_LENGTH {
            return Err(invalid_study_data_error());
        }

        let start_at = session
            .get("startedAt")
            .and_then(serde_json::Value::as_str)
            .and_then(parse_study_timestamp)
            .filter(|start| *start <= ended_at)
            .unwrap_or_else(|| ended_at.saturating_sub(duration_seconds.saturating_mul(1_000)));
        if !(-MAX_DATE_MILLISECONDS..=MAX_DATE_MILLISECONDS).contains(&start_at)
            || duration_seconds
                > (ended_at.saturating_sub(start_at) / 1_000).saturating_add(
                    if session.contains_key("activeSegments") {
                        1
                    } else {
                        0
                    },
                )
        {
            return Err(invalid_study_data_error());
        }

        if let Some(raw_segments) = session.get("activeSegments") {
            let segments = raw_segments
                .as_array()
                .ok_or_else(invalid_study_data_error)?;
            let mut previous_end = i64::MIN;
            let mut active_milliseconds = 0_i64;
            for segment in segments {
                let segment = segment.as_object().ok_or_else(invalid_study_data_error)?;
                if !only_study_fields(segment, &["startedAt", "endedAt"]) {
                    return Err(invalid_study_data_error());
                }
                let start = segment
                    .get("startedAt")
                    .and_then(serde_json::Value::as_str)
                    .and_then(parse_study_timestamp)
                    .ok_or_else(invalid_study_data_error)?;
                let end = segment
                    .get("endedAt")
                    .and_then(serde_json::Value::as_str)
                    .and_then(parse_study_timestamp)
                    .ok_or_else(invalid_study_data_error)?;
                if start < start_at || end > ended_at || start >= end || start < previous_end {
                    return Err(invalid_study_data_error());
                }
                previous_end = end;
                active_milliseconds = active_milliseconds.saturating_add(end - start);
            }
            if (duration_seconds > 0 && segments.is_empty())
                || (duration_seconds - active_milliseconds / 1_000).abs() > 1
            {
                return Err(invalid_study_data_error());
            }
        }
    }

    let mut subject_ids = HashSet::new();
    for subject in subjects {
        let subject = subject.as_object().ok_or_else(invalid_study_data_error)?;
        if !only_study_fields(subject, &["id", "name", "color"]) {
            return Err(invalid_study_data_error());
        }
        let raw_id = subject
            .get("id")
            .and_then(serde_json::Value::as_str)
            .filter(|id| !id.trim().is_empty());
        if raw_id.is_some_and(|id| js_string_length(id) > MAX_STUDY_ID_LENGTH) {
            return Err(invalid_study_data_error());
        }
        let name = subject
            .get("name")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(invalid_study_data_error)?;
        let color = subject
            .get("color")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(invalid_study_data_error)?;
        if name.trim().is_empty()
            || js_string_length(name.trim()) > 36
            || !valid_study_color(color)
            || raw_id.is_some_and(|id| !subject_ids.insert(id))
        {
            return Err(invalid_study_data_error());
        }
    }
    Ok(study_record_count)
}

fn invalid_study_data_error() -> AppError {
    validation_error("Backup contains invalid study timer data. Choose another backup file.")
}

fn only_study_fields(
    object: &serde_json::Map<String, serde_json::Value>,
    allowed: &[&str],
) -> bool {
    object.keys().all(|key| allowed.contains(&key.as_str()))
}

fn js_string_length(value: &str) -> usize {
    value.encode_utf16().count()
}

fn valid_optional_study_text(value: Option<&serde_json::Value>, maximum: usize) -> bool {
    value.is_none_or(|value| {
        value.is_null()
            || value
                .as_str()
                .is_some_and(|text| js_string_length(text) <= maximum)
    })
}

fn valid_optional_study_color(value: Option<&serde_json::Value>) -> bool {
    value.is_none_or(|value| value.is_null() || value.as_str().is_some_and(valid_study_color))
}

fn valid_study_color(color: &str) -> bool {
    color.len() == 7
        && color.starts_with('#')
        && color
            .chars()
            .skip(1)
            .all(|character| character.is_ascii_hexdigit())
}

fn parse_study_timestamp(value: &str) -> Option<i64> {
    if let Ok(timestamp) = DateTime::parse_from_rfc3339(value) {
        return Some(timestamp.timestamp_millis());
    }
    let local = NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S%.f")
        .or_else(|_| NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S"))
        .ok()?;
    resolve_compatible_local_datetime(local).map(|timestamp| timestamp.timestamp_millis())
}

/// Resolve a timezone-less timestamp like JavaScript Date.parse: choose the
/// earlier instant in a repeated hour, and move forward by the DST gap when
/// the wall-clock time does not exist.
fn resolve_compatible_local_datetime(local: NaiveDateTime) -> Option<DateTime<Local>> {
    if let Some(timestamp) = earliest_valid_local_datetime(local) {
        return Some(timestamp);
    }

    let before = nearest_valid_local_datetime(local, -1)?;
    let after = nearest_valid_local_datetime(local, 1)?;
    let shifted = shift_wall_time_by_dst_gap(
        local,
        before.offset().local_minus_utc(),
        after.offset().local_minus_utc(),
    )?;
    earliest_valid_local_datetime(shifted)
}

fn earliest_valid_local_datetime(local: NaiveDateTime) -> Option<DateTime<Local>> {
    Local
        .from_local_datetime(&local)
        .single()
        .or_else(|| Local.from_local_datetime(&local).earliest())
}

/// Find the nearest valid local wall time in one direction. Exponential
/// bracketing plus binary search keeps malformed gap timestamps inexpensive
/// to validate, even when a timezone skips an entire local date.
fn nearest_valid_local_datetime(local: NaiveDateTime, direction: i64) -> Option<DateTime<Local>> {
    let mut invalid_steps = 0_i64;
    let mut candidate_steps = 1_i64;

    let valid_steps = loop {
        let probe = local.checked_add_signed(Duration::minutes(direction * candidate_steps))?;
        if earliest_valid_local_datetime(probe).is_some() {
            break candidate_steps;
        }
        invalid_steps = candidate_steps;
        if candidate_steps == MAX_LOCAL_GAP_SEARCH_MINUTES {
            return None;
        }
        candidate_steps = (candidate_steps * 2).min(MAX_LOCAL_GAP_SEARCH_MINUTES);
    };

    let mut low = invalid_steps;
    let mut high = valid_steps;
    while high - low > 1 {
        let midpoint = low + (high - low) / 2;
        let probe = local.checked_add_signed(Duration::minutes(direction * midpoint))?;
        if earliest_valid_local_datetime(probe).is_some() {
            high = midpoint;
        } else {
            low = midpoint;
        }
    }

    let nearest = local.checked_add_signed(Duration::minutes(direction * high))?;
    earliest_valid_local_datetime(nearest)
}

fn local_time_gap_seconds(before_offset_seconds: i32, after_offset_seconds: i32) -> Option<i64> {
    let gap_seconds = i64::from(after_offset_seconds) - i64::from(before_offset_seconds);
    (gap_seconds > 0).then_some(gap_seconds)
}

fn shift_wall_time_by_dst_gap(
    local: NaiveDateTime,
    before_offset_seconds: i32,
    after_offset_seconds: i32,
) -> Option<NaiveDateTime> {
    let gap_seconds = local_time_gap_seconds(before_offset_seconds, after_offset_seconds)?;
    local.checked_add_signed(Duration::seconds(gap_seconds))
}

fn contains_auth_material(value: &serde_json::Value) -> bool {
    const FORBIDDEN_KEYS: [&str; 8] = [
        "accesstoken",
        "refreshtoken",
        "idtoken",
        "synctoken",
        "clientsecret",
        "authorization",
        "credential",
        "oauth",
    ];
    const FORBIDDEN_KEY_MARKERS: [&str; 4] = ["token", "apikey", "password", "passphrase"];
    match value {
        serde_json::Value::Object(object) => object.iter().any(|(key, child)| {
            let normalized = key
                .chars()
                .filter(|character| character.is_ascii_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect::<String>();
            FORBIDDEN_KEYS.contains(&normalized.as_str())
                || FORBIDDEN_KEY_MARKERS
                    .iter()
                    .any(|marker| normalized.contains(marker))
                || contains_auth_material(child)
        }),
        serde_json::Value::Array(array) => array.iter().any(contains_auth_material),
        _ => false,
    }
}

fn summary(backup: &BackupEnvelope) -> BackupSummary {
    BackupSummary {
        exported_at: backup.exported_at.clone(),
        habits_count: backup.data.habits.len(),
        habit_entries_count: backup.data.habit_entries.len(),
        mood_entries_count: backup.data.mood_entries.len(),
        journal_entries_count: backup.data.journal_entries.len(),
        todo_items_count: backup.data.todo_items.len(),
        daily_captures_count: backup.data.daily_captures.len(),
        calendar_events_count: backup.data.calendar_events.len(),
        calendar_binding_matches: None,
        source_sha256: None,
        study_data: backup.data.study_data.clone(),
    }
}

fn parse_backup(json: &str) -> Result<BackupEnvelope, AppError> {
    let backup: BackupEnvelope = serde_json::from_str(json)
        .map_err(|error| validation_error(format!("Backup JSON is invalid: {error}")))?;
    if backup.app != "Daymark" {
        return Err(validation_error("This file is not a Daymark backup."));
    }
    if !(1..=BACKUP_VERSION).contains(&backup.version) {
        return Err(validation_error("This backup version is not supported."));
    }
    if !valid_timestamp(&backup.exported_at) {
        return Err(validation_error("Backup export date is invalid."));
    }
    validate_rows(&backup.data)?;
    Ok(backup)
}

fn load_backup(path: &str) -> Result<LoadedBackup, AppError> {
    validate_json_path(path)?;
    let file = fs::File::open(path).map_err(|error| file_error("read backup file", error))?;
    let json = read_backup_text(file, MAX_BACKUP_BYTES)?;
    let backup = parse_backup(&json)?;
    let source_sha256 = Sha256::digest(json.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    Ok(LoadedBackup {
        backup,
        source_sha256,
    })
}

fn read_backup_text(reader: impl Read, max_bytes: u64) -> Result<String, AppError> {
    let mut bytes = Vec::new();
    reader
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|error| file_error("read backup file", error))?;
    if bytes.len() as u64 > max_bytes {
        return Err(validation_error(format!(
            "Backup files must be {} MB or smaller.",
            max_bytes / (1024 * 1024)
        )));
    }
    String::from_utf8(bytes)
        .map_err(|_| validation_error("Backup file must contain UTF-8 encoded JSON."))
}

struct BoundedWriter {
    bytes: Vec<u8>,
    max_bytes: usize,
    exceeded: bool,
}

impl Write for BoundedWriter {
    fn write(&mut self, buffer: &[u8]) -> std::io::Result<usize> {
        let remaining = self.max_bytes.saturating_sub(self.bytes.len());
        if buffer.len() > remaining {
            self.bytes.extend_from_slice(&buffer[..remaining]);
            self.exceeded = true;
            return Err(std::io::Error::other(
                "backup exceeds configured size limit",
            ));
        }
        self.bytes.extend_from_slice(buffer);
        Ok(buffer.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn encode_backup(backup: &BackupEnvelope, max_bytes: u64) -> Result<Vec<u8>, AppError> {
    let max_bytes = usize::try_from(max_bytes)
        .map_err(|_| validation_error("Backup size limit is not supported on this device."))?;
    let mut writer = BoundedWriter {
        bytes: Vec::with_capacity(max_bytes.min(1024 * 1024)),
        max_bytes,
        exceeded: false,
    };
    if let Err(error) = serde_json::to_writer_pretty(&mut writer, backup) {
        if writer.exceeded {
            return Err(validation_error("Backup files must be 64 MB or smaller."));
        }
        return Err(AppError::Backup(format!(
            "Could not encode backup JSON: {error}"
        )));
    }
    Ok(writer.bytes)
}

fn write_backup_file_atomically(
    destination: &Path,
    write_contents: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> Result<(), AppError> {
    let file_name = destination
        .file_name()
        .ok_or_else(|| validation_error("Backup destination must include a file name."))?;
    let parent = destination
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let temporary = parent.join(format!(
        ".{}.{}.tmp",
        file_name.to_string_lossy(),
        Uuid::new_v4()
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|error| file_error("create temporary backup file", error))?;

    let write_result = write_contents(&mut file).and_then(|()| file.sync_all());
    drop(file);
    if let Err(error) = write_result {
        let _ = fs::remove_file(&temporary);
        return Err(file_error("write temporary backup file", error));
    }

    if let Err(error) = fs::rename(&temporary, destination) {
        let _ = fs::remove_file(&temporary);
        return Err(file_error("replace backup file", error));
    }
    Ok(())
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
        "SELECT id, date, title, details, start_time, end_time, completed, created_at, updated_at FROM todo_items ORDER BY date, created_at",
    )?;
    let todo_items = todo_statement
        .query_map([], |row| {
            Ok(BackupTodoItem {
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
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut capture_statement = connection.prepare("SELECT id,date,kind,content,completed,created_at,updated_at FROM daily_captures ORDER BY date, created_at")?;
    let daily_captures = capture_statement
        .query_map([], |row| {
            Ok(BackupDailyCapture {
                id: row.get(0)?,
                date: row.get(1)?,
                kind: row.get(2)?,
                content: row.get(3)?,
                completed: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let google_calendar_fingerprint = connected_calendar_fingerprint(connection)?;
    let mut calendar_statement = connection.prepare(
        "SELECT id,todo_id,title,details,location,start_at,end_at,all_day,start_date,end_date,created_at,updated_at,google_event_id FROM calendar_events WHERE source='daymark' AND is_deleted=0 ORDER BY start_ms,id",
    )?;
    let calendar_events = calendar_statement
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let google_event_id: Option<String> = row.get(12)?;
            Ok(BackupCalendarEvent {
                google_event_id: google_event_id.filter(|google_id| {
                    google_calendar_fingerprint.is_some()
                        && google_id != &id
                        && is_google_event_id(google_id)
                }),
                id,
                todo_id: row.get(1)?,
                title: row.get(2)?,
                details: row.get(3)?,
                location: row.get(4)?,
                start_at: row.get(5)?,
                end_at: row.get(6)?,
                all_day: row.get::<_, i64>(7)? != 0,
                start_date: row.get(8)?,
                end_date: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(BackupData {
        habits,
        habit_entries,
        mood_entries,
        journal_entries,
        todo_items,
        daily_captures,
        calendar_events,
        google_calendar_fingerprint,
        study_data: None,
    })
}

fn ensure_no_pending_calendar_deletions(connection: &Connection) -> Result<(), AppError> {
    let pending_deletions: i64 = connection.query_row(
        "SELECT COUNT(*) FROM calendar_events WHERE source='daymark' AND is_deleted=1 AND (last_synced_at IS NULL OR julianday(last_synced_at) IS NULL OR julianday(updated_at) IS NULL OR julianday(updated_at)>julianday(last_synced_at))",
        [],
        |row| row.get(0),
    )?;
    if pending_deletions > 0 {
        return Err(validation_error(
            "A Daymark calendar event deletion is still waiting to sync. Sync Google Calendar before exporting or restoring a backup so the pending deletion is not lost.",
        ));
    }
    Ok(())
}

fn create_backup(
    connection: &Connection,
    study_data: Option<serde_json::Value>,
) -> Result<BackupEnvelope, AppError> {
    ensure_no_pending_calendar_deletions(connection)?;
    validate_study_data(study_data.as_ref())?;
    let mut data = read_backup_data(connection)?;
    data.study_data = study_data;
    Ok(BackupEnvelope {
        app: "Daymark".into(),
        version: BACKUP_VERSION,
        exported_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        data,
    })
}

fn insert_backup(
    transaction: &Transaction<'_>,
    data: &BackupData,
    reuse_google_event_ids: bool,
) -> Result<(), AppError> {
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
            "INSERT INTO todo_items (id,date,title,details,start_time,end_time,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![row.id, row.date, row.title, row.details, row.start_time, row.end_time, row.completed, row.created_at, row.updated_at],
        )?;
    }
    for row in &data.daily_captures {
        transaction.execute("INSERT INTO daily_captures (id,date,kind,content,completed,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)", params![row.id,row.date,row.kind,row.content,row.completed,row.created_at,row.updated_at])?;
    }
    let todo_ids: HashSet<&str> = data.todo_items.iter().map(|row| row.id.as_str()).collect();
    let mut linked_todo_ids = HashSet::new();
    for row in &data.calendar_events {
        if row
            .todo_id
            .as_deref()
            .is_some_and(|todo_id| !todo_ids.contains(todo_id) || !linked_todo_ids.insert(todo_id))
        {
            return Err(validation_error(
                "Backup contains an invalid or duplicate to-do calendar link.",
            ));
        }
        let id = Uuid::new_v4().simple().to_string();
        let google_event_id = if reuse_google_event_ids {
            backup_google_event_id(row)
        } else {
            None
        };
        if let Some(google_event_id) = google_event_id {
            // A stale imported copy can share the remote ID with this
            // Daymark-created event. Remove that copy inside the replacement
            // transaction before reserving the ID on the Daymark row.
            transaction.execute(
                "DELETE FROM calendar_events WHERE source='google' AND google_event_id=?1",
                [google_event_id],
            )?;
        }
        let (start_ms, end_ms) = if row.all_day {
            (
                backup_date_ms(&row.start_date)?,
                backup_date_ms(&row.end_date)?,
            )
        } else {
            let start = DateTime::parse_from_rfc3339(&row.start_at).map_err(|_| {
                validation_error("Backup contains an invalid Daymark calendar event.")
            })?;
            let end = DateTime::parse_from_rfc3339(&row.end_at).map_err(|_| {
                validation_error("Backup contains an invalid Daymark calendar event.")
            })?;
            (start.timestamp_millis(), end.timestamp_millis())
        };
        transaction.execute(
            "INSERT INTO calendar_events (id,todo_id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,'daymark',0,?14,?15,NULL)",
            params![id, row.todo_id, row.title, row.details, row.location, row.start_at, row.end_at, row.all_day, start_ms, end_ms, row.start_date, row.end_date, google_event_id, row.created_at, row.updated_at],
        )?;
    }
    for row in &data.todo_items {
        crate::commands::calendar_events::sync_todo_calendar_event(transaction, &row.id)
            .map_err(AppError::Database)?;
    }
    Ok(())
}

fn backup_date_ms(value: &str) -> Result<i64, AppError> {
    let date = NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| validation_error("Backup contains an invalid Daymark calendar event."))?;
    let midnight = date
        .and_hms_opt(0, 0, 0)
        .ok_or_else(|| validation_error("Backup contains an invalid Daymark calendar event."))?;
    Local
        .from_local_datetime(&midnight)
        .single()
        .or_else(|| Local.from_local_datetime(&midnight).earliest())
        .map(|value| value.timestamp_millis())
        .ok_or_else(|| validation_error("Could not read the local time zone for this event date."))
}

fn replace_data(connection: &mut Connection, data: &BackupData) -> Result<(), AppError> {
    validate_rows(data)?;
    ensure_no_pending_calendar_deletions(connection)?;
    let destination_fingerprint = connected_calendar_fingerprint(connection)?;
    let reuse_google_event_ids = data
        .google_calendar_fingerprint
        .as_deref()
        .zip(destination_fingerprint.as_deref())
        .is_some_and(|(backup, destination)| backup == destination);
    let transaction = connection.transaction()?;
    transaction.execute("DELETE FROM habit_entries", [])?;
    transaction.execute("DELETE FROM mood_entries", [])?;
    transaction.execute("DELETE FROM journal_entries", [])?;
    transaction.execute("DELETE FROM todo_items", [])?;
    transaction.execute("DELETE FROM daily_captures", [])?;
    transaction.execute("DELETE FROM calendar_events WHERE source='daymark'", [])?;
    transaction.execute("DELETE FROM habits", [])?;
    insert_backup(&transaction, data, reuse_google_event_ids)?;
    transaction.commit()?;
    Ok(())
}

async fn replace_backup_data(
    database: &Database,
    backup: &BackupEnvelope,
) -> Result<bool, AppError> {
    let _calendar_operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let binding_matches = calendar_binding_matches(backup, &connection)?;
    replace_data(&mut connection, &backup.data)?;
    Ok(binding_matches)
}

async fn create_backup_snapshot(
    database: &Database,
    study_data: Option<serde_json::Value>,
) -> Result<BackupEnvelope, AppError> {
    let _calendar_operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
    let mut connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let transaction = connection.transaction()?;
    let backup = create_backup(&transaction, study_data)?;
    validate_rows(&backup.data)?;
    transaction.commit()?;
    Ok(backup)
}

#[tauri::command]
pub async fn export_backup(
    destination_path: String,
    study_data: Option<serde_json::Value>,
    database: State<'_, Database>,
) -> Result<BackupSummary, AppError> {
    validate_json_path(&destination_path)?;
    validate_study_data(study_data.as_ref())?;
    let backup = create_backup_snapshot(&database, study_data).await?;
    let backup_summary = summary(&backup);
    let bytes = encode_backup(&backup, MAX_BACKUP_BYTES)?;
    write_backup_file_atomically(Path::new(&destination_path), |file| file.write_all(&bytes))?;
    Ok(backup_summary)
}

#[tauri::command]
pub async fn validate_backup(
    path: String,
    database: State<'_, Database>,
) -> Result<BackupSummary, AppError> {
    let loaded = load_backup(&path)?;
    let _calendar_operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
    let connection = database.0.lock().map_err(|_| AppError::StateUnavailable)?;
    let mut backup_summary = summary(&loaded.backup);
    backup_summary.source_sha256 = Some(loaded.source_sha256);
    backup_summary.calendar_binding_matches =
        Some(calendar_binding_matches(&loaded.backup, &connection)?);
    Ok(backup_summary)
}

#[tauri::command]
pub async fn import_backup_replace(
    path: String,
    expected_sha256: String,
    database: State<'_, Database>,
) -> Result<BackupSummary, AppError> {
    let loaded = load_backup(&path)?;
    verify_source_sha256(&loaded.source_sha256, &expected_sha256)?;
    let mut backup_summary = summary(&loaded.backup);
    backup_summary.source_sha256 = Some(loaded.source_sha256);
    backup_summary.calendar_binding_matches =
        Some(replace_backup_data(&database, &loaded.backup).await?);
    Ok(backup_summary)
}

fn verify_source_sha256(actual: &str, expected: &str) -> Result<(), AppError> {
    if actual != expected {
        return Err(validation_error(
            "The backup file changed after review. Select and validate it again before replacing data.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::BackupTodoItem;
    use chrono::{Local, LocalResult, NaiveDate, TimeZone};
    use rusqlite::{Connection, params};
    use std::{
        fs,
        future::Future,
        io::Write,
        path::PathBuf,
        sync::Mutex,
        task::{Context, Poll, Waker},
    };
    use uuid::Uuid;

    use crate::{
        commands::google_auth::{
            GOOGLE_CALENDAR_OPERATION_LOCK, GOOGLE_CALENDAR_OPERATION_TEST_LOCK,
        },
        database::{Database, migrations::apply_migrations},
    };

    use super::{
        BackupData, BackupEnvelope, create_backup, create_backup_snapshot, load_backup,
        parse_backup, parse_study_timestamp, read_backup_data, replace_backup_data, replace_data,
        shift_wall_time_by_dst_gap, summary, verify_source_sha256, write_backup_file_atomically,
    };

    const STAMP: &str = "2026-11-18T10:00:00Z";

    struct BackupTestDirectory(PathBuf);

    impl BackupTestDirectory {
        fn new() -> Self {
            let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("target")
                .join(format!("backup-atomic-test-{}", Uuid::new_v4()));
            fs::create_dir_all(&directory).unwrap();
            Self(directory)
        }
    }

    impl Drop for BackupTestDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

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
                calendar_events: vec![super::BackupCalendarEvent {
                    id: "event-source-id".into(),
                    todo_id: None,
                    google_event_id: None,
                    title: "Planning".into(),
                    details: Some("Review the week".into()),
                    location: Some("Home".into()),
                    start_at: "2026-11-18T10:00:00Z".into(),
                    end_at: "2026-11-18T11:00:00Z".into(),
                    all_day: false,
                    start_date: "2026-11-18".into(),
                    end_date: "2026-11-18".into(),
                    created_at: STAMP.into(),
                    updated_at: STAMP.into(),
                }],
                google_calendar_fingerprint: None,
                study_data: None,
            },
        }
    }

    fn valid_study_data() -> serde_json::Value {
        serde_json::json!({
            "sessions": [{
                "id": "session-1",
                "startedAt": "2026-11-18T10:00:00Z",
                "endedAt": "2026-11-18T10:25:00Z",
                "durationSeconds": 1500,
                "taskId": null,
                "taskTitle": null,
                "notes": "Reading",
                "subjectId": "subject-1",
                "subjectName": "Reading",
                "subjectColor": "#aabbcc"
            }],
            "subjects": [{"id": "subject-1", "name": "Reading", "color": "#aabbcc"}]
        })
    }

    #[test]
    fn failed_backup_write_preserves_existing_file_and_success_replaces_it() {
        let directory = BackupTestDirectory::new();
        let destination = directory.0.join("daymark-backup.json");
        fs::write(&destination, b"previous backup").unwrap();

        let error = write_backup_file_atomically(&destination, |file| {
            file.write_all(b"partial output")?;
            Err(std::io::Error::other("simulated write failure"))
        })
        .unwrap_err();
        assert!(error.to_string().contains("simulated write failure"));
        assert_eq!(fs::read(&destination).unwrap(), b"previous backup");
        assert_eq!(fs::read_dir(&directory.0).unwrap().count(), 1);

        write_backup_file_atomically(&destination, |file| file.write_all(b"complete backup"))
            .unwrap();
        assert_eq!(fs::read(&destination).unwrap(), b"complete backup");
        assert_eq!(fs::read_dir(&directory.0).unwrap().count(), 1);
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
    fn valid_export_contains_metadata_local_events_and_no_google_identity() {
        let mut connection = database();
        let seed = sample_backup();
        replace_data(&mut connection, &seed.data).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,start_time,end_time,completed,created_at,updated_at) VALUES ('scheduled-task','2026-11-18','Read chapter','09:15','10:00',0,?1,?1)",
                [STAMP],
            )
            .unwrap();
        let backup = create_backup(&connection, None).unwrap();
        let json = serde_json::to_string(&backup).unwrap();
        let parsed: BackupEnvelope = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.app, "Daymark");
        assert_eq!(parsed.version, 8);
        assert!(super::valid_timestamp(&parsed.exported_at));
        assert_eq!(parsed.data.habits.len(), 1);
        assert_eq!(parsed.data.habit_entries.len(), 1);
        assert_eq!(parsed.data.mood_entries.len(), 1);
        assert_eq!(parsed.data.journal_entries.len(), 1);
        assert_eq!(parsed.data.calendar_events.len(), 1);
        assert_eq!(parsed.data.todo_items.len(), 1);
        assert_eq!(
            parsed.data.todo_items[0].start_time.as_deref(),
            Some("09:15")
        );
        assert_eq!(parsed.data.todo_items[0].end_time.as_deref(), Some("10:00"));
        assert!(json.contains("calendarEvents"));
        assert!(!json.contains("googleEventId"));
        assert!(!json.contains("syncToken"));
        assert!(!json.contains("daymark.sqlite3"));
    }

    #[test]
    fn version_seven_backup_without_todo_schedule_restores_untimed_tasks() {
        let mut backup = sample_backup();
        backup.version = 7;
        backup.data.todo_items.push(BackupTodoItem {
            id: "legacy-task".into(),
            date: "2026-11-18".into(),
            title: "Legacy task".into(),
            details: None,
            start_time: None,
            end_time: None,
            completed: false,
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        });
        let mut json = serde_json::to_value(backup).unwrap();
        let task = json["data"]["todoItems"][0].as_object_mut().unwrap();
        task.remove("startTime");
        task.remove("endTime");

        let parsed = parse_backup(&serde_json::to_string(&json).unwrap()).unwrap();
        assert_eq!(parsed.version, 7);
        assert_eq!(parsed.data.todo_items[0].start_time, None);
        assert_eq!(parsed.data.todo_items[0].end_time, None);

        let mut connection = database();
        replace_data(&mut connection, &parsed.data).unwrap();
        let times: (Option<String>, Option<String>) = connection
            .query_row(
                "SELECT start_time,end_time FROM todo_items WHERE id='legacy-task'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(times, (None, None));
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
                todo_items_count: 0,
                daily_captures_count: 0,
                calendar_events_count: 1,
                calendar_binding_matches: None,
                source_sha256: None,
                study_data: None,
            }
        );
    }

    #[test]
    fn calendar_binding_match_requires_the_same_connected_calendar_fingerprint() {
        let mut backup = sample_backup();
        backup.data.google_calendar_fingerprint =
            Some(super::calendar_id_fingerprint("account-calendar"));
        let connection = database();
        connection
            .execute(
                "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,'account-calendar','opaque-sync-token',?1)",
                [STAMP],
            )
            .unwrap();

        assert!(super::calendar_binding_matches(&backup, &connection).unwrap());

        connection
            .execute(
                "UPDATE google_calendar_sync_state SET calendar_id='different-calendar' WHERE id=1",
                [],
            )
            .unwrap();
        assert!(!super::calendar_binding_matches(&backup, &connection).unwrap());

        backup.data.google_calendar_fingerprint = None;
        assert!(!super::calendar_binding_matches(&backup, &connection).unwrap());
    }

    #[test]
    fn backup_round_trip_preserves_optional_study_data_for_frontend_restore() {
        let connection = database();
        let study_data = valid_study_data();
        let backup = create_backup(&connection, Some(study_data.clone())).unwrap();
        let json = serde_json::to_string(&backup).unwrap();
        let parsed = parse_backup(&json).unwrap();
        assert_eq!(parsed.data.study_data, Some(study_data.clone()));
        assert_eq!(summary(&parsed).study_data, Some(study_data));
    }

    #[test]
    fn study_data_must_be_a_bounded_json_object() {
        assert!(super::validate_study_data(Some(&serde_json::json!([1, 2]))).is_err());
        let oversized = serde_json::json!({"value": "x".repeat(super::MAX_STUDY_DATA_BYTES)});
        assert!(super::validate_study_data(Some(&oversized)).is_err());
        assert!(super::validate_study_data(Some(&valid_study_data())).is_ok());
        assert!(super::validate_study_data(Some(&serde_json::json!({"sessions": []}))).is_err());
        assert!(
            super::validate_study_data(Some(&serde_json::json!({
                "subjects": [],
                "sync_token": "never export"
            })))
            .is_err()
        );
    }

    #[test]
    fn backup_record_limits_accept_the_boundary_and_reject_excess() {
        assert!(
            super::validate_record_counts(&[super::MAX_BACKUP_RECORDS_PER_COLLECTION], 0).is_ok()
        );
        assert!(
            super::validate_record_counts(
                &[
                    super::MAX_BACKUP_RECORDS_PER_COLLECTION,
                    super::MAX_BACKUP_RECORDS_PER_COLLECTION
                ],
                0
            )
            .is_ok()
        );
        assert!(
            super::validate_record_counts(&[super::MAX_BACKUP_RECORDS_PER_COLLECTION + 1], 0)
                .is_err()
        );
        assert!(
            super::validate_record_counts(
                &[
                    super::MAX_BACKUP_RECORDS_PER_COLLECTION,
                    super::MAX_BACKUP_RECORDS_PER_COLLECTION,
                    1
                ],
                0
            )
            .is_err()
        );
    }

    #[test]
    fn study_backup_limits_bound_counts_and_identifier_lengths() {
        let too_many_sessions = serde_json::json!({
            "sessions": vec![serde_json::Value::Null; super::MAX_STUDY_SESSIONS + 1],
            "subjects": []
        });
        assert!(super::validate_study_data(Some(&too_many_sessions)).is_err());

        let too_many_subjects = serde_json::json!({
            "sessions": [],
            "subjects": vec![serde_json::Value::Null; super::MAX_STUDY_SUBJECTS + 1]
        });
        assert!(super::validate_study_data(Some(&too_many_subjects)).is_err());

        let too_many_segments = serde_json::json!({
            "sessions": [{
                "endedAt": "2026-11-18T10:25:00Z",
                "durationSeconds": 0,
                "activeSegments": vec![serde_json::Value::Null; super::MAX_STUDY_SEGMENTS + 1]
            }],
            "subjects": []
        });
        assert!(super::validate_study_data(Some(&too_many_segments)).is_err());

        let mut boundary = valid_study_data();
        boundary["sessions"][0]["id"] = serde_json::json!("s".repeat(super::MAX_STUDY_ID_LENGTH));
        boundary["subjects"][0]["id"] = serde_json::json!("i".repeat(super::MAX_STUDY_ID_LENGTH));
        assert!(super::validate_study_data(Some(&boundary)).is_ok());

        boundary["sessions"][0]["id"] =
            serde_json::json!("s".repeat(super::MAX_STUDY_ID_LENGTH + 1));
        assert!(super::validate_study_data(Some(&boundary)).is_err());

        let mut boundary = valid_study_data();
        boundary["subjects"][0]["id"] =
            serde_json::json!("i".repeat(super::MAX_STUDY_ID_LENGTH + 1));
        assert!(super::validate_study_data(Some(&boundary)).is_err());

        let mut duplicate_boundary = valid_study_data();
        duplicate_boundary["sessions"][0]["id"] =
            serde_json::json!("s".repeat(super::MAX_STUDY_ID_LENGTH));
        let duplicate_session = duplicate_boundary["sessions"][0].clone();
        duplicate_boundary["sessions"]
            .as_array_mut()
            .unwrap()
            .push(duplicate_session);
        assert!(super::validate_study_data(Some(&duplicate_boundary)).is_err());
    }

    #[test]
    fn timezone_less_study_timestamps_follow_local_time_and_compatible_gap_rules() {
        let local = NaiveDate::from_ymd_opt(2026, 1, 15)
            .unwrap()
            .and_hms_opt(12, 34, 56)
            .unwrap();
        let expected = Local
            .from_local_datetime(&local)
            .earliest()
            .unwrap()
            .timestamp_millis();
        assert_eq!(parse_study_timestamp("2026-01-15T12:34:56"), Some(expected));

        let missing_wall_time = NaiveDate::from_ymd_opt(2026, 3, 29)
            .unwrap()
            .and_hms_opt(1, 30, 0)
            .unwrap();
        assert_eq!(
            shift_wall_time_by_dst_gap(missing_wall_time, 0, 3_600),
            NaiveDate::from_ymd_opt(2026, 3, 29)
                .unwrap()
                .and_hms_opt(2, 30, 0)
        );
        assert_eq!(
            shift_wall_time_by_dst_gap(missing_wall_time, 3_600, 0),
            None,
            "a backward offset change is an overlap, not a gap to shift"
        );

        if Local
            .from_local_datetime(&missing_wall_time)
            .earliest()
            .is_none()
        {
            let before = super::nearest_valid_local_datetime(missing_wall_time, -1).unwrap();
            let after = super::nearest_valid_local_datetime(missing_wall_time, 1).unwrap();
            let shifted = shift_wall_time_by_dst_gap(
                missing_wall_time,
                before.offset().local_minus_utc(),
                after.offset().local_minus_utc(),
            )
            .unwrap();
            let expected = Local
                .from_local_datetime(&shifted)
                .earliest()
                .unwrap()
                .timestamp_millis();
            assert_eq!(parse_study_timestamp("2026-03-29T01:30:00"), Some(expected));
        }

        let repeated_wall_time = NaiveDate::from_ymd_opt(2026, 10, 25)
            .unwrap()
            .and_hms_opt(1, 30, 0)
            .unwrap();
        if let LocalResult::Ambiguous(first, second) =
            Local.from_local_datetime(&repeated_wall_time)
        {
            assert_eq!(
                parse_study_timestamp("2026-10-25T01:30:00"),
                Some(first.timestamp_millis().min(second.timestamp_millis()))
            );
        }
    }

    #[test]
    fn study_data_rejects_credential_shaped_keys_recursively() {
        let credential_fields = [
            serde_json::json!({"token": "private"}),
            serde_json::json!({"TOKEN": "private"}),
            serde_json::json!({"metadata": {"apiKey": "private"}}),
            serde_json::json!({"metadata": [{"API_KEY": "private"}]}),
            serde_json::json!({"account": {"passwordHash": "private"}}),
            serde_json::json!({"account": [{"PASSWORD": "private"}]}),
            serde_json::json!({"account": {"passphrase": "private"}}),
        ];

        for value in credential_fields {
            assert!(
                super::validate_study_data(Some(&value)).is_err(),
                "accepted credential-shaped data: {value}"
            );
        }

        assert!(super::validate_study_data(Some(&valid_study_data())).is_ok());
    }

    #[test]
    fn overlong_study_backup_text_is_rejected_before_import() {
        let mut study_data = valid_study_data();
        study_data["sessions"][0]["notes"] = serde_json::json!("n".repeat(1_001));
        assert!(super::validate_study_data(Some(&study_data)).is_err());

        let mut study_data = valid_study_data();
        study_data["sessions"][0]["taskTitle"] = serde_json::json!("t".repeat(161));
        assert!(super::validate_study_data(Some(&study_data)).is_err());

        let mut study_data = valid_study_data();
        study_data["subjects"][0]["name"] = serde_json::json!("s".repeat(37));
        assert!(super::validate_study_data(Some(&study_data)).is_err());
    }

    #[test]
    fn study_backup_allows_recoverable_missing_ids_but_rejects_ambiguous_subject_ids() {
        let mut recoverable = valid_study_data();
        recoverable["sessions"][0]
            .as_object_mut()
            .unwrap()
            .remove("id");
        recoverable["subjects"][0]
            .as_object_mut()
            .unwrap()
            .remove("id");
        assert!(super::validate_study_data(Some(&recoverable)).is_ok());

        let mut ambiguous = valid_study_data();
        let duplicate_subject = ambiguous["subjects"][0].clone();
        ambiguous["subjects"]
            .as_array_mut()
            .unwrap()
            .push(duplicate_subject);
        assert!(super::validate_study_data(Some(&ambiguous)).is_err());
    }

    #[test]
    fn unknown_study_backup_fields_are_rejected_instead_of_being_dropped() {
        let mut study_data = valid_study_data();
        study_data["futureMetadata"] = serde_json::json!("must not disappear");
        assert!(super::validate_study_data(Some(&study_data)).is_err());

        let mut study_data = valid_study_data();
        study_data["sessions"][0]["futureMetadata"] = serde_json::json!("must not disappear");
        assert!(super::validate_study_data(Some(&study_data)).is_err());

        let mut study_data = valid_study_data();
        study_data["subjects"][0]["futureMetadata"] = serde_json::json!("must not disappear");
        assert!(super::validate_study_data(Some(&study_data)).is_err());

        let mut study_data = valid_study_data();
        study_data["sessions"][0]["activeSegments"] = serde_json::json!([
            {
                "startedAt": "2026-11-18T10:00:00Z",
                "endedAt": "2026-11-18T10:25:00Z",
                "futureMetadata": "must not disappear"
            }
        ]);
        assert!(super::validate_study_data(Some(&study_data)).is_err());
    }

    #[test]
    fn replacement_rejects_invalid_study_data_before_deleting_existing_records() {
        let mut connection = database();
        insert_current_records(&connection);
        let mut backup = sample_backup();
        backup.data.study_data = Some(serde_json::json!({
            "sessions": [{"endedAt": "invalid"}],
            "subjects": []
        }));

        assert!(replace_data(&mut connection, &backup.data).is_err());
        assert_eq!(count(&connection, "habits"), 1);
        assert_eq!(
            connection
                .query_row("SELECT id FROM habits", [], |row| row.get::<_, String>(0))
                .unwrap(),
            "old-habit"
        );
    }

    #[test]
    fn backup_import_requires_the_exact_content_that_was_reviewed() {
        let directory = BackupTestDirectory::new();
        let path = directory.0.join("daymark-backup.json");
        fs::write(&path, sample_json()).unwrap();
        let reviewed = load_backup(path.to_str().unwrap()).unwrap();
        assert_eq!(reviewed.source_sha256.len(), 64);
        assert!(verify_source_sha256(&reviewed.source_sha256, &reviewed.source_sha256).is_ok());

        let mut changed_backup = sample_backup();
        changed_backup.data.journal_entries[0].content = "Changed after preview".into();
        fs::write(&path, serde_json::to_string(&changed_backup).unwrap()).unwrap();
        let changed = load_backup(path.to_str().unwrap()).unwrap();
        let error = verify_source_sha256(&changed.source_sha256, &reviewed.source_sha256)
            .unwrap_err()
            .to_string();
        assert!(error.contains("changed after review"));
    }

    #[test]
    fn older_backups_without_calendar_events_remain_importable() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        value["version"] = serde_json::json!(5);
        value["data"]
            .as_object_mut()
            .unwrap()
            .remove("calendarEvents");
        let parsed = parse_backup(&value.to_string()).unwrap();
        assert!(parsed.data.calendar_events.is_empty());
        assert_eq!(summary(&parsed).calendar_events_count, 0);
    }

    #[test]
    fn versions_one_through_six_import_without_the_optional_google_event_id() {
        let mut value: serde_json::Value = serde_json::from_str(&sample_json()).unwrap();
        let event = value["data"]["calendarEvents"][0].as_object_mut().unwrap();
        event.insert(
            "id".into(),
            serde_json::json!("0123456789abcdef0123456789abcdef"),
        );
        event.remove("googleEventId");

        for version in 1..=6 {
            value["version"] = serde_json::json!(version);
            let parsed = parse_backup(&value.to_string()).unwrap();
            let event = &parsed.data.calendar_events[0];
            assert_eq!(event.google_event_id, None);
            assert_eq!(parsed.data.google_calendar_fingerprint, None);
        }
    }

    #[test]
    fn backup_reader_rejects_oversized_input_without_reading_it_all() {
        let error = super::read_backup_text(std::io::Cursor::new(vec![b'x'; 8]), 4)
            .unwrap_err()
            .to_string();
        assert!(error.contains("or smaller"));
        assert_eq!(
            super::read_backup_text(std::io::Cursor::new(b"{}".to_vec()), 2).unwrap(),
            "{}"
        );
    }

    #[test]
    fn backup_export_rejects_serialized_output_that_import_would_reject() {
        let backup = sample_backup();
        let expected = serde_json::to_vec_pretty(&backup).unwrap();
        assert_eq!(
            super::encode_backup(&backup, expected.len() as u64).unwrap(),
            expected
        );
        let error = super::encode_backup(&backup, (expected.len() - 1) as u64)
            .unwrap_err()
            .to_string();
        assert!(error.contains("64 MB or smaller"));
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
        assert_eq!(restored.calendar_events.len(), 1);
        assert_ne!(restored.calendar_events[0].id, "event-source-id");
        assert_eq!(count(&connection, "habits"), 1);
    }

    #[test]
    fn version_eight_backup_round_trips_linked_scheduled_todo_events() {
        let mut backup = sample_backup();
        backup.data.todo_items.push(BackupTodoItem {
            id: "task-1".into(),
            date: "2026-11-18".into(),
            title: "Planning".into(),
            details: Some("Review the week".into()),
            start_time: Some("10:00".into()),
            end_time: Some("11:00".into()),
            completed: false,
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        });
        backup.data.calendar_events[0].todo_id = Some("task-1".into());
        super::validate_rows(&backup.data).unwrap();

        let mut inconsistent = backup.clone();
        inconsistent.data.calendar_events[0].title = "Unmatched title".into();
        assert!(super::validate_rows(&inconsistent.data).is_err());

        let mut connection = database();
        replace_data(&mut connection, &backup.data).unwrap();
        let restored = read_backup_data(&connection).unwrap();
        assert_eq!(
            restored.calendar_events[0].todo_id.as_deref(),
            Some("task-1")
        );
        assert_eq!(restored.todo_items[0].start_time.as_deref(), Some("10:00"));
        assert_eq!(restored.todo_items[0].end_time.as_deref(), Some("11:00"));
    }

    #[test]
    fn replacement_import_waits_for_active_calendar_sync() {
        let _test_guard = GOOGLE_CALENDAR_OPERATION_TEST_LOCK.lock().unwrap();
        let database = Database(Mutex::new(database()));
        let backup = parse_backup(&sample_json()).unwrap();

        tauri::async_runtime::block_on(async {
            let sync_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
            let mut replacement = Box::pin(replace_backup_data(&database, &backup));
            let mut context = Context::from_waker(Waker::noop());
            assert!(matches!(
                replacement.as_mut().poll(&mut context),
                Poll::Pending
            ));

            let before_import: i64 = database
                .0
                .lock()
                .unwrap()
                .query_row("SELECT COUNT(*) FROM habits", [], |row| row.get(0))
                .unwrap();
            assert_eq!(before_import, 0);

            drop(sync_guard);
            replacement.await.unwrap();

            let after_import: i64 = database
                .0
                .lock()
                .unwrap()
                .query_row("SELECT COUNT(*) FROM habits", [], |row| row.get(0))
                .unwrap();
            assert_eq!(after_import, 1);
        });
    }

    #[test]
    fn backup_export_waits_for_active_calendar_sync() {
        let _test_guard = GOOGLE_CALENDAR_OPERATION_TEST_LOCK.lock().unwrap();
        let database = Database(Mutex::new(database()));

        tauri::async_runtime::block_on(async {
            let sync_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
            let mut snapshot = Box::pin(create_backup_snapshot(&database, None));
            let mut context = Context::from_waker(Waker::noop());
            assert!(matches!(
                snapshot.as_mut().poll(&mut context),
                Poll::Pending
            ));

            let before_export: i64 = database
                .0
                .lock()
                .unwrap()
                .query_row("SELECT COUNT(*) FROM habits", [], |row| row.get(0))
                .unwrap();
            assert_eq!(before_export, 0);

            drop(sync_guard);
            let exported = snapshot.await.unwrap();
            assert_eq!(exported.data.habits.len(), 0);
        });
    }

    #[test]
    fn restore_recreates_local_events_without_reusing_google_identity_or_sync_state() {
        let mut connection = database();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('google-local-id','Imported','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','remote-event-1','google',0,?1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,'account-calendar','opaque-sync-token',?1)",
            [STAMP],
        ).unwrap();

        let backup = parse_backup(&sample_json()).unwrap();
        replace_data(&mut connection, &backup.data).unwrap();

        let local_event: (String, Option<String>, String, Option<String>, i64) = connection
            .query_row(
                "SELECT id,google_event_id,source,last_synced_at,is_deleted FROM calendar_events WHERE title='Planning'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_ne!(local_event.0, "event-source-id");
        assert_eq!(local_event.1, None);
        assert_eq!(local_event.2, "daymark");
        assert_eq!(local_event.3, None);
        assert_eq!(local_event.4, 0);

        let imported: (String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT source,google_event_id,last_synced_at FROM calendar_events WHERE id='google-local-id'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(imported.0, "google");
        assert_eq!(imported.1.as_deref(), Some("remote-event-1"));
        assert_eq!(imported.2.as_deref(), Some(STAMP));

        let sync_state: (String, Option<String>) = connection
            .query_row(
                "SELECT calendar_id,sync_token FROM google_calendar_sync_state WHERE id=1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(sync_state.0, "account-calendar");
        assert_eq!(sync_state.1.as_deref(), Some("opaque-sync-token"));
    }

    #[test]
    fn restore_reuses_opaque_remote_event_id_and_removes_conflicting_imported_copy() {
        let mut connection = database();
        let local_id = "0123456789abcdef0123456789abcdef";
        let remote_id = "fedcba9876543210fedcba9876543210";
        let calendar_id = "daymark-calendar";
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,?1,NULL,?2)",
            params![calendar_id, STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('stale-import','Planning','2026-11-18T10:00:00Z','2026-11-18T11:00:00Z',0,1794996000000,1794999600000,'2026-11-18','2026-11-18',?1,'google',0,?2,?2,?2)",
            params![remote_id, STAMP],
        ).unwrap();
        let mut backup = sample_backup();
        backup.data.google_calendar_fingerprint = Some(super::calendar_id_fingerprint(calendar_id));
        backup.data.calendar_events[0].id = local_id.into();
        backup.data.calendar_events[0].google_event_id = Some(remote_id.into());

        replace_data(&mut connection, &backup.data).unwrap();

        let restored: (String, Option<String>, String, Option<String>, i64) = connection
            .query_row(
                "SELECT id,google_event_id,source,last_synced_at,is_deleted FROM calendar_events WHERE title='Planning'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_ne!(restored.0, local_id);
        assert_eq!(restored.1.as_deref(), Some(remote_id));
        assert_eq!(restored.2, "daymark");
        assert_eq!(restored.3, None);
        assert_eq!(restored.4, 0);

        let duplicate_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE google_event_id=?1",
                [remote_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(duplicate_count, 1);
        let imported_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='google' AND google_event_id=?1",
                [remote_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(imported_count, 0);
    }

    #[test]
    fn restore_with_matching_fingerprint_uses_local_id_when_remote_id_is_implicit() {
        let mut connection = database();
        let stable_id = "0123456789abcdef0123456789abcdef";
        let calendar_id = "daymark-calendar";
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,?1,NULL,?2)",
            params![calendar_id, STAMP],
        ).unwrap();
        let mut backup = sample_backup();
        backup.data.google_calendar_fingerprint = Some(super::calendar_id_fingerprint(calendar_id));
        backup.data.calendar_events[0].id = stable_id.into();

        replace_data(&mut connection, &backup.data).unwrap();

        let restored_remote_id: Option<String> = connection
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE title='Planning'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(restored_remote_id.as_deref(), Some(stable_id));
    }

    #[test]
    fn restore_without_fingerprint_does_not_rebind_or_remove_imported_events() {
        let mut connection = database();
        let stable_id = "0123456789abcdef0123456789abcdef";
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,'same-calendar',NULL,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('stale-import','Imported','2026-11-18T10:00:00Z','2026-11-18T11:00:00Z',0,1794996000000,1794999600000,'2026-11-18','2026-11-18',?1,'google',0,?2,?2,?2)",
            params![stable_id, STAMP],
        ).unwrap();
        let mut backup = sample_backup();
        backup.data.calendar_events[0].id = stable_id.into();

        replace_data(&mut connection, &backup.data).unwrap();

        let restored: (String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT id,google_event_id,last_synced_at FROM calendar_events WHERE title='Planning'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_ne!(restored.0, stable_id);
        assert_eq!(restored.1, None);
        assert_eq!(restored.2, None);
        let imported_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='google' AND google_event_id=?1",
                [stable_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(imported_count, 1);
    }

    #[test]
    fn restore_with_mismatched_fingerprint_preserves_imported_id_collision() {
        let mut connection = database();
        let remote_id = "fedcba9876543210fedcba9876543210";
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,'destination-calendar',NULL,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('stale-import','Imported','2026-11-18T10:00:00Z','2026-11-18T11:00:00Z',0,1794996000000,1794999600000,'2026-11-18','2026-11-18',?1,'google',0,?2,?2,?2)",
            params![remote_id, STAMP],
        ).unwrap();
        let mut backup = sample_backup();
        backup.data.google_calendar_fingerprint =
            Some(super::calendar_id_fingerprint("source-calendar"));
        backup.data.calendar_events[0].google_event_id = Some(remote_id.into());

        replace_data(&mut connection, &backup.data).unwrap();

        let restored_remote_id: Option<String> = connection
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE title='Planning'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(restored_remote_id, None);
        let imported_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='google' AND google_event_id=?1",
                [remote_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(imported_count, 1);
    }

    #[test]
    fn restore_while_disconnected_does_not_reuse_or_remove_remote_event_ids() {
        let mut connection = database();
        let remote_id = "fedcba9876543210fedcba9876543210";
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('stale-import','Imported','2026-11-18T10:00:00Z','2026-11-18T11:00:00Z',0,1794996000000,1794999600000,'2026-11-18','2026-11-18',?1,'google',0,?2,?2,?2)",
            params![remote_id, STAMP],
        ).unwrap();
        let mut backup = sample_backup();
        backup.data.google_calendar_fingerprint =
            Some(super::calendar_id_fingerprint("source-calendar"));
        backup.data.calendar_events[0].google_event_id = Some(remote_id.into());

        replace_data(&mut connection, &backup.data).unwrap();

        let restored_remote_id: Option<String> = connection
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE title='Planning'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(restored_remote_id, None);
        let imported_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='google' AND google_event_id=?1",
                [remote_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(imported_count, 1);
    }

    #[test]
    fn export_includes_only_active_daymark_events() {
        let connection = database();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at) VALUES ('imported','Google','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','remote-1','google',0,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at) VALUES ('deleted','Deleted','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at) VALUES ('local','Local','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',0,?1,?1)",
            [STAMP],
        ).unwrap();

        let exported = read_backup_data(&connection).unwrap();
        assert_eq!(exported.calendar_events.len(), 1);
        assert_eq!(exported.calendar_events[0].id, "local");
    }

    #[test]
    fn export_keeps_an_opaque_remote_event_id_only_when_it_differs_from_local_id() {
        let connection = database();
        let stable_id = "0123456789abcdef0123456789abcdef";
        let different_remote_id = "fedcba9876543210fedcba9876543210";
        let calendar_id = "backup-test-calendar";
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,?1,NULL,?2)",
            params![calendar_id, STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Stable','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19',?1,'daymark',0,?2,?2,?2)",
            params![stable_id, STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('abcdef0123456789abcdef0123456789','Recreated','2026-11-20T10:00:00Z','2026-11-20T11:00:00Z',0,1795168800000,1795172400000,'2026-11-20','2026-11-20',?1,'daymark',0,?2,?2,?2)",
            params![different_remote_id, STAMP],
        ).unwrap();

        let backup = create_backup(&connection, None).unwrap();
        let stable = backup
            .data
            .calendar_events
            .iter()
            .find(|event| event.title == "Stable")
            .unwrap();
        let recreated = backup
            .data
            .calendar_events
            .iter()
            .find(|event| event.title == "Recreated")
            .unwrap();
        assert_eq!(stable.google_event_id, None);
        assert_eq!(
            recreated.google_event_id.as_deref(),
            Some(different_remote_id)
        );
        let expected_fingerprint = super::calendar_id_fingerprint(calendar_id);
        assert_eq!(
            backup.data.google_calendar_fingerprint.as_deref(),
            Some(expected_fingerprint.as_str())
        );

        let json = serde_json::to_string(&backup).unwrap();
        assert!(json.contains(&format!("\"googleEventId\":\"{different_remote_id}\"")));
        assert!(json.contains("googleCalendarFingerprint"));
        assert!(!json.contains(calendar_id));
        assert!(!json.contains("calendarId"));
        assert!(!json.contains("syncToken"));
        assert!(!json.contains("accessToken"));
        assert!(!json.contains("refreshToken"));
    }

    #[test]
    fn backup_export_blocks_only_unresolved_daymark_deletion_tombstones() {
        let connection = database();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at) VALUES ('pending-delete','Pending delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('synced-delete','Synced delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',1,?1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at) VALUES ('imported-delete','Imported delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','remote-delete','google',1,?1,?1)",
            [STAMP],
        ).unwrap();

        let error = create_backup(&connection, None).unwrap_err();
        assert!(
            error
                .to_string()
                .contains("deletion is still waiting to sync")
        );

        connection
            .execute(
                "UPDATE calendar_events SET last_synced_at=updated_at WHERE id='pending-delete'",
                [],
            )
            .unwrap();
        let backup = create_backup(&connection, None).unwrap();
        assert!(backup.data.calendar_events.is_empty());
    }

    #[test]
    fn replace_restore_preserves_current_data_when_pending_daymark_delete_exists() {
        let mut connection = database();
        insert_current_records(&connection);
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at) VALUES ('pending-delete','Pending delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('synced-delete','Synced delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','daymark',1,?1,?1,?1)",
            [STAMP],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at) VALUES ('imported-delete','Imported delete','2026-11-19T10:00:00Z','2026-11-19T11:00:00Z',0,1795082400000,1795086000000,'2026-11-19','2026-11-19','remote-delete','google',1,?1,?1)",
            [STAMP],
        ).unwrap();

        let backup = parse_backup(&sample_json()).unwrap();
        let error = replace_data(&mut connection, &backup.data).unwrap_err();
        assert!(
            error
                .to_string()
                .contains("deletion is still waiting to sync")
        );
        assert_eq!(count(&connection, "habits"), 1);
        assert_eq!(count(&connection, "calendar_events"), 3);

        connection
            .execute(
                "UPDATE calendar_events SET last_synced_at=updated_at WHERE id='pending-delete'",
                [],
            )
            .unwrap();
        replace_data(&mut connection, &backup.data).unwrap();
        assert_eq!(count(&connection, "habits"), 1);
        assert_eq!(count(&connection, "calendar_events"), 2);
        assert_eq!(
            count(&connection, "calendar_events WHERE source='google'"),
            1
        );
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
    fn primary_record_ids_accept_160_utf16_units_and_reject_longer_ids() {
        let id_at_limit = "i".repeat(super::MAX_BACKUP_ID_LENGTH);
        assert!(super::check_ids(std::iter::once(id_at_limit.as_str()), "test").is_ok());

        let id_over_limit = "i".repeat(super::MAX_BACKUP_ID_LENGTH + 1);
        assert!(super::check_ids(std::iter::once(id_over_limit.as_str()), "test").is_err());
    }

    #[test]
    fn backup_file_paths_must_end_in_json() {
        assert!(super::validate_json_path("daymark-test-backup.txt").is_err());
        assert!(super::validate_json_path("daymark-test-backup.JSON").is_ok());
    }
}
