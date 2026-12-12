use chrono::{DateTime, Local, NaiveDate, TimeZone, Utc};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::{
    commands::google_auth::{GOOGLE_CALENDAR_OPERATION_LOCK, google_access_token},
    database::Database,
};

const GOOGLE_API: &str = "https://www.googleapis.com/calendar/v3";
const DAYMARK_CALENDAR_DESCRIPTION: &str =
    "Created by the Daymark desktop app (daymark-calendar-v1)";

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
    })
}

const EVENT_COLUMNS: &str = "id,title,details,location,start_at,end_at,all_day,start_date,end_date,google_event_id,source,(last_synced_at IS NOT NULL)";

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
pub async fn calendar_event_create(
    input: CreateCalendarEventInput,
    database: State<'_, Database>,
) -> Result<CreateCalendarEventResult, String> {
    let title = input.title.trim();
    if title.is_empty() || title.chars().count() > 160 {
        return Err("Event title must be between 1 and 160 characters.".into());
    }
    let details = clean_optional(input.details, 2000, "Event details")?;
    let location = clean_optional(input.location, 300, "Event location")?;
    let start = parse_datetime(&input.start_at)?;
    let end = parse_datetime(&input.end_at)?;
    validate_span(start.timestamp_millis(), end.timestamp_millis())?;
    let id = Uuid::new_v4().simple().to_string();
    let now = Utc::now().to_rfc3339();
    {
        let connection = database
            .0
            .lock()
            .map_err(|_| "Local database is unavailable.".to_owned())?;
        connection.execute(
            "INSERT INTO calendar_events (id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,?7,?8,?9,?10,'daymark',?11,?11)",
            params![id,title,details,location,start.to_rfc3339(),end.to_rfc3339(),start.timestamp_millis(),end.timestamp_millis(),start.format("%Y-%m-%d").to_string(),end.format("%Y-%m-%d").to_string(),now],
        ).map_err(|error| error.to_string())?;
    }
    let sync_result = sync_events(&database).await;
    let event = get_event(&database, &id)?;
    match sync_result {
        Ok(result) => Ok(CreateCalendarEventResult {
            synced: event.synced,
            sync_error: create_sync_error(event.synced, result.sent),
            event,
        }),
        Err(error) => Ok(CreateCalendarEventResult {
            event,
            synced: false,
            sync_error: Some(format!("Saved in Daymark; Google sync is pending. {error}")),
        }),
    }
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
    start: Option<GoogleEventDate>,
    end: Option<GoogleEventDate>,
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
struct GoogleCalendarListItem {
    id: String,
    summary: Option<String>,
    description: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventWrite<'a> {
    id: &'a str,
    summary: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<&'a str>,
    start: GoogleEventDateWrite<'a>,
    end: GoogleEventDateWrite<'a>,
}

#[derive(Debug, Serialize)]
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
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .and_then(|message| message.as_str())
                .map(str::to_owned)
        });
    format!(
        "{} (HTTP {}{})",
        fallback,
        status,
        detail.map(|value| format!(": {value}")).unwrap_or_default()
    )
}

