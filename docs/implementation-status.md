# Implementation and release status

## Current working batch

- The checked-out branch is `main`, at `b1e76caa1bde4770b4a36b4e8e1a66abc1789c23` (`b1e76ca`). This commit is the last verified baseline, not the current implementation candidate.
- The current local batch contains uncommitted and untracked changes across the app, Rust commands, startup recovery, Windows installer cleanup, documentation, and tests. It has not yet passed its CI/local verification checkpoint. No checks listed below should be read as results for these working changes.
- The preserved v1 app remains at `v1` (`3831f5b` locally and in the cached `origin/v1` ref).
- The app is local-first. Google Calendar is optional and targets the dedicated Daymark calendar; tasks, habits, journal entries, check-ins, captures, and Focus sessions stay local. See [architecture](architecture.md) and [privacy](privacy.md).
- `docs/architecture.md` contains a Mermaid component/data-flow diagram and module ownership notes. `.env.local`, the ignored Cloud setup guide, `dist/`, `node_modules/`, and `src-tauri/target/` are untracked build/development content.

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
