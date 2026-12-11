# Daymark

Daymark is a local-first Windows desktop workspace for habits, daily reflection, planning, and study sessions. It keeps personal records on the user's computer and supports optional, manually-triggered Google Calendar event sync.

> **Development status:** Daymark v2 is being rebuilt on `main`. The previous app is preserved on the `v1` branch. No signed installer or public release is currently available. Check the release checklist before sharing a build or presenting it as ready for sale.

## What it includes

- Monthly habit tracking for checkboxes and numeric goals, with tracking dates and preserved history.
- Daily mood and energy check-ins, activities, notes, averages, and trend charts.
- Monthly activity and mood comparisons that stay local and only appear with enough data.
- A journal, plus multiple thoughts, moments, and reminders per day.
- Date-based task lists and a planner with day, week, and month views, including a one-step move of an unfinished daily task to tomorrow.
- Focus and break timers, subject labels, session notes, local study history, and an optional weekly study-time target.
- A current-week review combining habits, tasks, mood, energy, and study time with a day-by-day rhythm view.
- Quick actions for navigating pages and running common actions (`Ctrl+K`).
- Optional Google Calendar event sync through a dedicated Daymark calendar. Tasks and study sessions stay local.
- Dark, light, and system appearance settings, plus local JSON backup and restore.

The feature set on `main` is changing during the v2 rebuild. Verify the exact commit and build before testing or sharing it.

## Try a release build

There is no published installer yet. When a Windows release is available, testers will be able to download the installer from the repository's GitHub Releases page; they will not need Node.js, Rust, or Visual Studio Build Tools. Until then, use the development setup below.

## Development setup

For a Windows development build, install Node.js 22 or newer, Rust with the stable MSVC toolchain, Visual Studio Build Tools with the Desktop development with C++ workload and Windows SDK, and Git.

```powershell
git clone https://github.com/YuvixSinh/habittracker.git
cd habittracker
npm ci
npm run tauri dev
```

To enable Google Calendar connection in a local build, add a public Desktop OAuth client ID to `.env.local`:

```dotenv
VITE_GOOGLE_CALENDAR_CLIENT_ID=your-desktop-client-id.apps.googleusercontent.com
```

The current repository does not include an OAuth client ID, so live sign-in and remote sync are not available in an unconfigured build. Never add or ship a client secret. See [Google Calendar setup](docs/google-calendar-setup.md).

To build a Windows release package:

```powershell
npm run tauri build
```

Build files are written under `src-tauri/target` and are ignored by Git.

## Data and privacy

Habit, mood, journal, capture, task, and calendar-event records are stored locally in SQLite. Study history and the optional weekly study target are kept in local webview storage; the target is not included in JSON backups. Mood/activity summaries are calculated from local records. OAuth credentials are stored in the current Windows user's Credential Manager. Google sync is optional and manual, and only transfers events to or from the dedicated Daymark calendar. JSON backups are plaintext; store them securely. Backup format v6 includes Daymark-created calendar events and optional local study data (sessions and subjects), but excludes Google-imported events and Google account/sync state.

Read the [privacy overview](docs/privacy.md) for the data inventory and sync details.

## Checks

```powershell
npm test
npm run check
npm run build
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

See [release readiness](docs/release-checklist.md) for the full Windows, accessibility, and Google sync verification checklist.

## Project documentation

- [Architecture](docs/architecture.md)
- [Data contracts](docs/data-contracts.md)
- [Implementation status](docs/implementation-status.md)
- [Market research and product direction](docs/market-research.md)
- [Privacy](docs/privacy.md)
- [Release checklist](docs/release-checklist.md)
- [User flows](docs/ux-flows.md)
- [Google Calendar setup](docs/google-calendar-setup.md)
- [MIT license](LICENSE)
