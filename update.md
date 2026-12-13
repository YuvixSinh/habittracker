# Daymark update notes

This temporary file summarizes the major changes for review. You can delete it after reading.

## Current checkpoint

Latest local update: the Google Tasks toolbar now keeps the group selector, New group, and Add task buttons in one compact row. Calendar event reads resolve the primary calendar to its concrete ID; the app detects a saved Google grant missing `calendar.events.readonly` and prompts to refresh permissions rather than repeatedly showing a 404.

The live, read-only Google check found that the connected account can list its primary calendar metadata and owns that calendar, but the saved OAuth grant does not include the event-read scope. Google returns `404 notFound` for event reads in this state. No Calendar data was changed. The calendar is not yet verified working: refresh permissions in Daymark Settings, accept the Calendar events permission in Google's consent screen, then rerun the live smoke test.

Verification for this update: 141 Rust command tests passed (one live account test is ignored by default), 9 Google Tasks/Calendar UI tests passed, `npm run build` passed, and the no-bundle Windows Tauri build passed. The Desktop shortcut points to `src-tauri/target/latest-desktop-refresh/release/daymark.exe` (10,115,584 bytes; SHA-256 `2CABF56344F658159009866FC07CBD6FE47F7B7DD092A63AEC32C701E9A0DE39`; built 2026-12-13 14:44:17 UTC). The Windows installer smoke workflow remains pending.

Earlier GitHub Actions results apply to earlier commits only: run 49027389189 had a passing frontend job and a Rust failure from two test compilation errors; run 49029752245 also failed in Rust; code commit `6440aed` passed both Rust and frontend checks in run 49032091521. The focused local checks above cover the current changes.

## Product

- Habit tracking with checkbox and numeric goals, schedules, archive/restore, monthly progress, and historical entries.
- Daily mood and energy check-ins by hour, notes and activities, trend charts, monthly summaries, and weekly review.
- Journaling and multiple daily thoughts, moments, and reminders.
- Tasks, calendar, study timers, subjects and colours, session notes, pause-aware study blocks, day/week/month views, and a weekly study target.
- Optional Google integration: Google Tasks lists and task snapshots load into Planner memory, and completion toggles write back to Google Tasks. Timed Daymark tasks mirror as events on the dedicated Daymark Google Calendar; untimed tasks stay local. Study sessions remain local.
- Dark, light, and system themes, onboarding, keyboard navigation, backup/restore, quick actions, and repeated scroll-reveal animations.

## Pending reliability and release changes

- **Planner event sync:** Daymark event creates, edits, and deletes are queued locally. Updates use conditional Google Calendar PATCH requests with ETags; deletes also use ETags. A Google version conflict leaves the local change pending for a later sync. Offline operations remain queued, and retries reuse the same event identity to avoid duplicate or orphan events after a lost response.
- **Planner event controls:** Daymark-created events can be edited or deleted from the event list. The form supports cancelling edits, and deletion requires an inline confirmation. Busy states, focus handling, and accessible error/status messages guide the operation; Google-imported events remain read-only.
- **Conflict-safe reconciliation:** Sync compares local and Google timestamps, preserves newer local edits across cancellations or missing events, avoids resurrecting confirmed deletions, and reconciles older duplicate rows. Google-imported events remain separate from editable Daymark events.
- **Backup v8 and restore safeguards:** Backups include scheduled task times, linked Daymark-created calendar events, and optional local study data. They can include opaque Google event IDs and a one-way fingerprint of the dedicated calendar ID. Restore reuses remote IDs only when the connected calendar fingerprint matches; otherwise it preserves imported rows and restores events without remote mappings. Export and restore stop while a Daymark calendar deletion is waiting to sync.
- **Google Tasks consent:** OAuth requests Calendar event/calendar-list scopes and `https://www.googleapis.com/auth/tasks`. Enable both Google APIs in the same Cloud project; disconnect and reconnect an existing account to grant the added Tasks scope. Live account sign-in and sync remain unverified.
- **Restore and startup guidance:** Restore preview explains in plain language when saved calendar events are not linked to the connected Google Calendar and advises checking that calendar before syncing. Startup recovery gives separate guidance for a newer database and other retryable errors.
- **Startup database recovery:** If the local database cannot be opened or migrated, a startup gate leaves the existing database untouched, blocks app access to it until startup succeeds, and provides diagnostics and a same-path retry. Desktop installer behavior still requires verification.
- **Credential cleanup:** The NSIS uninstall hook preserves the saved Google sign-in by default. Removing that credential requires explicit opt-in with `/DELETEAPPDATA`; the Windows smoke workflow checks default preservation and opt-in removal using dummy credentials on a GitHub-hosted runner.
- **Focus timer accessibility:** The timer exposes accessible timer semantics and polite announcements for starting/resuming, minute changes, pausing, resetting, completion, and saving a session, without announcing every second.
- **Release documentation:** Architecture, data contracts, Google setup, privacy and release guidance were updated. The expanded third-party notices inventory covers production dependencies and locally inspected installer components, but remains a draft pending exact-candidate review and legal/rights clearance.
- **Repository cleanup:** Removed about 12.3 GB of ignored Rust release, debug-test, and temporary build caches across this cleanup while preserving the updated `daymark.exe` targeted by the desktop shortcut. The current workspace measures 338,857,266 bytes (~0.32 GiB). `.gitignore` continues to exclude generated and private data while keeping source and documentation trackable.

## Verification status

Latest results: `npm run check` passed with 143 Biome warnings and TypeScript passed; `npm test` passed 298/298 tests across 35 files; `cargo test --locked` passed 141 unit tests and 3 integration tests; `cargo fmt` and `cargo check --tests` passed. The Desktop Daymark shortcut target has been rebuilt. Live Google account verification, the Windows installer build/smoke workflow, and rendered visual QA remain pending.

Still pending for the current candidate: live Google account verification and the separate Windows release workflow (tag-triggered or manually dispatched). A regular main push does not build or smoke-test the installer. Earlier CI results do not substitute for these checks. No claim about release or sales readiness is made here.
