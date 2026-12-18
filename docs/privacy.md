# Privacy and local storage

This page describes the current Daymark implementation. It is a technical data overview; it is not a substitute for a published legal privacy notice for a commercial release.

## Data stored on this computer

Daymark has no user account. Habit records and history, mood and energy entries, journal entries, daily captures, Daymark-created tasks, and planner events are stored in the app's SQLite database. Study-session history and the optional weekly study-time target are kept in local webview storage used by Focus. The target is not part of JSON backups. The database normally resides at `%APPDATA%\app.daymark.local\daymark.sqlite3`.

Local database files are not encrypted by Daymark. Protect the Windows account and device that contain them. JSON backup files are also plaintext; store them securely and share them only when you intend to share their contents. Backup format v8 includes Daymark-created calendar events, optional task schedule times, and optional Focus study data (sessions and subjects). It excludes Google-imported event data, Google Tasks snapshots, raw account/calendar IDs, credentials, and sync tokens. For Daymark-created events, it may retain an opaque Google event ID and a one-way SHA-256 fingerprint of the dedicated calendar ID. The fingerprint lets restore reuse remote event IDs only when the destination is connected to the same calendar; without a matching fingerprint, imported rows are preserved and restored events receive no remote mapping. Check the import preview before restoring a file.

Google OAuth credentials are stored in the current Windows user's Credential Manager, separately from the SQLite database and webview storage. The SQLite database also stores the dedicated Daymark Google Calendar ID and its incremental-sync token, along with imported Google Calendar events and sync markers for Daymark-created events. These identifiers and sync details are local app data; they are not included in JSON backups. After an account disconnect or switch, Daymark-created event records stay on the device. Their `last_synced_at` timestamp is retained only as a local reconciliation marker so a later sync can match the same event row without duplicating it; other Google Calendar account IDs and sync state are cleared. That timestamp is not an account token or remote event ID, is not sent as an event field, and is omitted from JSON backups.

The Windows NSIS installer source includes an opt-in cleanup hook: when the user selects **Delete app data**, the uninstaller attempts to remove Daymark's saved Google Calendar credential from the current Windows user's Credential Manager after deleting the app's `%APPDATA%` and `%LOCALAPPDATA%` data directories. Keeping app data and update mode preserve the credential. Ordinary unattended uninstall also preserves it; unattended cleanup requires Tauri's explicit `/DELETEAPPDATA` opt-in. The hook reports a credential-cleanup failure, and it never includes or displays OAuth tokens. This behavior is not verified in a newly built distributable installer yet; confirm it on the exact release candidate before claiming it to users.

## Optional Google Calendar and Google Tasks sync

Daymark uses OAuth with PKCE in the system browser. The requested calendar.events.readonly scope permits event reads, and Daymark reads the primary calendar for the visible Planner range. Those events are read-only in Daymark. The calendar.calendarlist.readonly scope helps identify calendars. The calendar.app.created scope lets Daymark manage events on the marked Daymark calendar, which it creates if needed. Daymark-created events and timed task blocks can sync there. Untimed Daymark tasks and ordinary local records remain local.

The tasks scope permits Google Tasks read/write access. Planner loads task lists and visible items into app memory. Users can create groups and create, edit, delete, complete, or reopen Google tasks. Google due dates contain a date only. Optional time blocks are linked local calendar events and can sync to the Daymark calendar. Their titles, notes, and Google task references can be stored in SQLite and included in backups as event fields. Task snapshots themselves are not saved as a separate collection.

Calendar sync state and imported dedicated-calendar events are stored locally. Primary-calendar events are fetched for display. Disconnecting attempts to revoke the Google credential and removes local sync state; it preserves Daymark-created events. Switching accounts can send those retained events to the newly connected account. Review them before syncing.

The optional Desktop client value can be embedded in the executable for token-endpoint compatibility. It is extractable and cannot be treated as confidential. Keep it out of Git. Live sign-in and sync on the exact release build still require verification.

## Network behavior

Google requests cover authorization, token refresh or revocation, calendar discovery and event reads or sync, and Google Tasks operations. Local charts and summaries are calculated from local records. The packaged content security policy allows bundled local assets and Tauri IPC. Recheck network behavior on the exact release commit before distribution.

## Release notice requirements

Before a commercial release, publish a user-facing privacy notice with the product, contact details, retention/deletion behavior, supported backup process, and Google data-use explanation. Keep it aligned with the exact shipped features and OAuth scopes.
