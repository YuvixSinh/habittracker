# Privacy Plan

Daymark Version 1 is designed for offline, local use. It has no account, cloud synchronization, advertising, analytics, telemetry, or remote health integration.

Phase 1 does not persist user records. Later, the Rust host will store records in SQLite in the operating system's standard Tauri application-data directory. Routine use must not transmit personal records over a network.

Backups in Version 1 are planned as plaintext files. The app must warn users to store backup files securely. Local storage is not the same as encryption; Daymark will rely on the user's Windows account and device protection.

The configured Content Security Policy permits local application resources and Tauri's local IPC transport only. No remote scripts, images, fonts, or connections are allowed.
