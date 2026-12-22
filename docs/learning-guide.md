# Daymark learning guide

Start here if you are new to Daymark, GitHub, or the code. This guide explains how to use the app, how its pieces fit together, and how to check a change. The linked project documents contain the detailed contracts and release checks.

## 1. What Daymark does

Daymark is a Windows desktop workspace for habits, planning, reflection, and focused study. It works locally without a Daymark account. Google Calendar and Google Tasks are optional connections.

| Area | What to try |
| --- | --- |
| Dashboard | Select a month or a date to see habit progress, mood and energy trends, and daily details. |
| Habits | Track checkboxes or numeric goals. Archived habits retain their history. |
| Daily detail | Add a journal entry, thoughts, moments, reminders, and mood or energy check-ins. |
| Planner | Switch between day, week, and month. Add tasks or events, schedule a time range, or move an unfinished daily task to tomorrow. |
| Focus | Start a focus or break timer, label a subject, and review study history or a weekly target. |
| Weekly review | Review the current week's habits, tasks, mood, energy, and study time. |
| Quick actions | Press `Ctrl+K`, search, use the arrow keys, and press `Enter`. Press `Escape` to close. |
| Settings | Choose an appearance, export or restore a backup, and manage the optional Google connection. |

Activity and mood comparisons describe patterns in recorded dates. They cannot establish that an activity caused a mood change. Comparisons appear only when enough distinct dates are available.

### A first session

1. Open the dashboard and select today. Add a habit and record its progress.
2. Add a mood and energy check-in, then write a journal entry or capture a thought.
3. Open Planner, add a task, and give it a time range if you want a scheduled block.
4. Start a Focus session and review the saved study history after stopping it.
5. Check the weekly review and export a backup from Settings. Connect Google if you want the optional integration.

Use sample entries when learning on a shared machine. Personal entries are stored on that Windows account.

### Task dates and habit progress

In Planner, use the date button below the new-task field to open the calendar. Choose a day, navigate months with the arrows, or select **Today**. The arrow keys move between dates and `Escape` closes the picker. A task without start and end times appears in the all-day row for its selected date. Several tasks on the same date stack within that date's column. Calendar events with a genuine multi-day range can still span columns.

Task entry fields disable browser autocomplete to reduce saved suggestions. Daymark keeps the tasks you deliberately save. The change does not erase existing browser-profile data. Google Tasks has a similar date picker for due dates and optional calendar blocks.

When you check or uncheck a habit, the monthly completion count and percentages animate to their updated values. If Windows requests reduced motion, the numbers update immediately. The animation changes the display only and does not alter the saved habit records.

### Visual feedback and motion

Buttons and other controls give visual feedback when you hover, press, or move keyboard focus to them. A visible focus outline helps you see which control will respond when you press `Enter` or `Space`. The task date picker and menus appear with a short transition. Newly added Planner and Google Tasks rows fade and move into place. Checking and unchecking a Google task draws or retracts its checkmark while keeping the row in place.

Windows has an animation setting under **Settings → Accessibility → Visual effects**. When reduced motion is requested, Daymark suppresses or shortens interface motion and still shows the updated state. Native Windows dialogs and some system menus use Windows' own appearance and behavior. These visual effects do not change how task or habit data is saved.

## 2. Where your data goes

- Habits, check-ins, journal entries, captures, Daymark tasks, and calendar records live in the app's SQLite database. On Windows the usual location is `%APPDATA%\app.daymark.local\daymark.sqlite3`.
- Focus sessions, subjects, and the weekly study target use local webview storage. The target is outside JSON backups.
- Google OAuth tokens are stored in the current Windows user's Credential Manager. Calendar sync also stores local identifiers and sync state in SQLite.
- Daymark does not encrypt the database or JSON backups. Protect the Windows account and store backups securely.
- The optional Google connection sends and retrieves data as described in section 3. Ordinary local features work without it.

