# Windows release checklist

Treat a release as ready only when the full checklist has passed on the exact commit being published. Keep a record of the commit SHA, build artifact, and test results.

## Product and support

- [ ] Confirm the product name, version, publisher, supported Windows versions, and release notes.
- [ ] Publish a privacy notice that matches the shipped data flows and Google scopes.
- [ ] Publish a support contact and clear installation, backup, and data-removal guidance.
- [ ] Confirm the repository license and any third-party asset/dependency notices are suitable for the distribution plan.
- [ ] Confirm and document the creator/rightsholder and redistribution permission for the Daymark icon artwork; retain any required attribution.
- [ ] Verify every advertised feature is present and working in the release build; label optional or unavailable integrations accurately.

## Verification

- [ ] Record the release branch and exact commit SHA.
- [ ] Run `npm test`, `npm run check`, and `npm run build`.
- [ ] Run `cargo fmt --check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `cargo check --manifest-path src-tauri/Cargo.toml`.
- [ ] Run the release tests in CI or a clean Windows developer environment; include the localhost mock-server permission needed by Rust sync tests.
- [ ] Verify first launch, onboarding, dashboard navigation, date navigation, habit create/edit/archive, mood and energy check-in, journal save/restore, daily captures, tasks (including moving an unfinished task to tomorrow), timer controls/session notes, planner views, backups, and restore.
- [ ] Verify weekly study target set/edit/clear and week-to-date progress; confirm the target is local and is not included in JSON backup/restore.
- [ ] Verify the activity/mood insight uses distinct check-in dates, appears only when both comparison groups have at least three dates, and describes association without implying cause.
- [ ] Test light/dark/system themes, keyboard-only navigation, visible focus, reduced-motion settings, narrow windows, and Windows display scaling.
- [ ] Test backup export and restore with representative data, including optional study sessions/subjects and Daymark-created events; confirm the weekly study target, Google-imported events, and account/sync state remain excluded.
- [ ] Install and launch the installer on a clean Windows account and a supported Windows version. Verify upgrade behavior and that local data is neither unexpectedly lost nor exposed.
- [ ] Check CPU/memory use during normal use, repeated page navigation, long-running timer sessions, and scrolling through months of data.

## Windows packaging and signing

- [ ] Build the NSIS installer with `npm run tauri build` on Windows.
- [ ] Sign the installer and executable with the release publisher's code-signing certificate; verify the signature and SmartScreen publisher identity.
- [ ] Test install, launch, uninstall, and reinstall. Confirm where data is kept and whether uninstall preserves or removes it.
- [ ] Record the artifact name, size, SHA-256 checksum, and signature status.
- [ ] Publish release notes with the tested version, compatibility requirements, known limitations, and checksum.

## Google Calendar, when enabled

- [ ] Configure a public Desktop OAuth client ID as the GitHub Actions variable `VITE_GOOGLE_CALENDAR_CLIENT_ID` for the Windows release workflow, and enable the Google Calendar API. Never ship a client secret.
- [ ] Complete consent-screen setup for the intended audience and publish the privacy notice URL.
- [ ] Test connect/disconnect, imported timed and all-day events, Daymark-created events, repeated sync without duplicates, edits/removals, token expiry, and account switching with a real test account.
- [ ] Verify that events are limited to the dedicated Daymark calendar and that tasks, study sessions, weekly target, habits, mood/energy, journal entries, and daily captures remain local.
- [ ] Do not advertise live Google sync as supported if it has not been tested on the release build.

## Tester or buyer handoff

- [ ] Share the signed installer and release notes, not the repository database, `node_modules`, Rust target files, or personal backups.
- [ ] State the exact app version and build hash, the supported Windows versions, and whether Google connection is configured.
- [ ] Testers should not need Node.js, Rust, Git, or Visual Studio Build Tools.
- [ ] Confirm the WebView2 runtime requirement and how an offline or missing-runtime installation behaves.
