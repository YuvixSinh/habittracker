# Phase 1 Architecture

The desktop application uses a Tauri 2 host. The webview loads a locally bundled React and TypeScript interface built by Vite. The Rust host is intentionally empty in Phase 1: later phases add typed commands and Rust-owned SQLite storage.

## Process boundaries

- React components own presentation and temporary view state.
- Tauri commands will provide a narrow typed interface to Rust in later phases.
- Rust will own database connections, migrations, repositories, file dialogs, and system integrations.
- The frontend will never issue SQL or make remote HTTP requests.

## Phase 1 files

- `src/App.tsx`: minimal Today and Settings views.
- `src/styles/theme.css`: Tailwind import and dark/light/system design tokens.
- `src-tauri/src/lib.rs`: minimal Tauri application builder.
- `src-tauri/tauri.conf.json`: local frontend URL, CSP, window, and NSIS target.
- `src-tauri/capabilities/default.json`: core webview permissions only.

No user data is persisted in Phase 1.
