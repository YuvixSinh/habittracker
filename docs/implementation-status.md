# Implementation status

## Branches and release state

- `v1` preserves the previous committed Daymark app.
- `main` is the new v2 development line. Its implementation and data contracts are being rebuilt and verified.
- There is no signed, published Windows installer yet. Builds from `main` should be treated as development builds until the release checklist is complete.

## Product scope

The product direction is a local-first daily workspace covering habit tracking, mood and energy check-ins, journaling, daily captures, task planning (including moving an unfinished daily task to tomorrow), study timers with an optional weekly study target, weekly review, descriptive activity/mood comparisons, and optional event-only Google Calendar sync. The weekly target is a local webview preference and is excluded from backups; study sessions and tasks remain local and do not sync to Google. See [architecture](architecture.md), [privacy](privacy.md), and [Google Calendar setup](google-calendar-setup.md) for the current data boundaries.

## Verification record

Local verification on 2026-12-11 for v2 baseline commit `3b7d22ded5f24c8ea8a5173d7db5dc73fede1adc`:

- `npm run check`: passed; TypeScript passed. Biome reports existing style warnings in the large legacy stylesheet, primarily selector-order and `!important` warnings.
- `npm test`: 74 tests passed across 11 files.
- `npm run build`: passed.
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` and `cargo check --manifest-path src-tauri/Cargo.toml`: passed.
- `cargo test --manifest-path src-tauri/Cargo.toml`: 51 unit and 3 integration tests passed with localhost access enabled for the mock Calendar server.
- The optimized Windows executable built and launched. NSIS installer bundling did not complete because the build environment could not resolve GitHub to download the NSIS toolchain.

This is a development verification record, not a release sign-off. Test counts are tied to a commit and must not be copied forward. Before a release, record the exact commit SHA and results for:

- Frontend tests and TypeScript/production build.
- Rust unit and integration tests, including database migration and backup round-trip coverage.
- Windows Tauri packaging and a launch test on a clean Windows account.
- Keyboard navigation, reduced-motion preferences, theme contrast, and common display sizes.
- Any enabled network feature using a real test account; mocks do not validate live OAuth or Google API behavior.

This record must be repeated or confirmed on the exact v2 commit intended for distribution. The visual, clean-account install, and live Google OAuth checks remain outstanding.

## Latest checkpoint verification

Checkpoint commit `8716c42fd1a630c59c88e4a602158cfefbc8e26d` on `main` (2026-12-11):

- GitHub Actions run [48860254174](https://github.com/YuvixSinh/habittracker/actions/runs/48860254174): passed.
- `npm run check`: passed; TypeScript passed. Biome reported 121 warnings, mainly stylesheet specificity and reduced-motion `!important` rules.
- `npm test`: 116 tests passed across 20 files.
- `npm run build`: passed; Vite transformed 1,624 modules.
- `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings`: passed.
- `cargo test`: 61 unit and 3 integration tests passed with local mock-server access enabled.
- `npm run tauri build -- --bundles nsis`: produced the x64 installer `Daymark_0.1.0_x64-setup.exe` (3,465,310 bytes; SHA-256 `CDE18447643B7FFC6EAF5F3550AD7B24A21AB723A3FF776692632BD432F63002`). The installer and executable are unsigned. The package was built but not installed or launched on a clean account.

This checkpoint does not resolve the outstanding release blockers below. The third-party dependency notice is still under review, and no live Google OAuth validation or code-signing setup is complete.

## Release blockers to resolve

1. Configure a public Google Desktop OAuth client ID if calendar sync will be advertised; complete consent-screen setup and live-test connect, import, event creation, repeated sync, account switching, and disconnect.
2. Produce and test an installer on a clean Windows environment; decide and document the supported Windows/WebView2 requirements.
3. Configure Windows code signing and verify the publisher/install/update/uninstall flow before general sale.
4. Review the public privacy notice, support contact, license, pricing, and release terms for the intended sales channel.
5. Run the full checklist in [release-checklist.md](release-checklist.md), record the release commit and artifact hash, and keep a tested recovery copy of `v1`.
