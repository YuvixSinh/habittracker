# Daymark

Daymark is a private, local-first Windows desktop habit tracker. Its current MVP stores habits and daily habit entries in a SQLite database on the user's computer. It does not use accounts, cloud services, analytics, telemetry, or remote APIs.

## What works now

- Create checkbox habits and numeric habits with an optional unit and target.
- Check off checkbox habits or enter a number. A numeric habit counts as complete when its value reaches its target.
- View today's completed count and percentage, and navigate between dates.
- Manage habits in the Habits view by editing or deleting them.
- Choose dark, light, or system appearance.
- Keep data across app restarts in the local SQLite database.

Mood check-ins, journaling, charts, backup/export, reminders, and installer packaging are not part of this MVP yet.

## Where data is stored

On Windows, the database is:

```text
%APPDATA%\app.daymark.local\daymark.sqlite3
```

This folder is private to the Windows user account running Daymark. Copying the project or app to another computer does not copy the database automatically.

## Run the desktop app for development

Install Node.js and the Rust stable MSVC toolchain. Windows native builds also need Visual Studio C++ Build Tools and the Windows SDK. Run native commands from a Visual Studio Developer Command Prompt.

```powershell
npm install
npm run tauri dev
```

## Validate changes

```powershell
npm run check
npm test
npm run build
```

From `src-tauri` in a Visual Studio Developer Command Prompt:

```powershell
cargo fmt --check
cargo test
cargo check
```

See [`docs/architecture.md`](docs/architecture.md), [`docs/privacy.md`](docs/privacy.md), and [`docs/AGENT_HANDOFF.md`](docs/AGENT_HANDOFF.md) for implementation details and verified status.
