# Daymark

Daymark is a Windows desktop workspace for private habit tracking, mood and energy check-ins, and journaling. Version 1 uses Tauri 2, React, TypeScript, Rust, and SQLite. Personal records are intended to remain in the application data folder on the user's computer.

## Prerequisites

- Windows 10 or later.
- Node.js LTS compatible with the Vite toolchain (see `.nvmrc`).
- Rust stable toolchain with the MSVC target.
- Visual Studio C++ Build Tools and Windows SDK. Run native commands from a Visual Studio Developer Command Prompt.

## Development

```powershell
npm install
npm run dev
```

For the desktop host, use a second Developer Command Prompt:

```powershell
npm run tauri dev
```

## Validation

```powershell
npm run check
npm test
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

`npm run tauri build` targets the Windows NSIS installer. The Rust and Tauri build commands require the Windows native build prerequisites above.

## Phase 1 scope

Phase 1 provides only the app shell, Today and Settings views, theme selection, and build/test configuration. Habit tracking, mood, journal, database persistence, and backup are implemented in later phases. Theme selection is currently session-only.

## Privacy

The application is designed for offline local use and should make no routine network requests. No account, analytics, telemetry, advertisements, or cloud sync are included. Phase 1 contains no personal-data persistence yet. Future database and backup behavior will be documented here before user data is stored.

See `docs/architecture.md`, `docs/privacy.md`, and `docs/release-checklist.md` for project notes.
