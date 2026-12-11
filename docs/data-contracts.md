# Data contracts

The frontend calls narrow typed APIs in `src/api`. Rust validates command inputs before writing to SQLite. Calendar dates use local `YYYY-MM-DD` strings; timed values use RFC3339 timestamps with offsets.

## Local data

SQLite stores habits and habit entries, mood and energy check-ins, journal entries, daily captures, to-do items, calendar events, and Google Calendar sync state. Migrations are ordered and versioned; the current schema migration is version 9.

Habit entries preserve history when a habit is archived. To-do items have a date, title, optional details, and completion state. Moving an unfinished task to tomorrow changes its date; it remains a local to-do item and is not converted into a calendar event.

Study sessions are stored locally by the Focus feature. They appear in the Planner alongside events but are not sent to Google Calendar. New sessions may include an optional `activeSegments` array of `{ startedAt, endedAt }` ISO date-time intervals. The intervals are ordered, non-overlapping, and contained within the session's outer start/end timestamps; gaps represent pauses. `durationSeconds` is the total active study time. Date-level study totals sum the intersections of these intervals with each local day, so paused time is not counted.

Legacy sessions without `activeSegments` remain valid. Their original pause history is unavailable, so date-level totals continue to use the historical proportional split across the outer session duration; past records are not retroactively treated as exact. The optional weekly study-time target is a separate webview `localStorage` preference (`daymark.study-goal.weekly.v1`), not a SQLite record.

The activity/mood insight is calculated locally from monthly mood entries. It compares the average mood for dates when an activity was recorded with dates when it was not. Check-ins on the same date contribute one sample date, and a comparison is shown only when both groups have at least three distinct dates. It is a descriptive association, not a causal claim.

## Calendar events

Calendar events are separate from tasks and study sessions. Their persisted record includes a Daymark ID, title, optional details and location, start/end timestamps, all-day flag and date range, optional Google event ID, source (`daymark` or `google`), deletion state, and sync timestamps.

Google events imported from the dedicated Daymark calendar are mirrored locally. Daymark-created events are stored locally first and then sent to Google when a connection is available. A manual sync imports Google-side changes/deletions and sends pending Daymark events. Imported titles are limited to 160 characters, details to 2,000 characters, and location to 300 characters when stored locally. All-day Google events use an exclusive end date, matching the Calendar API.

The sync state stores the dedicated calendar ID and the incremental sync token. CalendarList discovery uses the `calendar.calendarlist.readonly` scope and a Daymark-owned description marker; event operations use `calendar.app.created`. Disconnecting or reconnecting clears the imported event cache and token, and detaches local Daymark events from the previous Google account without deleting them.

## Backups

Backup imports are versioned and validated before transactional replacement. Version 6 includes habits and entries, mood entries, journal entries, to-do items, daily captures, Daymark-created calendar events, and optional frontend study data (sessions and subjects). Optional `activeSegments` are preserved when study data is exported and restored; older sessions without the field remain valid and keep proportional date attribution. The weekly study-time target is not included. Google-imported events and Google account identifiers, credentials, and sync state are excluded, so restoring a backup does not bind the data to the account that created it. Older supported backup versions may omit fields added later; missing optional collections default to empty. Keep compatibility with existing versions when changing the format.
