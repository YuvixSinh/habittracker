# Windows release checklist

Treat a release as ready only when the full checklist has passed on the exact commit being published. Keep a record of the commit SHA, build artifact, and test results.

## Product and support

- [ ] Confirm the product name, version, publisher, supported Windows versions, and release notes. The default target is Windows 11; only claim Windows 10 support for editions still covered by Microsoft's [support/ESU policy](https://learn.microsoft.com/en-us/lifecycle/products/windows-10-home-and-pro) and tested on a clean device.
- [ ] Clear the “Daymark” product name and mark for commercial use in the intended markets, and document the search/decision before public launch.
- [ ] Publish a privacy notice that matches the shipped data flows and Google scopes.
- [ ] Publish a support contact and clear installation, backup, and data-removal guidance.
- [ ] Decide who the seller is (individual or legal entity) and establish the payment provider/store, pricing, tax and VAT collection/reporting, and payout process for every sales region.
- [ ] Publish buyer terms/EULA, warranty and liability terms, refund/cancellation policy, and required consumer disclosures; have the terms reviewed for the markets where Daymark will be sold.
- [ ] Set up a support process and response expectations, including how buyers report data loss, installation failures, and security issues.
- [ ] Confirm the repository license and any third-party asset/dependency notices are suitable for the distribution plan.
- [ ] Complete third-party notices for all distributed components, then include the complete notice file in the installed app or alongside every distributed installer. Local build artifacts identify NSIS 3.13 with LZMA compression, Tauri's `nsis_tauri_utils` plugin 0.5.3, and WebView2 Evergreen bootstrapper 1.3.327.23; see `THIRD-PARTY-NOTICES.md` for evidence and upstream links. Confirm these versions against a freshly built exact release candidate, review the applicable NSIS/LZMA, plugin, and Microsoft terms, and include required notices. This draft is not legal clearance or complete installer notice coverage.
- [ ] Confirm and document the creator/rightsholder and redistribution permission for the Daymark icon artwork; retain any required attribution.
- [ ] Verify every advertised feature is present and working in the release build; label optional or unavailable integrations accurately.
- [ ] Verify the Google OAuth request uses the documented Calendar and Tasks scopes; CalendarList discovery requests only `items(id,summary,description),nextPageToken`; calendar event reads/writes target only the dedicated Daymark calendar; Google Tasks calls list task data and update completion only.

## Verification

