# Agent handoff

## Branch and commit workflow

Use `main` as the shared integration branch unless the owner requests another branch. The owner asks for incremental commits and pushes after each major change. Verify each committed change and keep the worktree clean before handing it off.

## Current product boundaries

- Daymark is a local-first Windows desktop app.
- Google Calendar event sync is optional, manual, and limited to the dedicated Daymark calendar. It imports calendar events and sends events created in the Daymark Planner.
- To-do items and study sessions remain local; do not add Google Tasks or study-session sync without an explicit request.
- OAuth uses the system browser with PKCE. Store credentials in Windows Credential Manager; never add a client secret or place tokens in SQLite/browser storage.
- A public client ID must be configured as `VITE_GOOGLE_CALENDAR_CLIENT_ID`. The owner has not provided one; live Google sign-in and sync have not been tested.
- Disconnect/reconnect clears imported Google events and sync state, while preserving local Daymark-created events for the next account.
- Preserve historical habit entries, backup compatibility, and the versioned migration sequence. Current schema version: 9.

## Verification commands

    npm run check
    npm test -- --run
    npm run build
    cd src-tauri
    cargo fmt --check
    cargo test
    cargo check

For the Google sync tests, localhost mock-server access may require an escalated test run in restricted environments.

## Current handoff

See [`SESSION_HANDOFF_2026-12-01.md`](SESSION_HANDOFF_2026-12-01.md) for the latest commit, verification results, and remaining release steps. Current code is pushed to `main`; remaining work is configuring an OAuth client ID for live validation and rebuilding/repointing the Windows desktop shortcut.
