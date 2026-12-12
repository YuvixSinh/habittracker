# Privacy and local storage

This page describes the current Daymark implementation. It is a technical data overview; it is not a substitute for a published legal privacy notice for a commercial release.

## Data stored on this computer

Daymark has no user account. Habit records and history, mood and energy entries, journal entries, daily captures, tasks, and planner events are stored in the app's SQLite database. Study-session history and the optional weekly study-time target are kept in local webview storage used by Focus. The target is not part of JSON backups. The database normally resides at `%APPDATA%\app.daymark.local\daymark.sqlite3`.

Local database files are not encrypted by Daymark. Protect the Windows account and device that contain them. JSON backup files are also plaintext; store them securely and share them only when you intend to share their contents. Backup format v6 includes Daymark-created calendar events and optional Focus study data (sessions and subjects). It excludes Google-imported events and Google account identifiers, credentials, and sync state. Check the import preview before restoring a file.

Google OAuth credentials are stored in the current Windows user's Credential Manager, separately from the SQLite database and webview storage. The SQLite database also stores the dedicated Daymark Google Calendar ID and its incremental-sync token, along with imported Google events and sync markers for Daymark-created events. These identifiers and sync details are local app data; they are not included in JSON backups. After an account disconnect or switch, a previously synced Daymark-created event row retains its `last_synced_at` timestamp solely as a local reconciliation marker, so a later sync can match the same event row without duplicating it. That timestamp is not an account token or remote event ID, is not sent as an event field, and is omitted from JSON backups.

The Windows NSIS uninstaller's optional **Delete app data** choice removes the app's `%APPDATA%` and `%LOCALAPPDATA%` data directories, but it does not currently remove the separate Google OAuth credential from Credential Manager. To remove that credential, disconnect Google Calendar in Daymark before uninstalling. This distinction must be made clear to users until the installer can safely remove the credential only when they explicitly choose to delete app data.

## Optional Google Calendar event sync

Google Calendar is optional. Daymark uses OAuth with PKCE in the system browser and a dedicated calendar marked for Daymark. On the first sync, if that calendar is not already present, Daymark creates a calendar named “Daymark” in the connected Google account. The Sync action imports events from that calendar and sends pending Daymark-created events. Creating a Planner event while connected also triggers an immediate sync, which sends its title, dates/times, optional details, and optional location to Google and may import Google-side changes. Later imports and refreshes require the user's Sync action.

When Daymark does not have a stored calendar ID, it pages through Google Calendar list entries to find the calendar marked for Daymark. The request asks Google to return only each item’s ID, name (summary), and description, plus the response-level next-page token; Daymark checks entries until it finds the marked calendar and does not save the other entries. Daymark fetches event data only from the dedicated calendar and does not modify other calendars. Habits, mood and energy check-ins, journal entries, daily captures, tasks, study sessions, and the weekly study target are not sent to Google. Activity/mood comparisons are calculated from local check-ins and are not transmitted. Disconnecting removes imported Google-event rows, the stored calendar ID and incremental-sync token, and Google event IDs from Daymark-created rows; it also removes the saved OAuth credential after attempting token revocation. A successful new connection clears the previous account's imported event rows, calendar ID, sync token, and remote event IDs before storing the new credentials. In both cases Daymark-created event rows stay on the device and retain only their local `last_synced_at` reconciliation marker, which is used to match an event again after reconnect and is not sent to Google. If Google cannot confirm revocation, Daymark still disconnects locally and removes the saved credential, but reports that remote revocation could not be confirmed.

Live sign-in and sync require a configured public Desktop OAuth client ID. No client secret should be created, bundled, or shipped.

## Network behavior

The current repository sends network requests to Google for account connection, token refresh or revocation, Calendar sync, and the automatic sync triggered when a Planner event is created while connected. A source search found no advertising or third-party analytics/telemetry SDKs. Daymark's local charts and summaries are computed from local records.

The packaged content security policy allows bundled local assets and Tauri IPC; it does not permit remote scripts, images, or fonts. Recheck network behavior on the exact release commit before distributing the app.

## Release notice requirements

Before a commercial release, publish a user-facing privacy notice with the product, contact details, retention/deletion behavior, supported backup process, and Google data-use explanation. Keep it aligned with the exact shipped features and OAuth scopes.