- [ ] Record the release branch and exact commit SHA.
- [ ] Confirm that the tag points to a commit on `main`; the Windows release workflow enforces this for tag builds.
- [ ] Run `npm test`, `npm run check`, and `npm run build`.
- [ ] Run `cargo fmt --check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `cargo check --manifest-path src-tauri/Cargo.toml`.
- [ ] Run the release tests in CI or a clean Windows developer environment; include the localhost mock-server permission needed by Rust sync tests.
- [ ] Verify a first launch with no saved name asks for a name, then verify a returning launch shows the saved-name greeting before the dashboard for about 4.5 seconds.
- [ ] Verify changing the saved name from the dashboard updates the next greeting, the D logo returns to the dashboard, and reduced-motion preference skips the greeting hold.
- [ ] Visually review the unchanged welcome emoji hand and subtle page-edge glow in the Windows build, including its lower-right entrance, waving motion, and transition to the dashboard. Record any difference from the accepted design before release.
- [ ] Verify dashboard navigation, date navigation, habit create/edit/archive, mood and energy check-in, journal save/restore, daily captures, local tasks (including moving an unfinished task to tomorrow), Google Tasks snapshot and completion toggles, timed Daymark task calendar mirroring, timer controls/session notes, planner views, backups, and restore.
- [ ] Verify weekly study target set/edit/clear and week-to-date progress; confirm the target is local and is not included in JSON backup/restore.
- [ ] Verify the activity/mood insight uses distinct check-in dates, appears only when both comparison groups have at least three dates, and describes association without implying cause.
- [ ] Manually review scroll reveal page by page: after greeting completion, inspect each page's topbar, main sections, and controls; scroll down repeatedly to confirm reveal replays, scroll up to confirm reverse behavior, and navigate away/back to confirm it survives page-root replacement. Verify reduced-motion behavior and visible keyboard focus while doing this pass.
- [ ] Test light/dark/system themes, keyboard-only navigation, visible focus, reduced-motion settings, narrow windows, and Windows display scaling.
- [ ] Test backup export and restore with representative data, including optional study sessions/subjects and Daymark-created events; confirm the weekly study target, Google-imported events, and account/sync state remain excluded.
- [ ] Change a selected backup file after its validation preview and verify import refuses it before replacing any database records; verify malformed study data and overlong session notes/subject names are rejected without truncation.
- [ ] Verify backup export/import accepts the 250,000-row collection and 500,000-total boundary, and rejects counts above it; verify study-session/subject/interval caps and the 160 UTF-16-unit ID boundary. For every rejected restore fixture, confirm the existing SQLite data remains unchanged.
- [ ] Change Focus timer history while a restore is in progress: if the database import fails, verify the newer timer edit is preserved; if it succeeds, verify the newer local study history is kept and the UI warns that it changed during restore.
- [ ] Install and launch the installer on a clean Windows account and a supported Windows version. Verify upgrade behavior and that local data is neither unexpectedly lost nor exposed.
- [ ] Check CPU/memory use during normal use, repeated page navigation, long-running timer sessions, and scrolling through months of data.

## Windows packaging and signing

- [ ] Build the NSIS installer with `npm run tauri build` on Windows.
- [ ] On the exact release candidate, confirm the GitHub Actions Windows `smoke-test` job has run and passed. The job verifies the installer checksum, installs it, waits for a native window titled `Daymark`, confirms the process stays alive for ten more seconds, and exercises silent uninstall preservation and `/DELETEAPPDATA` cleanup with dummy Credential Manager entries on its ephemeral runner before publish. This gate has not yet run for the current candidate; it does not replace the GUI, clean-account, and visual checks below.
- [ ] Keep the GitHub Actions release draft unpublished until it is signed and the rest of this checklist is complete; the current workflow intentionally produces unsigned artifacts.
- [ ] Sign the installer and executable with the release publisher's code-signing certificate; verify the signature and SmartScreen publisher identity.
- [ ] Test install, launch, uninstall, and reinstall. Confirm where data is kept and whether uninstall preserves or removes it.
- [ ] On a clean Windows account using a standard, non-administrator user, verify the current-user NSIS installer completes without elevation, installs under that account's `%LOCALAPPDATA%` rather than `Program Files`, and keeps its shortcuts and uninstall entry scoped to that account.
- [ ] With a newer Daymark version installed, run an older NSIS installer over it and verify that the in-place downgrade is rejected. Record the interactive and silent/update-mode behavior; if rolling back requires uninstalling first, verify the uninstall's data-preservation choice as well.
- [ ] On the exact built NSIS installer, manually verify both interactive **Delete app data** choices and update mode. CI separately checks that silent uninstall without `/DELETEAPPDATA` preserves a dummy Daymark credential, while `/DELETEAPPDATA` removes only that fixed target and leaves an unrelated dummy credential intact. Verify a credential-deletion failure is reported. The source/config includes this opt-in hook, but its behavior in a distributable installer remains unverified until these checks pass.
- [ ] Verify the uploaded `<installer>.sha256` sidecar against the downloaded installer with `Get-FileHash -Algorithm SHA256`; record the artifact name, size, checksum, and signature status. The sidecar detects accidental corruption but is not an independent signature.
- [ ] Publish release notes with the tested version, compatibility requirements, known limitations, and checksum.

## Google Calendar and Google Tasks, when enabled

- [ ] Configure a Desktop OAuth client ID as the GitHub Actions variable `VITE_GOOGLE_CALENDAR_CLIENT_ID` for the Windows release workflow, and enable both the Google Calendar API and Google Tasks API in the same Google Cloud project. The OAuth request includes `https://www.googleapis.com/auth/tasks`; verify consent lists it and that test accounts are authorized.
- [ ] A Desktop-client secret is optional for Google's PKCE flow. If a local build includes the matching Desktop-client value for token-endpoint compatibility, it is compiled into the executable and extractable, so it is not confidential. Keep it out of Git and never use a Web application client's secret.
- [ ] Complete consent-screen setup for the intended audience and publish the privacy notice URL.
- [ ] With a real test account, connect and grant Calendar and Tasks scopes. Verify an existing account must re-consent after the Tasks scope is added. Then verify Google Tasks list/task snapshots load in the Planner and only completion toggles write back.
- [ ] Verify Google Task snapshots include paginated task lists/tasks, omit deleted/hidden tasks, include visible completed items, and are not copied to Daymark SQLite or JSON backups. Verify API errors and later-page failures show an error rather than a partial snapshot.
- [ ] With a real test account that has no Daymark calendar, sync; verify Daymark creates its dedicated calendar. On a second sync, verify it reuses the correctly marked calendar, and verify it does not adopt an unrelated calendar that is only named “Daymark.”
- [ ] Test OAuth consent and recovery with a real test account: cancel and deny consent, try a build with missing/invalid client configuration, and revoke/expire a token. Verify each failure is clearly reported, credentials are not exposed, and reconnect restores sync when appropriate.
- [ ] Import timed and all-day events, create timed and all-day events in Daymark, and repeat syncs to verify fields, stable IDs, and no duplicates. Verify timed Daymark tasks mirror as events on the dedicated calendar, untimed Daymark tasks stay local, and study sessions remain local.
- [ ] Test local Daymark event create, edit, and delete while online, then repeat relevant changes offline. Verify edits and deletion tombstones remain queued after a Google failure, are sent on a later sync, and are not overwritten by the pull phase. Confirm unsynced local events can be removed without creating a Google event.
- [ ] Edit and delete events in the dedicated Daymark Google Calendar, then sync and verify supported Google-side changes/removals appear correctly in Daymark. Confirm imported events remain read-only in Daymark and must be edited or removed in Google Calendar. Events in unrelated calendars are out of scope.
- [ ] Switch from Google account A to account B. Verify A’s imported events, calendar ID, sync cursor, and remote event IDs are cleared; local Daymark-created events remain on this device and can be sent to B’s dedicated calendar. Confirm their local `last_synced_at` reconciliation markers remain only on-device, are absent from JSON backups, and repeated syncs do not create duplicate local event rows.
- [ ] Compare the consent screen, requested OAuth scopes, published privacy notice, and observed Google requests against the shipped implementation. Verify only the dedicated Daymark calendar’s event data is read or written, and unrelated calendars and non-calendar records are left untouched/local.
- [ ] Verify Calendar event access is limited to the dedicated Daymark calendar. Verify Google Tasks content is fetched into app memory and only completion toggles write back; untimed Daymark tasks, study sessions, weekly target, habits, mood/energy, journal entries, and daily captures remain local. Timed Daymark tasks are represented as dedicated-calendar events.
- [ ] Do not advertise live Google sync as supported if it has not been tested on the release build.

## Tester or buyer handoff

- [ ] Share the signed installer and release notes, not the repository database, `node_modules`, Rust target files, or personal backups.
- [ ] State the exact app version and build hash, the supported Windows versions, and whether Google connection is configured.
- [ ] Testers should not need Node.js, Rust, Git, or Visual Studio Build Tools.
- [ ] Confirm the WebView2 runtime requirement and how an offline or missing-runtime installation behaves. WebView2 is normally included with Windows 11 and Windows 10 version 1803 or later with the November 2022 update ([Microsoft supported OS details](https://learn.microsoft.com/microsoft-edge/webview2/)).
- [ ] The NSIS installer embeds the WebView2 Evergreen bootstrapper (`embedBootstrapper`; the local copy reports version 1.3.327.23). A missing runtime requires internet access to download the current Evergreen runtime; the runtime version is not pinned. Verify this on a clean machine and confirm the bootstrapper version and Microsoft terms against the freshly built release candidate. Choose the roughly 127 MB offline installer only if offline setup is a release requirement.
