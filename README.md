# Daymark

Daymark is a local-first Windows desktop workspace for habits, daily reflection, planning, and study sessions. It keeps personal records on the user's computer and supports optional Google Calendar event sync. Creating, editing, or deleting a Daymark Planner event while connected triggers an immediate sync; pending changes stay local when Google is unavailable and can be retried later. Use the Sync action to import later Google-side changes.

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

The current Windows release workflow creates an **unsigned draft installer**. Keep it as a draft until the artifact is signed, verified on a clean Windows account, and all release checklist items are complete. The NSIS installer embeds Tauri's small [WebView2 bootstrapper](https://v2.tauri.app/distribute/windows-installer/); if WebView2 is missing, the bootstrapper still needs internet access to fetch the runtime. WebView2 is normally present on Windows 11 and on Windows 10 1803 or later with the November 2022 update ([supported OS details](https://learn.microsoft.com/microsoft-edge/webview2/)). Windows 10 Home/Pro reached end of Microsoft support on October 14, 2025 ([lifecycle](https://learn.microsoft.com/en-us/lifecycle/products/windows-10-home-and-pro)), so the intended general release target is Windows 11 unless a supported Windows 10 edition is explicitly tested. The icon's authorship and redistribution rights are still being confirmed; the repository MIT license does not resolve that asset question.

## Development setup

For a Windows development build, install Node.js 22.12.0 or newer, Rust with the stable MSVC toolchain, Visual Studio Build Tools with the Desktop development with C++ workload and Windows SDK, and Git.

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

Habit, mood, journal, capture, task, and calendar-event records are stored locally in SQLite. Study history and the optional weekly study target are kept in local webview storage; the target is not included in JSON backups. Mood/activity summaries are calculated from local records. OAuth credentials are stored in the current Windows user's Credential Manager. Google Calendar is optional and only transfers events to or from the dedicated Daymark calendar. Creating, editing, or deleting a Daymark Planner event while connected triggers an immediate sync; pending changes stay local if Google is unavailable. Use the Sync action for later imports and retries. JSON backups are plaintext; store them securely. Backup format v7 includes Daymark-created calendar events and optional local study data (sessions and subjects), and excludes Google-imported event data, raw account/calendar IDs, OAuth credentials, and sync tokens. It may include opaque Google event IDs and a one-way SHA-256 fingerprint of the dedicated calendar ID, allowing remote ID reuse only when restoring to the same connected calendar.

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
- [Third-party notices draft](THIRD-PARTY-NOTICES.md) (JavaScript and x64 Windows Rust runtime inventory; installer review still incomplete)
- [MIT license](LICENSE)
