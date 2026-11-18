# Implementation status

## Completed

### Phase 1: foundation and desktop shell

- React, TypeScript, Vite, Vitest, Biome, Tailwind tokens, and Tauri 2 Windows host are configured.
- Daymark has a local-only content security policy, a basic desktop shell, and dark, light, and system theme choices.
- The Tauri development server uses `http://127.0.0.1:5173` with a strict port.
- Phase 1 was accepted complete for the MVP. NSIS packaging and other deferred features remain out of scope.

### Phase 2: local habits and SQLite

- Rust owns the SQLite connection and runs safe, versioned schema initialization at startup.
- The database contains `habits`, `habit_entries`, and `schema_migrations`; habit/date entries are unique and habit deletion cascades to entries.
- The frontend uses a small typed API wrapper and has no generic SQL access.
- Users can create checkbox or numeric habits, log daily completion, view a daily completion percentage, and manage habits.

### Phase 3: local hourly mood and energy

- A versioned migration adds only the `mood_entries` table with a unique `(date, hour)` constraint.
- Rust owns mood entry listing, upsert, deletion, and input validation; the frontend uses a typed API wrapper.
- The Today page provides optional hourly mood/energy check-ins for hours 00–23, with an optional note.
- Daily averages use logged entries only; empty hours do not lower them, and an empty day shows no average.
- Native-window logging, averages, editing, restart persistence, and clearing were manually verified.
- Automated validation passed; see [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md) for exact commands and results.

## Not implemented in this MVP

Journaling, mood charts/history, emotions/tags, insights, backup/export, reminders, tray behavior, encryption, PWA support, cloud sync, and installer packaging are deferred.
