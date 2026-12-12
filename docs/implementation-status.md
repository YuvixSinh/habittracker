# Implementation status

## Branches and release state

- `v1` preserves the previous committed Daymark app.
- `main` is the new v2 development line. Its implementation and data contracts are being rebuilt and verified.
- There is no signed, published Windows installer yet. Builds from `main` should be treated as development builds until the release checklist is complete.

## Product scope

The product direction is a local-first daily workspace covering habit tracking, mood and energy check-ins, journaling, daily captures, task planning (including moving an unfinished daily task to tomorrow), study timers with an optional weekly study target, weekly review, descriptive activity/mood comparisons, and optional event-only Google Calendar sync. The weekly target is a local webview preference and is excluded from backups; study sessions and tasks remain local and do not sync to Google. See [architecture](architecture.md), [privacy](privacy.md), and [Google Calendar setup](google-calendar-setup.md) for the current data boundaries.

## Verification record

### Latest verification for pushed code commit `22848af`

The following results apply to code commit `22848af`, pushed to `main`. Documentation was updated in commit `647cf0b`; the working tree was clean after that push. GitHub Actions [run 48970137290](https://github.com/YuvixSinh/habittracker/actions/runs/48970137290) completed successfully on 2026-12-12; frontend and Rust checks passed, including `cargo test --locked` and `cargo check --locked`.

- Frontend verification: `npm test` passed **249 tests across 27 files**; `npm run check` passed with TypeScript clean and **124 existing Biome warnings**; `npm run build` passed with **1,626 modules transformed**.
- Rust verification (`cargo fmt --check`, `cargo clippy`, and `cargo test`) passed on `eb3032c`: **70 unit and 3 integration tests** with localhost access enabled. No later Rust changes are present through `22848af`.
- The Windows `smoke-test` job added in `6b2192c` gates publishing but has not run for this candidate. No local NSIS installer is available.
- The Desktop `Daymark.lnk` targets `src-tauri/target/latest-desktop/release/daymark.exe` (9,707,008 bytes; SHA-256 `0787E6B032A2A62A01F5F176160301880545DDD8F9CB023591F18E9F2B6BDDE3`). Do not claim a runtime launch of this executable; an old-path Daymark window remains open.

### Historical verification for prior committed source (`f459946`, not current)

These audit, CI, Rust, and packaging results apply only to `f459946a907811a0a57afbaf110d044b609bb1e2`; they do not verify code commit `22848af`:

- GitHub Actions [run 48900105278](https://github.com/YuvixSinh/habittracker/actions/runs/48900105278) completed successfully for `main` at `f459946`.
- `npm audit` passed with **0 vulnerabilities** across 278 dependencies. `cargo audit --file src-tauri/Cargo.lock` exited successfully with three allowed warnings: `chrono 0.4.45` (`RUSTSEC-2026-0543`), `proc-macro-error 1.0.4` (`RUSTSEC-2024-0370`), and `glib 0.18.5` (`RUSTSEC-2024-0429`).
- Rust verification on the prior source passed 67 unit and 3 integration tests when localhost mock-server access was allowed. Six HTTP-mock Calendar tests could not connect in the restricted sandbox (`EACCES` / `error sending request`). Separate Rust verification for `eb3032c` passed 70 unit and 3 integration tests with localhost access enabled, as recorded above; there are no later Rust changes through `22848af`.
- The prior `npm run tauri build -- --no-bundle` produced a Windows executable. An NSIS build attempt failed in this environment with Windows error 623 (`makensis.exe` DLL relocation); no new installer is claimed.

These checks verify source and automated tests, **not commercial release readiness**. GitHub Actions run `48970137290` passed for this code commit. The release blockers below remain open: signing/publisher identity, icon redistribution rights, complete third-party notices, public privacy/support details, clean-account installer tests, and live Google OAuth validation. The workflow creates unsigned draft artifacts; the `smoke-test` job added in `6b2192c` gates publishing but has not run for this candidate. No local NSIS installer, OAuth Actions variable, or Google test-account result is claimed as verified.

Local source-code verification on 2026-12-11 for commit `e135cf20ea959704d6c4e3c058e94553c47828e9` (the app source is unchanged in the later `6f380374cc3c5d3d61f736d4c91f8cbad1e77966` release-hardening commit):

- `npm audit`: passed with no reported vulnerabilities.
- `npm run check`: passed; TypeScript passed. Biome reported 122 existing warnings, mainly in the large stylesheet.
- `npm test`: 148 tests passed across 21 files.
- `npm run build`: passed; Vite transformed 1,626 modules.
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo check --locked`, and `cargo clippy --locked --all-targets -- -D warnings`: passed.
- `cargo test --locked --manifest-path src-tauri/Cargo.toml`: 67 unit and 3 integration tests passed.
- `cargo audit --file src-tauri/Cargo.lock --no-fetch`: zero vulnerabilities. It reports three warnings: `chrono` is unmaintained with no fixed release, `proc-macro-error` is unmaintained, and `glib` has an unsoundness advisory. Only `chrono` is in the x64 Windows normal runtime graph; the other two are outside that graph.
- Tauri JSON/schema validation passed, and the generated NSIS script includes `THIRD-PARTY-NOTICES.md` in the install directory. Building release-hardening commit `6f380374cc3c5d3d61f736d4c91f8cbad1e77966` with `npm run tauri build -- --bundles nsis` produced `Daymark_0.1.0_x64-setup.exe` (5,426,589 bytes; SHA-256 `211D7A4004AD4D98E091092F9B415EA16CD6B213E24C29EDB87EFD97C7273552`) and `daymark.exe` (9,727,488 bytes; SHA-256 `DF3DEF20055F4825AC7CB5BE638B2E7BC8390B56AA4A26742C5133BA44CF1F27`). Both artifacts are unsigned.
- The local browser could not reach the development server and the packaged executable did not open a visible window, so visual launch, clean-account installation, and live Google OAuth remain unverified.

This is a development verification record, not a release sign-off. Test counts are tied to a commit and must not be copied forward. Before a release, record the exact commit SHA and results for:

- Frontend tests and TypeScript/production build.
- Rust unit and integration tests, including database migration and backup round-trip coverage.
- Windows Tauri packaging and a launch test on a clean Windows account.
- Keyboard navigation, reduced-motion preferences, theme contrast, and common display sizes.
- Manual page-by-page scroll reveal review: repeat downward scrolling, scroll back up to verify reverse behavior, navigate away and return, check the greeting and every page topbar/section, confirm reduced-motion behavior, and verify visible keyboard focus.
- Any enabled network feature using a real test account; mocks do not validate live OAuth or Google API behavior.

This record must be repeated or confirmed on the exact v2 commit intended for distribution. The visual, clean-account install, and live Google OAuth checks remain outstanding.

## Previous checkpoint verification (not current HEAD)

Checkpoint commit `8716c42fd1a630c59c88e4a602158cfefbc8e26d` on `main` (2026-12-11), an ancestor of the current `main` head:

- GitHub Actions run [48860254174](https://github.com/YuvixSinh/habittracker/actions/runs/48860254174): passed.
- `npm run check`: passed; TypeScript passed. Biome reported 121 warnings, mainly stylesheet specificity and reduced-motion `!important` rules.
- `npm test`: 116 tests passed across 20 files.
- `npm run build`: passed; Vite transformed 1,624 modules.
- `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings`: passed.
- `cargo test`: 61 unit and 3 integration tests passed with local mock-server access enabled.
- `npm run tauri build -- --bundles nsis`: produced the x64 installer `Daymark_0.1.0_x64-setup.exe` (3,465,310 bytes; SHA-256 `CDE18447643B7FFC6EAF5F3550AD7B24A21AB723A3FF776692632BD432F63002`). The installer and executable are unsigned. The package was built but not installed or launched on a clean account.

These results describe only that checkpoint, not the current `main` head. This checkpoint does not resolve the outstanding release blockers below. The third-party dependency notice is still under review, and no live Google OAuth validation or code-signing setup is complete.

## Release blockers to resolve

1. Configure a public Google Desktop OAuth client ID if calendar sync will be advertised; complete consent-screen setup and live-test connect, import, event creation, repeated sync, account switching, and disconnect.
2. Produce and test an installer on a clean Windows environment; decide and document the supported Windows/WebView2 requirements.
3. Configure Windows code signing and verify the publisher/install/update/uninstall flow before general sale.
4. Review the public privacy notice, support contact, license, pricing, and release terms for the intended sales channel.
5. Run the full checklist in [release-checklist.md](release-checklist.md), record the release commit and artifact hash, and keep a tested recovery copy of `v1`.
6. Complete and ship third-party notices for all distributed components, and confirm the Daymark icon authorship and redistribution rights. The current notice file inventories production JavaScript packages and the x64 Windows Rust runtime graph, but does not yet cover the WebView2 bootstrapper/runtime or NSIS packaging components.
