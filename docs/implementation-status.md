# Implementation status

## Completed

### Phase 1: foundation and desktop shell

- React, TypeScript, Vite, Vitest, Biome, Tailwind tokens, and Tauri 2 Windows host are configured.
- Daymark has a local-only content security policy, a basic desktop shell, and dark, light, and system theme choices.
- The Tauri development server uses `http://127.0.0.1:5173` with a strict port.
- Phase 1 was accepted as complete for the MVP. NSIS packaging and other deferred features remain out of scope.

### Phase 2: local habits and SQLite

- Rust owns the SQLite connection and runs a safe, versioned schema initialization at startup.
- The database contains `habits`, `habit_entries`, and `schema_migrations`; habit/date entries are unique and habit deletion cascades to entries.
- The frontend uses a small typed API wrapper. It does not receive generic SQL access.
- Users can create checkbox or numeric habits, log daily completion, view a daily completion percentage, and manage habits.
- SQLite is stored in `%APPDATA%\app.daymark.local\daymark.sqlite3` on Windows.

## Not implemented in this MVP

Mood and energy tracking, journaling, monthly grids, insights, backup/export, reminders, tray behavior, encryption, PWA support, cloud sync, and installer packaging are deferred.

## Validation

See [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md) for the exact Phase 2 validation commands and native-window persistence walkthrough results.
