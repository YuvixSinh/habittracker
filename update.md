# Daymark update notes

This file summarizes the major changes on the v2 `main` branch for review. It is temporary and can be deleted after reading.

## Product changes

- Combined the dashboard’s **Focus** and **Habits** views, with task planning, a calendar, study sessions, and habit tracking in the same workspace.
- Added Day/Week/Month planner views, date navigation, task details and postponement, study-session notes, subject colours, pause-aware calendar blocks, Pomodoro intervals, and timer-end sound settings.
- Added event-only Google Calendar sync. Daymark-created Planner events sync to a dedicated Daymark calendar, and Google-side event changes import back. Study sessions, tasks, habits, mood, journal, and other personal records remain local.
- Expanded habit and mood/energy charts with point selection, hover details, month summaries, weekly review, a weekly study target, and descriptive activity/mood comparisons.
- Added journaling, daily captures/reminders, habit scheduling/archive controls, backup and restore, onboarding, settings, accessibility support, and navigation/scroll animations.

## Reliability and visual updates

- Changed the dark palette to black with neutral gray surfaces and aligned spacing and sizing across the segmented view controls.
- Fixed chart point selection near month ends, planner date-arrow alignment, short study-session calendar blocks, and partial Google-sync failures that previously left imported events hidden.
- Hardened local study-history, backup, timer, database migration, and calendar-sync validation. When parseable Focus data needs repair, Daymark now saves the untouched value locally before using normalized records. If the original cannot be backed up, it pauses writes instead of replacing it.
- Improved CI/release checks and documented the data boundaries, privacy behavior, OAuth setup, and release blockers.

## Google Calendar setup status

- The public Desktop OAuth client ID is configured in the ignored local `.env.local` file. It is not committed to Git.
- GitHub release builds still need the repository Actions variable `VITE_GOOGLE_CALENDAR_CLIENT_ID` set in repository settings.
- Live Google sign-in and sync have not been tested with a real account. No client secret is used or stored by the app.

## Verification and packaging

- Latest code commit `eb3032c` has been pushed to `main`. Frontend tests passed: 242 across 27 files. `npm run check` passed with TypeScript clean and 124 existing Biome warnings. `npm run build` passed with 1,626 modules transformed. `cargo fmt --check`, `cargo clippy`, and `cargo test` passed; the Rust suite had 70 unit and 3 integration tests with localhost access enabled.
- CI and dependency audit results previously recorded for `f459946` are historical and do not establish the CI/audit status of `eb3032c`.
- The Tauri no-bundle build succeeded using an alternate in-repo target. Its output was copied to `src-tauri/target/latest-desktop/release/daymark.exe` (9,707,008 bytes; SHA-256 `A4CD8BBC69A8D7E2A087BA63DCB4B9A4E34D3247353A445651CE8D4191F80C24`). The Desktop `Daymark.lnk` now targets that file and it exists. The accidental nested `src-tauri/src-tauri` build folder was safely removed. CI for `eb3032c` remains unverified. No NSIS installer was produced; an earlier NSIS packaging attempt hit Windows error 623 (`makensis.exe` DLL relocation).
- Daymark is still a development build, not a sell-ready release. The release checklist still covers signing, clean-machine install testing, complete third-party notices and icon rights, support/privacy/sales details, and live Google OAuth validation.
