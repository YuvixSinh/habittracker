# Implementation and release status

These are dated verification records. Some older descriptions reflect earlier implementations. For current Google behavior, see the [learning guide](learning-guide.md) and [Google setup](google-calendar-setup.md).

## Verification on 15 December 2026

- Frontend checks passed: `npm run check` (TypeScript and Biome; 165 non-failing Biome warnings), `npm test` (308 tests across 37 files), and `npm run build` (1,635 modules).
- `npm run tauri build -- --no-bundle` passed and produced the Windows desktop executable.
- `npm audit --audit-level=low` reported zero vulnerabilities.
- Backend checks passed in `src-tauri`: `cargo fmt --all -- --check`, `cargo test --locked` (150 unit tests, 3 integration tests; 1 ignored live test), and `cargo check --locked`.
- `cargo audit --file src-tauri/Cargo.lock` scanned 488 dependencies and reported three allowed warnings: unmaintained `chrono 0.4.45`, unmaintained `proc-macro-error 1.0.4`, and the `glib 0.18.5` iterator soundness advisory.
- The ignored live Calendar test and the account-based Google Calendar/Tasks release checks still require a connected test account.
- Branch cleanup removed the stale local `codex/planner-focus-beta` ref; the preserved `v1` branch and 11 open Dependabot PR branches remain.

## Current working batch

- The latest local update tightens the Google Tasks toolbar so the group selector, New group, and Add task controls sit together. Calendar event reads now resolve the primary calendar to its concrete ID and detect a saved OAuth grant that is missing `calendar.events.readonly`, prompting a permission refresh instead of repeating a 404.
- Live read-only Calendar verification found the account's primary calendar metadata is available, but the saved OAuth grant lacks event-read permission; Google returns `404 notFound` for event reads. No Calendar data was changed. The user must refresh permissions in Daymark Settings and accept the Calendar events scope before the live read can pass.
- Verification for this update: 141 command tests passed (one live test remains ignored by default), 9 Google Tasks/Calendar UI tests passed, `npm run build` passed, and the no-bundle Windows Tauri build passed.
- The Desktop shortcut targets `src-tauri/target/latest-desktop-refresh/release/daymark.exe` (10,115,584 bytes; SHA-256 `2CABF56344F658159009866FC07CBD6FE47F7B7DD092A63AEC32C701E9A0DE39`; built 2026-12-13 14:44:17 UTC).
- Previous main commit `49392d9` introduced the animated Add task dialog and primary-calendar fallback. The current working batch supersedes its event-read fallback after live checks identified the missing OAuth scope.
- The current `main` update adds Google Tasks read/completion support, optional Daymark task schedules and their dedicated-calendar event mirrors, OAuth scope/configuration updates, tests, and documentation.
- Earlier batch verification passed: `npm run check` (TypeScript passed; 143 Biome warnings), `npm test` (298 tests across 35 files), `cargo test --locked` (141 unit tests and 3 integration tests), `cargo fmt`, and `cargo check --tests`.
- The preserved v1 app remains at `v1` (`3831f5b` locally and in the cached `origin/v1` ref).
- The app remains local-first. Calendar event sync targets only the dedicated Daymark calendar. Google Tasks are fetched into Planner memory and completion changes write back; timed Daymark tasks are mirrored as dedicated-calendar events. Untimed tasks, habits, journal entries, check-ins, captures, and Focus sessions remain local. See [architecture](architecture.md) and [privacy](privacy.md).
- The previous no-bundle executable at `src-tauri/target/latest-desktop/release/daymark.exe` (9,994,240 bytes; SHA-256 `D57E931479AC64F5B9036AF727E706F22118CAE69D5CFFEED5E3AAC2A855B6B8`) is retained as the earlier build. Live Calendar event reads need the user to refresh the Google grant; visual QA and installer smoke remain to be verified.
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
