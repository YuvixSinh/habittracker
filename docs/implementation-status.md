# Implementation status

## Current state

Daymark includes its local-first daily workflow: monthly habits and tracking periods, mood and energy check-ins with charts, journal editing, multiple daily captures, local to-do lists, a Focus timer with study-session history, and a Planner with day/week/month views.

The Planner also supports calendar events. Users can manually import and update events from the dedicated Daymark Google Calendar and create timed events in Daymark that are sent to Google. Events are stored locally as well. Tasks and study sessions remain local and are not synchronized to Google. Account disconnect/reconnect clears imported events and sync state, while preserving local Daymark events for the next account.

The current database schema is migration version 9. Calendar sync uses OAuth PKCE in the system browser and stores credentials in Windows Credential Manager. No client secret is used.

## Validation status

For commit `7411889` and its committed prerequisites, the reported checks passed: frontend tests (59/59), production frontend build, 41 Rust unit tests, and 3 Rust integration tests. The Rust suite required localhost access for the sync mock server. Live Google sign-in and remote synchronization have not been tested because no Google OAuth desktop client ID is configured.

Re-run the commands in [`release-checklist.md`](release-checklist.md) on the exact commit intended for distribution. A prebuilt installer is not currently published with this repository.

## Setup still required

Before Google Calendar can be connected in a release, configure a public Desktop OAuth client ID as `VITE_GOOGLE_CALENDAR_CLIENT_ID`, enable the Google Calendar API, and complete the Google consent-screen setup appropriate for testers. See [`google-calendar-setup.md`](google-calendar-setup.md). Google Tasks sync and study-session sync are intentionally outside the current feature scope.

## Remaining release work

- Configure a Google OAuth client ID and perform live sign-in, import, create, and account-switch checks.
- Update the release record with the actual tested commit and build artifact.

The current Windows executable was built at `src-tauri/target/latest-google-events/x86_64-pc-windows-msvc/release/daymark.exe`. The desktop shortcut at `C:\Users\Yuvraj Singh\Desktop\Daymark.lnk` now points to that executable.
