# Implementation status

## Current state

Daymark contains the local-first desktop workflow: monthly habits, duration-based archiving, daily mood and energy check-ins, monthly and daily charts, journal editing, multiple daily captures, date-specific to-dos, settings, and JSON backup/restore.

## Previously recorded validation

The preceding feature pass recorded successful frontend and Rust checks and a Windows Tauri release build. Re-run the checklist in [`release-checklist.md`](release-checklist.md) for the exact commit intended for distribution. A prebuilt installer is not currently published with this repository.

## Deliberately deferred

The app does not yet include cloud sync, a web/mobile build, encrypted backups, CSV/Markdown export, full-text journal search, system-tray reminders, or a Pomodoro/life timer. These should be planned and confirmed before implementation.

## Next handoff

Prepare a confirmed plan for the calendar/list to-do experience and the Pomodoro life-tracking timer. Keep that work separate from the current local data model until the owner approves the design.
