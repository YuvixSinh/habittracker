# Data contracts

The frontend calls narrow typed APIs in `src/api`. Rust validates command inputs before writing to SQLite. Calendar dates use local `YYYY-MM-DD` strings; timed values use RFC3339 timestamps with offsets.

## Local data

SQLite stores habits and habit entries, mood and energy check-ins, journal entries, daily captures, to-do items, calendar events, and Google Calendar sync state. Migrations are ordered and versioned; the current schema migration is version 9.

Habit entries preserve history when a habit is archived. To-do items have a date, title, optional details, and completion state. They remain local and are not converted into calendar events.

Study sessions are stored locally by the Focus feature. They appear in the Planner alongside events but are not sent to Google Calendar.

## Calendar events

Calendar events are separate from tasks and study sessions. Their persisted record includes a Daymark ID, title, optional details and location, start/end timestamps, all-day flag and date range, optional Google event ID, source (`daymark` or `google`), deletion state, and sync timestamps.

Google events imported from the dedicated Daymark calendar are mirrored locally. Daymark-created events are stored locally first and then sent to Google when a connection is available. A manual sync imports Google-side changes/deletions and sends pending Daymark events. Imported titles are limited to 160 characters, details to 2,000 characters, and location to 300 characters when stored locally. All-day Google events use an exclusive end date, matching the Calendar API.

The sync state stores the dedicated calendar ID and the incremental sync token. CalendarList discovery uses the `calendar.calendarlist.readonly` scope and a Daymark-owned description marker; event operations use `calendar.app.created`. Disconnecting or reconnecting clears the imported event cache and token, and detaches local Daymark events from the previous Google account without deleting them.

## Backups

Backup imports are versioned and validated before transactional replacement. Version 6 includes habits and entries, mood entries, journal entries, to-do items, daily captures, Daymark-created calendar events, and optional frontend study data (sessions and subjects). Google-imported events and Google account identifiers, credentials, and sync state are excluded, so restoring a backup does not bind the data to the account that created it. Older supported backup versions may omit fields added later; missing optional collections default to empty. Keep compatibility with existing versions when changing the format.