Export a backup from Settings before making major changes. A source-code review suggests the current backup validator may reject exports containing Google-task time blocks, because their task references are not Daymark to-do IDs. This needs a targeted test. Keep a previously verified backup and check the export result. Restore replaces local database records after validation and a preview. Backup format v8 can include scheduled task times, Daymark-created events, and optional Focus sessions and subjects. It excludes imported Google events, Google Tasks snapshots, OAuth credentials, raw account/calendar IDs, sync tokens, and the weekly target. A Daymark-created event can carry an opaque remote event ID and a one-way calendar fingerprint for safe reconciliation. SQLite and webview storage do not share a single transaction, so a study-data conflict during restore can be reported. Resolve pending event deletions by syncing before export or restore. See [privacy](privacy.md) and [data contracts](data-contracts.md).

## 3. Optional Google connection

Daymark reads events from the signed-in user's **primary** Google Calendar for the visible Planner range. These events are read-only in Daymark. Daymark-created events and timed task blocks sync to a separate calendar marked for Daymark. Unscheduled Daymark tasks stay local. Google Tasks are a separate service. The Planner can create a task group, create, edit, delete, or complete Google tasks. A time block for a Google task is represented by a linked calendar event. Google Tasks due dates contain a date only.

Connect in **Settings → Google Calendar**. The system browser handles Google sign-in and consent. Use **Sync Google Calendar** in Planner to import dedicated-calendar changes and send pending Daymark changes. Daymark-created event changes also trigger sync when connected. If Google is unavailable, local changes can remain pending for a later sync. Edit primary-calendar events in Google Calendar. A newer Google version can win a conflict with a pending local event change.

The build needs a Desktop OAuth client ID and both the Calendar and Tasks APIs enabled in the same Google Cloud project. Refresh permissions in Settings after a scope change. The app requests primary event read access, calendar-list read access, access to app-created calendars, and Google Tasks read/write access. Review the consent screen before approving. Disconnecting attempts to revoke access and removes the local credential and Google sync state, while keeping Daymark-created records. Switching accounts can send retained Daymark events to the new account after sync, so review them first.

For setup and troubleshooting, follow [Google Calendar and Tasks setup](google-calendar-setup.md). Live sign-in and sync on the exact release build still need verification. Google AI keys and Cloud billing trials are not required for this integration.

## 4. How the code fits together

| Location | Responsibility |
| --- | --- |
| `src/components/` | Screens, controls, and visual interactions. |
| `src/App.tsx` | Navigation and shared app state. |
| `src/domain/` | Pure calculations such as dates, habit completion, study totals, and mood comparisons. |
| `src/api/` | Typed calls from the interface to Tauri commands. |
| `src-tauri/src/commands/` | Rust validation, database operations, backups, and Google integration. |
| `src-tauri/src/database/` and `src-tauri/migrations/` | SQLite startup and versioned schema changes. |
| `.github/workflows/` | GitHub Actions recipes for checks and Windows releases. |

React and TypeScript render the interface inside Tauri's webview. Tauri passes requests to Rust, which owns SQLite and validates data. For example, saving a task calls a typed frontend wrapper, then a Rust command, then SQLite. The frontend does not issue SQL directly. Startup checks the database and offers a retry if opening or migration fails. See [architecture](architecture.md) for the data flow and storage boundaries.

## 5. Run the app on Windows

For development, install Git, Node.js 22.12 or newer, stable Rust with the MSVC toolchain, and Visual Studio Build Tools with the Desktop development with C++ workload and Windows SDK. Open PowerShell in the repository and run

```powershell
npm ci
npm run tauri dev
```

`npm ci` installs the versions in `package-lock.json`. Tauri starts the frontend and native desktop app. `npm run dev` starts only the web frontend, so native database features need the Tauri app. To build a Windows installer, run `npm run tauri build`. Outputs go under `src-tauri/target/`.

Google is optional. To configure a local build, put the Desktop client ID in the ignored `.env.local` file as `VITE_GOOGLE_CALENDAR_CLIENT_ID`. An optional matching Desktop-client value can be provided as `DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET` for token-endpoint compatibility. That value is embedded in the native executable and can be recovered from it. Never put secrets or tokens in `VITE_` variables or commit `.env.local`. See the setup guide for the complete steps.

## 6. How tests run on GitHub

