# Daymark

Daymark is a local-first Windows desktop app for habits, mood, energy, journaling, daily captures, tasks, study sessions, and calendar events. Its personal records live on this computer. Google Calendar event sync is optional and only runs after the user connects an account and manually starts a sync.

## Current features

- Monthly habit calendar with checkbox and numeric habits, tracking periods, archive/restore, and preserved history.
- Daily completion percentages, habit progress, and completion trends.
- Hourly mood and energy check-ins from 1–10, activity chips, notes, averages, and trend graphs.
- Daily journal with explicit Save and save-on-navigation behavior.
- Multiple daily thoughts, moments, and reminders.
- Date-specific to-do lists with details, completion, and delete actions.
- Day, week, and month planner views that show tasks, local study sessions, and timed or all-day calendar events.
- Optional Google Calendar event sync: import from a dedicated Daymark calendar and create events in Daymark that are sent to that calendar. Task lists and study sessions are not synced.
- Dark, light, and system appearance modes.
- Local JSON backup and restore in Settings → Backup & Restore.

## Windows tester builds

There is not currently a prebuilt installer attached to this repository. When a test build is published, download the Windows setup `.exe` from the GitHub release and run it. Testers do not need Node.js, Rust, Git, or Visual Studio Build Tools.

Windows 10 and 11 usually include Microsoft Edge WebView2. If a test computer is missing the runtime, the installer may need internet access to download it. Do not share the repository database or personal backup files.

## Development setup

Install Node.js LTS 22+, Rust with the stable MSVC toolchain, Visual Studio Build Tools with Desktop development with C++ and a Windows SDK, and Git.

    git clone https://github.com/YuvixSinh/habittracker.git
    cd habittracker
    npm install
    npm run tauri dev

To enable Google Calendar connection in a development build, set the public Desktop OAuth client ID as `VITE_GOOGLE_CALENDAR_CLIENT_ID` in a local `.env.local` file. Never add a client secret. See [Google Calendar setup](docs/google-calendar-setup.md). Without a configured client ID, Google connection stays disabled.

To build a Windows installer or release executable:

    npm run tauri build

Build output is generated under `src-tauri\target` and is ignored by Git.

## Local data and backups

Daymark stores its SQLite database under `%APPDATA%\app.daymark.local\daymark.sqlite3`. OAuth tokens are stored separately in the current Windows user's Credential Manager. Imported Google events and locally created planner events are stored in SQLite; disconnecting Google removes imported events and preserves local Daymark events so they can be synced to another account. Study sessions remain local and are not sent to Google.

The supported backup flow is Settings → Backup & Restore. The current JSON backup includes habits, habit entries, mood and energy entries, journal entries, to-do items, and daily captures. Calendar events and study-session history are not currently included. Backups are plaintext and should be stored securely.

## Checks for contributors

    npm run check
    npm test -- --run
    npm run build

From `src-tauri` in a Visual Studio Developer PowerShell:

    cargo fmt --check
    cargo test
    cargo check

## Privacy

Personal records stay local unless a user explicitly connects Google Calendar and starts a sync. That sync transfers calendar events between Daymark and the dedicated Daymark Google Calendar. See [docs/privacy.md](docs/privacy.md).

## Repository guide

- [docs/architecture.md](docs/architecture.md) — application boundaries and data flow.
- [docs/data-contracts.md](docs/data-contracts.md) — frontend/Rust storage contracts.
- [docs/implementation-status.md](docs/implementation-status.md) — feature and validation status.
- [docs/privacy.md](docs/privacy.md) — local data, Google sync, and backup privacy.
- [docs/release-checklist.md](docs/release-checklist.md) — packaging and tester handoff checklist.
- [docs/ux-flows.md](docs/ux-flows.md) — user-flow notes.
- [docs/google-calendar-setup.md](docs/google-calendar-setup.md) — OAuth configuration and event sync.
- [docs/AGENT_HANDOFF.md](docs/AGENT_HANDOFF.md) — development handoff notes.
- [docs/SESSION_HANDOFF_2026-12-01.md](docs/SESSION_HANDOFF_2026-12-01.md) — current session outcome and remaining setup.
- [LICENSE](LICENSE) — project license.
