use chrono::{DateTime, Local, NaiveDate, NaiveTime, TimeZone, Timelike, Utc};
use rusqlite::{Connection, OptionalExtension, params, params_from_iter};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use uuid::Uuid;

use crate::{
    commands::google_auth::{
        GOOGLE_CALENDAR_OPERATION_LOCK, calendar_event_read_scope_granted, google_access_token,
        google_calendar_has_saved_tokens,
    },
    database::Database,
};

const GOOGLE_API: &str = "https://www.googleapis.com/calendar/v3";
const DAYMARK_CALENDAR_DESCRIPTION: &str =
    "Created by the Daymark desktop app (daymark-calendar-v1)";

type TodoScheduleSnapshot = (
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
);
type DaymarkTodoEventSnapshot = (
    String,
    String,
    Option<String>,
    Option<String>,
    String,
    String,
    bool,
    i64,
    i64,
    String,
    String,
    bool,
);

fn transport_error(context: &str, error: reqwest::Error) -> String {
    format!("{context}: {}", error.without_url())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub details: Option<String>,
    pub location: Option<String>,
    pub start_at: String,
    pub end_at: String,
    pub all_day: bool,
    pub start_date: String,
    pub end_date: String,
    pub google_event_id: Option<String>,
    pub todo_id: Option<String>,
    pub source: String,
    pub synced: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCalendarEventInput {
    pub title: String,
    pub details: Option<String>,
    pub location: Option<String>,
    pub start_at: String,
    pub end_at: String,
    #[serde(default)]
    pub todo_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCalendarEventResult {
    pub event: CalendarEvent,
    pub synced: bool,
    pub sync_error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteCalendarEventResult {
    pub deleted: bool,
    pub remote_event: bool,
    pub synced: bool,
    pub sync_error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarSyncResult {
    pub imported: usize,
    pub sent: usize,
    pub removed: usize,
    pub calendar_name: String,
    pub synced_at: String,
}

fn clean_optional(
    value: Option<String>,
    limit: usize,
    field: &str,
) -> Result<Option<String>, String> {
    let value = value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    if value
        .as_ref()
        .is_some_and(|value| value.chars().count() > limit)
    {
        return Err(format!("{field} must be {limit} characters or fewer."));
    }
    Ok(value)
}

fn truncate_optional(value: Option<String>, limit: usize) -> Option<String> {
    value
        .map(|value| value.trim().chars().take(limit).collect::<String>())
        .filter(|value| !value.is_empty())
}

fn parse_datetime(value: &str) -> Result<DateTime<Local>, String> {
    DateTime::parse_from_rfc3339(value)
        .map(|value| value.with_timezone(&Local))
        .map_err(|_| "Event times must be valid date and time values.".to_owned())
}

fn date_midnight_ms(value: &str) -> Result<i64, String> {
    let date = NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| "Event dates must use YYYY-MM-DD format.".to_owned())?;
    let midnight = date.and_hms_opt(0, 0, 0).ok_or("Invalid event date.")?;
    Local
        .from_local_datetime(&midnight)
        .single()
        .or_else(|| Local.from_local_datetime(&midnight).earliest())
        .map(|value| value.timestamp_millis())
        .ok_or_else(|| "Could not read the local time zone for this event date.".to_owned())
}

fn validate_span(start_ms: i64, end_ms: i64) -> Result<(), String> {
    if end_ms <= start_ms {
        return Err("The event end time must be after its start time.".into());
    }
    if end_ms - start_ms > 31 * 24 * 60 * 60 * 1000 {
        return Err("Events can be at most 31 days long.".into());
    }
    Ok(())
}

fn create_sync_error(event_synced: bool, sent: usize) -> Option<String> {
    if event_synced {
        None
    } else if sent == 0 {
        Some("The event was saved, but Google has not confirmed it yet.".to_owned())
    } else {
        Some("The event was saved, but its Google sync is still pending.".to_owned())
    }
}

fn row_to_event(row: &rusqlite::Row<'_>) -> rusqlite::Result<CalendarEvent> {
    Ok(CalendarEvent {
        id: row.get(0)?,
        title: row.get(1)?,
        details: row.get(2)?,
        location: row.get(3)?,
        start_at: row.get(4)?,
        end_at: row.get(5)?,
        all_day: row.get::<_, i64>(6)? != 0,
        start_date: row.get(7)?,
        end_date: row.get(8)?,
        google_event_id: row.get(9)?,
        source: row.get(10)?,
        synced: row.get::<_, i64>(11)? != 0,
        todo_id: row.get(12)?,
    })
}

const EVENT_COLUMNS: &str = "id,title,details,location,start_at,end_at,all_day,start_date,end_date,google_event_id,source,(google_event_id IS NOT NULL AND last_synced_at IS NOT NULL AND julianday(last_synced_at) >= julianday(updated_at)),todo_id";

#[tauri::command]
pub fn calendar_events_list(
    start_date: String,
    end_date: String,
    database: State<'_, Database>,
) -> Result<Vec<CalendarEvent>, String> {
    let start_ms = date_midnight_ms(&start_date)?;
    let end_ms = date_midnight_ms(&end_date)?;
    if end_ms <= start_ms {
        return Err("Calendar range is invalid.".into());
    }
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let sql = format!(
        "SELECT {EVENT_COLUMNS} FROM calendar_events WHERE is_deleted=0 AND ((all_day=1 AND start_date < ?2 AND end_date > ?1) OR (all_day=0 AND start_ms < ?4 AND end_ms > ?3)) ORDER BY start_ms,title"
    );
    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    statement
        .query_map(
            params![start_date, end_date, start_ms, end_ms],
            row_to_event,
        )
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn calendar_events_for_linked_tasks(
    task_ids: Vec<String>,
    database: State<'_, Database>,
) -> Result<Vec<CalendarEvent>, String> {
    if task_ids.len() > 500 {
        return Err("Too many linked tasks were requested at once.".into());
    }
    if task_ids
        .iter()
        .any(|id| id.len() > 512 || !id.starts_with("google:") || id.chars().any(char::is_control))
    {
        return Err("A linked Google task identifier is invalid.".into());
    }
    if task_ids.is_empty() {
        return Ok(Vec::new());
    }
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let sql = format!(
        "SELECT {EVENT_COLUMNS} FROM calendar_events WHERE source='daymark' AND is_deleted=0 AND todo_id IN ({}) ORDER BY start_ms,title",
        std::iter::repeat("?")
            .take(task_ids.len())
            .collect::<Vec<_>>()
            .join(",")
    );
    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    statement
        .query_map(params_from_iter(task_ids.iter()), row_to_event)
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

/// Reads the signed-in user's primary calendar for the visible Planner range.
/// Imported Google events are read-only in Daymark; app-created events remain
/// on the dedicated Daymark calendar.
#[tauri::command]
pub async fn google_calendar_primary_events_list(
    start_date: String,
    end_date: String,
) -> Result<Vec<CalendarEvent>, String> {
    let start_ms = date_midnight_ms(&start_date)?;
    let end_ms = date_midnight_ms(&end_date)?;
    if end_ms <= start_ms {
        return Err("Calendar range is invalid.".into());
    }
    let _operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().map_err(|_| {
        "Google Calendar is busy with another operation. Try again shortly.".to_owned()
    })?;
    if calendar_event_read_scope_granted()? == Some(false) {
        return Err(
            "Your saved Google connection is missing permission to read calendar events. In Daymark Settings, refresh permissions and reconnect Google Calendar.".into(),
        );
    }
    let api = CalendarApi::new(google_access_token().await?)?;
    list_primary_events(&api, start_ms, end_ms).await
}

#[tauri::command]
pub async fn calendar_event_create(
    input: CreateCalendarEventInput,
    database: State<'_, Database>,
) -> Result<CreateCalendarEventResult, String> {
    let id = create_local_event(&database, input)?;
    let sync_result = if google_calendar_has_saved_tokens()? {
        Some(sync_events(&database).await)
    } else {
        None
    };
    let event = get_event(&database, &id)?;
    match sync_result {
        Some(Ok(result)) => Ok(CreateCalendarEventResult {
            synced: event.synced,
            sync_error: create_sync_error(event.synced, result.sent),
            event,
        }),
        Some(Err(error)) => Ok(CreateCalendarEventResult {
            event,
            synced: false,
            sync_error: Some(format!("Saved in Daymark; Google sync is pending. {error}")),
        }),
        None => Ok(CreateCalendarEventResult {
            event,
            synced: false,
            sync_error: None,
        }),
    }
}

#[tauri::command]
pub async fn calendar_event_update(
    id: String,
    input: CreateCalendarEventInput,
    database: State<'_, Database>,
) -> Result<CreateCalendarEventResult, String> {
    let requested = prepare_event_fields(input)?;
    update_local_event_fields(&database, &id, &requested)?;
    let sync_result = if google_calendar_has_saved_tokens()? {
        Some(sync_events(&database).await)
    } else {
        None
    };
    let event = get_event(&database, &id)?;
    match sync_result {
        Some(Ok(_)) => Ok(CreateCalendarEventResult {
            synced: event.synced,
            sync_error: if !event_matches_fields(&event, &requested) {
                Some(
                    "A newer Google Calendar change was kept. Review the event before editing again."
                        .to_owned(),
                )
            } else if event.synced {
                None
            } else {
                Some("The event was updated in Daymark, but Google has not confirmed the change yet.".to_owned())
            },
            event,
        }),
        Some(Err(error)) => Ok(CreateCalendarEventResult {
            event,
            synced: false,
            sync_error: Some(format!(
                "Updated in Daymark; Google sync is pending. {error}"
            )),
        }),
        None => Ok(CreateCalendarEventResult {
            event,
            synced: false,
            sync_error: None,
        }),
    }
}

#[tauri::command]
pub async fn calendar_event_delete(
    id: String,
    database: State<'_, Database>,
) -> Result<DeleteCalendarEventResult, String> {
    let needs_remote_delete = delete_local_event(&database, &id)?;
    if !needs_remote_delete {
        return Ok(DeleteCalendarEventResult {
            deleted: true,
            remote_event: false,
            synced: true,
            sync_error: None,
        });
    }
    if !google_calendar_has_saved_tokens()? {
        return Ok(delete_result_from_state(local_event_delete_state(
            &database, &id,
        )?));
    }
    match sync_events(&database).await {
        Ok(_) => Ok(delete_result_from_state(local_event_delete_state(
            &database, &id,
        )?)),
        Err(error) => Ok(DeleteCalendarEventResult {
            deleted: true,
            remote_event: true,
            synced: false,
            sync_error: Some(format!(
                "Deleted in Daymark; Google removal is pending. {error}"
            )),
        }),
    }
}

fn delete_result_from_state(state: Option<(bool, bool)>) -> DeleteCalendarEventResult {
    let Some((still_deleted, synced)) = state else {
        return DeleteCalendarEventResult {
            deleted: true,
            remote_event: true,
            synced: true,
            sync_error: None,
        };
    };
    if !still_deleted && synced {
        return DeleteCalendarEventResult {
            deleted: false,
            remote_event: true,
            synced: true,
            sync_error: Some(
                "A newer Google Calendar change kept this event in Planner. Review it before trying again."
                    .to_owned(),
            ),
        };
    }
    DeleteCalendarEventResult {
        deleted: true,
        remote_event: true,
        synced,
        sync_error: (!synced).then(|| {
            "The event was deleted in Daymark, but Google has not confirmed the removal yet."
                .to_owned()
        }),
    }
}

fn prepare_event_fields(input: CreateCalendarEventInput) -> Result<EventFields, String> {
    let title = input.title.trim();
    if title.is_empty() || title.chars().count() > 160 {
        return Err("Event title must be between 1 and 160 characters.".into());
    }
    let start = parse_datetime(&input.start_at)?;
    let end = parse_datetime(&input.end_at)?;
    validate_span(start.timestamp_millis(), end.timestamp_millis())?;
    Ok(EventFields {
        title: title.to_owned(),
        details: clean_optional(input.details, 2000, "Event details")?,
        location: clean_optional(input.location, 300, "Event location")?,
        start_at: start.to_rfc3339(),
        end_at: end.to_rfc3339(),
        all_day: false,
        start_ms: start.timestamp_millis(),
        end_ms: end.timestamp_millis(),
        start_date: start.format("%Y-%m-%d").to_string(),
        end_date: end.format("%Y-%m-%d").to_string(),
    })
}

fn create_local_event(
    database: &Database,
    input: CreateCalendarEventInput,
) -> Result<String, String> {
    let todo_id = input.todo_id.clone();
    if todo_id.as_ref().is_some_and(|id| {
        id.len() > 512 || !id.starts_with("google:") || id.chars().any(char::is_control)
    }) {
        return Err("A linked Google task identifier is invalid.".into());
    }
    let fields = prepare_event_fields(input)?;
    let id = Uuid::new_v4().simple().to_string();
    let now = Utc::now().to_rfc3339();
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection.execute(
        "INSERT INTO calendar_events (id,todo_id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,0,?8,?9,?10,?11,'daymark',?12,?12)",
        params![id,todo_id,fields.title,fields.details,fields.location,fields.start_at,fields.end_at,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,now],
    ).map_err(|error| error.to_string())?;
    Ok(id)
}

#[cfg(test)]
fn update_local_event(
    database: &Database,
    id: &str,
    input: CreateCalendarEventInput,
) -> Result<(), String> {
    let fields = prepare_event_fields(input)?;
    update_local_event_fields(database, id, &fields)
}

fn update_local_event_fields(
    database: &Database,
    id: &str,
    fields: &EventFields,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let todo_id: Option<Option<String>> = transaction
        .query_row(
            "SELECT todo_id FROM calendar_events WHERE id=?1 AND source='daymark' AND is_deleted=0",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let changed = transaction.execute(
        "UPDATE calendar_events SET title=?1,details=?2,location=?3,start_at=?4,end_at=?5,all_day=0,start_ms=?6,end_ms=?7,start_date=?8,end_date=?9,updated_at=?10 WHERE id=?11 AND source='daymark' AND is_deleted=0",
        params![fields.title,fields.details,fields.location,fields.start_at,fields.end_at,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,now,id],
    ).map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("This Daymark event could not be found or is no longer editable.".into());
    }
    if let Some(Some(todo_id)) = todo_id
        && !update_linked_todo_from_event(&transaction, &todo_id, fields, &now)?
    {
        transaction
            .execute(
                "UPDATE calendar_events SET todo_id=NULL WHERE id=?1 AND todo_id=?2",
                params![id, todo_id],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(())
}

fn deterministic_todo_event_id_for_revision(todo_id: &str, revision: &str) -> String {
    let digest = Sha256::digest(format!("{todo_id}\n{revision}").as_bytes());
    let mut id = String::with_capacity(38);
    id.push_str("dmtask");
    for byte in digest.iter().take(16) {
        use std::fmt::Write as _;
        let _ = write!(id, "{byte:02x}");
    }
    id
}

fn new_todo_event_id(connection: &Connection) -> Result<String, String> {
    loop {
        let id = format!("dmtask{}", Uuid::new_v4().simple());
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM calendar_events WHERE id=?1 OR google_event_id=?1)",
                [&id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if !exists {
            return Ok(id);
        }
    }
}

fn pending_replacement_event_id(event: &PendingEvent, attempt: u8) -> String {
    if let Some(todo_id) = event.todo_id.as_deref() {
        deterministic_todo_event_id_for_revision(
            todo_id,
            &format!("{}:recreate:{attempt}", event.updated_at),
        )
    } else {
        Uuid::new_v4().simple().to_string()
    }
}

fn todo_event_fields(
    date: &str,
    title: &str,
    details: Option<String>,
    start_time: &str,
    end_time: &str,
) -> Result<EventFields, String> {
    crate::commands::todos::validate_schedule_times(Some(start_time), Some(end_time))
        .map_err(|error| error.to_string())?;
    let date = NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| "Task date must use YYYY-MM-DD format.".to_owned())?;
    let start_time = NaiveTime::parse_from_str(start_time, "%H:%M")
        .map_err(|_| "Task start time must use HH:MM format.".to_owned())?;
    let end_time = NaiveTime::parse_from_str(end_time, "%H:%M")
        .map_err(|_| "Task end time must use HH:MM format.".to_owned())?;
    let start_local = Local
        .from_local_datetime(&date.and_time(start_time))
        .single()
        .or_else(|| {
            Local
                .from_local_datetime(&date.and_time(start_time))
                .earliest()
        })
        .ok_or_else(|| "Task start time falls in a local clock-change gap.".to_owned())?;
    let end_local = Local
        .from_local_datetime(&date.and_time(end_time))
        .single()
        .or_else(|| {
            Local
                .from_local_datetime(&date.and_time(end_time))
                .earliest()
        })
        .ok_or_else(|| "Task end time falls in a local clock-change gap.".to_owned())?;
    prepare_event_fields(CreateCalendarEventInput {
        title: title.to_owned(),
        details,
        location: None,
        start_at: start_local.to_rfc3339(),
        end_at: end_local.to_rfc3339(),
        todo_id: None,
    })
}

fn todo_event_fields_match(left: &EventFields, right: &EventFields) -> bool {
    left.title == right.title
        && left.details == right.details
        && left.start_at == right.start_at
        && left.end_at == right.end_at
        && left.all_day == right.all_day
        && left.start_ms == right.start_ms
        && left.end_ms == right.end_ms
        && left.start_date == right.start_date
        && left.end_date == right.end_date
}

fn todo_schedule_for_event(fields: &EventFields) -> Option<(String, String, String)> {
    if fields.all_day || fields.start_date != fields.end_date {
        return None;
    }
    let start = DateTime::parse_from_rfc3339(&fields.start_at)
        .ok()?
        .with_timezone(&Local);
    let end = DateTime::parse_from_rfc3339(&fields.end_at)
        .ok()?
        .with_timezone(&Local);
    if start.date_naive() != end.date_naive()
        || start.second() != 0
        || start.nanosecond() != 0
        || end.second() != 0
        || end.nanosecond() != 0
        || end <= start
    {
        return None;
    }
    let date = start.format("%Y-%m-%d").to_string();
    let start_time = start.format("%H:%M").to_string();
    let end_time = end.format("%H:%M").to_string();
    let regenerated = todo_event_fields(
        &date,
        &fields.title,
        fields.details.clone(),
        &start_time,
        &end_time,
    )
    .ok()?;
    if regenerated.start_ms != fields.start_ms || regenerated.end_ms != fields.end_ms {
        return None;
    }
    Some((date, start_time, end_time))
}

fn update_linked_todo_from_event(
    connection: &Connection,
    todo_id: &str,
    fields: &EventFields,
    updated_at: &str,
) -> Result<bool, String> {
    if todo_id.starts_with("google:") {
        return Ok(true);
    }
    let current: Option<TodoScheduleSnapshot> = connection
        .query_row(
            "SELECT date,title,details,start_time,end_time FROM todo_items WHERE id=?1",
            [todo_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some((date, title, details, start_time, end_time)) = current else {
        return Ok(false);
    };
    let schedule = todo_schedule_for_event(fields);
    let representable = schedule.is_some();
    let (next_date, next_start, next_end) = schedule
        .map(|(date, start, end)| (date, Some(start), Some(end)))
        .unwrap_or_else(|| (fields.start_date.clone(), None, None));
    if (date, title, details, start_time, end_time)
        == (
            next_date.clone(),
            fields.title.clone(),
            fields.details.clone(),
            next_start.clone(),
            next_end.clone(),
        )
    {
        return Ok(representable);
    }
    connection
        .execute(
            "UPDATE todo_items SET date=?1,title=?2,details=?3,start_time=?4,end_time=?5,updated_at=?6 WHERE id=?7",
            params![next_date,fields.title,fields.details,next_start,next_end,updated_at,todo_id],
        )
        .map_err(|error| error.to_string())?;
    Ok(representable)
}

/// Keeps the local Daymark event mirror for one scheduled task in sync with
/// the todo row. Callers may pass either a Connection or a live Transaction.
pub(crate) fn sync_todo_calendar_event(
    connection: &Connection,
    todo_id: &str,
) -> Result<(), String> {
    if todo_id.starts_with("google:") {
        return Ok(());
    }
    let todo: Option<TodoScheduleSnapshot> = connection
        .query_row(
            "SELECT date,title,details,start_time,end_time FROM todo_items WHERE id=?1",
            [todo_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let existing: Option<DaymarkTodoEventSnapshot> = connection
        .query_row(
            "SELECT id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,is_deleted FROM calendar_events WHERE todo_id=?1 AND source='daymark'",
            [todo_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get::<_, i64>(6)? != 0,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get::<_, i64>(11)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|error| error.to_string())?;

    let Some((date, title, details, start_time, end_time)) = todo else {
        if let Some((id, _, _, _, _, _, _, _, _, _, _, false)) = existing {
            connection
                .execute(
                    "UPDATE calendar_events SET is_deleted=1,updated_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=0",
                    params![Utc::now().to_rfc3339(),id],
                )
                .map_err(|error| error.to_string())?;
        }
        return Ok(());
    };
    let (Some(start_time), Some(end_time)) = (start_time, end_time) else {
        if let Some((id, _, _, _, _, _, _, _, _, _, _, false)) = existing {
            connection
                .execute(
                    "UPDATE calendar_events SET is_deleted=1,updated_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=0",
                    params![Utc::now().to_rfc3339(),id],
                )
                .map_err(|error| error.to_string())?;
        }
        return Ok(());
    };
    let fields = todo_event_fields(&date, &title, details, &start_time, &end_time)?;
    let now = Utc::now().to_rfc3339();
    if let Some((
        id,
        current_title,
        current_details,
        _location,
        current_start,
        current_end,
        current_all_day,
        current_start_ms,
        current_end_ms,
        current_start_date,
        current_end_date,
        is_deleted,
    )) = existing
    {
        let current = EventFields {
            title: current_title,
            details: current_details,
            location: None,
            start_at: current_start,
            end_at: current_end,
            all_day: current_all_day,
            start_ms: current_start_ms,
            end_ms: current_end_ms,
            start_date: current_start_date,
            end_date: current_end_date,
        };
        if !is_deleted && todo_event_fields_match(&current, &fields) {
            return Ok(());
        }
        connection
            .execute(
                "UPDATE calendar_events SET title=?1,details=?2,start_at=?3,end_at=?4,all_day=0,start_ms=?5,end_ms=?6,start_date=?7,end_date=?8,is_deleted=0,updated_at=?9 WHERE id=?10 AND todo_id=?11 AND source='daymark'",
                params![fields.title,fields.details,fields.start_at,fields.end_at,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,now,id,todo_id],
            )
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    let id = new_todo_event_id(connection)?;
    connection
        .execute(
            "INSERT INTO calendar_events (id,todo_id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,?2,?3,?4,NULL,?5,?6,0,?7,?8,?9,?10,'daymark',?11,?11)",
            params![id,todo_id,fields.title,fields.details,fields.start_at,fields.end_at,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,now],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub(crate) fn sync_all_todo_calendar_events(database: &Database) -> Result<(), String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let todo_ids = {
        let mut statement = connection
            .prepare("SELECT id FROM todo_items UNION SELECT todo_id FROM calendar_events WHERE todo_id IS NOT NULL")
            .map_err(|error| error.to_string())?;
        statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    for todo_id in todo_ids {
        sync_todo_calendar_event(&connection, &todo_id)?;
    }
    Ok(())
}

fn event_matches_fields(event: &CalendarEvent, fields: &EventFields) -> bool {
    event.title == fields.title
        && event.details == fields.details
        && event.location == fields.location
        && event.start_at == fields.start_at
        && event.end_at == fields.end_at
        && event.all_day == fields.all_day
        && event.start_date == fields.start_date
        && event.end_date == fields.end_date
}

/// Returns true if a remote event deletion must be retried during sync.
fn delete_local_event(database: &Database, id: &str) -> Result<bool, String> {
    let now = Utc::now().to_rfc3339();
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let row: Option<(Option<String>, bool, Option<String>)> = transaction
        .query_row(
            "SELECT google_event_id,is_deleted,todo_id FROM calendar_events WHERE id=?1 AND source='daymark'",
            [id],
            |row| Ok((row.get(0)?, row.get::<_, i64>(1)? != 0, row.get(2)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some((google_event_id, is_deleted, todo_id)) = row else {
        return Err("This Daymark event could not be found or deleted.".into());
    };
    if is_deleted {
        return Ok(google_event_id.is_some());
    }
    if let Some(todo_id) = todo_id.as_deref() {
        transaction
            .execute(
                "UPDATE todo_items SET start_time=NULL,end_time=NULL,updated_at=?1 WHERE id=?2",
                params![now, todo_id],
            )
            .map_err(|error| error.to_string())?;
    }
    if google_event_id.is_none() {
        transaction
            .execute(
                "UPDATE calendar_events SET is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=0",
                params![now,id],
            )
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())?;
        return Ok(true);
    }
    transaction
        .execute(
            "UPDATE calendar_events SET is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=0",
            params![now,id],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(true)
}

fn local_event_delete_state(database: &Database, id: &str) -> Result<Option<(bool, bool)>, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection
        .query_row(
            "SELECT is_deleted=1,google_event_id IS NOT NULL AND julianday(last_synced_at) >= julianday(updated_at) FROM calendar_events WHERE id=?1 AND source='daymark'",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn calendar_events_sync(
    database: State<'_, Database>,
) -> Result<CalendarSyncResult, String> {
    sync_events(&database).await
}

fn get_event(database: &Database, id: &str) -> Result<CalendarEvent, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let sql = format!("SELECT {EVENT_COLUMNS} FROM calendar_events WHERE id=?1");
    connection
        .query_row(&sql, [id], row_to_event)
        .map_err(|error| error.to_string())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventDate {
    date_time: Option<String>,
    date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GoogleEvent {
    id: String,
    summary: Option<String>,
    description: Option<String>,
    location: Option<String>,
    status: Option<String>,
    updated: Option<String>,
    #[serde(default)]
    etag: Option<String>,
    start: Option<GoogleEventDate>,
    end: Option<GoogleEventDate>,
}

struct GoogleEventSnapshot {
    event: GoogleEvent,
    etag: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventPage {
    items: Option<Vec<GoogleEvent>>,
    next_page_token: Option<String>,
    next_sync_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleCalendarInfo {
    id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleCalendarList {
    items: Option<Vec<GoogleCalendarListItem>>,
    next_page_token: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleCalendarListItem {
    id: String,
    summary: Option<String>,
    description: Option<String>,
    primary: Option<bool>,
    #[cfg(test)]
    access_role: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventWrite<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<&'a str>,
    summary: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<Option<&'a str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<Option<&'a str>>,
    start: GoogleEventDateWrite<'a>,
    end: GoogleEventDateWrite<'a>,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct GoogleEventDateWrite<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    date_time: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    date: Option<&'a str>,
}

struct CalendarApi {
    client: reqwest::Client,
    token: String,
    base: String,
}

impl CalendarApi {
    fn new(token: String) -> Result<Self, String> {
        Self::with_base(token, GOOGLE_API.to_owned())
    }
    fn with_base(token: String, base: String) -> Result<Self, String> {
        let mut builder = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(25))
            .https_only(base.starts_with("https://"));
        if base.starts_with("http://127.0.0.1:") {
            builder = builder.no_proxy();
        }
        let client = builder.build().map_err(|error| error.to_string())?;
        Ok(Self {
            client,
            token,
            base,
        })
    }
    fn url(&self, segments: &[&str]) -> Result<url::Url, String> {
        let mut url =
            url::Url::parse(self.base.trim_end_matches('/')).map_err(|error| error.to_string())?;
        url.path_segments_mut()
            .map_err(|_| "Google Calendar URL is invalid.")?
            .extend(segments.iter().copied());
        Ok(url)
    }
    fn request(
        &self,
        method: reqwest::Method,
        segments: &[&str],
    ) -> Result<reqwest::RequestBuilder, String> {
        Ok(self
            .client
            .request(method, self.url(segments)?)
            .bearer_auth(&self.token))
    }
}

async fn ensure_calendar(api: &CalendarApi, database: &Database) -> Result<String, String> {
    if let Some(id) = read_calendar_state(database)?.map(|state| state.0) {
        return Ok(id);
    }
    let mut page_token: Option<String> = None;
    loop {
        let mut request = api
            .request(reqwest::Method::GET, &["users", "me", "calendarList"])?
            .query(&[
                ("maxResults", "250"),
                ("fields", "items(id,summary,description),nextPageToken"),
            ]);
        if let Some(page) = page_token.as_deref() {
            request = request.query(&[("pageToken", page)]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| transport_error("Could not find the Daymark calendar", error))?;
        if !response.status().is_success() {
            return Err(response_error(response, "Could not find the Daymark calendar").await);
        }
        let calendars: GoogleCalendarList = response
            .json()
            .await
            .map_err(|error| transport_error("Google returned an invalid calendar list", error))?;
        if let Some(calendar) = calendars
            .items
            .unwrap_or_default()
            .into_iter()
            .find(|calendar| {
                calendar.summary.as_deref() == Some("Daymark")
                    && calendar.description.as_deref() == Some(DAYMARK_CALENDAR_DESCRIPTION)
            })
        {
            save_calendar_state(database, &calendar.id, None)?;
            return Ok(calendar.id);
        }
        if let Some(next_page) = calendars.next_page_token {
            page_token = Some(next_page);
        } else {
            break;
        }
    }
    let response = api.request(reqwest::Method::POST, &["calendars"])?.json(&serde_json::json!({ "summary": "Daymark", "description": DAYMARK_CALENDAR_DESCRIPTION })).send().await.map_err(|error| transport_error("Could not create the Daymark calendar", error))?;
    if !response.status().is_success() {
        return Err(response_error(response, "Could not create the Daymark calendar").await);
    }
    let calendar: GoogleCalendarInfo = response
        .json()
        .await
        .map_err(|error| transport_error("Google returned an invalid calendar response", error))?;
    save_calendar_state(database, &calendar.id, None)?;
    Ok(calendar.id)
}

fn read_calendar_state(database: &Database) -> Result<Option<(String, Option<String>)>, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection
        .query_row(
            "SELECT calendar_id,sync_token FROM google_calendar_sync_state WHERE id=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn save_calendar_state(
    database: &Database,
    calendar_id: &str,
    sync_token: Option<&str>,
) -> Result<(), String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection.execute("INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,?1,?2,?3) ON CONFLICT(id) DO UPDATE SET calendar_id=excluded.calendar_id,sync_token=COALESCE(excluded.sync_token,google_calendar_sync_state.sync_token),updated_at=excluded.updated_at", params![calendar_id,sync_token,Utc::now().to_rfc3339()]).map_err(|error| error.to_string())?;
    Ok(())
}

async fn response_error(response: reqwest::Response, fallback: &str) -> String {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let error_payload = serde_json::from_str::<serde_json::Value>(&body).ok();
    let detail = error_payload.as_ref().and_then(|value| {
        value
            .pointer("/error/message")
            .and_then(|message| message.as_str())
            .map(str::to_owned)
    });
    let reason = error_payload.as_ref().and_then(|value| {
        value
            .pointer("/error/errors/0/reason")
            .and_then(|reason| reason.as_str())
            .map(str::to_owned)
    });
    format!(
        "{} (HTTP {}{}{})",
        fallback,
        status,
        detail.map(|value| format!(": {value}")).unwrap_or_default(),
        reason
            .map(|value| format!(" [{value}]"))
            .unwrap_or_default()
    )
}

async fn sync_events(database: &Database) -> Result<CalendarSyncResult, String> {
    let _sync_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().map_err(|_| {
        "Google Calendar is busy with another operation. Try again shortly.".to_owned()
    })?;
    sync_all_todo_calendar_events(database)?;
    let token = google_access_token().await?;
    let api = CalendarApi::new(token)?;
    let calendar_id = ensure_calendar(&api, database).await?;
    let old_token = read_calendar_state(database)?.and_then(|state| state.1);
    let (events, next_sync_token, full_snapshot) =
        fetch_changes(&api, &calendar_id, old_token).await?;
    let mut imported = 0;
    let mut removed = 0;
    let mut active_google_ids = std::collections::HashSet::new();
    for remote in &events {
        if remote.status.as_deref() == Some("cancelled") {
            removed += mark_deleted_by_google_id(database, &remote.id, remote.updated.as_deref())?;
        } else {
            active_google_ids.insert(remote.id.clone());
            if let Some(fields) = convert_google_event(remote)? {
                upsert_google_event(database, remote, fields)?;
                imported += 1;
            }
        }
    }
    if full_snapshot {
        removed += remove_missing_google_events(database, &active_google_ids)?;
    }
    if let Some(token) = next_sync_token.as_deref() {
        save_calendar_state(database, &calendar_id, Some(token))?;
    }
    let sent = push_local_events(&api, database, &calendar_id).await?;
    Ok(CalendarSyncResult {
        imported,
        sent,
        removed,
        calendar_name: "Daymark".into(),
        synced_at: Utc::now().to_rfc3339(),
    })
}

async fn fetch_changes(
    api: &CalendarApi,
    calendar_id: &str,
    sync_token: Option<String>,
) -> Result<(Vec<GoogleEvent>, Option<String>, bool), String> {
    let mut token = sync_token;
    let mut full_snapshot = token.is_none();
    for attempt in 0..2 {
        let mut page_token: Option<String> = None;
        let mut events = Vec::new();
        loop {
            let calendar = calendar_id.to_owned();
            let segments = vec!["calendars", calendar.as_str(), "events"];
            let mut request = api.request(reqwest::Method::GET, &segments)?.query(&[
                ("maxResults", "2500"),
                ("showDeleted", "true"),
                ("singleEvents", "true"),
            ]);
            if let Some(sync) = token.as_deref() {
                request = request.query(&[("syncToken", sync)]);
            }
            if let Some(page) = page_token.as_deref() {
                request = request.query(&[("pageToken", page)]);
            }
            let response = request
                .send()
                .await
                .map_err(|error| transport_error("Could not sync Google Calendar events", error))?;
            if response.status().as_u16() == 410 && attempt == 0 {
                token = None;
                full_snapshot = true;
                break;
            }
            if !response.status().is_success() {
                return Err(
                    response_error(response, "Could not sync Google Calendar events").await,
                );
            }
            let page: GoogleEventPage = response.json().await.map_err(|error| {
                transport_error("Google returned invalid calendar events", error)
            })?;
            events.extend(page.items.unwrap_or_default());
            if let Some(next_page) = page.next_page_token {
                page_token = Some(next_page);
            } else {
                return Ok((events, page.next_sync_token, full_snapshot));
            }
        }
    }
    Err("Google Calendar sync token expired. Please sync again.".into())
}

async fn list_primary_events(
    api: &CalendarApi,
    start_ms: i64,
    end_ms: i64,
) -> Result<Vec<CalendarEvent>, String> {
    let start = DateTime::<Utc>::from_timestamp_millis(start_ms)
        .ok_or_else(|| "Calendar start date is invalid.".to_owned())?
        .to_rfc3339();
    let end = DateTime::<Utc>::from_timestamp_millis(end_ms)
        .ok_or_else(|| "Calendar end date is invalid.".to_owned())?
        .to_rfc3339();
    // Resolve the primary alias through CalendarList and use its concrete ID
    // for events.list, so event requests always use an account-specific ID.
    let calendar_id = find_primary_calendar_id(api).await?;
    let mut page_token: Option<String> = None;
    let mut seen_page_tokens = std::collections::HashSet::new();
    let mut events = Vec::new();
    loop {
        let mut request = api
            .request(
                reqwest::Method::GET,
                &["calendars", calendar_id.as_str(), "events"],
            )?
            .query(&[
                ("maxResults", "2500"),
                ("singleEvents", "true"),
                ("orderBy", "startTime"),
                ("timeMin", start.as_str()),
                ("timeMax", end.as_str()),
            ]);
        if let Some(token) = page_token.as_deref() {
            request = request.query(&[("pageToken", token)]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| transport_error("Could not load Google Calendar events", error))?;
        if !response.status().is_success() {
            let not_found = response.status() == reqwest::StatusCode::NOT_FOUND;
            let error = response_error(response, "Could not load Google Calendar events").await;
            if not_found {
                return Err(format!(
                    "{error}. Google cannot find or access the selected calendar. In Daymark Settings, refresh Google permissions and reconnect your account."
                ));
            }
            return Err(error);
        }
        let page: GoogleEventPage = response
            .json()
            .await
            .map_err(|error| transport_error("Google returned invalid calendar events", error))?;
        for event in page.items.unwrap_or_default() {
            if event.status.as_deref() == Some("cancelled") {
                continue;
            }
            let Some(fields) = convert_google_event(&event)? else {
                continue;
            };
            events.push(CalendarEvent {
                id: format!("primary:{}", event.id),
                title: fields.title,
                details: fields.details,
                location: fields.location,
                start_at: fields.start_at,
                end_at: fields.end_at,
                all_day: fields.all_day,
                start_date: fields.start_date,
                end_date: fields.end_date,
                google_event_id: Some(event.id),
                todo_id: None,
                source: "google".to_owned(),
                synced: true,
            });
        }
        let Some(next) = page.next_page_token.filter(|token| !token.is_empty()) else {
            return Ok(events);
        };
        if !seen_page_tokens.insert(next.clone()) {
            return Err("Google repeated a calendar page token. Try syncing again.".into());
        }
        page_token = Some(next);
    }
}

async fn find_primary_calendar_id(api: &CalendarApi) -> Result<String, String> {
    let direct_response = api
        .request(
            reqwest::Method::GET,
            &["users", "me", "calendarList", "primary"],
        )?
        .query(&[("fields", "id,primary")])
        .send()
        .await
        .map_err(|error| {
            transport_error("Could not identify your primary Google Calendar", error)
        })?;
    if direct_response.status().is_success() {
        let calendar: GoogleCalendarListItem = direct_response.json().await.map_err(|error| {
            transport_error("Google returned an invalid primary calendar", error)
        })?;
        return Ok(calendar.id);
    }
    if direct_response.status() != reqwest::StatusCode::NOT_FOUND {
        return Err(response_error(
            direct_response,
            "Could not identify your primary Google Calendar",
        )
        .await);
    }

    let mut page_token: Option<String> = None;
    let mut seen_page_tokens = std::collections::HashSet::new();
    loop {
        let mut request = api
            .request(reqwest::Method::GET, &["users", "me", "calendarList"])?
            .query(&[("maxResults", "250")]);
        if let Some(token) = page_token.as_deref() {
            request = request.query(&[("pageToken", token)]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| transport_error("Could not list Google Calendars", error))?;
        if !response.status().is_success() {
            return Err(response_error(response, "Could not list Google Calendars").await);
        }
        let calendars: GoogleCalendarList = response
            .json()
            .await
            .map_err(|error| transport_error("Google returned an invalid calendar list", error))?;
        if let Some(primary) = calendars
            .items
            .unwrap_or_default()
            .into_iter()
            .find(|calendar| calendar.primary == Some(true))
        {
            return Ok(primary.id);
        }
        let Some(next_page) = calendars.next_page_token else {
            return Err(
                "Google did not return a primary calendar. In Daymark Settings, refresh Google permissions and reconnect your account, then try again.".into(),
            );
        };
        if !seen_page_tokens.insert(next_page.clone()) {
            return Err(
                "Google repeated a calendar list page token. Reconnect and try again.".into(),
            );
        }
        page_token = Some(next_page);
    }
}

struct EventFields {
    title: String,
    details: Option<String>,
    location: Option<String>,
    start_at: String,
    end_at: String,
    all_day: bool,
    start_ms: i64,
    end_ms: i64,
    start_date: String,
    end_date: String,
}

fn convert_google_event(event: &GoogleEvent) -> Result<Option<EventFields>, String> {
    let title = event
        .summary
        .clone()
        .unwrap_or_else(|| "Untitled event".into())
        .chars()
        .take(160)
        .collect::<String>();
    let details = truncate_optional(event.description.clone(), 2000);
    let location = truncate_optional(event.location.clone(), 300);
    let (Some(event_start), Some(event_end)) = (event.start.as_ref(), event.end.as_ref()) else {
        return Ok(None);
    };
    if let (Some(start), Some(end)) = (
        event_start.date_time.as_deref(),
        event_end.date_time.as_deref(),
    ) {
        let (Ok(start), Ok(end)) = (
            DateTime::parse_from_rfc3339(start),
            DateTime::parse_from_rfc3339(end),
        ) else {
            return Ok(None);
        };
        let (start, end) = (start.with_timezone(&Local), end.with_timezone(&Local));
        if end <= start {
            return Ok(None);
        }
        return Ok(Some(EventFields {
            title,
            details: details.clone(),
            location: location.clone(),
            start_at: start.to_rfc3339(),
            end_at: end.to_rfc3339(),
            all_day: false,
            start_ms: start.timestamp_millis(),
            end_ms: end.timestamp_millis(),
            start_date: start.format("%Y-%m-%d").to_string(),
            end_date: end.format("%Y-%m-%d").to_string(),
        }));
    }
    if let (Some(start), Some(end)) = (event_start.date.as_deref(), event_end.date.as_deref()) {
        let (Ok(start_date), Ok(end_date)) = (
            NaiveDate::parse_from_str(start, "%Y-%m-%d"),
            NaiveDate::parse_from_str(end, "%Y-%m-%d"),
        ) else {
            return Ok(None);
        };
        let start_text = start_date.format("%Y-%m-%d").to_string();
        let end_text = end_date.format("%Y-%m-%d").to_string();
        let (Ok(start_ms), Ok(end_ms)) =
            (date_midnight_ms(&start_text), date_midnight_ms(&end_text))
        else {
            return Ok(None);
        };
        if end_date <= start_date {
            return Ok(None);
        }
        return Ok(Some(EventFields {
            title,
            details,
            location,
            start_at: start_text.clone(),
            end_at: end_text.clone(),
            all_day: true,
            start_ms,
            end_ms,
            start_date: start_text,
            end_date: end_text,
        }));
    }
    Ok(None)
}

fn upsert_google_event(
    database: &Database,
    remote: &GoogleEvent,
    fields: EventFields,
) -> Result<(), String> {
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let existing: Option<(String, String, Option<String>)> = transaction
        .query_row(
            "SELECT id,source,todo_id FROM calendar_events WHERE google_event_id=?1",
            [&remote.id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    // Reconnect clears account-specific Google IDs before a full snapshot. A
    // Daymark event's custom Google ID is its local ID, so reattach that row
    // instead of importing a duplicate. When Google accepted an insert but the
    // local sync marker was not saved, timestamps decide which copy is newer.
    // The same reconciliation also repairs duplicates left by an older build.
    let detached_daymark_event = if existing
        .as_ref()
        .is_none_or(|(_, source, _)| source == "google")
    {
        transaction
            .query_row(
                "SELECT id,updated_at,todo_id FROM calendar_events WHERE id=?1 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
                [&remote.id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, Option<String>>(2)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?
    } else {
        None
    };

    if let Some((id, local_updated_at, todo_id)) = detached_daymark_event {
        let remote_updated_at = normalized_remote_updated(remote);
        let local_updated_at_parsed = parse_utc(&local_updated_at);
        let local_is_newer =
            local_timestamp_wins(local_updated_at_parsed.as_ref(), remote_updated_at.as_ref());

        // Old versions could import a duplicate Google row before failing to
        // mark the pending local row synced. Delete that copy and rebind the
        // existing Daymark row in this same transaction so the unique Google
        // ID constraint is never temporarily violated.
        if let Some((google_row_id, source, _)) = existing.as_ref()
            && source == "google"
            && google_row_id != &id
        {
            transaction
                .execute(
                    "DELETE FROM calendar_events WHERE id=?1 AND source='google' AND google_event_id=?2",
                    params![google_row_id,remote.id],
                )
                .map_err(|error| error.to_string())?;
        }

        if local_is_newer {
            transaction
                .execute(
                    "UPDATE calendar_events SET google_event_id=?1,last_synced_at=?2,updated_at=?3 WHERE id=?4 AND source='daymark' AND google_event_id IS NULL",
                params![remote.id,remote_updated_at.map(|value| value.to_rfc3339()),local_updated_at_parsed.map(|value| value.to_rfc3339()).unwrap_or(local_updated_at),id],
                )
                .map_err(|error| error.to_string())?;
        } else {
            let last_synced = remote_updated_at
                .map(|value| value.to_rfc3339())
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            transaction
                .execute(
                    "UPDATE calendar_events SET title=?1,details=?2,location=?3,start_at=?4,end_at=?5,all_day=?6,start_ms=?7,end_ms=?8,start_date=?9,end_date=?10,google_event_id=?11,is_deleted=0,updated_at=?12,last_synced_at=?13 WHERE id=?14 AND source='daymark' AND google_event_id IS NULL",
                    params![fields.title,fields.details,fields.location,fields.start_at,fields.end_at,fields.all_day,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,remote.id,last_synced,last_synced,id],
                )
                .map_err(|error| error.to_string())?;
            if let Some(todo_id) = todo_id.as_deref()
                && !update_linked_todo_from_event(
                    &transaction,
                    todo_id,
                    &fields,
                    last_synced.as_str(),
                )?
            {
                transaction
                        .execute(
                            "UPDATE calendar_events SET todo_id=NULL,source='google' WHERE id=?1 AND todo_id=?2",
                            params![id,todo_id],
                        )
                        .map_err(|error| error.to_string())?;
            }
        }
        transaction.commit().map_err(|error| error.to_string())?;
        return Ok(());
    }

    // Preserve a newer local edit or deletion while the Google delta is being
    // applied. The pending local mutation is pushed after the pull completes.
    if let Some((id, source, _todo_id)) = existing.as_ref()
        && source == "daymark"
    {
        let local: Option<(String, Option<String>)> = transaction
            .query_row(
                "SELECT updated_at,last_synced_at FROM calendar_events WHERE id=?1 AND source='daymark'",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        if let Some((local_updated_at, local_last_synced_at)) = local {
            let local_updated = parse_utc(&local_updated_at);
            let local_synced = local_last_synced_at.as_deref().and_then(parse_utc);
            let remote_updated = normalized_remote_updated(remote);
            let local_is_pending = local_synced
                .as_ref()
                .zip(local_updated.as_ref())
                .is_none_or(|(synced, updated)| updated > synced);
            if local_is_pending
                && local_timestamp_wins(local_updated.as_ref(), remote_updated.as_ref())
            {
                transaction
                    .execute(
                        "UPDATE calendar_events SET last_synced_at=COALESCE(?1,last_synced_at) WHERE id=?2 AND source='daymark'",
                        params![remote_updated.map(|value| value.to_rfc3339()),id],
                    )
                    .map_err(|error| error.to_string())?;
                transaction.commit().map_err(|error| error.to_string())?;
                return Ok(());
            }
        }
    }

    // Google permits clients to provide event IDs, so a remote ID can collide
    // with a local Daymark primary key. Keep the Google ID only in its own
    // unique column and use a fresh local ID for newly imported rows.
    let linked_todo = existing
        .as_ref()
        .filter(|(_, source, _)| source == "daymark")
        .and_then(|(_, _, todo_id)| todo_id.clone());
    let id = existing
        .as_ref()
        .map(|(id, _, _)| id.clone())
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let last_synced = remote
        .updated
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let updated = remote
        .updated
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    transaction.execute("INSERT INTO calendar_events (id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'google',0,?13,?14,?15) ON CONFLICT(id) DO UPDATE SET title=excluded.title,details=excluded.details,location=excluded.location,start_at=excluded.start_at,end_at=excluded.end_at,all_day=excluded.all_day,start_ms=excluded.start_ms,end_ms=excluded.end_ms,start_date=excluded.start_date,end_date=excluded.end_date,google_event_id=excluded.google_event_id,is_deleted=0,updated_at=excluded.updated_at,last_synced_at=excluded.last_synced_at", params![id,fields.title,fields.details,fields.location,fields.start_at,fields.end_at,fields.all_day,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,remote.id,last_synced,updated,last_synced]).map_err(|error| error.to_string())?;
    if let Some(todo_id) = linked_todo.as_deref()
        && !update_linked_todo_from_event(&transaction, todo_id, &fields, &last_synced)?
    {
        transaction
            .execute(
                "UPDATE calendar_events SET todo_id=NULL,source='google' WHERE id=?1 AND todo_id=?2",
                params![id,todo_id],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(())
}

fn parse_utc(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|value| value.with_timezone(&Utc))
}

fn normalized_remote_updated(remote: &GoogleEvent) -> Option<DateTime<Utc>> {
    remote.updated.as_deref().and_then(parse_utc)
}

/// Google wins exact ties. Only a strictly newer local timestamp is retained.
fn local_timestamp_wins(local: Option<&DateTime<Utc>>, remote: Option<&DateTime<Utc>>) -> bool {
    match (local, remote) {
        (Some(local), Some(remote)) => local > remote,
        (Some(_), None) => true,
        (None, _) => false,
    }
}

fn timestamp_is_synced(last_synced_at: Option<&str>, updated_at: &str) -> bool {
    last_synced_at
        .and_then(parse_utc)
        .zip(parse_utc(updated_at))
        .is_some_and(|(synced, updated)| synced >= updated)
}

fn local_edit_is_pending(updated_at: &str, last_synced_at: Option<&str>) -> bool {
    !timestamp_is_synced(last_synced_at, updated_at)
}

fn reconcile_persisted_google_duplicates(database: &Database) -> Result<(), String> {
    let duplicates = {
        let connection = database
            .0
            .lock()
            .map_err(|_| "Local database is unavailable.".to_owned())?;
        let mut statement = connection
            .prepare(
                "SELECT google.google_event_id,google.title,google.details,google.location,google.start_at,google.end_at,google.all_day,google.start_ms,google.end_ms,google.start_date,google.end_date,google.updated_at,google.last_synced_at,google.is_deleted FROM calendar_events AS daymark JOIN calendar_events AS google ON google.google_event_id=daymark.id WHERE daymark.source='daymark' AND daymark.google_event_id IS NULL AND daymark.is_deleted=0 AND google.source='google'",
            )
            .map_err(|error| error.to_string())?;
        statement
            .query_map([], |row| {
                let google_id = row.get::<_, String>(0)?;
                let title = row.get::<_, String>(1)?;
                let details = row.get::<_, Option<String>>(2)?;
                let location = row.get::<_, Option<String>>(3)?;
                let start_at = row.get::<_, String>(4)?;
                let end_at = row.get::<_, String>(5)?;
                let all_day = row.get::<_, i64>(6)? != 0;
                let start_ms = row.get::<_, i64>(7)?;
                let end_ms = row.get::<_, i64>(8)?;
                let start_date = row.get::<_, String>(9)?;
                let end_date = row.get::<_, String>(10)?;
                let updated_at = row.get::<_, String>(11)?;
                let last_synced_at = row.get::<_, Option<String>>(12)?;
                let is_deleted = row.get::<_, i64>(13)? != 0;
                Ok((
                    GoogleEvent {
                        id: google_id,
                        summary: Some(title.clone()),
                        description: details.clone(),
                        location: location.clone(),
                        status: None,
                        updated: Some(updated_at.clone()),
                        etag: None,
                        start: None,
                        end: None,
                    },
                    EventFields {
                        title,
                        details,
                        location,
                        start_at,
                        end_at,
                        all_day,
                        start_ms,
                        end_ms,
                        start_date,
                        end_date,
                    },
                    updated_at,
                    last_synced_at,
                    is_deleted,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };

    for (remote, fields, updated_at, last_synced_at, is_deleted) in duplicates {
        if is_deleted {
            reconcile_deleted_google_duplicate(
                database,
                &remote.id,
                &updated_at,
                last_synced_at.as_deref(),
            )?;
        } else {
            upsert_google_event(database, &remote, fields)?;
        }
    }
    Ok(())
}

fn reconcile_deleted_google_duplicate(
    database: &Database,
    google_id: &str,
    updated_at: &str,
    last_synced_at: Option<&str>,
) -> Result<(), String> {
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let imported_row: Option<String> = transaction
        .query_row(
            "SELECT id FROM calendar_events WHERE google_event_id=?1 AND source='google' AND is_deleted=1",
            [google_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some(imported_row) = imported_row else {
        return Ok(());
    };
    let daymark_row: Option<(String, String, Option<String>)> = transaction
        .query_row(
            "SELECT id,updated_at,last_synced_at FROM calendar_events WHERE id=?1 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
            [google_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some((_id, local_updated_at, local_last_synced_at)) = daymark_row else {
        return Err(
            "Could not reconcile a deleted Google event with its local Daymark row.".into(),
        );
    };
    let local_updated = parse_utc(&local_updated_at);
    let remote_updated = parse_utc(updated_at);
    let preserve_local = local_edit_is_pending(&local_updated_at, local_last_synced_at.as_deref())
        && local_timestamp_wins(local_updated.as_ref(), remote_updated.as_ref());
    transaction
        .execute(
            "DELETE FROM calendar_events WHERE id=?1 AND google_event_id=?2 AND source='google' AND is_deleted=1",
            params![imported_row,google_id],
        )
        .map_err(|error| error.to_string())?;
    if preserve_local {
        transaction
            .execute(
                "UPDATE calendar_events SET google_event_id=?1 WHERE id=?1 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
                [google_id],
            )
            .map_err(|error| error.to_string())?;
    } else {
        let updated = transaction
            .execute(
                "UPDATE calendar_events SET google_event_id=?1,is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?2,last_synced_at=?3 WHERE id=?1 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
                params![google_id,updated_at,last_synced_at.unwrap_or(updated_at)],
            )
            .map_err(|error| error.to_string())?;
        if updated != 1 {
            return Err(
                "Could not reconcile a deleted Google event with its local Daymark row.".into(),
            );
        }
    }
    transaction.commit().map_err(|error| error.to_string())
}

fn mark_deleted_by_google_id(
    database: &Database,
    google_id: &str,
    remote_updated_at: Option<&str>,
) -> Result<usize, String> {
    let remote_deleted_at = remote_updated_at.and_then(parse_utc);
    let deleted_at = remote_deleted_at
        .as_ref()
        .map(DateTime::to_rfc3339)
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let detached_daymark: Option<(String, String, Option<String>, Option<String>)> = transaction
        .query_row(
            "SELECT id,updated_at,last_synced_at,todo_id FROM calendar_events WHERE id=?1 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
            [google_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if let Some((id, local_updated_at, local_last_synced_at, todo_id)) = detached_daymark {
        let local_updated = parse_utc(&local_updated_at);
        let preserve_local =
            local_edit_is_pending(&local_updated_at, local_last_synced_at.as_deref())
                && local_timestamp_wins(local_updated.as_ref(), remote_deleted_at.as_ref());
        transaction
            .execute(
                "DELETE FROM calendar_events WHERE google_event_id=?1 AND source='google'",
                [google_id],
            )
            .map_err(|error| error.to_string())?;
        if preserve_local {
            let replacement_id = todo_id
                .as_deref()
                .map(|todo_id| deterministic_todo_event_id_for_revision(todo_id, &local_updated_at))
                .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
            let changed = transaction
                .execute(
                    "UPDATE calendar_events SET google_event_id=?1,last_synced_at=NULL WHERE id=?2 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
                    params![replacement_id,id],
                )
                .map_err(|error| error.to_string())?;
            if changed != 1 {
                return Err(
                    "Could not preserve the newer Daymark event after a Google cancellation."
                        .into(),
                );
            }
        } else {
            if let Some(todo_id) = todo_id.as_deref() {
                transaction
                    .execute(
                        "UPDATE todo_items SET start_time=NULL,end_time=NULL,updated_at=?1 WHERE id=?2",
                        params![deleted_at,todo_id],
                    )
                    .map_err(|error| error.to_string())?;
            }
            let updated = transaction
                .execute(
                    "UPDATE calendar_events SET google_event_id=?1,is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?2,last_synced_at=?2 WHERE id=?3 AND source='daymark' AND google_event_id IS NULL AND is_deleted=0",
                    params![google_id,deleted_at,id],
                )
                .map_err(|error| error.to_string())?;
            if updated != 1 {
                return Err("Could not mark a cancelled Google event in Daymark.".into());
            }
        }
        transaction.commit().map_err(|error| error.to_string())?;
        // Count the remote cancellation even when a newer local edit is kept
        // pending so the next push can recreate the event.
        return Ok(1);
    }

    let daymark_rows = {
        let mut statement = transaction
            .prepare("SELECT id,updated_at,last_synced_at,todo_id FROM calendar_events WHERE google_event_id=?1 AND source='daymark' AND is_deleted=0")
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([google_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    let mut updated = 0;
    for (id, local_updated_at, local_last_synced_at, todo_id) in daymark_rows {
        let local_updated = parse_utc(&local_updated_at);
        let preserve_local =
            local_edit_is_pending(&local_updated_at, local_last_synced_at.as_deref())
                && local_timestamp_wins(local_updated.as_ref(), remote_deleted_at.as_ref());
        if preserve_local {
            let replacement_id = todo_id
                .as_deref()
                .map(|todo_id| deterministic_todo_event_id_for_revision(todo_id, &local_updated_at))
                .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
            let changed = transaction
                .execute(
                    "UPDATE calendar_events SET google_event_id=?1,last_synced_at=NULL WHERE id=?2 AND source='daymark' AND google_event_id=?3 AND is_deleted=0 AND updated_at=?4",
                    params![replacement_id,id,google_id,local_updated_at],
                )
                .map_err(|error| error.to_string())?;
            if changed != 1 {
                return Err(
                    "Could not preserve the newer Daymark event after a Google cancellation."
                        .into(),
                );
            }
            continue;
        }
        if let Some(todo_id) = todo_id.as_deref() {
            transaction
                .execute(
                    "UPDATE todo_items SET start_time=NULL,end_time=NULL,updated_at=?1 WHERE id=?2",
                    params![deleted_at, todo_id],
                )
                .map_err(|error| error.to_string())?;
        }
        updated += transaction
            .execute(
                "UPDATE calendar_events SET is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?1,last_synced_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=0",
                params![deleted_at,id],
            )
            .map_err(|error| error.to_string())?;
    }
    updated += transaction
        .execute(
            "UPDATE calendar_events SET is_deleted=1,updated_at=?1,last_synced_at=?1 WHERE google_event_id=?2 AND source='google' AND is_deleted=0",
            params![deleted_at,google_id],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(updated)
}

fn remove_missing_google_events(
    database: &Database,
    active_ids: &std::collections::HashSet<String>,
) -> Result<usize, String> {
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let mapped = {
        let mut statement = transaction.prepare("SELECT id,google_event_id,source,updated_at,last_synced_at,todo_id FROM calendar_events WHERE is_deleted=0 AND google_event_id IS NOT NULL").map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                ))
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    let now = Utc::now().to_rfc3339();
    let mut removed = 0;
    for (id, google_id, source, updated_at, last_synced_at, todo_id) in mapped {
        if active_ids.contains(&google_id) {
            continue;
        }
        if source == "daymark" && local_edit_is_pending(&updated_at, last_synced_at.as_deref()) {
            // A full snapshot has no deletion timestamp to compare with this
            // local edit. Keep the local row dirty so push_local_events can
            // verify/recreate it instead of silently discarding the edit.
            continue;
        }
        if source == "daymark"
            && let Some(todo_id) = todo_id.as_deref()
        {
            transaction
                .execute(
                    "UPDATE todo_items SET start_time=NULL,end_time=NULL,updated_at=?1 WHERE id=?2",
                    params![now, todo_id],
                )
                .map_err(|error| error.to_string())?;
        }
        removed += transaction
            .execute(
                "UPDATE calendar_events SET is_deleted=1,todo_id=CASE WHEN todo_id LIKE 'google:%' THEN NULL ELSE todo_id END,updated_at=?1,last_synced_at=?1 WHERE id=?2 AND is_deleted=0",
                params![now,id],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(removed)
}

#[derive(Debug, Clone)]
struct PendingEvent {
    id: String,
    todo_id: Option<String>,
    title: String,
    details: Option<String>,
    location: Option<String>,
    start_at: String,
    end_at: String,
    all_day: bool,
    start_date: String,
    end_date: String,
    google_event_id: Option<String>,
    updated_at: String,
    last_synced_at: Option<String>,
    is_deleted: bool,
}

fn pending_local_events(database: &Database) -> Result<Vec<PendingEvent>, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let mut statement = connection.prepare("SELECT id,todo_id,title,details,location,start_at,end_at,all_day,start_date,end_date,google_event_id,updated_at,last_synced_at,is_deleted FROM calendar_events WHERE source='daymark'").map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok(PendingEvent {
                id: row.get(0)?,
                todo_id: row.get(1)?,
                title: row.get(2)?,
                details: row.get(3)?,
                location: row.get(4)?,
                start_at: row.get(5)?,
                end_at: row.get(6)?,
                all_day: row.get::<_, i64>(7)? != 0,
                start_date: row.get(8)?,
                end_date: row.get(9)?,
                google_event_id: row.get(10)?,
                updated_at: row.get(11)?,
                last_synced_at: row.get(12)?,
                is_deleted: row.get::<_, i64>(13)? != 0,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

async fn fetch_google_event_snapshot(
    api: &CalendarApi,
    calendar_id: &str,
    google_event_id: &str,
) -> Result<Option<GoogleEventSnapshot>, String> {
    let calendar = calendar_id.to_owned();
    let event_id = google_event_id.to_owned();
    let segments = vec!["calendars", calendar.as_str(), "events", event_id.as_str()];
    let response = api
        .request(reqwest::Method::GET, &segments)?
        .send()
        .await
        .map_err(|error| transport_error("Could not check a Google Calendar event", error))?;
    if response.status().as_u16() == 404 || response.status().as_u16() == 410 {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(response_error(response, "Could not check a Google Calendar event").await);
    }
    let response_etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let event: GoogleEvent = response
        .json()
        .await
        .map_err(|error| transport_error("Google returned an invalid event", error))?;
    let etag = response_etag.or_else(|| event.etag.clone());
    Ok(Some(GoogleEventSnapshot { event, etag }))
}

fn mark_pending_delete_synced(database: &Database, event: &PendingEvent) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let changed = connection
        .execute(
            "UPDATE calendar_events SET last_synced_at=?1 WHERE id=?2 AND source='daymark' AND is_deleted=1 AND updated_at=?3 AND google_event_id IS ?4",
            params![now,event.id,event.updated_at,event.google_event_id],
        )
        .map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("The local event changed while its Google deletion was syncing.".into());
    }
    Ok(())
}

fn delete_local_tombstone(database: &Database, event: &PendingEvent) -> Result<(), String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection
        .execute(
            "DELETE FROM calendar_events WHERE id=?1 AND source='daymark' AND is_deleted=1 AND google_event_id IS NULL",
            [&event.id],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_pending_event_synced(
    database: &Database,
    event: &PendingEvent,
    google_event_id: &str,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let changed = connection
        .execute(
            "UPDATE calendar_events SET google_event_id=?1,last_synced_at=?2 WHERE id=?3 AND source='daymark' AND is_deleted=0 AND updated_at=?4",
            params![google_event_id,now,event.id,event.updated_at],
        )
        .map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("The local event changed while its Google update was syncing; the newer edit remains pending.".into());
    }
    Ok(())
}

fn mark_pending_event_for_recreation(
    database: &Database,
    event: &PendingEvent,
    google_event_id: &str,
) -> Result<(), String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let changed = connection
        .execute(
            "UPDATE calendar_events SET google_event_id=?1,last_synced_at=NULL WHERE id=?2 AND source='daymark' AND is_deleted=0 AND updated_at=?3",
            params![google_event_id,event.id,event.updated_at],
        )
        .map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err(
            "The local event changed while its Google recreation was being prepared.".into(),
        );
    }
    Ok(())
}

fn confirm_pending_delete(database: &Database, event: &PendingEvent) -> Result<(), String> {
    if event.google_event_id.is_some() {
        mark_pending_delete_synced(database, event)
    } else {
        delete_local_tombstone(database, event)
    }
}

async fn push_local_events(
    api: &CalendarApi,
    database: &Database,
    calendar_id: &str,
) -> Result<usize, String> {
    reconcile_persisted_google_duplicates(database)?;
    let pending = pending_local_events(database)?;
    let mut sent = 0;
    'pending_events: for event in pending {
        if timestamp_is_synced(event.last_synced_at.as_deref(), &event.updated_at) {
            continue;
        }
        // New rows use their deterministic local ID so a timed-out POST can
        // be resolved by GET before retrying. Existing rows are also fetched
        // immediately before mutation so the write can be conditional.
        let lookup_id = event
            .google_event_id
            .clone()
            .unwrap_or_else(|| event.id.clone());
        let snapshot = fetch_google_event_snapshot(api, calendar_id, &lookup_id).await?;

        if event.is_deleted {
            let Some(snapshot) = snapshot else {
                confirm_pending_delete(database, &event)?;
                sent += 1;
                continue;
            };
            let is_ambiguous_create = event.google_event_id.is_none();
            if snapshot.event.status.as_deref() == Some("cancelled") {
                confirm_pending_delete(database, &event)?;
                sent += 1;
                continue;
            }
            if !is_ambiguous_create
                && !local_timestamp_wins(
                    parse_utc(&event.updated_at).as_ref(),
                    normalized_remote_updated(&snapshot.event).as_ref(),
                )
            {
                let fields = convert_google_event(&snapshot.event)?.ok_or_else(|| {
                    "Google returned an event without valid start and end times.".to_owned()
                })?;
                upsert_google_event(database, &snapshot.event, fields)?;
                continue;
            }
            let calendar = calendar_id.to_owned();
            let remote_id = lookup_id.clone();
            let segments = vec!["calendars", calendar.as_str(), "events", remote_id.as_str()];
            let response = api
                .request(reqwest::Method::DELETE, &segments)?
                .header(
                    reqwest::header::IF_MATCH,
                    snapshot.etag.as_deref().ok_or_else(|| {
                        "Google did not return an event version tag. Your local deletion is still pending; try syncing again.".to_owned()
                    })?,
                )
                .send()
                .await
                .map_err(|error| {
                    transport_error("Could not delete an event from Google Calendar", error)
                })?;
            if response.status().as_u16() == 412 {
                return Err("Google Calendar changed this event during sync. Your local deletion is still pending; sync again to review the latest version.".into());
            }
            if !response.status().is_success()
                && response.status().as_u16() != 404
                && response.status().as_u16() != 410
            {
                return Err(response_error(
                    response,
                    "Could not delete an event from Google Calendar",
                )
                .await);
            }
            confirm_pending_delete(database, &event)?;
            sent += 1;
            continue;
        }

        let recreate_missing_remote = snapshot
            .as_ref()
            .is_none_or(|snapshot| snapshot.event.status.as_deref() == Some("cancelled"));
        if let Some(snapshot) = snapshot.as_ref() {
            if snapshot.event.status.as_deref() == Some("cancelled") {
                let local_updated = parse_utc(&event.updated_at);
                let remote_updated = normalized_remote_updated(&snapshot.event);
                if local_timestamp_wins(local_updated.as_ref(), remote_updated.as_ref()) {
                    // The remote ID is gone, but the local edit is newer.
                    // Recreate below with a fresh Google ID.
                } else {
                    mark_deleted_by_google_id(
                        database,
                        &lookup_id,
                        snapshot.event.updated.as_deref(),
                    )?;
                    continue;
                }
            } else if !local_timestamp_wins(
                parse_utc(&event.updated_at).as_ref(),
                normalized_remote_updated(&snapshot.event).as_ref(),
            ) {
                let fields = convert_google_event(&snapshot.event)?.ok_or_else(|| {
                    "Google returned an event without valid start and end times.".to_owned()
                })?;
                upsert_google_event(database, &snapshot.event, fields)?;
                continue;
            }
        }

        let replacement_needed = snapshot
            .as_ref()
            .is_some_and(|snapshot| snapshot.event.status.as_deref() == Some("cancelled"))
            || (snapshot.is_none()
                && event.google_event_id.is_some()
                && event.last_synced_at.is_some());
        let mut event_id = if replacement_needed {
            pending_replacement_event_id(&event, 0)
        } else {
            lookup_id.clone()
        };
        if replacement_needed {
            // Persist the replacement ID before POST. If the server accepts
            // the create but the response is lost, the next sync can GET this
            // same ID and reconcile instead of creating an orphan duplicate.
            mark_pending_event_for_recreation(database, &event, &event_id)?;
        }
        let mut use_patch = !recreate_missing_remote;
        let mut etag = snapshot.as_ref().and_then(|value| value.etag.clone());

        let calendar = calendar_id.to_owned();
        let (start, end) = if event.all_day {
            (
                GoogleEventDateWrite {
                    date_time: None,
                    date: Some(&event.start_date),
                },
                GoogleEventDateWrite {
                    date_time: None,
                    date: Some(&event.end_date),
                },
            )
        } else {
            (
                GoogleEventDateWrite {
                    date_time: Some(&event.start_at),
                    date: None,
                },
                GoogleEventDateWrite {
                    date_time: Some(&event.end_at),
                    date: None,
                },
            )
        };
        let segments = vec!["calendars", calendar.as_str(), "events"];
        let mut attempts = 0;
        loop {
            attempts += 1;
            let body = GoogleEventWrite {
                id: (!use_patch).then_some(event_id.as_str()),
                summary: &event.title,
                description: if use_patch {
                    Some(event.details.as_deref())
                } else {
                    event.details.as_deref().map(Some)
                },
                location: if use_patch {
                    Some(event.location.as_deref())
                } else {
                    event.location.as_deref().map(Some)
                },
                start: GoogleEventDateWrite {
                    date_time: start.date_time,
                    date: start.date,
                },
                end: GoogleEventDateWrite {
                    date_time: end.date_time,
                    date: end.date,
                },
            };
            let response = if use_patch {
                let id = event_id.clone();
                let segments = vec!["calendars", calendar.as_str(), "events", id.as_str()];
                let request = api.request(reqwest::Method::PATCH, &segments)?;
                let request = request.header(
                    reqwest::header::IF_MATCH,
                    etag.as_deref().ok_or_else(|| {
                        "Google did not return an event version tag. Your local change is still pending; try syncing again.".to_owned()
                    })?,
                );
                request.json(&body).send().await.map_err(|error| {
                    transport_error("Could not update an event in Google Calendar", error)
                })?
            } else {
                api.request(reqwest::Method::POST, &segments)?
                    .json(&body)
                    .send()
                    .await
                    .map_err(|error| {
                        transport_error("Could not add an event to Google Calendar", error)
                    })?
            };
            if response.status().as_u16() == 412 {
                return Err("Google Calendar changed this event during sync. Your local edit is still pending; sync again to review the latest version.".into());
            }
            if !use_patch && response.status().as_u16() == 409 {
                let Some(current) =
                    fetch_google_event_snapshot(api, calendar_id, &event_id).await?
                else {
                    return Err("Google reported an event ID conflict, but the event could not be retrieved. Your local change is still pending.".into());
                };
                if current.event.status.as_deref() == Some("cancelled") {
                    if attempts > 1 {
                        return Err("Google repeatedly rejected the replacement event ID. Your local change is still pending.".into());
                    }
                    event_id = pending_replacement_event_id(&event, 1);
                    mark_pending_event_for_recreation(database, &event, &event_id)?;
                    continue;
                }
                if !local_timestamp_wins(
                    parse_utc(&event.updated_at).as_ref(),
                    normalized_remote_updated(&current.event).as_ref(),
                ) {
                    let fields = convert_google_event(&current.event)?.ok_or_else(|| {
                        "Google returned an event without valid start and end times.".to_owned()
                    })?;
                    upsert_google_event(database, &current.event, fields)?;
                    sent += 1;
                    continue 'pending_events;
                }
                etag = current.etag;
                use_patch = true;
                continue;
            }
            if use_patch && (response.status().as_u16() == 404 || response.status().as_u16() == 410)
            {
                if attempts > 1 {
                    return Err("The Google event disappeared during sync. Your local edit is still pending; sync again to recreate it safely.".into());
                }
                event_id = pending_replacement_event_id(&event, 1);
                mark_pending_event_for_recreation(database, &event, &event_id)?;
                use_patch = false;
                etag = None;
                continue;
            }
            if !response.status().is_success() {
                return Err(response_error(response, "Could not sync a Daymark event").await);
            }
            break;
        }
        mark_pending_event_synced(database, &event, &event_id)?;
        sent += 1;
    }
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::google_auth::{
        GOOGLE_CALENDAR_OPERATION_TEST_LOCK, calendar_event_read_scope_granted,
    };
    use crate::database::migrations::apply_migrations;
    use rusqlite::Connection;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        sync::Mutex,
        thread,
    };

    #[test]
    fn transport_error_does_not_return_sync_token_from_request_url() {
        let request_url = url::Url::parse(
            "https://www.googleapis.com/calendar/v3/events?syncToken=private-sync-token-value",
        )
        .unwrap();
        let error = reqwest::Client::new()
            .get("https://www.googleapis.com/calendar/v3/events")
            .header("x-test", "invalid\nheader")
            .build()
            .unwrap_err()
            .with_url(request_url.clone());

        let displayed = transport_error("Could not sync Google Calendar events", error);
        assert!(!displayed.contains("private-sync-token-value"));
        assert!(!displayed.contains("syncToken"));
        assert!(!displayed.contains(request_url.as_str()));
    }

    #[test]
    fn calendar_sync_and_account_changes_share_one_exclusive_lock() {
        let _test_guard = GOOGLE_CALENDAR_OPERATION_TEST_LOCK.lock().unwrap();
        tauri::async_runtime::block_on(async {
            let sync_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().unwrap();
            assert!(GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().is_err());
            drop(sync_guard);

            let account_change_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
            assert!(GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().is_err());
            drop(account_change_guard);

            assert!(GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().is_ok());
        });
    }

    fn mock_http_server(
        responses: Vec<(u16, &'static str)>,
    ) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let mut requests = Vec::new();
            for (status, body) in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request_line = String::new();
                let mut recorded_request = String::new();
                {
                    let mut reader = BufReader::new(&mut stream);
                    reader.read_line(&mut request_line).unwrap();
                    recorded_request.push_str(&request_line);
                    let mut content_length = 0usize;
                    loop {
                        let mut header = String::new();
                        reader.read_line(&mut header).unwrap();
                        recorded_request.push_str(&header);
                        if header == "\r\n" || header.is_empty() {
                            break;
                        }
                        if let Some((name, value)) = header.split_once(':')
                            && name.eq_ignore_ascii_case("content-length")
                        {
                            content_length = value.trim().parse().unwrap_or(0);
                        }
                    }
                    let mut payload = vec![0; content_length];
                    reader.read_exact(&mut payload).unwrap();
                    if !payload.is_empty() {
                        recorded_request.push_str(std::str::from_utf8(&payload).unwrap());
                    }
                }
                requests.push(recorded_request);
                if status == 0 {
                    // Drop the connection after receiving the request to
                    // simulate a successful remote write with a lost reply.
                    continue;
                }
                let reason = if status == 200 {
                    "OK"
                } else if status == 201 {
                    "Created"
                } else if status == 204 {
                    "No Content"
                } else if status == 404 {
                    "Not Found"
                } else if status == 409 {
                    "Conflict"
                } else if status == 410 {
                    "Gone"
                } else if status == 412 {
                    "Precondition Failed"
                } else {
                    "Error"
                };
                let response = format!(
                    "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(response.as_bytes()).unwrap();
            }
            requests
        });
        (format!("http://{address}/calendar/v3"), server)
    }

    fn test_calendar_database() -> Database {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        Database(Mutex::new(connection))
    }

    #[test]
    fn lists_primary_google_calendar_events_for_the_visible_date_range() {
        let (base, server) = mock_http_server(vec![
            (200, r#"{"id":"user@example.test","primary":true}"#),
            (
                200,
                r#"{"items":[{"id":"meeting-1","summary":"Lecture","description":"Bring notes","location":"Library","start":{"dateTime":"2026-12-13T09:00:00Z"},"end":{"dateTime":"2026-12-13T10:00:00Z"},"status":"confirmed"},{"id":"cancelled-1","summary":"Removed","start":{"dateTime":"2026-12-13T11:00:00Z"},"end":{"dateTime":"2026-12-13T12:00:00Z"},"status":"cancelled"}]}"#,
            ),
        ]);
        let api = CalendarApi::with_base("test-access-token".into(), base).unwrap();
        let start = date_midnight_ms("2026-12-13").unwrap();
        let end = date_midnight_ms("2026-12-14").unwrap();

        let events = tauri::async_runtime::block_on(list_primary_events(&api, start, end)).unwrap();
        let requests = server.join().unwrap();

        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, "primary:meeting-1");
        assert_eq!(events[0].title, "Lecture");
        assert_eq!(events[0].details.as_deref(), Some("Bring notes"));
        assert_eq!(events[0].location.as_deref(), Some("Library"));
        assert_eq!(events[0].source, "google");
        assert!(events[0].synced);
        assert!(requests[0].starts_with("GET /calendar/v3/users/me/calendarList/primary?"));
        assert!(requests[1].starts_with("GET /calendar/v3/calendars/user@example.test/events?"));
        assert!(requests[1].contains("timeMin="));
        assert!(requests[1].contains("timeMax="));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("authorization: bearer test-access-token")
        );
    }

    #[test]
    #[ignore = "live read-only check; requires a Google account connected to Daymark"]
    fn live_google_calendar_events_read_smoke() {
        let _test_guard = GOOGLE_CALENDAR_OPERATION_TEST_LOCK.lock().unwrap();
        let today = Local::now().date_naive();
        let tomorrow = today.succ_opt().expect("the current date has a successor");
        let start = date_midnight_ms(&today.format("%Y-%m-%d").to_string()).unwrap();
        let end = date_midnight_ms(&tomorrow.format("%Y-%m-%d").to_string()).unwrap();

        let (api, events_scope, calendar) = tauri::async_runtime::block_on(async {
            let events_scope = calendar_event_read_scope_granted()?;
            let api = CalendarApi::new(google_access_token().await?)?;
            let response = api
                .request(
                    reqwest::Method::GET,
                    &["users", "me", "calendarList", "primary"],
                )?
                .query(&[("fields", "id,primary,accessRole")])
                .send()
                .await
                .map_err(|error| {
                    transport_error("Could not inspect primary calendar access", error)
                })?;
            if !response.status().is_success() {
                return Err(
                    response_error(response, "Could not inspect primary calendar access").await,
                );
            }
            let calendar: GoogleCalendarListItem = response
                .json()
                .await
                .map_err(|error| transport_error("Google returned an invalid calendar", error))?;
            Ok::<_, String>((api, events_scope, calendar))
        })
        .expect("read-only Google Calendar metadata request should succeed");

        println!(
            "Calendar read-scope present: {}; primary flag: {}; calendar access role: {}. Calendar ID and event details omitted.",
            events_scope.map_or("unknown", |granted| if granted { "yes" } else { "no" }),
            calendar
                .primary
                .map_or("unknown", |primary| if primary { "yes" } else { "no" }),
            calendar.access_role.as_deref().unwrap_or("unknown")
        );

        let events =
            tauri::async_runtime::block_on(async { list_primary_events(&api, start, end).await })
                .expect("read-only Google Calendar request should succeed");

        println!(
            "Read {} Google Calendar event(s) for today; event data omitted.",
            events.len()
        );
    }

    #[test]
    fn resolves_primary_calendar_id_when_google_rejects_the_primary_alias() {
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not Found"}}"#),
            (
                200,
                r#"{"items":[{"id":"user-primary-calendar","primary":true}]}"#,
            ),
            (
                200,
                r#"{"items":[{"id":"meeting-2","summary":"Planning","start":{"dateTime":"2026-12-13T09:00:00Z"},"end":{"dateTime":"2026-12-13T10:00:00Z"}}]}"#,
            ),
        ]);
        let api = CalendarApi::with_base("test-access-token".into(), base).unwrap();
        let start = date_midnight_ms("2026-12-13").unwrap();
        let end = date_midnight_ms("2026-12-14").unwrap();

        let events = tauri::async_runtime::block_on(list_primary_events(&api, start, end)).unwrap();
        let requests = server.join().unwrap();

        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, "primary:meeting-2");
        assert!(requests[0].starts_with("GET /calendar/v3/users/me/calendarList/primary?"));
        assert!(requests[1].starts_with("GET /calendar/v3/users/me/calendarList?"));
        assert!(
            requests[2].starts_with("GET /calendar/v3/calendars/user-primary-calendar/events?")
        );
    }

    #[test]
    fn explains_when_google_returns_no_primary_calendar() {
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not Found"}}"#),
            (200, r#"{"items":[]}"#),
        ]);
        let api = CalendarApi::with_base("test-access-token".into(), base).unwrap();

        let result = tauri::async_runtime::block_on(find_primary_calendar_id(&api));
        let requests = server.join().unwrap();

        assert!(result.unwrap_err().contains("refresh Google permissions"));
        assert!(requests[0].starts_with("GET /calendar/v3/users/me/calendarList/primary?"));
        assert!(requests[1].starts_with("GET /calendar/v3/users/me/calendarList?"));
    }

    #[test]
    fn detached_old_task_event_does_not_block_a_new_schedule_mirror() {
        let database = test_calendar_database();
        let old_id: String;
        {
            let mut connection = database.0.lock().unwrap();
            let transaction = connection.transaction().unwrap();
            transaction
                .execute(
                    "INSERT INTO todo_items (id,date,title,start_time,end_time,completed,created_at,updated_at) VALUES ('task-detached','2026-12-15','Study','09:00','10:00',0,'2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-detached").unwrap();
            old_id = transaction
                .query_row(
                    "SELECT id FROM calendar_events WHERE todo_id='task-detached'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            transaction
                .execute(
                    "UPDATE calendar_events SET todo_id=NULL,source='google',google_event_id='detached-remote-id' WHERE id=?1",
                    [&old_id],
                )
                .unwrap();
            transaction
                .execute(
                    "UPDATE todo_items SET start_time=NULL,end_time=NULL WHERE id='task-detached'",
                    [],
                )
                .unwrap();
            transaction.commit().unwrap();
        }

        {
            let mut connection = database.0.lock().unwrap();
            let transaction = connection.transaction().unwrap();
            transaction
                .execute(
                    "UPDATE todo_items SET start_time='11:00',end_time='12:00' WHERE id='task-detached'",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-detached").unwrap();
            transaction.commit().unwrap();
        }
        let connection = database.0.lock().unwrap();
        let new_id: String = connection
            .query_row(
                "SELECT id FROM calendar_events WHERE todo_id='task-detached' AND source='daymark'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let old_source: String = connection
            .query_row(
                "SELECT source FROM calendar_events WHERE id=?1",
                [&old_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_ne!(new_id, old_id);
        assert!(new_id.starts_with("dmtask"));
        assert_eq!(old_source, "google");
    }

    #[test]
    fn remote_second_occurrence_of_fall_back_time_is_not_mapped_lossily() {
        let date = NaiveDate::from_ymd_opt(2026, 10, 25).unwrap();
        let start_naive = date.and_hms_opt(1, 15, 0).unwrap();
        let end_naive = date.and_hms_opt(1, 45, 0).unwrap();
        let start_result = Local.from_local_datetime(&start_naive);
        let end_result = Local.from_local_datetime(&end_naive);
        let (chrono::LocalResult::Ambiguous(_, _), chrono::LocalResult::Ambiguous(_, _)) =
            (&start_result, &end_result)
        else {
            // On a non-DST local timezone this date has no repeated hour.
            return;
        };
        let start = start_result.latest().unwrap();
        let end = end_result.latest().unwrap();
        let fields = EventFields {
            title: "Folded event".into(),
            details: None,
            location: None,
            start_at: start.to_rfc3339(),
            end_at: end.to_rfc3339(),
            all_day: false,
            start_ms: start.timestamp_millis(),
            end_ms: end.timestamp_millis(),
            start_date: date.format("%Y-%m-%d").to_string(),
            end_date: date.format("%Y-%m-%d").to_string(),
        };

        assert!(todo_schedule_for_event(&fields).is_none());
    }

    #[test]
    fn scheduled_todo_mirror_reuses_its_row_and_tombstones_on_unschedule_or_delete() {
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO todo_items (id,date,title,details,start_time,end_time,completed,created_at,updated_at) VALUES ('task-1','2026-12-15','Read chapter','Biology','09:00','10:00',0,'2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&connection, "task-1").unwrap();
        }
        let (event_id, todo_id, title, start_at, end_at, is_deleted, updated_at): (
            String,
            Option<String>,
            String,
            String,
            String,
            i64,
            String,
        ) = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT id,todo_id,title,start_at,end_at,is_deleted,updated_at FROM calendar_events WHERE todo_id='task-1'",
                [],
                |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?,row.get(6)?)),
            )
            .unwrap();
        assert!(event_id.starts_with("dmtask"));
        assert_eq!(event_id.len(), 38);
        assert_eq!(todo_id.as_deref(), Some("task-1"));
        assert_eq!(title, "Read chapter");
        assert_eq!(start_at, "2026-12-15T09:00:00+00:00");
        assert_eq!(end_at, "2026-12-15T10:00:00+00:00");
        assert_eq!(is_deleted, 0);
        assert!(
            event_id
                .chars()
                .all(|character| character.is_ascii_digit() || ('a'..='v').contains(&character))
        );

        {
            let mut connection = database.0.lock().unwrap();
            let transaction = connection.transaction().unwrap();
            transaction
                .execute(
                    "UPDATE todo_items SET completed=1,updated_at='2026-12-01T08:01:00Z' WHERE id='task-1'",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-1").unwrap();
            transaction.commit().unwrap();
        }
        let after_completion: String = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT updated_at FROM calendar_events WHERE todo_id='task-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(after_completion, updated_at, "completion stays local-only");

        {
            let mut connection = database.0.lock().unwrap();
            let transaction = connection.transaction().unwrap();
            transaction
                .execute(
                    "UPDATE todo_items SET start_time=NULL,end_time=NULL WHERE id='task-1'",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-1").unwrap();
            transaction.commit().unwrap();
        }
        let deleted: i64 = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT is_deleted FROM calendar_events WHERE todo_id='task-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(deleted, 1);

        {
            let mut connection = database.0.lock().unwrap();
            let transaction = connection.transaction().unwrap();
            transaction
                .execute(
                    "UPDATE todo_items SET start_time='09:00',end_time='10:00' WHERE id='task-1'",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-1").unwrap();
            let rescheduled_id: String = transaction
                .query_row(
                    "SELECT id FROM calendar_events WHERE todo_id='task-1' AND is_deleted=0",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(
                rescheduled_id, event_id,
                "linked tombstones revive in place"
            );
            transaction
                .execute("DELETE FROM todo_items WHERE id='task-1'", [])
                .unwrap();
            sync_todo_calendar_event(&transaction, "task-1").unwrap();
            transaction.commit().unwrap();
        }
        let deleted_after_task: i64 = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT is_deleted FROM calendar_events WHERE todo_id='task-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(deleted_after_task, 1);
    }

    #[test]
    fn google_task_calendar_mirror_keeps_its_remote_task_link_during_local_reconciliation() {
        let database = test_calendar_database();
        let task_id = "google:university:essay";
        let event_id = create_local_event(
            &database,
            CreateCalendarEventInput {
                title: "Write essay".into(),
                details: Some("Draft the introduction".into()),
                location: None,
                start_at: "2026-12-15T09:00:00Z".into(),
                end_at: "2026-12-15T10:00:00Z".into(),
                todo_id: Some(task_id.into()),
            },
        )
        .unwrap();

        {
            let connection = database.0.lock().unwrap();
            sync_todo_calendar_event(&connection, task_id).unwrap();
        }
        let connection = database.0.lock().unwrap();
        let (linked_task_id, is_deleted): (Option<String>, i64) = connection
            .query_row(
                "SELECT todo_id,is_deleted FROM calendar_events WHERE id=?1",
                [&event_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(linked_task_id.as_deref(), Some(task_id));
        assert_eq!(is_deleted, 0);
    }

    #[test]
    fn deleting_a_google_task_calendar_block_releases_the_task_link_for_rescheduling() {
        let database = test_calendar_database();
        let task_id = "google:university:essay";
        let input = || CreateCalendarEventInput {
            title: "Write essay".into(),
            details: None,
            location: None,
            start_at: "2026-12-15T09:00:00Z".into(),
            end_at: "2026-12-15T10:00:00Z".into(),
            todo_id: Some(task_id.into()),
        };
        let first_id = create_local_event(&database, input()).unwrap();
        assert!(delete_local_event(&database, &first_id).unwrap());
        let (detached_link, deleted): (Option<String>, i64) = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT todo_id,is_deleted FROM calendar_events WHERE id=?1",
                [&first_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(detached_link, None);
        assert_eq!(deleted, 1);
        let next_id = create_local_event(&database, input()).unwrap();
        assert_ne!(first_id, next_id);
    }

    #[test]
    fn remote_linked_event_edit_updates_task_and_remote_delete_only_clears_schedule() {
        let database = test_calendar_database();
        let id: String;
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO todo_items (id,date,title,details,start_time,end_time,completed,created_at,updated_at) VALUES ('task-remote','2026-12-15','Study','Old notes','09:00','10:00',1,'2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                    [],
                )
                .unwrap();
            sync_todo_calendar_event(&connection, "task-remote").unwrap();
            id = connection
                .query_row(
                    "SELECT id FROM calendar_events WHERE todo_id='task-remote'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            connection
                .execute(
                    "UPDATE calendar_events SET google_event_id=?1,last_synced_at=updated_at WHERE id=?1",
                    [&id],
                )
                .unwrap();
        }
        let remote_updated = (Utc::now() + chrono::Duration::minutes(1)).to_rfc3339();
        let remote = GoogleEvent {
            id: id.clone(),
            summary: Some("Study biology".into()),
            description: Some("Read cell division".into()),
            location: None,
            status: Some("confirmed".into()),
            updated: Some(remote_updated.clone()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-16T11:15:00+00:00".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-16T12:45:00+00:00".into()),
                date: None,
            }),
        };
        upsert_google_event(
            &database,
            &remote,
            convert_google_event(&remote).unwrap().unwrap(),
        )
        .unwrap();
        let task: (String, String, Option<String>, Option<String>, Option<String>, bool) = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT date,title,details,start_time,end_time,completed FROM todo_items WHERE id='task-remote'",
                [],
                |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)),
            )
            .unwrap();
        assert_eq!(
            task,
            (
                "2026-12-16".into(),
                "Study biology".into(),
                Some("Read cell division".into()),
                Some("11:15".into()),
                Some("12:45".into()),
                true
            )
        );

        let deleted_at = (Utc::now() + chrono::Duration::minutes(2)).to_rfc3339();
        assert_eq!(
            mark_deleted_by_google_id(&database, &id, Some(&deleted_at)).unwrap(),
            1
        );
        let task_after_delete: (String, String, Option<String>, Option<String>, Option<String>) = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT date,title,details,start_time,end_time FROM todo_items WHERE id='task-remote'",
                [],
                |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            task_after_delete,
            (
                "2026-12-16".into(),
                "Study biology".into(),
                Some("Read cell division".into()),
                None,
                None
            )
        );
    }

    #[test]
    fn local_event_updates_validate_and_reject_imported_google_rows() {
        let database = test_calendar_database();
        let id = create_local_event(
            &database,
            CreateCalendarEventInput {
                title: "  Planning session  ".into(),
                details: None,
                location: None,
                start_at: "2026-12-15T09:00:00Z".into(),
                end_at: "2026-12-15T10:00:00Z".into(),
                todo_id: None,
            },
        )
        .unwrap();
        update_local_event(
            &database,
            &id,
            CreateCalendarEventInput {
                title: "Planning session moved".into(),
                details: Some("Bring the draft".into()),
                location: Some("Room 4".into()),
                start_at: "2026-12-15T11:00:00Z".into(),
                end_at: "2026-12-15T12:30:00Z".into(),
                todo_id: None,
            },
        )
        .unwrap();
        let connection = database.0.lock().unwrap();
        let row: (String, Option<String>, Option<String>, String, i64, String) = connection
            .query_row(
                "SELECT title,details,location,start_at,start_ms,source FROM calendar_events WHERE id=?1",
                [&id],
                |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)),
            )
            .unwrap();
        assert_eq!(row.0, "Planning session moved");
        assert_eq!(row.1.as_deref(), Some("Bring the draft"));
        assert_eq!(row.2.as_deref(), Some("Room 4"));
        assert_eq!(row.3, "2026-12-15T11:00:00+00:00");
        assert_eq!(
            row.4,
            parse_datetime("2026-12-15T11:00:00Z")
                .unwrap()
                .timestamp_millis()
        );
        assert_eq!(row.5, "daymark");
        drop(connection);

        let invalid = update_local_event(
            &database,
            &id,
            CreateCalendarEventInput {
                title: "Invalid range".into(),
                details: None,
                location: None,
                start_at: "2026-12-15T12:00:00Z".into(),
                end_at: "2026-12-15T11:00:00Z".into(),
                todo_id: None,
            },
        );
        assert!(invalid.unwrap_err().contains("end time must be after"));

        {
            let connection = database.0.lock().unwrap();
            connection.execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,created_at,updated_at) VALUES ('google-only','Imported','2026-12-15T09:00:00Z','2026-12-15T10:00:00Z',0,1,2,'2026-12-15','2026-12-15','remote-google-id','google','now','now')",
                [],
            ).unwrap();
        }
        let imported_edit = update_local_event(
            &database,
            "google-only",
            CreateCalendarEventInput {
                title: "Should not edit imported".into(),
                details: None,
                location: None,
                start_at: "2026-12-15T09:00:00Z".into(),
                end_at: "2026-12-15T10:00:00Z".into(),
                todo_id: None,
            },
        );
        assert!(imported_edit.unwrap_err().contains("no longer editable"));
        assert!(
            delete_local_event(&database, "google-only")
                .unwrap_err()
                .contains("could not be found or deleted")
        );
    }

    #[test]
    fn pending_local_edit_and_delete_win_against_older_google_snapshot_and_retry() {
        let id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"edit-v1\"","summary":"Older Google title","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (200, r#"{"id":"0123456789abcdef0123456789abcdef"}"#),
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"delete-v1\"","summary":"Locally edited","start":{"dateTime":"2026-12-15T11:00:00Z"},"end":{"dateTime":"2026-12-15T12:00:00Z"}}"#,
            ),
            (204, ""),
        ]);
        let api = CalendarApi::with_base("test-token".into(), base).unwrap();
        let database = test_calendar_database();
        let local_updated_at = Utc::now().to_rfc3339();
        let last_synced_at = (Utc::now() - chrono::Duration::hours(1)).to_rfc3339();
        {
            let connection = database.0.lock().unwrap();
            connection.execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Locally edited','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?1,'daymark',0,?2,?3,?4)",
                params![id, last_synced_at, local_updated_at, last_synced_at],
            ).unwrap();
        }
        let older_remote = GoogleEvent {
            id: id.into(),
            summary: Some("Older Google title".into()),
            description: None,
            location: None,
            status: Some("confirmed".into()),
            updated: Some(last_synced_at),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-15T09:00:00Z".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-15T10:00:00Z".into()),
                date: None,
            }),
        };
        upsert_google_event(
            &database,
            &older_remote,
            convert_google_event(&older_remote).unwrap().unwrap(),
        )
        .unwrap();
        {
            let connection = database.0.lock().unwrap();
            let title: String = connection
                .query_row(
                    "SELECT title FROM calendar_events WHERE id=?1",
                    [id],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(title, "Locally edited");
        }
        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap(),
            1
        );
        let updated_row = get_event(&database, id).unwrap();
        assert!(updated_row.synced);
        assert_eq!(updated_row.title, "Locally edited");

        assert!(delete_local_event(&database, id).unwrap());
        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap(),
            1
        );
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, true))
        );
        let requests = server.join().unwrap();
        assert!(requests[0].starts_with(
            "GET /calendar/v3/calendars/daymark-calendar/events/0123456789abcdef0123456789abcdef"
        ));
        assert!(requests[1].starts_with(
            "PATCH /calendar/v3/calendars/daymark-calendar/events/0123456789abcdef0123456789abcdef"
        ));
        assert!(requests[1].contains("\"summary\":\"Locally edited\""));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"edit-v1\"")
        );
        assert!(requests[2].starts_with(
            "GET /calendar/v3/calendars/daymark-calendar/events/0123456789abcdef0123456789abcdef"
        ));
        assert!(requests[3].starts_with(
            "DELETE /calendar/v3/calendars/daymark-calendar/events/0123456789abcdef0123456789abcdef"
        ));
        assert!(
            requests[3]
                .to_ascii_lowercase()
                .contains("if-match: \"delete-v1\"")
        );
    }

    #[test]
    fn deleting_an_unsynced_local_event_queues_a_tombstone_for_its_deterministic_id() {
        let database = test_calendar_database();
        let id = create_local_event(
            &database,
            CreateCalendarEventInput {
                title: "Offline draft".into(),
                details: None,
                location: None,
                start_at: "2026-12-15T09:00:00Z".into(),
                end_at: "2026-12-15T10:00:00Z".into(),
                todo_id: None,
            },
        )
        .unwrap();
        assert!(delete_local_event(&database, &id).unwrap());
        let connection = database.0.lock().unwrap();
        let row: (i64, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT is_deleted,google_event_id,last_synced_at FROM calendar_events WHERE id=?1",
                [&id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(row, (1, None, None));
    }

    #[test]
    fn unsynced_tombstone_with_missing_deterministic_id_is_removed_without_remote_delete() {
        let (base, server) = mock_http_server(vec![(404, r#"{"error":{"message":"Not found"}}"#)]);
        let api = CalendarApi::with_base("test-token".into(), base).unwrap();
        let database = test_calendar_database();
        let id = create_local_event(
            &database,
            CreateCalendarEventInput {
                title: "Offline draft".into(),
                details: None,
                location: None,
                start_at: "2026-12-15T09:00:00Z".into(),
                end_at: "2026-12-15T10:00:00Z".into(),
                todo_id: None,
            },
        )
        .unwrap();
        assert!(delete_local_event(&database, &id).unwrap());

        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar",))
                .unwrap(),
            1
        );
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 1);
        assert!(requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        let connection = database.0.lock().unwrap();
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1",
                [&id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn failed_remote_delete_stays_queued_until_a_later_sync_succeeds() {
        let id = "abcdef0123456789abcdef0123456789";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"delete-v1\"","summary":"Delete retry","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (503, r#"{"error":{"message":"temporarily unavailable"}}"#),
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"delete-v2\"","summary":"Delete retry","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (204, ""),
        ]);
        let api = CalendarApi::with_base("test-token".into(), base).unwrap();
        let database = test_calendar_database();
        let last_synced_at = (Utc::now() - chrono::Duration::hours(1)).to_rfc3339();
        let updated_at = (Utc::now() - chrono::Duration::minutes(50)).to_rfc3339();
        {
            let connection = database.0.lock().unwrap();
            connection.execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Delete retry','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?1,'daymark',0,?2,?3,?4)",
                params![id, last_synced_at, updated_at, last_synced_at],
            ).unwrap();
        }

        assert!(delete_local_event(&database, id).unwrap());
        let first_attempt =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"));
        assert!(
            first_attempt
                .unwrap_err()
                .contains("temporarily unavailable")
        );
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, false))
        );

        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar",))
                .unwrap(),
            1
        );
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, true))
        );
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 4);
        assert!(requests[0].starts_with(
            "GET /calendar/v3/calendars/daymark-calendar/events/abcdef0123456789abcdef0123456789"
        ));
        assert!(requests[1].starts_with(
            "DELETE /calendar/v3/calendars/daymark-calendar/events/abcdef0123456789abcdef0123456789"
        ));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"delete-v1\"")
        );
        assert!(requests[2].starts_with(
            "GET /calendar/v3/calendars/daymark-calendar/events/abcdef0123456789abcdef0123456789"
        ));
        assert!(requests[3].starts_with(
            "DELETE /calendar/v3/calendars/daymark-calendar/events/abcdef0123456789abcdef0123456789"
        ));
        assert!(
            requests[3]
                .to_ascii_lowercase()
                .contains("if-match: \"delete-v2\"")
        );
    }

    #[test]
    fn stale_etag_keeps_a_local_delete_pending_without_deleting_the_newer_google_event() {
        let id = "fedcba9876543210fedcba9876543210";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"fedcba9876543210fedcba9876543210","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"delete-race-v1\"","summary":"Google event","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (412, r#"{"error":{"message":"Precondition Failed"}}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Delete locally','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?1,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:10:00Z','2026-12-01T08:00:00Z')",
                    [id],
                )
                .unwrap();
        }

        assert!(delete_local_event(&database, id).unwrap());
        let error =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap_err();
        assert!(error.contains("changed this event during sync"));
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[1].starts_with(&format!(
            "DELETE /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"delete-race-v1\"")
        );
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, false))
        );
    }

    #[test]
    fn lost_create_reply_then_local_delete_still_removes_the_google_event() {
        let id = "lost-create-id";
        let (base, first_server) =
            mock_http_server(vec![(404, r#"{"error":{"message":"Not found"}}"#), (0, "")]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        database
            .0
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Created remotely, reply lost','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        assert!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar",))
                .is_err()
        );
        let first_requests = first_server.join().unwrap();
        assert_eq!(first_requests.len(), 2);
        assert!(
            first_requests[1].starts_with("POST /calendar/v3/calendars/daymark-calendar/events")
        );
        assert!(first_requests[1].contains(&format!("\"id\":\"{id}\"")));

        assert!(delete_local_event(&database, id).unwrap());
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, false))
        );

        let (retry_base, retry_server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"lost-create-id","status":"confirmed","updated":"2026-12-01T08:05:00Z","etag":"\"created-v1\"","summary":"Created remotely, reply lost","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (204, ""),
        ]);
        let retry_api = CalendarApi::with_base("token".into(), retry_base).unwrap();
        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(
                &retry_api,
                &database,
                "daymark-calendar",
            ))
            .unwrap(),
            1
        );
        let retry_requests = retry_server.join().unwrap();
        assert_eq!(retry_requests.len(), 2);
        assert!(retry_requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert!(retry_requests[1].starts_with(&format!(
            "DELETE /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert!(
            retry_requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"created-v1\"")
        );
        let remaining_rows: i64 = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1",
                [&id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            remaining_rows, 0,
            "confirmed remote deletion removes the local row"
        );
    }

    #[test]
    fn newer_google_edit_wins_a_local_delete_race_and_is_reportable() {
        let id = "fedcba9876543210fedcba9876543210";
        let database = test_calendar_database();
        let last_synced_at = (Utc::now() - chrono::Duration::hours(1)).to_rfc3339();
        {
            let connection = database.0.lock().unwrap();
            connection.execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Calendar event','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?1,'daymark',0,?2,?2,?2)",
                params![id, last_synced_at],
            ).unwrap();
        }
        assert!(delete_local_event(&database, id).unwrap());
        let newer_remote = GoogleEvent {
            id: id.into(),
            summary: Some("Newer Google edit".into()),
            description: None,
            location: None,
            status: Some("confirmed".into()),
            updated: Some((Utc::now() + chrono::Duration::minutes(1)).to_rfc3339()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-15T09:30:00Z".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-15T10:30:00Z".into()),
                date: None,
            }),
        };
        upsert_google_event(
            &database,
            &newer_remote,
            convert_google_event(&newer_remote).unwrap().unwrap(),
        )
        .unwrap();

        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((false, true))
        );
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Newer Google edit");
        assert!(event.synced);
    }

    #[test]
    fn newer_local_edit_survives_a_google_cancellation() {
        let id = "fedcba9876543210fedcba9876543210";
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Newer local edit','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?1,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
        }

        assert_eq!(
            mark_deleted_by_google_id(&database, id, Some("2026-12-01T08:15:00Z")).unwrap(),
            0
        );
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Newer local edit");
        assert!(!event.synced);
        let connection = database.0.lock().unwrap();
        let state: (i64, String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT is_deleted,updated_at,last_synced_at,google_event_id FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(state.0, 0);
        assert_eq!(state.1, "2026-12-01T08:20:00Z");
        assert_eq!(state.2, None);
        assert_ne!(state.3.as_deref(), Some(id));
    }

    #[test]
    fn confirmed_remote_deletion_marks_a_local_tombstone_synced() {
        let id = "fedcba9876543210fedcba9876543210";
        let (base, server) = mock_http_server(vec![(404, r#"{"error":{"message":"Not found"}}"#)]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Deleted local event','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?1,'daymark',1,'2026-12-01T08:00:00Z','2026-12-01T08:10:00Z','2026-12-01T08:00:00Z')",
                    [id],
                )
                .unwrap();
        }

        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap(),
            1
        );
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 1);
        assert!(requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert_eq!(
            local_event_delete_state(&database, id).unwrap(),
            Some((true, true))
        );
    }

    #[test]
    fn missing_google_event_recreation_reuses_its_id_after_a_failed_post() {
        let id = "local-event-row";
        let old_google_id = "old-google-id";
        let (first_base, first_server) =
            mock_http_server(vec![(404, r#"{"error":{"message":"Not found"}}"#), (0, "")]);
        let first_api = CalendarApi::with_base("token".into(), first_base).unwrap();
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Keep this edit','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?2,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    params![id, old_google_id],
                )
                .unwrap();
        }
        assert!(
            tauri::async_runtime::block_on(push_local_events(
                &first_api,
                &database,
                "daymark-calendar"
            ))
            .is_err()
        );
        let first_requests = first_server.join().unwrap();
        assert!(first_requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{old_google_id}"
        )));
        assert!(
            first_requests[1].starts_with("POST /calendar/v3/calendars/daymark-calendar/events")
        );
        let replacement_id: String = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        assert_ne!(replacement_id, old_google_id);
        assert!(first_requests[1].contains(&format!("\"id\":\"{replacement_id}\"")));

        let (retry_base, retry_server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not found"}}"#),
            (200, r#"{"id":"created"}"#),
        ]);
        let retry_api = CalendarApi::with_base("token".into(), retry_base).unwrap();
        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(
                &retry_api,
                &database,
                "daymark-calendar"
            ))
            .unwrap(),
            1
        );
        let retry_requests = retry_server.join().unwrap();
        assert_eq!(retry_requests.len(), 2);
        assert!(retry_requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{replacement_id}"
        )));
        assert!(
            retry_requests[1].starts_with("POST /calendar/v3/calendars/daymark-calendar/events")
        );
        assert!(retry_requests[1].contains(&format!("\"id\":\"{replacement_id}\"")));
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Keep this edit");
        assert_eq!(
            event.google_event_id.as_deref(),
            Some(replacement_id.as_str())
        );
        assert!(event.synced);
    }

    #[test]
    fn restored_unsynced_event_creates_missing_google_event_with_its_retained_id() {
        let local_id = "restored-local-row";
        let remote_id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not found"}}"#),
            (
                201,
                r#"{"id":"0123456789abcdef0123456789abcdef","updated":"2026-12-01T08:05:00Z","etag":"\"created-v1\""}"#,
            ),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        database
            .0
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Restored event','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?2,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:00:00Z',NULL)",
                params![local_id, remote_id],
            )
            .unwrap();

        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap(),
            1
        );

        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[0].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark-calendar/events/{remote_id}"
        )));
        assert!(requests[1].starts_with("POST /calendar/v3/calendars/daymark-calendar/events"));
        assert!(requests[1].contains(&format!("\"id\":\"{remote_id}\"")));
        let event = get_event(&database, local_id).unwrap();
        assert_eq!(event.google_event_id.as_deref(), Some(remote_id));
        assert!(event.synced);
    }

    fn pending_daymark_with_imported_google_copy() -> Database {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let id = "0123456789abcdef0123456789abcdef";
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Daymark meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('legacy-google-copy','Google meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01',?1,'google',0,'2026-12-01T08:00:00Z','2026-12-01T08:05:00Z','2026-12-01T08:05:00Z')",
                [id],
            )
            .unwrap();
        Database(Mutex::new(connection))
    }

    #[test]
    fn calendar_events_migration_is_persistent_and_idempotent() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        apply_migrations(&connection).unwrap();
        let version: i64 = connection
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(version, 12);
        let columns: i64 = connection.query_row("SELECT COUNT(*) FROM pragma_table_info('calendar_events') WHERE name IN ('title','start_at','google_event_id','source')", [], |row| row.get(0)).unwrap();
        assert_eq!(columns, 4);
    }

    #[test]
    fn converts_google_timed_events_to_local_calendar_dates() {
        let event = GoogleEvent {
            id: "remote".into(),
            summary: Some("Meeting".into()),
            description: None,
            location: None,
            status: None,
            updated: None,
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-01T09:00:00+00:00".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-01T10:00:00+00:00".into()),
                date: None,
            }),
        };
        let mapped = convert_google_event(&event).unwrap().unwrap();
        assert_eq!(mapped.title, "Meeting");
        assert_eq!(
            mapped.start_date,
            event.start.unwrap().date_time.unwrap()[..10]
        );
        assert_eq!(mapped.end_ms - mapped.start_ms, 60 * 60 * 1000);
    }

    #[test]
    fn converts_all_day_events_using_end_exclusive_dates() {
        let event = GoogleEvent {
            id: "all-day".into(),
            summary: Some("Holiday".into()),
            description: None,
            location: None,
            status: None,
            updated: None,
            etag: None,
            start: Some(GoogleEventDate {
                date_time: None,
                date: Some("2026-12-01".into()),
            }),
            end: Some(GoogleEventDate {
                date_time: None,
                date: Some("2026-12-02".into()),
            }),
        };
        let mapped = convert_google_event(&event).unwrap().unwrap();
        assert!(mapped.all_day);
        assert_eq!(mapped.start_date, "2026-12-01");
        assert_eq!(mapped.end_date, "2026-12-02");
    }

    #[test]
    fn matching_google_id_with_newer_remote_timestamp_updates_pending_daymark_event() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let collision_id = "0123456789abcdef0123456789abcdef";
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Local note','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [collision_id],
            )
            .unwrap();
        let database = crate::database::Database(Mutex::new(connection));
        let remote = GoogleEvent {
            id: collision_id.to_owned(),
            summary: Some("Remote event".into()),
            description: None,
            location: None,
            status: None,
            updated: Some("2026-12-01T08:30:00Z".into()),
            etag: None,
            start: None,
            end: None,
        };
        let fields = EventFields {
            title: "Remote event".into(),
            details: None,
            location: None,
            start_at: "2026-12-01T11:00:00+00:00".into(),
            end_at: "2026-12-01T12:00:00+00:00".into(),
            all_day: false,
            start_ms: 1796122800000,
            end_ms: 1796126400000,
            start_date: "2026-12-01".into(),
            end_date: "2026-12-01".into(),
        };

        upsert_google_event(&database, &remote, fields).unwrap();

        let connection = database.0.lock().unwrap();
        let local: (String, Option<String>, String, i64, Option<String>) = connection
            .query_row(
                "SELECT title,google_event_id,source,start_ms,last_synced_at FROM calendar_events WHERE id=?1",
                [collision_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(local.0, "Remote event");
        assert_eq!(local.1.as_deref(), Some(collision_id));
        assert_eq!(local.2, "daymark");
        assert_eq!(local.3, 1796122800000);
        assert_eq!(local.4.as_deref(), Some("2026-12-01T08:30:00+00:00"));
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [collision_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(row_count, 1);
    }

    #[test]
    fn matching_google_id_uses_google_on_equal_timestamp_conflict() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let id = "0123456789abcdef0123456789abcdef";
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Local tie title','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:30:00+00:00')",
                [id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));
        let remote = GoogleEvent {
            id: id.into(),
            summary: Some("Google tie title".into()),
            description: None,
            location: None,
            status: None,
            updated: Some("2026-12-01T08:30:00Z".into()),
            etag: None,
            start: None,
            end: None,
        };
        let fields = EventFields {
            title: "Google tie title".into(),
            details: None,
            location: None,
            start_at: "2026-12-01T11:00:00+00:00".into(),
            end_at: "2026-12-01T12:00:00+00:00".into(),
            all_day: false,
            start_ms: 1796122800000,
            end_ms: 1796126400000,
            start_date: "2026-12-01".into(),
            end_date: "2026-12-01".into(),
        };

        upsert_google_event(&database, &remote, fields).unwrap();

        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let row: (String, String, Option<String>, i64, Option<String>) = connection
            .query_row(
                "SELECT title,source,google_event_id,start_ms,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(row_count, 1);
        assert_eq!(row.0, "Google tie title");
        assert_eq!(row.1, "daymark");
        assert_eq!(row.2.as_deref(), Some(id));
        assert_eq!(row.3, 1796122800000);
        assert_eq!(row.4.as_deref(), Some("2026-12-01T08:30:00+00:00"));
    }

    #[test]
    fn reconnect_reuses_previously_synced_daymark_event_on_repeated_syncs() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let event_id = "0123456789abcdef0123456789abcdef";
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at,last_synced_at) VALUES (?1,'Original title','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z','2026-12-01T08:05:00Z')",
                [event_id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));
        {
            let connection = database.0.lock().unwrap();
            let sql = format!("SELECT {EVENT_COLUMNS} FROM calendar_events WHERE id=?1");
            let detached = connection
                .query_row(&sql, [event_id], row_to_event)
                .unwrap();
            assert!(!detached.synced);
        }
        let remote = GoogleEvent {
            id: event_id.into(),
            summary: Some("Edited while disconnected".into()),
            description: Some("Keep this event attached to its Daymark row".into()),
            location: None,
            status: Some("confirmed".into()),
            updated: Some("2026-12-01T11:00:00Z".into()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-01T11:30:00+00:00".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-01T12:30:00+00:00".into()),
                date: None,
            }),
        };
        let fields = convert_google_event(&remote).unwrap().unwrap();

        upsert_google_event(&database, &remote, fields).unwrap();
        let fields = convert_google_event(&remote).unwrap().unwrap();
        upsert_google_event(&database, &remote, fields).unwrap();

        let api = CalendarApi::with_base("test-token".into(), "http://127.0.0.1:1".into()).unwrap();
        for _ in 0..2 {
            let sent = tauri::async_runtime::block_on(push_local_events(
                &api,
                &database,
                "daymark-calendar",
            ))
            .unwrap();
            assert_eq!(sent, 0);
        }

        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [event_id],
                |row| row.get(0),
            )
            .unwrap();
        let row: (String, String, String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT id,title,source,google_event_id,last_synced_at FROM calendar_events WHERE id=?1",
                [event_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();

        assert_eq!(row_count, 1);
        assert_eq!(row.0, event_id);
        assert_eq!(row.1, "Edited while disconnected");
        assert_eq!(row.2, "daymark");
        assert_eq!(row.3.as_deref(), Some(event_id));
        assert_eq!(row.4.as_deref(), Some("2026-12-01T11:00:00Z"));
    }

    #[test]
    fn reconnect_recovers_pending_local_event_after_interrupted_google_insert() {
        let id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![(
            200,
            r#"{"items":[{"id":"0123456789abcdef0123456789abcdef","summary":"Recovered meeting","updated":"2026-12-01T08:05:00Z","start":{"dateTime":"2026-12-01T09:00:00Z"},"end":{"dateTime":"2026-12-01T10:00:00Z"}}],"nextSyncToken":"reconnect-token"}"#,
        )]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Recovered meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('legacy-google-copy','Recovered meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01',?1,'google',0,'2026-12-01T08:00:00Z','2026-12-01T08:05:00Z','2026-12-01T08:05:00Z')",
                [id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let (events, next_sync_token, full_snapshot) =
            tauri::async_runtime::block_on(fetch_changes(&api, "daymark-calendar", None)).unwrap();
        assert!(full_snapshot);
        assert_eq!(next_sync_token.as_deref(), Some("reconnect-token"));
        for remote in &events {
            if let Some(fields) = convert_google_event(remote).unwrap() {
                upsert_google_event(&database, remote, fields).unwrap();
            }
        }
        {
            let connection = database.0.lock().unwrap();
            let linkage: (i64, Option<String>) = connection
                .query_row(
                    "SELECT COUNT(*),google_event_id FROM calendar_events WHERE id=?1",
                    [id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap();
            assert_eq!(linkage, (1, Some(id.to_owned())));
        }
        save_calendar_state(&database, "daymark-calendar", next_sync_token.as_deref()).unwrap();

        // A normal post-snapshot sync retries pending rows. The recovered row
        // must already be linked, so it makes no duplicate POST.
        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();
        let requests = server.join().unwrap();

        assert_eq!(sent, 0);
        assert_eq!(requests.len(), 1);
        assert!(requests[0].starts_with("GET /calendar/v3/calendars/daymark-calendar/events"));
        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let row: (String, String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT id,source,google_event_id,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(row_count, 1);
        assert_eq!(row.0, id);
        assert_eq!(row.1, "daymark");
        assert_eq!(row.2.as_deref(), Some(id));
        assert_eq!(row.3.as_deref(), Some("2026-12-01T08:05:00+00:00"));
    }

    #[test]
    fn reconnect_duplicate_cleanup_rolls_back_if_daymark_rebind_fails() {
        let id = "0123456789abcdef0123456789abcdef";
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Pending meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('legacy-google-copy','Pending meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01',?1,'google',0,'2026-12-01T08:00:00Z','2026-12-01T08:05:00Z','2026-12-01T08:05:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute_batch(
                "CREATE TRIGGER fail_daymark_rebind BEFORE UPDATE ON calendar_events WHEN OLD.id='0123456789abcdef0123456789abcdef' BEGIN SELECT RAISE(ABORT, 'test rebind failure'); END;",
            )
            .unwrap();
        let database = Database(Mutex::new(connection));
        let remote = GoogleEvent {
            id: id.to_owned(),
            summary: Some("Newer remote title".into()),
            description: None,
            location: None,
            status: None,
            updated: Some("2026-12-01T08:10:00Z".into()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-01T09:00:00Z".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-01T10:00:00Z".into()),
                date: None,
            }),
        };
        let fields = convert_google_event(&remote).unwrap().unwrap();

        assert!(upsert_google_event(&database, &remote, fields).is_err());

        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM calendar_events", [], |row| row.get(0))
            .unwrap();
        let pending_google_id: Option<String> = connection
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let old_copy: Option<String> = connection
            .query_row(
                "SELECT google_event_id FROM calendar_events WHERE id='legacy-google-copy' AND source='google'",
                [],
                |row| row.get(0),
            )
            .optional()
            .unwrap();
        assert_eq!(row_count, 2);
        assert_eq!(pending_google_id, None);
        assert_eq!(old_copy.as_deref(), Some(id));
    }

    #[test]
    fn retry_repairs_persisted_google_duplicate_without_another_snapshot() {
        let id = "0123456789abcdef0123456789abcdef";
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Recovered meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('legacy-google-copy','Recovered meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01',?1,'google',0,'2026-12-01T08:00:00Z','2026-12-01T08:05:00Z','2026-12-01T08:05:00Z')",
                [id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));
        let api = CalendarApi::with_base("token".into(), "http://127.0.0.1:1".into()).unwrap();

        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();

        assert_eq!(sent, 0);
        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let row: (String, String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT id,source,google_event_id,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(row_count, 1);
        assert_eq!(row.0, id);
        assert_eq!(row.1, "daymark");
        assert_eq!(row.2.as_deref(), Some(id));
        assert_eq!(row.3.as_deref(), Some("2026-12-01T08:05:00+00:00"));
    }

    #[test]
    fn live_cancellation_marks_detached_daymark_event_deleted_without_posting() {
        let id = "0123456789abcdef0123456789abcdef";
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Canceled meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));
        let api = CalendarApi::with_base("token".into(), "http://127.0.0.1:1".into()).unwrap();

        assert_eq!(
            mark_deleted_by_google_id(&database, id, Some("2026-12-01T08:10:00Z")).unwrap(),
            1
        );
        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();

        assert_eq!(sent, 0);
        let connection = database.0.lock().unwrap();
        let row: (String, Option<String>, i64, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT source,google_event_id,is_deleted,updated_at,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(row.0, "daymark");
        assert_eq!(row.1.as_deref(), Some(id));
        assert_eq!(row.2, 1);
        assert_eq!(row.3.as_deref(), Some("2026-12-01T08:10:00+00:00"));
        assert_eq!(row.4.as_deref(), Some("2026-12-01T08:10:00+00:00"));
    }

    #[test]
    fn pre_push_reconciles_persisted_cancellation_tombstone_without_resurrection() {
        let id = "0123456789abcdef0123456789abcdef";
        let database = pending_daymark_with_imported_google_copy();
        database
            .0
            .lock()
            .unwrap()
            .execute(
                "UPDATE calendar_events SET is_deleted=1,updated_at='2026-12-01T08:10:00Z',last_synced_at='2026-12-01T08:10:05Z' WHERE id='legacy-google-copy' AND source='google'",
                [],
            )
            .unwrap();
        let api = CalendarApi::with_base("token".into(), "http://127.0.0.1:1".into()).unwrap();

        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();

        assert_eq!(sent, 0);
        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let row: (String, Option<String>, i64, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT source,google_event_id,is_deleted,updated_at,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(row_count, 1);
        assert_eq!(row.0, "daymark");
        assert_eq!(row.1.as_deref(), Some(id));
        assert_eq!(row.2, 1);
        assert_eq!(row.3.as_deref(), Some("2026-12-01T08:10:00Z"));
        assert_eq!(row.4.as_deref(), Some("2026-12-01T08:10:05Z"));
    }

    #[test]
    fn pre_push_reconciles_full_snapshot_missing_event_tombstone() {
        let id = "0123456789abcdef0123456789abcdef";
        let database = pending_daymark_with_imported_google_copy();
        assert_eq!(
            remove_missing_google_events(&database, &std::collections::HashSet::new()).unwrap(),
            1
        );
        let timestamps: (String, Option<String>) = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT updated_at,last_synced_at FROM calendar_events WHERE id='legacy-google-copy'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        let api = CalendarApi::with_base("token".into(), "http://127.0.0.1:1".into()).unwrap();

        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();

        assert_eq!(sent, 0);
        let connection = database.0.lock().unwrap();
        let row: (String, Option<String>, i64, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT source,google_event_id,is_deleted,updated_at,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(row.0, "daymark");
        assert_eq!(row.1.as_deref(), Some(id));
        assert_eq!(row.2, 1);
        assert_eq!(row.3, Some(timestamps.0));
        assert_eq!(row.4, timestamps.1);
    }

    #[test]
    fn full_snapshot_omission_keeps_a_pending_daymark_edit_for_recreation() {
        let id = "0123456789abcdef0123456789abcdef";
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'New local edit','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?1,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
        }

        assert_eq!(
            remove_missing_google_events(&database, &std::collections::HashSet::new()).unwrap(),
            0
        );
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "New local edit");
        assert!(!event.synced);
        let connection = database.0.lock().unwrap();
        let is_deleted: i64 = connection
            .query_row(
                "SELECT is_deleted FROM calendar_events WHERE id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(is_deleted, 0);
    }

    #[test]
    fn deleted_google_duplicate_does_not_discard_a_newer_local_edit() {
        let id = "0123456789abcdef0123456789abcdef";
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Keep newer Daymark edit','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15','daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES ('legacy-google-copy','Deleted Google copy','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15',?1,'google',1,'2026-12-01T08:00:00Z','2026-12-01T08:15:00Z','2026-12-01T08:15:00Z')",
                    [id],
                )
                .unwrap();
        }

        reconcile_persisted_google_duplicates(&database).unwrap();

        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Keep newer Daymark edit");
        assert!(!event.synced);
        assert_eq!(event.google_event_id.as_deref(), Some(id));
        let connection = database.0.lock().unwrap();
        let is_deleted: i64 = connection
            .query_row(
                "SELECT is_deleted FROM calendar_events WHERE id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(is_deleted, 0);
        let deleted_copy_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id='legacy-google-copy'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(deleted_copy_count, 0);
    }

    #[test]
    fn mark_pending_event_synced_does_not_acknowledge_a_concurrent_edit() {
        let id = "0123456789abcdef0123456789abcdef";
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,is_deleted,created_at,updated_at) VALUES (?1,'Before sync','2026-12-15T09:00:00+00:00','2026-12-15T10:00:00+00:00',0,1797325200000,1797328800000,'2026-12-15','2026-12-15','daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
        }
        let pending = pending_local_events(&database).unwrap().remove(0);
        database
            .0
            .lock()
            .unwrap()
            .execute(
                "UPDATE calendar_events SET title='Edited during sync',updated_at='2026-12-01T08:20:00Z' WHERE id=?1",
                [id],
            )
            .unwrap();

        assert!(mark_pending_event_synced(&database, &pending, id).is_err());
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Edited during sync");
        assert!(!event.synced);
        assert_eq!(event.google_event_id.as_deref(), None);
    }

    #[test]
    fn stale_etag_keeps_the_local_edit_pending_without_overwriting_google() {
        let id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"race-v1\"","summary":"Older Google title","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (412, r#"{"error":{"message":"Precondition Failed"}}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Keep my local edit','2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?1,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
        }

        let error =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap_err();
        assert!(error.contains("changed this event during sync"));
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[1].starts_with(&format!(
            "PATCH /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"race-v1\"")
        );
        let event = get_event(&database, id).unwrap();
        assert_eq!(event.title, "Keep my local edit");
        assert!(!event.synced);
    }

    #[test]
    fn event_edit_uses_conditional_patch_and_leaves_unmanaged_google_fields_untouched() {
        let id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed","updated":"2026-12-01T08:00:00Z","etag":"\"preserve-v1\"","summary":"Older title","description":"Google description","location":"Room 8","start":{"dateTime":"2026-12-15T09:00:00Z"},"end":{"dateTime":"2026-12-15T10:00:00Z"}}"#,
            ),
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed"}"#,
            ),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let database = test_calendar_database();
        {
            let connection = database.0.lock().unwrap();
            connection
                .execute(
                    "INSERT INTO calendar_events (id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,'Updated title',NULL,NULL,'2026-12-15T11:00:00+00:00','2026-12-15T12:00:00+00:00',0,1797332400000,1797336000000,'2026-12-15','2026-12-15',?1,'daymark',0,'2026-12-01T08:00:00Z','2026-12-01T08:20:00Z','2026-12-01T08:10:00Z')",
                    [id],
                )
                .unwrap();
        }

        assert_eq!(
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar",))
                .unwrap(),
            1
        );
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[1].starts_with(&format!(
            "PATCH /calendar/v3/calendars/daymark-calendar/events/{id}"
        )));
        assert!(
            requests[1]
                .to_ascii_lowercase()
                .contains("if-match: \"preserve-v1\"")
        );
        let request_body = requests[1].split("\r\n\r\n").nth(1).unwrap();
        let body: serde_json::Value = serde_json::from_str(request_body).unwrap();
        assert_eq!(body["summary"], "Updated title");
        assert!(body["description"].is_null());
        assert!(body["location"].is_null());
        assert!(body.get("attendees").is_none());
        assert!(body.get("reminders").is_none());
        assert!(body.get("extendedProperties").is_none());
        assert!(body.get("recurrence").is_none());
        assert!(body.get("id").is_none());
    }

    #[test]
    fn reconnect_keeps_newer_local_edit_and_patches_it_to_google() {
        let id = "0123456789abcdef0123456789abcdef";
        let retained_marker_id = "abcdef0123456789abcdef0123456789";
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"items":[{"id":"0123456789abcdef0123456789abcdef","summary":"Old Google title","updated":"2026-12-01T08:05:00Z","start":{"dateTime":"2026-12-01T09:00:00Z"},"end":{"dateTime":"2026-12-01T10:00:00Z"}},{"id":"abcdef0123456789abcdef0123456789","summary":"Old Google title for marked row","updated":"2026-12-01T08:05:00Z","start":{"dateTime":"2026-12-01T10:00:00Z"},"end":{"dateTime":"2026-12-01T11:00:00Z"}}],"nextSyncToken":"reconnect-token"}"#,
            ),
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed","updated":"2026-12-01T08:05:00Z","etag":"\"reconnect-v1\"","summary":"Old Google title","start":{"dateTime":"2026-12-01T09:00:00Z"},"end":{"dateTime":"2026-12-01T10:00:00Z"}}"#,
            ),
            (
                200,
                r#"{"id":"0123456789abcdef0123456789abcdef","status":"confirmed"}"#,
            ),
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed","updated":"2026-12-01T08:05:00Z","etag":"\"reconnect-v2\"","summary":"Old Google title for marked row","start":{"dateTime":"2026-12-01T10:00:00Z"},"end":{"dateTime":"2026-12-01T11:00:00Z"}}"#,
            ),
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed"}"#,
            ),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Newer local title','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:10:00Z')",
                [id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at,last_synced_at) VALUES (?1,'Newer local title for marked row','2026-12-01T10:00:00+00:00','2026-12-01T11:00:00+00:00',0,1796119200000,1796122800000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:10:00Z','2026-12-01T08:00:00Z')",
                [retained_marker_id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let (events, sync_token, full_snapshot) =
            tauri::async_runtime::block_on(fetch_changes(&api, "daymark-calendar", None)).unwrap();
        assert!(full_snapshot);
        for remote in &events {
            if let Some(fields) = convert_google_event(remote).unwrap() {
                upsert_google_event(&database, remote, fields).unwrap();
            }
        }
        save_calendar_state(&database, "daymark-calendar", sync_token.as_deref()).unwrap();
        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();
        let requests = server.join().unwrap();

        assert_eq!(sent, 2);
        assert_eq!(requests.len(), 5);
        assert!(requests[0].starts_with("GET /calendar/v3/calendars/daymark-calendar/events"));
        let patch_requests = requests
            .iter()
            .filter(|request| {
                request.starts_with("PATCH /calendar/v3/calendars/daymark-calendar/events/")
            })
            .collect::<Vec<_>>();
        assert_eq!(patch_requests.len(), 2);
        assert!(
            patch_requests
                .iter()
                .all(|request| { request.to_ascii_lowercase().contains("if-match: ") })
        );
        assert!(
            patch_requests
                .iter()
                .any(|request| request.contains(&format!("/events/{id}")))
        );
        assert!(
            patch_requests
                .iter()
                .any(|request| request.contains(&format!("/events/{retained_marker_id}")))
        );
        let requests_text = patch_requests
            .iter()
            .map(|request| request.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(requests_text.contains("\"summary\":\"Newer local title\""));
        assert!(requests_text.contains("\"summary\":\"Newer local title for marked row\""));
        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='daymark' AND google_event_id IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let local: (String, String, Option<String>) = connection
            .query_row(
                "SELECT title,source,google_event_id FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        let retained: (String, String, Option<String>) = connection
            .query_row(
                "SELECT title,source,google_event_id FROM calendar_events WHERE id=?1",
                [retained_marker_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(row_count, 2);
        assert_eq!(local.0, "Newer local title");
        assert_eq!(local.1, "daymark");
        assert_eq!(local.2.as_deref(), Some(id));
        assert_eq!(retained.0, "Newer local title for marked row");
        assert_eq!(retained.1, "daymark");
        assert_eq!(retained.2.as_deref(), Some(retained_marker_id));
    }

    #[test]
    fn reconnect_applies_newer_google_edit_without_duplicate_push() {
        let id = "0123456789abcdef0123456789abcdef";
        let (base, server) = mock_http_server(vec![(
            200,
            r#"{"items":[{"id":"0123456789abcdef0123456789abcdef","summary":"Newer Google title","updated":"2026-12-01T08:10:00Z","start":{"dateTime":"2026-12-01T09:30:00Z"},"end":{"dateTime":"2026-12-01T10:30:00Z"}}],"nextSyncToken":"reconnect-token"}"#,
        )]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Older local title','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:05:00Z')",
                [id],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let (events, sync_token, full_snapshot) =
            tauri::async_runtime::block_on(fetch_changes(&api, "daymark-calendar", None)).unwrap();
        assert!(full_snapshot);
        for remote in &events {
            if let Some(fields) = convert_google_event(remote).unwrap() {
                upsert_google_event(&database, remote, fields).unwrap();
            }
        }
        save_calendar_state(&database, "daymark-calendar", sync_token.as_deref()).unwrap();
        let sent =
            tauri::async_runtime::block_on(push_local_events(&api, &database, "daymark-calendar"))
                .unwrap();
        let requests = server.join().unwrap();

        assert_eq!(sent, 0);
        assert_eq!(requests.len(), 1);
        let connection = database.0.lock().unwrap();
        let row_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE id=?1 OR google_event_id=?1",
                [id],
                |row| row.get(0),
            )
            .unwrap();
        let local: (String, String, Option<String>, Option<String>, i64) = connection
            .query_row(
                "SELECT title,source,google_event_id,last_synced_at,start_ms FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(row_count, 1);
        assert_eq!(local.0, "Newer Google title");
        assert_eq!(local.1, "daymark");
        assert_eq!(local.2.as_deref(), Some(id));
        assert_eq!(local.3.as_deref(), Some("2026-12-01T08:10:00+00:00"));
        assert_eq!(local.4, 1796117400000);
    }

    #[test]
    fn imports_long_remote_events_and_truncates_fields_safely() {
        let title = "M".repeat(200);
        let event = GoogleEvent {
            id: "long-event".into(),
            summary: Some(title),
            description: Some("D".repeat(2100)),
            location: Some("L".repeat(400)),
            status: None,
            updated: None,
            etag: None,
            start: Some(GoogleEventDate {
                date_time: None,
                date: Some("2026-01-01".into()),
            }),
            end: Some(GoogleEventDate {
                date_time: None,
                date: Some("2026-03-01".into()),
            }),
        };
        let mapped = convert_google_event(&event).unwrap().unwrap();
        assert_eq!(mapped.title.chars().count(), 160);
        assert_eq!(mapped.details.as_deref().unwrap().chars().count(), 2000);
        assert_eq!(mapped.location.as_deref().unwrap().chars().count(), 300);
        assert_eq!(mapped.start_date, "2026-01-01");
        assert_eq!(mapped.end_date, "2026-03-01");
    }

    #[test]
    fn skips_malformed_remote_event_without_failing_the_sync_batch() {
        let event = GoogleEvent {
            id: "malformed".into(),
            summary: Some("Broken event".into()),
            description: None,
            location: None,
            status: None,
            updated: None,
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("not-an-rfc3339-date".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("also-invalid".into()),
                date: None,
            }),
        };
        assert!(convert_google_event(&event).unwrap().is_none());
    }

    #[test]
    fn rejects_invalid_or_zero_length_events() {
        assert!(validate_span(10, 10).is_err());
        assert!(validate_span(10, 9).is_err());
    }

    #[test]
    fn create_reports_the_persisted_event_sync_state() {
        assert!(create_sync_error(true, 1).is_none());
        assert!(create_sync_error(true, 0).is_none());
        assert!(
            create_sync_error(false, 0)
                .unwrap()
                .contains("Google has not confirmed")
        );
        assert!(
            create_sync_error(false, 1)
                .unwrap()
                .contains("sync is still pending")
        );
    }

    #[test]
    fn deletion_reports_success_when_sync_removed_the_tombstone() {
        let result = delete_result_from_state(None);

        assert!(result.deleted);
        assert!(result.remote_event);
        assert!(result.synced);
        assert!(result.sync_error.is_none());
    }

    #[test]
    fn offline_google_push_keeps_local_event_pending_for_retry() {
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not found"}}"#),
            (503, r#"{"error":{"message":"Offline"}}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES ('offline-event','Pending meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let error = tauri::async_runtime::block_on(push_local_events(
            &api,
            &database,
            "daymark@group.calendar.google.com",
        ))
        .unwrap_err();
        let requests = server.join().unwrap();
        let connection = database.0.lock().unwrap();
        let state: (Option<String>, Option<String>, i64) = connection
            .query_row(
                "SELECT google_event_id,last_synced_at,is_deleted FROM calendar_events WHERE id='offline-event'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();

        assert!(error.contains("Could not sync a Daymark event"));
        assert_eq!(requests.len(), 2);
        assert!(requests[0].starts_with(
            "GET /calendar/v3/calendars/daymark@group.calendar.google.com/events/offline-event"
        ));
        assert!(
            requests[1].starts_with(
                "POST /calendar/v3/calendars/daymark@group.calendar.google.com/events"
            )
        );
        assert_eq!(state, (None, None, 0));
    }

    #[test]
    fn remote_event_edits_update_existing_row_and_cancellations_soft_delete_it() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let database = Database(Mutex::new(connection));
        let original = GoogleEvent {
            id: "remote-calendar-event".into(),
            summary: Some("Original meeting".into()),
            description: Some("Initial details".into()),
            location: None,
            status: Some("confirmed".into()),
            updated: Some("2026-12-01T08:00:00Z".into()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-01T09:00:00+00:00".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-01T10:00:00+00:00".into()),
                date: None,
            }),
        };
        upsert_google_event(
            &database,
            &original,
            convert_google_event(&original).unwrap().unwrap(),
        )
        .unwrap();
        let first_local_id: String = database
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM calendar_events WHERE google_event_id=?1",
                [&original.id],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(
            mark_deleted_by_google_id(&database, &original.id, None).unwrap(),
            1
        );
        assert_eq!(
            mark_deleted_by_google_id(&database, &original.id, None).unwrap(),
            0
        );

        let edited = GoogleEvent {
            summary: Some("Edited meeting".into()),
            description: Some("Updated details".into()),
            updated: Some("2026-12-01T11:00:00Z".into()),
            etag: None,
            start: Some(GoogleEventDate {
                date_time: Some("2026-12-01T11:30:00+00:00".into()),
                date: None,
            }),
            end: Some(GoogleEventDate {
                date_time: Some("2026-12-01T12:30:00+00:00".into()),
                date: None,
            }),
            ..original.clone()
        };
        upsert_google_event(
            &database,
            &edited,
            convert_google_event(&edited).unwrap().unwrap(),
        )
        .unwrap();

        let connection = database.0.lock().unwrap();
        let (count, local_id, title, details, start_ms, is_deleted): (
            i64,
            String,
            String,
            Option<String>,
            i64,
            i64,
        ) = connection
            .query_row(
                "SELECT COUNT(*),id,title,details,start_ms,is_deleted FROM calendar_events WHERE google_event_id=?1",
                [&original.id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?)),
            )
            .unwrap();

        assert_eq!(count, 1);
        assert_eq!(local_id, first_local_id);
        assert_eq!(title, "Edited meeting");
        assert_eq!(details.as_deref(), Some("Updated details"));
        assert_eq!(
            start_ms,
            DateTime::parse_from_rfc3339("2026-12-01T11:30:00+00:00")
                .unwrap()
                .timestamp_millis()
        );
        assert_eq!(is_deleted, 0);
    }

    #[test]
    fn incremental_sync_keeps_sync_token_across_pages_and_uses_final_token() {
        let (base, server) = mock_http_server(vec![
            (200, r#"{"items":[],"nextPageToken":"page-2"}"#),
            (200, r#"{"items":[],"nextSyncToken":"token-final"}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let (events, next_token, full) = tauri::async_runtime::block_on(fetch_changes(
            &api,
            "daymark",
            Some("token-old".into()),
        ))
        .unwrap();
        let requests = server.join().unwrap();
        assert!(events.is_empty());
        assert_eq!(next_token.as_deref(), Some("token-final"));
        assert!(!full);
        assert!(requests[0].contains("syncToken=token-old"));
        assert!(requests[1].contains("syncToken=token-old"));
        assert!(requests[1].contains("pageToken=page-2"));
    }

    #[test]
    fn expired_sync_token_falls_back_to_full_snapshot() {
        let (base, server) = mock_http_server(vec![
            (410, r#"{"error":{"message":"Sync token expired"}}"#),
            (200, r#"{"items":[],"nextSyncToken":"token-recovered"}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let (events, next_token, full) = tauri::async_runtime::block_on(fetch_changes(
            &api,
            "daymark",
            Some("token-expired".into()),
        ))
        .unwrap();
        let requests = server.join().unwrap();
        assert!(events.is_empty());
        assert_eq!(next_token.as_deref(), Some("token-recovered"));
        assert!(full);
        assert!(requests[0].contains("syncToken=token-expired"));
        assert!(!requests[1].contains("syncToken="));
    }

    #[test]
    fn discovers_dedicated_calendar_across_pages_with_supported_page_size() {
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"items":[{"id":"other","summary":"Other"}],"nextPageToken":"page-2"}"#,
            ),
            (
                200,
                r#"{"items":[{"id":"daymark-calendar","summary":"Daymark","description":"Created by the Daymark desktop app (daymark-calendar-v1)"}]}"#,
            ),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let database = Database(Mutex::new(connection));
        let id = tauri::async_runtime::block_on(ensure_calendar(&api, &database)).unwrap();
        let requests = server.join().unwrap();
        assert_eq!(id, "daymark-calendar");
        assert!(requests[0].contains("maxResults=250"));
        assert!(requests[1].contains("pageToken=page-2"));
        for request in &requests {
            let target = request.split_whitespace().nth(1).unwrap();
            let url = url::Url::parse(&format!("http://localhost{target}")).unwrap();
            let fields = url
                .query_pairs()
                .find_map(|(key, value)| (key == "fields").then(|| value.into_owned()))
                .unwrap();
            assert_eq!(fields, "items(id,summary,description),nextPageToken");
        }
        assert_eq!(requests.len(), 2);
    }

    #[test]
    fn does_not_adopt_unmarked_calendar_named_daymark() {
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"items":[{"id":"unrelated","summary":"Daymark","description":"Personal calendar"}]}"#,
            ),
            (200, r#"{"id":"new-daymark-calendar"}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let database = Database(Mutex::new(connection));
        let id = tauri::async_runtime::block_on(ensure_calendar(&api, &database)).unwrap();
        let requests = server.join().unwrap();
        assert_eq!(id, "new-daymark-calendar");
        assert_eq!(requests.len(), 2);
        assert!(requests[1].starts_with("POST "));
        assert!(requests[1].contains(DAYMARK_CALENDAR_DESCRIPTION));
    }

    #[test]
    fn calendar_discovery_error_does_not_create_another_calendar() {
        let (base, server) = mock_http_server(vec![(
            403,
            r#"{"error":{"message":"Missing calendar list permission"}}"#,
        )]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let database = Database(Mutex::new(connection));
        let error = tauri::async_runtime::block_on(ensure_calendar(&api, &database)).unwrap_err();
        let requests = server.join().unwrap();
        assert!(error.contains("Missing calendar list permission"));
        assert_eq!(requests.len(), 1);
        assert!(requests[0].starts_with("GET "));
    }

    #[test]
    fn duplicate_safe_insert_recovers_existing_google_event_id() {
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not found"}}"#),
            (409, r#"{"error":{"message":"Duplicate"}}"#),
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed","updated":"2026-12-01T08:05:00Z","etag":"\"existing-v1\"","summary":"Meeting","start":{"dateTime":"2026-12-01T09:00:00Z"},"end":{"dateTime":"2026-12-01T10:00:00Z"}}"#,
            ),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let id = "abcdef0123456789abcdef0123456789";
        connection.execute("INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,'Meeting','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1796115600000,1796119200000,'2026-12-01','2026-12-01','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')", [id]).unwrap();
        let database = Database(Mutex::new(connection));
        let count = tauri::async_runtime::block_on(push_local_events(
            &api,
            &database,
            "daymark@group.calendar.google.com",
        ))
        .unwrap();
        let requests = server.join().unwrap();
        assert_eq!(count, 1);
        assert!(requests[0].starts_with(
            "GET /calendar/v3/calendars/daymark@group.calendar.google.com/events/abcdef0123456789abcdef0123456789"
        ));
        assert!(
            requests[1].starts_with(
                "POST /calendar/v3/calendars/daymark@group.calendar.google.com/events"
            )
        );
        assert!(requests[1].contains(id));
        assert!(requests[1].contains("\"dateTime\":\"2026-12-01T09:00:00+00:00\""));
        assert!(requests[1].contains("\"dateTime\":\"2026-12-01T10:00:00+00:00\""));
        assert!(requests[2].starts_with(&format!(
            "GET /calendar/v3/calendars/daymark@group.calendar.google.com/events/{id}"
        )));
        let connection = database.0.lock().unwrap();
        let (remote_id, synced): (String, Option<String>) = connection
            .query_row(
                "SELECT google_event_id,last_synced_at FROM calendar_events WHERE id=?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(remote_id, id);
        assert!(synced.is_some());
    }

    #[test]
    fn pushes_all_day_events_with_google_exclusive_end_dates() {
        let (base, server) = mock_http_server(vec![
            (404, r#"{"error":{"message":"Not found"}}"#),
            (200, r#"{"id":"all-day-event","status":"confirmed"}"#),
        ]);
        let api = CalendarApi::with_base("token".into(), base).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES ('all-day-event','Holiday','2026-12-01','2026-12-03',1,1796083200000,1796256000000,'2026-12-01','2026-12-03','daymark','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')",
                [],
            )
            .unwrap();
        let database = Database(Mutex::new(connection));

        let sent = tauri::async_runtime::block_on(push_local_events(
            &api,
            &database,
            "daymark@group.calendar.google.com",
        ))
        .unwrap();
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[0].starts_with(
            "GET /calendar/v3/calendars/daymark@group.calendar.google.com/events/all-day-event"
        ));
        let request_body = requests[1].split("\r\n\r\n").nth(1).unwrap();
        let body: serde_json::Value = serde_json::from_str(request_body).unwrap();

        assert_eq!(sent, 1);
        assert_eq!(body["start"]["date"], "2026-12-01");
        assert_eq!(body["end"]["date"], "2026-12-03");
        assert!(body["start"].get("dateTime").is_none());
        assert!(body["end"].get("dateTime").is_none());
    }
}
