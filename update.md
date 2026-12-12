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
- Added page-wide scroll reveal coverage for the dashboard greeting and Focus/Habits tabs, every page topbar, the weekly study goal, and page sections. The reveal lifecycle reattaches after welcome completion and page changes, replays on repeated downward scrolling, reverses while scrolling up, and respects reduced-motion preferences. Targeted keyboard-focus visibility is covered for task entry and numeric cells.

## Google Calendar setup status

- The public Desktop OAuth client ID is configured in the ignored local `.env.local` file. It is not committed to Git.
- GitHub release builds still need the repository Actions variable `VITE_GOOGLE_CALENDAR_CLIENT_ID` set in repository settings.
- Live Google sign-in and sync have not been tested with a real account. No client secret is used or stored by the app.

## Verification and packaging

- Latest pushed code/UI commit is `22848af` on `main`. Frontend tests passed: **249 across 27 files**. `npm run check` passed with TypeScript clean and **124 existing Biome warnings**. `npm run build` passed with **1,626 modules transformed**. Rust fmt, clippy, and 70 unit + 3 integration tests were verified on `eb3032c`; there are no later Rust changes through `22848af`.
- GitHub Actions [run 48970137290](https://github.com/YuvixSinh/habittracker/actions/runs/48970137290) passed for `22848af`, including frontend and Rust checks. The Windows `smoke-test` job added in `6b2192c` gates publish but has not run for this candidate. No local NSIS installer is available.
- The Desktop `Daymark.lnk` targets `src-tauri/target/latest-desktop/release/daymark.exe` (9,707,008 bytes; SHA-256 `0787E6B032A2A62A01F5F176160301880545DDD8F9CB023591F18E9F2B6BDDE3`). Do not claim a runtime launch of this executable; an old-path Daymark window remains open.
- Daymark is still a development build, not a sell-ready release. The release checklist still covers signing, clean-machine install testing, complete third-party notices and icon rights, support/privacy/sales details, and live Google OAuth validation.
