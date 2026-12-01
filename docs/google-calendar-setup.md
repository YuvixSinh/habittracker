# Google Calendar sync setup

Daymark's Google Calendar integration is **not active yet**. The app does not currently have an OAuth flow or secure token storage, and no calendar data is sent to Google. The Settings status must remain “Not connected” until both are implemented and configured.

## Google Cloud setup

When enabling the integration:

1. Create or select a project in Google Cloud Console.
2. Enable the **Google Calendar API** for that project.
3. Configure the OAuth consent screen with Daymark's app name, support email, and privacy policy. During private testing, add the Google accounts that will test the app as test users.
4. Create an OAuth client with application type **Desktop app**. The installed app must use the system browser, a loopback redirect such as `http://127.0.0.1:<temporary-port>`, and PKCE. Google does not require a client secret for this installed-app flow; do not create or ship one.
5. Configure the resulting **public client ID** for the Daymark build. The planned configuration key is `VITE_GOOGLE_CALENDAR_CLIENT_ID`; use a local `.env.local` for development and a protected build environment for releases. This ID is not a password, but the app must not contain a client secret.

The approved product scope is two-way sync of Daymark planner tasks and study sessions. That requires Google Calendar event read/write access and duplicate-safe event mappings. OAuth tokens must be stored in Windows Credential Manager (or another OS credential vault), never in browser storage or the app's SQLite data.

## What remains before sign-in can work

Adding a client ID alone will not enable connection. Daymark still needs the PKCE loopback sign-in flow, secure token storage and refresh, disconnect/revoke handling, and conflict-safe two-way sync. Until those pieces are implemented and tested, the Google Calendar Settings control stays disabled and the app remains local-only.
