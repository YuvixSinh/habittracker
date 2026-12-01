# Session handoff: Google Calendar events

## Current state

- Repository: `YuvixSinh/habittracker`, branch `main`.
- Latest pushed commit: `ac896f7` — `Add secure Google account sign-in`.
- Earlier pushed commits in this work: `e597edf` (study calendar duration fix), `c73b97c` (Pomodoro controls), and `d952590` (Google Calendar setup status).
- The OAuth foundation is committed. It uses desktop OAuth with PKCE, opens the system browser, and stores credentials in Windows Credential Manager. The Settings panel supports connect/disconnect and reports setup status.
- The user has no Google OAuth desktop client ID, so live Google sign-in/API behavior has not been tested. The existing setup guide is `docs/google-calendar-setup.md`.
- The attempted study-session sync prototype was stopped and removed after the user narrowed scope. Do not resume or rely on that prototype.

## User's clarified scope

Implement a simple Google Calendar event connection:

1. Import events from the dedicated Daymark calendar into Daymark.
2. Let users create events in Daymark and sync those events to that Google calendar.
3. Keep study sessions local; never send them to Google Calendar.
4. Do not sync Google Tasks unless the user asks for it.

The user had previously selected a dedicated Daymark calendar to avoid unrelated calendars. Keep that choice.

## Product decision still needed

Daymark currently has study sessions and date-only todos, but no obvious first-class calendar-event model. Before implementation, inspect the current calendar UI and decide whether to add a small event model/UI or whether the user intends dated todos to act as events. Prefer confirming this from the app's existing flows or asking one concise question if it cannot be inferred. Do not map study sessions to events.

## Incomplete work and verification

- The calendar-sync agent was stopped at the scope pivot. It had begun an over-scoped study-session sync prototype; those changes were removed. Verify `git status` before proceeding because the current environment reported stale-looking modified-file status even after the content diff was reversed.
- No calendar event sync is implemented yet.
- OAuth foundation checks previously reported by the implementation agent: `cargo check --offline`, 4 OAuth unit tests, `npm run build`, and all 58 frontend tests passed. No live OAuth test was possible without a client ID.
- The interrupted study-session prototype's Rust test command had not completed. Do not treat it as passed.
- An independent OAuth review identified three follow-ups: revoke the access token if no refresh token exists; persist/surface reconnect-required state after refresh returns `invalid_grant`; and ignore wrong-state loopback callbacks rather than aborting the OAuth attempt. These were not fixed before the session ended.

## Remaining workflow

1. Confirm the worktree is clean and review the committed OAuth foundation.
2. Implement only event import/create-sync, with study sessions remaining local.
3. Address the three OAuth edge cases above.
4. Add mocked tests for import, create/update, incremental sync, duplicates, and reconnect handling; run existing frontend and Rust suites.
5. Update the remaining project Markdown documents to reflect actual shipped behavior, then commit and push the documentation.
6. Build the latest Windows app in a fresh target directory and repoint `C:\Users\Yuvraj Singh\Desktop\Daymark.lnk` to it.

The user asked for incremental commits and pushes to GitHub and for the desktop shortcut to track the latest app after updates. Be transparent that Google live sync still requires a configured public OAuth client ID.
