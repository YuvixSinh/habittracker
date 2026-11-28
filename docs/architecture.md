# Daymark architecture

Daymark is a Tauri 2 desktop application. Vite builds the React and TypeScript interface into the local webview; Rust owns the SQLite database, migrations, validation, backups, and typed Tauri commands.

## Boundaries

- src/App.tsx coordinates pages, local view state, and user actions.
- src/components/ contains reusable screen components.
- src/domain/ contains pure date, completion, mood, journal, and dashboard calculations.
- src/api/ contains typed frontend wrappers around Tauri commands.
- src-tauri/src/commands/ exposes validated commands for habits, mood, journal, captures, to-dos, and backups.
- src-tauri/src/database/ opens the app-owned SQLite connection and applies migrations.
- src-tauri/migrations/ contains the versioned SQL schema.

The frontend does not issue SQL and normal app flows do not use remote HTTP requests. Backup replacement runs transactionally so invalid input does not partially change the database. Habit schedules preserve historical entries when a habit is archived.
