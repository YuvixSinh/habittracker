# Daymark

Daymark is a local-first Windows desktop app for habits, mood, energy, journaling, daily captures, and one-off tasks. Your data stays on this computer in SQLite; the app has no account, cloud sync, ads, analytics, telemetry, or routine network requests.

## Current features

- Monthly habit calendar with checkbox and numeric habits.
- Habit tracking periods with automatic archiving, restore, and preserved history.
- Daily completion percentages, habit progress, and completion trend.
- Hourly mood and energy check-ins from 1–10 with activity chips and notes.
- Daily and monthly mood/energy averages plus trend graphs.
- Long-form daily journal with explicit Save and save-on-navigation behavior.
- Multiple daily captures: thoughts, moments, and reminders.
- Date-specific to-do list with complete and delete actions.
- Dark, light, and system appearance modes.
- Local JSON backup and restore in Settings → Backup & Restore.

## Windows tester builds

There is not currently a prebuilt installer attached to this repository. When a test build is published, download the Windows setup `.exe` from the GitHub release and run it. The installer is configured for the current Windows user, so it normally does not need administrator access. Testers do not need Node.js, Rust, Git, or Visual Studio Build Tools.

Windows 10 and 11 usually include Microsoft Edge WebView2. If a test computer is missing the runtime, the installer may need internet access to download it. Do not share the repository database or personal backup files.

## Development setup

Install Node.js LTS 22+, Rust with the stable MSVC toolchain, Visual Studio Build Tools with Desktop development with C++ and a Windows SDK, and Git.

    git clone https://github.com/YuvixSinh/habittracker.git
    cd habittracker
    npm install
    npm run tauri dev

The development app uses http://127.0.0.1:5173. To build a Windows installer or release executable:

    npm run tauri build

Build output is generated under src-tauri\target and is ignored by Git.

## Local data and backups

Daymark stores its database under %APPDATA%\app.daymark.local\daymark.sqlite3. The supported backup flow is Settings → Backup & Restore. Export a JSON backup before moving computers or testing a destructive change. Backups are plaintext and should be stored securely.

## Checks for contributors

    npm run check
    npm test -- --run
    npm run build

From src-tauri in a Visual Studio Developer PowerShell:

    cargo fmt --check
    cargo test
    cargo check

## Privacy

Daymark is designed for offline personal use. It does not create an account or send normal-use records to a server. See docs/privacy.md.

## Repository guide

- docs/architecture.md — application boundaries and data flow.
- docs/data-contracts.md — frontend/Rust storage contracts.
- docs/implementation-status.md — feature and validation status.
- docs/privacy.md — local data and backup privacy.
- docs/release-checklist.md — packaging and tester handoff checklist.
- docs/ux-flows.md — user-flow notes.
- docs/AGENT_HANDOFF.md — development handoff notes.
- LICENSE — project license.
