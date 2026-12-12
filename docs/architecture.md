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
      commands <-->|Calendar and Tasks APIs: sync dedicated calendar and Google task lists| google
```

Google API calls are limited to explicit account connection/disconnection, Planner sync, event changes, Google Tasks refresh, and Google task completion changes. Calendar event sync reads and writes only the dedicated Daymark calendar; calendar-list discovery requests only the fields needed to identify that calendar. The Google Tasks API reads the user's visible lists and items, and only task completion changes are written back.

On desktop startup, `DatabaseStartupGate` checks the native database startup status before mounting data pages. `DatabaseStartup` opens the same app-owned SQLite file and applies migrations; if opening or migration fails, the app presents diagnostic details and a same-path retry. It does not reset, replace, or downgrade the database.

The frontend does not issue SQL. Local commands validate and persist records through the managed SQLite connection. `src/App.tsx` coordinates pages and shared actions; `src/components/` contains screens; `src/domain/` contains pure calculations; and `src/api/` wraps native commands.

## Boundaries

- `src/App.tsx` coordinates pages, shared view state, and user actions.
- `src/components/` contains screen components. `PlannerPage.tsx` displays Daymark tasks, Google Tasks, local study sessions, and calendar events in day, week, and month views; Daymark tasks can have optional time ranges and unfinished tasks can be moved to the following day. `GoogleTasksPanel.tsx` keeps the fetched Google task snapshot in component memory.
- `src/domain/` contains pure date, completion, mood, journal, dashboard, weekly study-goal, and activity/mood comparison calculations. Activity/mood comparisons describe associations across distinct check-in dates and are computed locally; they do not imply cause.
- `src/api/` contains typed frontend wrappers around Tauri commands, including calendar events, Google Tasks, scheduled to-dos, and database startup status/retry.
- `src-tauri/src/commands/` exposes validated commands for habits, mood, journal, captures, to-dos, calendar events, Google Tasks, Google OAuth, and backups.
- `src-tauri/src/database/` opens the app-owned SQLite connection, applies migrations, and reports safe startup failures without replacing user data.
- `src-tauri/migrations/` contains versioned SQL schemas. The current schema version is 12.

## Data flow

Focus study sessions and the optional weekly study-time target use local webview storage; the target is a local preference and is not included in JSON backups. New study sessions may store optional ordered `activeSegments` intervals; pauses are gaps between intervals. The shared study-session date slicer attributes each segment's overlap to the corresponding local day. Legacy sessions without intervals retain proportional attribution because their pause history cannot be reconstructed. Habit schedules preserve historical entries when a habit is archived.

Google Calendar and Google Tasks access are optional. The user connects through the system browser using OAuth PKCE; refresh credentials are stored in Windows Credential Manager, not SQLite or browser storage. Rust uses the Calendar API to import events from and send Daymark-created events to the dedicated Daymark calendar. Daymark tasks with a time range have a linked local calendar-event mirror that is sent to that calendar; untimed tasks remain local. A manual Planner sync imports Google-side changes and sends pending event creates, updates, and deletions. Edits to a task's schedule or deletion of the task update its mirror. The Google Tasks API loads the user's task lists and items into an in-memory Planner snapshot; changing completion in Daymark updates that Google task. Calendar event sync state, imported event records, and task-event links are stored in SQLite. Study sessions, the weekly study target, habits, mood/energy, journal entries, and daily captures remain local.

Google API requests occur only for account actions, event/task sync, and Google task completion changes. Normal local features do not require network access. A build without `VITE_GOOGLE_CALENDAR_CLIENT_ID` keeps connection disabled. A local build may optionally read `DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET` from the ignored root `.env.local` for token-endpoint compatibility; the generated value is compiled into the native executable, is never exposed through the webview, and is not confidential once compiled into a desktop app.

## Backup and restore across storage systems

Version 8 JSON backups combine SQLite records, including optional task start/end times, with optional Focus sessions and subjects read from webview storage. Google-imported event data, raw Google account/calendar IDs, OAuth credentials, sync tokens, and the weekly study target are excluded. A Daymark-created event may retain an opaque Google event ID when it differs from the Daymark local event ID; the backup also carries a separate one-way SHA-256 fingerprint of the dedicated calendar ID. Restore reuses those remote IDs and removes matching imported copies only when that fingerprint matches the currently connected dedicated calendar. If the fingerprint is missing or does not match, imported rows are preserved and restored Daymark events have no remote ID, so a later sync can safely create or reconcile them. SQLite replacement is transactional: the Rust command validates the selected backup and its reviewed file SHA-256 before replacing the database records in one SQLite transaction.

SQLite and webview storage do not share a transaction. When a backup contains study data, the frontend first stages its sessions and subjects in localStorage while retaining the previous value. If the SQLite replacement fails, it restores the previous value only when the staged value is still present; if newer study data appeared meanwhile, it keeps that data and reports the conflict. If an older backup has no study data, local sessions and subjects are left unchanged. A successful restore refreshes the app after the database import; the weekly study target remains untouched because it is stored separately and is not part of the backup.
