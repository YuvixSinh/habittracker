# Privacy and local storage

Daymark is local-first. It has no Daymark account, advertising, analytics, telemetry, or remote health integration. Habits, mood and energy check-ins, journal entries, daily captures, to-do items, and calendar-event records are stored in the app's SQLite database on this Windows computer. Study-session history is stored locally by the Focus feature.

The database is normally stored at `%APPDATA%\app.daymark.local\daymark.sqlite3`. It is protected by the user's Windows account and device security; local storage is not encryption. Google OAuth credentials are stored separately in Windows Credential Manager, not in SQLite or browser storage.

## Optional Google Calendar event sync

Google Calendar is optional. The user must connect an account and manually sync from the Planner. Daymark uses a dedicated Google Calendar named “Daymark”; it reads calendar-list metadata to find that app-marked calendar but does not retrieve event data from other calendars. The app imports events from the dedicated calendar and sends events created in Daymark to it. Event titles, dates/times, optional details, and optional locations are therefore shared with Google when a sync occurs. To complete connection, the build must have a public OAuth Desktop client ID configured.

Tasks and study sessions are not sent to Google. Disconnecting or reconnecting clears the locally imported Google-event cache and sync cursor. Daymark-created local events remain on the computer and are detached from the previous Google account so they can be synced to the next account.

## Backups and remote resources

Backup exports are plaintext JSON files. Store them securely and avoid sharing them unless you intend to share the included records. Current backups include habits and entries, mood and energy, journals, to-dos, and daily captures; they do not include calendar events or study sessions.

The packaged app's content security policy allows bundled local assets and Tauri IPC. It does not load remote scripts, images, fonts, or application data during normal local use. Calendar API network requests occur only for the explicit Google connection and sync actions.
