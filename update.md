# Daymark update notes

This temporary file summarizes the major changes for review. You can delete it after reading.

## Current checkpoint

Frontend check and the 35-file/294-test suite passed before the final cancel/delete/copy refinements; focused regression tests and scoped Biome/TypeScript checks passed afterward. The local Rust suite now passes (121 unit tests and 3 data-flow tests). Follow-up fixes make Planner deletion report success when sync confirms and removes the tombstone, correct an offline sync test expectation, and serialize tests that share the calendar-operation lock. Main-push CI run 49027389189 had a passing frontend job and a Rust failure from two test compilation errors; follow-up run 49029752245 also failed in Rust and is superseded by these fixes. Code commit 6440aed passed GitHub Actions run 49032091521 for both Rust and frontend checks. The final no-bundle desktop executable was rebuilt from this runtime fix and copied to the executable path targeted by the Desktop Daymark shortcut. The Windows installer build/smoke uses a separate workflow and remains pending because it runs only for a `v*` tag or manual dispatch. Rendered visual QA also remains pending.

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
- **Repository cleanup:** Removed about 12.3 GB of ignored Rust release, debug-test, and temporary build caches across this cleanup while preserving the updated `daymark.exe` targeted by the desktop shortcut. The current workspace measures 338,857,266 bytes (~0.32 GiB). `.gitignore` continues to exclude generated and private data while keeping source and documentation trackable.

## Verification status

`npm run check` passed earlier in this working batch with 124 non-blocking Biome warnings. The frontend suite passed with 294 tests across 35 files. `cargo test --locked` passed locally with 121 unit tests and 3 data-flow tests. The follow-up includes a small runtime correction to report a confirmed deletion as successful after sync removes its tombstone, plus test serialization for shared calendar-operation lock tests. Prior GitHub Rust failures are superseded by the local passing run and successful GitHub Actions run 49032091521 for code commit 6440aed. The final no-bundle desktop executable was rebuilt from the runtime correction and refreshed at the Desktop Daymark shortcut target. The separate Windows installer workflow remains pending.

Still pending for the current candidate: the separate Windows release workflow (tag-triggered or manually dispatched) and rendered visual QA. A regular main push does not build or smoke-test the installer. Earlier baseline results do not substitute for these checks. No claim about release or sales readiness is made here.
