# Release checklist

Before sharing a Windows test build:

- Run npm run check and npm test -- --run.
- Run cargo fmt --check, cargo test, and cargo check from src-tauri.
- Run npm run tauri build on Windows.
- Launch the packaged build and verify onboarding, dashboard navigation, date navigation, habit editing, mood check-in, journal save, captures, to-dos, and backup restore.
- Share the installer or complete release folder, not the repository database, node_modules, or personal backup files.
- Record the commit and branch used for the test build.

Testers need a Windows machine and WebView2. They do not need Node.js, Rust, Git, or Visual Studio Build Tools.
