# Privacy and local storage

Daymark is local-first. It has no account, cloud synchronization, advertising, analytics, telemetry, or remote health integration. Normal use keeps records in SQLite on this Windows computer.

The database is normally stored at %APPDATA%\app.daymark.local\daymark.sqlite3. It is protected by the user's Windows account and device security; local storage is not encryption.

Backup exports are plaintext JSON files. Store them securely and avoid sharing them unless you intend to share the included records. The import flow validates a complete backup before replacing current data.

The packaged app's content security policy allows bundled local assets and Tauri IPC. It does not load remote scripts, images, fonts, or application data during normal use.