GitHub Actions reads `.github/workflows/ci.yml`. The **Daymark checks** workflow runs on pushes to `main` or `v1`, pull requests targeting either branch, a weekly schedule at 06:00 UTC Monday, and manual dispatch. Scheduled runs use the default branch. A newer run for the same workflow and ref can cancel an older one.

Two jobs run independently on temporary Windows runners.

| Job | Steps in order |
| --- | --- |
| Frontend checks | Check out code, install Node 22, `npm ci`, `npm audit`, `npm run check`, `npm test`, `npm run build`. |
| Rust checks | Check out code, install stable Rust and pinned `cargo-audit`, audit `Cargo.lock`, check formatting, run locked tests, then run `cargo check --locked`. |

`npm run check` runs Biome and TypeScript. `npm test` runs Vitest tests. The build checks that the production frontend bundles. Rust tests exercise native logic and integrations; live Google tests require an account and are not part of the default suite. Audits check known dependency advisories and can fail a job. Review warnings even when a command exits successfully.

To inspect a run, open the repository's **Actions** tab, choose **Daymark checks**, open the run, then open the failed job and expand the red step. Green means that step or job passed, red means it failed, and a skipped step did not run. Steps after a failure normally skip. One job can pass while the other fails. Permissions may limit who can view logs. To run manually, use **Actions → Daymark checks → Run workflow** if you have permission.

For example, if **Frontend checks** is red at `npm test` and **Rust checks** is green, open the frontend step and find the first failing test and its error. Note the commit shown on the run. Run `npm test` at that commit locally with Node 22 and compare the error and environment.

To reproduce the checks locally from the repository root

```powershell
npm ci
npm audit
npm run check
npm test
npm run build
cargo fmt --all --check --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo check --locked --manifest-path src-tauri/Cargo.toml
```

For the same Rust dependency audit, install `cargo-audit` with `cargo install cargo-audit --version 0.23.0 --locked`, then run `cargo audit --file src-tauri/Cargo.lock`. A passing local run cannot prove a hosted run passed. Check the exact commit and failing step.

## 7. Git branches and pull requests

Git records commits, which are snapshots of changes. A branch is a movable name for a line of commits. A pull request (PR) asks to merge changes into another branch. A branch does not affect `main` until its changes are merged.

The recorded branch snapshot on 15 December 2026 had 13 remote branches. Branches and PRs can change, so check **Code → Branches** and **Pull requests** for the current list.

- `main` contains the current v2 work.
- `v1` preserves the previous app.
- Eleven `dependabot/` branches hold proposed dependency updates in PRs. Dependabot creates these to help maintain dependencies. They are not separate installed copies of Daymark. Their proposed versions do not enter `main` until merged. Keep active PR branches while reviewing them. Close or merge a PR before removing its branch when appropriate.

The recorded dependency proposals were

