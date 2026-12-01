# Daymark architecture

Daymark is a Tauri 2 desktop application. Vite builds the React and TypeScript interface into the local webview; Rust owns the SQLite database, migrations, validation, backups, and typed Tauri commands.

## Boundaries

- `src/App.tsx` coordinates pages, shared view state, and user actions.
- `src/components/` contains screen components. `PlannerPage.tsx` displays tasks, local study sessions, and calendar events in day, week, and month views.
- `src/domain/` contains pure date, completion, mood, journal, and dashboard calculations. Study sessions are persisted locally in browser storage and are not part of Google sync.
- `src/api/` contains typed frontend wrappers around Tauri commands, including calendar event list/create/sync.
- `src-tauri/src/commands/` exposes validated commands for habits, mood, journal, captures, to-dos, calendar events, Google OAuth, and backups.
- `src-tauri/src/database/` opens the app-owned SQLite connection and applies migrations.
- `src-tauri/migrations/` contains versioned SQL schemas. The current schema version is 9.

## Data flow

The frontend does not issue SQL. Local commands validate and persist data through the managed SQLite connection. Backup replacement runs transactionally so invalid input does not partially change the database. Habit schedules preserve historical entries when a habit is archived.

Google Calendar access is optional. The user connects through the system browser using OAuth PKCE; refresh credentials are stored in Windows Credential Manager, not SQLite or browser storage. When the user manually syncs from the Planner, Rust uses the Calendar API to import events from a dedicated Daymark calendar and send Daymark-created events to it. Calendar event sync state and imported event records are stored in SQLite. Google Tasks and study sessions are not synced.

Google Calendar API requests occur only for explicit connection, disconnection, event creation, and manual sync actions. Normal local features do not require network access. A build without `VITE_GOOGLE_CALENDAR_CLIENT_ID` keeps connection disabled.
