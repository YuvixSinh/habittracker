# Implementation and release status

## Current working batch

- Latest main commit `49392d9` moves task creation into an animated Add task dialog and retries Google Calendar event loading with the concrete primary calendar ID if Google returns 404 for the `primary` alias. The precise cause of the reported 404 still requires a live Google account response.
- Focused verification for this update passed: the Google Tasks panel tests (3 tests), Calendar primary-alias fallback Rust test, primary-events Rust test, `npm run build`, and the no-bundle Windows Tauri build.
- The current Desktop Daymark shortcut now targets `src-tauri/target/latest-desktop-refresh/release/daymark.exe` (10,106,368 bytes; SHA-256 `A1B454E198CB5D980644A10EBF5F2FB24A17834AF85921F781F08C816A48F612`; built 2026-12-13 14:17:41 UTC).
- The current `main` update adds Google Tasks read/completion support, optional Daymark task schedules and their dedicated-calendar event mirrors, OAuth scope/configuration updates, tests, and documentation.
- Current verification passed: `npm run check` (TypeScript passed; 143 Biome warnings), `npm test` (298 tests across 35 files), `cargo test --locked` (141 unit tests and 3 integration tests), `cargo fmt`, and `cargo check --tests`.
- The preserved v1 app remains at `v1` (`3831f5b` locally and in the cached `origin/v1` ref).
- The app remains local-first. Calendar event sync targets only the dedicated Daymark calendar. Google Tasks are fetched into Planner memory and completion changes write back; timed Daymark tasks are mirrored as dedicated-calendar events. Untimed tasks, habits, journal entries, check-ins, captures, and Focus sessions remain local. See [architecture](architecture.md) and [privacy](privacy.md).
- The previous no-bundle executable at `src-tauri/target/latest-desktop/release/daymark.exe` (9,994,240 bytes; SHA-256 `D57E931479AC64F5B9036AF727E706F22118CAE69D5CFFEED5E3AAC2A855B6B8`) is retained as the earlier build. Live account sign-in/sync, visual QA, and the installer smoke workflow remain to be verified.
- `docs/architecture.md` contains a Mermaid component/data-flow diagram and module ownership notes. `.env.local`, the ignored Cloud setup guide, `dist/`, `node_modules/`, and `src-tauri/target/` are ignored local configuration/build content and should not be committed.

## Last verified baseline: `b1e76caa1bde4770b4a36b4e8e1a66abc1789c23`

GitHub Actions [run 49000440140](https://github.com/YuvixSinh/habittracker/actions/runs/49000440140) passed frontend and Rust jobs for this baseline only.

- `npm run check`: passed; TypeScript clean, with 124 existing Biome warnings, mainly CSS specificity and reduced-motion rules.
- `npm test`: 278 tests passed across 32 files.
- `npm run build`: passed; Vite transformed 1,627 modules.
- `npm audit --audit-level=low`: 0 vulnerabilities.
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`: passed.
- `cargo test --locked --manifest-path src-tauri/Cargo.toml --all-targets`: 89 unit tests and 3 integration tests passed, including local Calendar mock-server and backup/restore coverage.
- `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: passed.
- `cargo-audit 0.23.0` scanned 488 locked crate dependencies: no vulnerable crates, with three advisories to review. `chrono 0.4.45` is marked unmaintained with no fixed release and is in the Windows target graph. `proc-macro-error 1.0.4` is marked unmaintained and `glib 0.18.5` has an unsoundness advisory; neither appears in the current Windows target graph.
- The native Daymark window launched from the baseline executable. Visual inspection was interrupted by Escape, so it was not a complete page-by-page review.

## Recorded baseline desktop build

The recorded baseline shortcut was `C:\Users\Yuvraj Singh\Desktop\Daymark.lnk`, targeting `C:\Daily Use\Imperial\Side projects\habittracker\src-tauri\target\latest-desktop\release\daymark.exe`.

- Size: 9,747,456 bytes
- SHA-256: `AE638F25BA58D117B0FA941F0A3EE824F743F2301DC5B7705C3030BE9370DB6E`
- Built: 2026-12-12 16:57 UTC

This hash and build record describe the baseline only; the shortcut has not been verified against the current uncommitted batch. The executable is unsigned and is not a distributable installer.

## Remaining release blockers

The release checklist remains open. No signed installer or public release is claimed. Remaining gates include completing the current batch's CI/local verification, publisher identity and Windows code signing, complete third-party notices and confirmed icon rights, published privacy/support/sales details, GitHub Actions OAuth configuration and real-account Calendar tests, a clean-machine installer/install/update/uninstall test, and a complete visual review. See [release checklist](release-checklist.md) for the full procedure and [Google Calendar setup](google-calendar-setup.md) for OAuth configuration.
