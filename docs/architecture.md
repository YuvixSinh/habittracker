# Daymark architecture

Daymark is a Tauri 2 desktop application. Vite builds the React and TypeScript interface into the local webview; Rust owns the SQLite database, migrations, validation, backups, and typed Tauri commands.

## System and data flow

```mermaid
flowchart LR
  user((User)) --> ui

  subgraph desktop[Daymark desktop app]
    subgraph webview[Tauri webview]
      ui[React pages and components]
      startupGate[DatabaseStartupGate]
      domain[Pure TypeScript domain logic]
      api[Typed Tauri API wrappers]
      localStorage[(Webview localStorage<br/>Focus sessions and subjects<br/>Weekly study target)]
      ui --> domain
      ui --> api
      ui --> startupGate
      ui <--> localStorage
    end

    subgraph native[Tauri native process]
      commands[Validated Rust commands]
      startup[DatabaseStartup status and retry]
      sqlite[(SQLite<br/>habits, check-ins, journal, captures,<br/>tasks, and planner events)]
      credentials[(Windows Credential Manager<br/>Google OAuth credentials)]
      backup[(User-selected JSON backup file)]
      api <-->|Tauri invoke and results| commands
      startupGate <-->|Startup status and retry| startup
      startup -->|Open and migrate before data pages mount| sqlite
      commands <--> sqlite
      commands <--> credentials
      commands <-->|Export, validate, and import| backup
    end
  end

  browser[System browser]
  google[Google]
  commands -->|Start sign-in and receive PKCE callback| browser
  browser <-->|OAuth authorization| google
  commands <-->|Calendar API: discover marked calendar and sync its events| google
```

Calendar API calls are limited to connection, disconnection, and Planner event creation, editing, deletion, or manual sync. The event API reads and writes only the dedicated Daymark calendar; calendar-list discovery requests the fields needed to identify that calendar.

On desktop startup, `DatabaseStartupGate` checks the native database startup status before mounting data pages. `DatabaseStartup` opens the same app-owned SQLite file and applies migrations; if opening or migration fails, the app presents diagnostic details and a same-path retry. It does not reset, replace, or downgrade the database.

The frontend does not issue SQL. Local commands validate and persist records through the managed SQLite connection. `src/App.tsx` coordinates pages and shared actions; `src/components/` contains screens; `src/domain/` contains pure calculations; and `src/api/` wraps native commands.

## Boundaries

- `src/App.tsx` coordinates pages, shared view state, and user actions.
- `src/components/` contains screen components. `PlannerPage.tsx` displays tasks, local study sessions, and calendar events in day, week, and month views; unfinished tasks can be moved to the following day.
- `src/domain/` contains pure date, completion, mood, journal, dashboard, weekly study-goal, and activity/mood comparison calculations. Activity/mood comparisons describe associations across distinct check-in dates and are computed locally; they do not imply cause.
- `src/api/` contains typed frontend wrappers around Tauri commands, including calendar event list/create/update/delete/sync and database startup status/retry.
- `src-tauri/src/commands/` exposes validated commands for habits, mood, journal, captures, to-dos, calendar events, Google OAuth, and backups.
- `src-tauri/src/database/` opens the app-owned SQLite connection, applies migrations, and reports safe startup failures without replacing user data.
- `src-tauri/migrations/` contains versioned SQL schemas. The current schema version is 10.

## Data flow

Focus study sessions and the optional weekly study-time target use local webview storage; the target is a local preference and is not included in JSON backups. New study sessions may store optional ordered `activeSegments` intervals; pauses are gaps between intervals. The shared study-session date slicer attributes each segment's overlap to the corresponding local day. Legacy sessions without intervals retain proportional attribution because their pause history cannot be reconstructed. Habit schedules preserve historical entries when a habit is archived.

Google Calendar access is optional. The user connects through the system browser using OAuth PKCE; refresh credentials are stored in Windows Credential Manager, not SQLite or browser storage. Rust uses the Calendar API to import events from and send Daymark-created events to the dedicated Daymark calendar. A manual Planner sync imports Google-side changes and sends pending Daymark-created events; creating, editing, or deleting a Daymark event while connected triggers an immediate sync as well. Calendar event sync state and imported event records are stored in SQLite. Tasks, study sessions, the weekly study target, habits, mood/energy, journal entries, and daily captures are not synced.

Google Calendar API requests occur only for explicit connection, disconnection, event creation/edit/deletion, and manual sync actions. Normal local features do not require network access. A build without `VITE_GOOGLE_CALENDAR_CLIENT_ID` keeps connection disabled.

## Backup and restore across storage systems

Version 7 JSON backups combine SQLite records with optional Focus sessions and subjects read from webview storage. Google-imported event data, raw Google account/calendar IDs, OAuth credentials, sync tokens, and the weekly study target are excluded. A Daymark-created event may retain an opaque Google event ID when it differs from the Daymark local event ID; the backup also carries a separate one-way SHA-256 fingerprint of the dedicated calendar ID. Restore reuses those remote IDs and removes matching imported copies only when that fingerprint matches the currently connected dedicated calendar. If the fingerprint is missing or does not match, imported rows are preserved and restored Daymark events have no remote ID, so a later sync can safely create or reconcile them. SQLite replacement is transactional: the Rust command validates the selected backup and its reviewed file SHA-256 before replacing the database records in one SQLite transaction.

SQLite and webview storage do not share a transaction. When a backup contains study data, the frontend first stages its sessions and subjects in localStorage while retaining the previous value. If the SQLite replacement fails, it restores the previous value only when the staged value is still present; if newer study data appeared meanwhile, it keeps that data and reports the conflict. If an older backup has no study data, local sessions and subjects are left unchanged. A successful restore refreshes the app after the database import; the weekly study target remains untouched because it is stored separately and is not part of the backup.
