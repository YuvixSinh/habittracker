# Daymark update notes

This temporary file summarizes the major changes for review. You can delete it after reading.

## Current checkpoint

Frontend check and the 35-file/294-test suite passed before the final cancel/delete/copy refinements; focused regression tests and scoped Biome/TypeScript checks passed afterward. The final local no-bundle Tauri build succeeded and refreshed the executable targeted by `Desktop\Daymark.lnk` (`src-tauri/target/latest-desktop/release/daymark.exe`). In main-push CI run 49027389189, the frontend job passed and the Rust job failed at `cargo test` because of two test compile errors, which have since been fixed. A follow-up test-only change fixes the Rust test import and assertions, including the unsynced-delete expectation; runtime tombstone behavior is unchanged. A focused no-network Rust regression passed locally, but the loopback mock-server tests are blocked by this sandbox, so no full Rust suite pass is claimed. The exact-commit Rust CI rerun is pending. The Windows installer build/smoke uses a separate workflow and remains pending because it runs only for a `v*` tag or manual dispatch. Rendered visual QA also remains pending.

## Product

- Habit tracking with checkbox and numeric goals, schedules, archive/restore, monthly progress, and historical entries.
- Daily mood and energy check-ins by hour, notes and activities, trend charts, monthly summaries, and weekly review.
- Journaling and multiple daily thoughts, moments, and reminders.
- Tasks, calendar, study timers, subjects and colours, session notes, pause-aware study blocks, day/week/month views, and a weekly study target.
- Optional Google Calendar sync on a dedicated Daymark calendar. Planner events can be created, edited, and deleted in Daymark and synced to Google. Study sessions, tasks, habits, and personal reflections remain local.
- Dark, light, and system themes, onboarding, keyboard navigation, backup/restore, quick actions, and repeated scroll-reveal animations.

## Pending reliability and release changes

- **Planner event sync:** Daymark event creates, edits, and deletes are queued locally. Updates use conditional Google Calendar PATCH requests with ETags; deletes also use ETags. A Google version conflict leaves the local change pending for a later sync. Offline operations remain queued, and retries reuse the same event identity to avoid duplicate or orphan events after a lost response.
- **Planner event controls:** Daymark-created events can be edited or deleted from the event list. The form supports cancelling edits, and deletion requires an inline confirmation. Busy states, focus handling, and accessible error/status messages guide the operation; Google-imported events remain read-only.
- **Conflict-safe reconciliation:** Sync compares local and Google timestamps, preserves newer local edits across cancellations or missing events, avoids resurrecting confirmed deletions, and reconciles older duplicate rows. Google-imported events remain separate from editable Daymark events.
- **Backup v7 and restore safeguards:** Backups can include opaque Google event IDs and a one-way fingerprint of the dedicated calendar ID. Restore reuses remote IDs and removes matching imported duplicates only when the connected calendar fingerprint matches; otherwise it preserves imported rows and restores events without remote mappings. Export and replacement restore also stop when a Daymark calendar deletion is still waiting to sync, so that pending deletion is not silently lost.
- **Restore and startup guidance:** Restore preview explains in plain language when saved calendar events are not linked to the connected Google Calendar and advises checking that calendar before syncing. Startup recovery gives separate guidance for a newer database and other retryable errors.
- **Startup database recovery:** If the local database cannot be opened or migrated, a startup gate leaves the existing database untouched, blocks app access to it until startup succeeds, and provides diagnostics and a same-path retry. Desktop installer behavior still requires verification.
- **Credential cleanup:** The NSIS uninstall hook preserves the saved Google sign-in by default. Removing that credential requires explicit opt-in with `/DELETEAPPDATA`; the Windows smoke workflow checks default preservation and opt-in removal using dummy credentials on a GitHub-hosted runner.
- **Focus timer accessibility:** The timer exposes accessible timer semantics and polite announcements for starting/resuming, minute changes, pausing, resetting, completion, and saving a session, without announcing every second.
- **Release documentation:** Architecture, data contracts, Google setup, privacy and release guidance were updated. The expanded third-party notices inventory covers production dependencies and locally inspected installer components, but remains a draft pending exact-candidate review and legal/rights clearance.
- **Repository cleanup:** Removed 1,665,846,504 bytes of ignored Cargo release/build cache while preserving the `daymark.exe` used by the desktop shortcut. The workspace measured 344,459,806 bytes (~0.32 GiB) afterward. `.gitignore` continues to exclude generated and private data while keeping source and documentation trackable.

## Verification status

`npm run check` passed earlier in this working batch with 124 non-blocking Biome warnings. Before the final cancel/delete/copy refinements, the frontend suite passed with 294 tests across 35 files. The final refinements have focused tests, and their scoped Biome and TypeScript checks passed. In CI run 49027389189, the frontend job passed; Rust `cargo test` failed because of two test compile errors that have since been fixed. The follow-up change is test-only: it fixes the test import and expectations, including the unsynced-delete tombstone expectation, without changing runtime behavior. A focused no-network Rust regression passed locally; mock-server tests cannot run in this sandbox because loopback requests are blocked, so a full Rust suite pass is not claimed. Exact-commit Rust CI rerun is pending. The final local no-bundle Tauri build succeeded; this does not verify the installer.

Still pending for the current candidate: exact-commit CI rerun, the separate Windows release workflow (tag-triggered or manually dispatched), and rendered visual QA. A regular main push does not build or smoke-test the installer. Earlier baseline results do not substitute for these checks. No claim about release or sales readiness is made here.
