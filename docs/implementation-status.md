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

### Phase 4: local daily journal

- A versioned SQLite migration adds only `journal_entries`, with one unique row per local date.
- Rust owns typed get, upsert, and delete commands; journal text is parameterized, validated, and limited to 100,000 characters.
- Today and Journal views show a plain Markdown-text editor for the selected date, with a word count, explicit Save button, and 500 ms debounced local save.
- Blank or whitespace-only content removes its row; an empty new entry does not create a row.
- The Journal view provides date-by-date navigation without search or templates.
- Native-window tests confirmed saving, independent dates, restart persistence, and deletion. JavaScript and Rust checks passed; see [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md).

### Phase 5: local JSON backup and restore

- Tauri/Rust exports only habits, habit entries, mood entries, and journal entries in a versioned Daymark JSON envelope.
- Rust validates the full backup, including field types, IDs, unique pairs, and habit references, before any import.
- Replacement import uses one SQLite transaction and preserves schema migration metadata; failures roll back the replacement.
- Settings uses native JSON file dialogs, shows safe record counts and export time, and asks for explicit confirmation before replacement.
- Native-window export, validation summary, explicit replacement confirmation, restoration of all four data categories, restart persistence, and rejection of malformed JSON without changing current data were manually verified. Automated checks also pass; see [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md) for exact commands and results.

### Phase 6: monthly habit dashboard and visual simplification

- Daymark opens on a month-by-month habit grid with every real calendar date, live checkbox/numeric entries, previous/next month navigation, and a Today control.
- Clicking a date header opens the daily detail view for that exact local date, including its existing habit, mood/energy, and journal data.
- Monthly summaries show active habits, completed entries, and completion percentage. A local SVG line chart shows recorded daily completion, and each habit has a compact progress summary.
- The selected month's date range and daily values use local calendar dates. Future dates are excluded from current-month progress, and unlogged days remain blank.
- The navigation rail can collapse. The dark theme uses a near-black canvas and the rail now shares that canvas color; light and system themes remain available.
- The dashboard uses a full-width monthly grid with the completion trend placed directly below it. The Add habit action is prominent beside month navigation.
- The visual system uses a restrained blue-slate palette, a Windows-local Segoe UI font stack, fewer decorative separators, and larger supporting text. Existing saved habit colors are preserved; new habits use the updated slate-blue default.
- Automated JavaScript and Rust checks pass. Native-window checks confirmed the dashboard, month navigation, date-to-detail navigation, existing mood/journal data, restart persistence, and backup export/restore smoke test. See [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md) for exact results.

## Not implemented in this MVP

Mood charts/history, emotions/tags, insights, journal search, CSV export, reminders, tray behavior, encryption, PWA support, cloud sync, and installer packaging are deferred.
