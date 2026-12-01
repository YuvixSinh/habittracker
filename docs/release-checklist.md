# Release checklist

## Build and verification

- Record the branch and commit being released.
- Run `npm run check`, `npm test -- --run`, and `npm run build`.
- From `src-tauri`, run `cargo fmt --check`, `cargo test`, and `cargo check`.
- Run `npm run tauri build` on Windows and launch the packaged app.
- Verify onboarding, dashboard navigation, date navigation, habit editing, mood check-in, journal save, captures, to-dos, Focus timer controls, Planner event display/create, and backup restore.
- If Google sync is enabled in this build, configure `VITE_GOOGLE_CALENDAR_CLIENT_ID` and test connect/disconnect, imported timed and all-day events, Daymark-created events, repeated sync without duplicates, and switching accounts. Live Google checks cannot be substituted by mocked tests.
- Repoint the Windows Daymark desktop shortcut to the exact executable built from the release commit.

## Google OAuth release requirements

- Enable the Google Calendar API in the project's Cloud Console.
- Configure the consent screen and add tester accounts if the app is still in testing.
- Build with the public Desktop OAuth client ID. Never ship a client secret.
- Confirm the consent includes `calendar.app.created` and `calendar.calendarlist.readonly`; explain the dedicated calendar and event-only scope in the consent text.
- Complete any Google OAuth verification requirements for the intended distribution audience.

## Tester handoff

- Share the Windows installer or complete release folder, not the repository database, `node_modules`, or personal backup files.
- Tell testers the commit/build they are using and whether Google connection is configured.
- Testers need a Windows machine and WebView2. They do not need Node.js, Rust, Git, or Visual Studio Build Tools.
- Do not claim live Google sync has been validated until it has been tested with a configured OAuth client and a real Google account.