| GitHub branch | Pull request | Proposed update |
| --- | --- | --- |
| `dependabot/cargo/src-tauri/rusqlite-0.43.0` | [#8](https://github.com/YuvixSinh/habittracker/pull/8) | Rust `rusqlite` 0.41.1 → 0.43.0. |
| `dependabot/cargo/src-tauri/sha2-0.11.3` | [#3](https://github.com/YuvixSinh/habittracker/pull/3) | Rust `sha2` 0.11.1 → 0.11.3. |
| `dependabot/cargo/src-tauri/tauri-plugin-dialog-2.9.0` | [#5](https://github.com/YuvixSinh/habittracker/pull/5) | Rust `tauri-plugin-dialog` 2.8.4 → 2.9.0. |
| `dependabot/cargo/src-tauri/windows-sys-0.101.0` | [#7](https://github.com/YuvixSinh/habittracker/pull/7) | Rust `windows-sys` 0.61.2 → 0.101.0. |
| `dependabot/github_actions/actions/setup-node-7.2.0` | [#1](https://github.com/YuvixSinh/habittracker/pull/1) | GitHub's Node setup action 6.5.0 → 7.2.0. |
| `dependabot/github_actions/dtolnay/rust-toolchain-d915a31d3cb64096b97269d1c7dd6373c82e7d31` | [#2](https://github.com/YuvixSinh/habittracker/pull/2) | Updates the pinned Rust toolchain setup action revision. |
| `dependabot/npm_and_yarn/biomejs/biome-2.6.10` | [#9](https://github.com/YuvixSinh/habittracker/pull/9) | Biome 2.6.8 → 2.6.10. |
| `dependabot/npm_and_yarn/lucide-react-1.89.0` | [#10](https://github.com/YuvixSinh/habittracker/pull/10) | `lucide-react` 0.468.0 → 1.89.0. |
| `dependabot/npm_and_yarn/tauri-apps/cli-2.13.0` | [#4](https://github.com/YuvixSinh/habittracker/pull/4) | Tauri CLI 2.12.5 → 2.13.0. |
| `dependabot/npm_and_yarn/testing-library/jest-dom-8.0.0` | [#11](https://github.com/YuvixSinh/habittracker/pull/11) | `@testing-library/jest-dom` 6.9.1 → 8.0.0. |
| `dependabot/npm_and_yarn/vite-8.4.2` | [#6](https://github.com/YuvixSinh/habittracker/pull/6) | Vite 6.4.6 → 8.4.2. |

Use `git status` to see local changes and the current branch. `git branch` lists local branches; `git branch -r` lists cached remote-tracking branches. GitHub's branch page shows the remote list. A local branch and a remote branch can be removed independently. Review the work and PR status before deleting either.

### Following a change

1. Inspect `git status` before editing so you know which files already have changes.
2. Make a focused change and run the relevant local checks from section 6.
3. Review `git diff` and commit the intended files. A commit is a saved point in Git history.
4. Push a working branch to GitHub and open a pull request targeting `main`. Review the changes and Actions results before merging.
5. After merging, confirm the checks on the new `main` commit. Keep credentials, local databases, and personal backups out of commits.

## 8. Verification and release status

The recorded local verification on 15 December 2026 passed 308 frontend tests, 150 Rust unit tests and 3 integration tests, plus build and compile checks. One live Calendar test was ignored by default. The Rust dependency audit reported three advisories for review. GitHub [run 79](https://github.com/YuvixSinh/habittracker/actions/runs/49672348660) on `692c492` passed Rust checks but failed the frontend `npm test` step. The exact hosted failure was not established. The frontend build step in that run was skipped. Check newer runs for the current result.

The later failure in run 80 was traced to tests expecting 24-hour labels on a runner using 12-hour labels. Commit `d8889b8` corrected the tests and [run 81](https://github.com/YuvixSinh/habittracker/actions/runs/50409347287) passed both jobs. On 20 December 2026, the task-date and habit-animation change in `7843516` passed 313 frontend tests, 150 Rust unit tests and 3 integration tests locally. One live test was ignored. The production frontend and Windows no-bundle executable also built. In [run 84](https://github.com/YuvixSinh/habittracker/actions/runs/50687137341), the frontend passed and the Rust job was canceled when a newer run started. Check [Daymark checks](https://github.com/YuvixSinh/habittracker/actions/workflows/ci.yml) for the latest result.

The separate Windows release workflow runs on version tags or manual dispatch from `main`. It verifies versions and checks, builds an NSIS installer and checksum, runs smoke tests, and can publish draft release assets. A draft is not a signed, approved public release. Live Google consent and sync, clean-machine installer checks, signing, asset rights, privacy notices, and commercial release requirements still need review. Follow the [release checklist](release-checklist.md) on the exact commit and installer before distributing it.

## 9. Where to go next

- [User flows](ux-flows.md) for screen-by-screen behavior.
- [Google setup](google-calendar-setup.md) for OAuth and sync troubleshooting.
- [Data contracts](data-contracts.md) for schemas, backup limits, and sync rules.
- [Implementation status](implementation-status.md) for dated verification records.
- [Third-party notices](../THIRD-PARTY-NOTICES.md) for the current distribution inventory and open review items.

**Glossary** — A dependency is a library or tool the project uses. A test checks an expected behavior. CI means continuous integration, the automated checks run as changes arrive. OAuth is the permission flow used for Google access. A migration updates the database schema while preserving records. A release is a packaged version intended for distribution.