async fn sync_events(database: &Database) -> Result<CalendarSyncResult, String> {
    let _sync_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().map_err(|_| {
        "Google Calendar is busy with another operation. Try again shortly.".to_owned()
    })?;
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
            removed += mark_deleted_by_google_id(database, &remote.id)?;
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
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let existing: Option<String> = connection
        .query_row(
            "SELECT id FROM calendar_events WHERE google_event_id=?1",
            [&remote.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    // Google permits clients to provide event IDs, so a remote ID can collide
    // with a local Daymark primary key. Keep the Google ID only in its own
    // unique column and use a fresh local ID for newly imported rows.
    let id = existing.unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let last_synced = remote
        .updated
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let updated = remote
        .updated
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    connection.execute("INSERT INTO calendar_events (id,title,details,location,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,is_deleted,created_at,updated_at,last_synced_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'google',0,?13,?14,?15) ON CONFLICT(id) DO UPDATE SET title=excluded.title,details=excluded.details,location=excluded.location,start_at=excluded.start_at,end_at=excluded.end_at,all_day=excluded.all_day,start_ms=excluded.start_ms,end_ms=excluded.end_ms,start_date=excluded.start_date,end_date=excluded.end_date,google_event_id=excluded.google_event_id,is_deleted=0,updated_at=excluded.updated_at,last_synced_at=excluded.last_synced_at", params![id,fields.title,fields.details,fields.location,fields.start_at,fields.end_at,fields.all_day,fields.start_ms,fields.end_ms,fields.start_date,fields.end_date,remote.id,last_synced,updated,last_synced]).map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_deleted_by_google_id(database: &Database, google_id: &str) -> Result<usize, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    connection.execute("UPDATE calendar_events SET is_deleted=1,updated_at=?1,last_synced_at=?1 WHERE google_event_id=?2 AND is_deleted=0", params![Utc::now().to_rfc3339(),google_id]).map_err(|error| error.to_string())
}

fn remove_missing_google_events(
    database: &Database,
    active_ids: &std::collections::HashSet<String>,
) -> Result<usize, String> {
    let connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let mut statement = connection.prepare("SELECT google_event_id FROM calendar_events WHERE is_deleted=0 AND google_event_id IS NOT NULL").map_err(|error| error.to_string())?;
    let mapped = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    let now = Utc::now().to_rfc3339();
    let mut removed = 0;
    for id in mapped.into_iter().filter(|id| !active_ids.contains(id)) {
        removed += connection.execute("UPDATE calendar_events SET is_deleted=1,updated_at=?1,last_synced_at=?1 WHERE google_event_id=?2 AND is_deleted=0", params![now,id]).map_err(|error| error.to_string())?;
    }
    Ok(removed)
}

#[derive(Debug, Clone)]
struct PendingEvent {
    id: String,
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
    let mut statement = connection.prepare("SELECT id,title,details,location,start_at,end_at,all_day,start_date,end_date,google_event_id,updated_at,last_synced_at,is_deleted FROM calendar_events WHERE source='daymark'").map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok(PendingEvent {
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
                updated_at: row.get(10)?,
                last_synced_at: row.get(11)?,
                is_deleted: row.get::<_, i64>(12)? != 0,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

async fn push_local_events(
    api: &CalendarApi,
    database: &Database,
    calendar_id: &str,
) -> Result<usize, String> {
    let pending = pending_local_events(database)?;
    let mut sent = 0;
    for event in pending {
        if event.is_deleted {
            continue;
        }
        let event_id = event
            .google_event_id
            .clone()
            .unwrap_or_else(|| event.id.clone());
        if event
            .last_synced_at
            .as_deref()
            .is_some_and(|last| last >= event.updated_at.as_str())
        {
            continue;
        }
        let calendar = calendar_id.to_owned();
        let id = event_id.clone();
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
        let body = GoogleEventWrite {
            id: &event_id,
            summary: &event.title,
            description: event.details.as_deref(),
            location: event.location.as_deref(),
            start,
            end,
        };
        let segments = vec!["calendars", calendar.as_str(), "events"];
        let response = if event.google_event_id.is_none() {
            api.request(reqwest::Method::POST, &segments)?
                .json(&body)
                .send()
                .await
                .map_err(|error| {
                    transport_error("Could not add an event to Google Calendar", error)
                })?
        } else {
            let segments = vec!["calendars", calendar.as_str(), "events", id.as_str()];
            api.request(reqwest::Method::PUT, &segments)?
                .json(&body)
                .send()
                .await
                .map_err(|error| {
                    transport_error("Could not update an event in Google Calendar", error)
                })?
        };
        if response.status().as_u16() == 409 && event.google_event_id.is_none() {
            let segments = vec!["calendars", calendar.as_str(), "events", id.as_str()];
            let exists = api
                .request(reqwest::Method::GET, &segments)?
                .send()
                .await
                .map_err(|error| transport_error("Could not verify the Google event", error))?;
            if !exists.status().is_success() {
                return Err(
                    response_error(exists, "Could not verify an existing Google event").await,
                );
            }
        } else if !response.status().is_success() {
            return Err(response_error(response, "Could not sync a Daymark event").await);
        }
        let now = Utc::now().to_rfc3339();
        let connection = database
            .0
            .lock()
            .map_err(|_| "Local database is unavailable.".to_owned())?;
        connection
            .execute(
                "UPDATE calendar_events SET google_event_id=?1,last_synced_at=?2 WHERE id=?3",
                params![event_id, now, event.id],
            )
            .map_err(|error| error.to_string())?;
        sent += 1;
    }
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;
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
                {
                    let mut reader = BufReader::new(&mut stream);
                    reader.read_line(&mut request_line).unwrap();
                    let mut content_length = 0usize;
                    loop {
                        let mut header = String::new();
                        reader.read_line(&mut header).unwrap();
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
                        request_line.push_str("\r\n\r\n");
                        request_line.push_str(std::str::from_utf8(&payload).unwrap());
                    }
                }
                requests.push(request_line);
                let reason = if status == 200 {
                    "OK"
                } else if status == 409 {
                    "Conflict"
                } else if status == 410 {
                    "Gone"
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
        assert_eq!(version, 10);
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
    fn imported_google_id_collision_does_not_overwrite_local_event() {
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
        let local: (String, Option<String>, String) = connection
            .query_row(
                "SELECT title,google_event_id,source FROM calendar_events WHERE id=?1",
                [collision_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(local.0, "Local note");
        assert_eq!(local.1, None);
        assert_eq!(local.2, "daymark");

        let imported: (String, String, String) = connection
            .query_row(
                "SELECT id,title,source FROM calendar_events WHERE google_event_id=?1",
                [collision_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_ne!(imported.0, collision_id);
        assert_eq!(imported.1, "Remote event");
        assert_eq!(imported.2, "google");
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
    fn offline_google_push_keeps_local_event_pending_for_retry() {
        let (base, server) = mock_http_server(vec![(503, r#"{"error":{"message":"Offline"}}"#)]);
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
        assert_eq!(requests.len(), 1);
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
            mark_deleted_by_google_id(&database, &original.id).unwrap(),
            1
        );
        assert_eq!(
            mark_deleted_by_google_id(&database, &original.id).unwrap(),
            0
        );

        let edited = GoogleEvent {
            summary: Some("Edited meeting".into()),
            description: Some("Updated details".into()),
            updated: Some("2026-12-01T11:00:00Z".into()),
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
            (409, r#"{"error":{"message":"Duplicate"}}"#),
            (
                200,
                r#"{"id":"abcdef0123456789abcdef0123456789","status":"confirmed"}"#,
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
        assert!(
            requests[0].starts_with(
                "POST /calendar/v3/calendars/daymark@group.calendar.google.com/events"
            )
        );
        assert!(requests[0].contains(id));
        assert!(requests[0].contains("\"dateTime\":\"2026-12-01T09:00:00+00:00\""));
        assert!(requests[0].contains("\"dateTime\":\"2026-12-01T10:00:00+00:00\""));
        assert!(requests[1].starts_with(&format!(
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
        let (base, server) = mock_http_server(vec![(
            200,
            r#"{"id":"all-day-event","status":"confirmed"}"#,
        )]);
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
        let request_body = requests[0].split("\r\n\r\n").nth(1).unwrap();
        let body: serde_json::Value = serde_json::from_str(request_body).unwrap();

        assert_eq!(sent, 1);
        assert_eq!(body["start"]["date"], "2026-12-01");
        assert_eq!(body["end"]["date"], "2026-12-03");
        assert!(body["start"].get("dateTime").is_none());
        assert!(body["end"].get("dateTime").is_none());
    }
}
