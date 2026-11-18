# NEXT AGENT HANDOFF

## Current phase

Phase 1 — Foundation and app shell.

## Phase 1 checklist

- [x] Inspect scaffold. User confirms Rust, Cargo, MSVC Build Tools, and npm dependencies are ready.
- [x] Configure frontend scripts, TypeScript, Vite, Vitest, Biome, and Tailwind tokens.
- [x] Configure Tauri 2 host, local-only CSP, least-privilege capabilities, and NSIS bundling.
- [x] Implement minimal accessible Today and Settings shell without persistence.
- [x] Run frontend checks and `cargo check`; native dev shell opened and was visually verified.

## Completed in Phase 0

- Confirmed the project root is `C:\Daily Use\Imperial\Side projects\habittracker`.
- Inspected the repository inventory, frontend manifests and entry points, Tauri configuration and Rust scaffold, existing migration, documentation, and Git working tree.
- Recorded the authoritative Version 1 direction below: Windows-only Tauri 2 desktop application, React + TypeScript + Vite frontend, Rust-owned SQLite persistence, local application-data directory, and NSIS installer.
- No code or user data was changed during the audit; this status document is the only file added.

## Validation in Phase 0

- command: Repository inventory and read-only inspection using PowerShell and `rg --files`.
- result: Completed. The Git working tree was clean before this status file was added.
- command: Build, tests, or package checks.
- result: Not run. Phase 0 is an inventory and alignment gate; the scaffold does not yet contain usable build configuration.

## Phase 0 findings and current risks

## Phase 1 results

- Frontend foundation, theme tokens, Today/Settings shell, shell test, Tauri host/configuration, and Phase 1 documentation are implemented. See `docs/AGENT_HANDOFF.md` for file list and commands.
- `npm run check`: passed.
- `npm test`: passed, 1 test.
- `npm run build`: passed; TypeScript and Vite production build.
- Rust/Cargo binaries exist at `%USERPROFILE%\\.cargo\\bin`; the current shell PATH omits them. Direct binaries report version 1.100.0.
- Direct Cargo check was attempted, but Cargo could not resolve `index.crates.io` to fetch the Tauri crate. Native verification is blocked by DNS/network in this environment.
- Phase 1 native runtime gate is complete after `cargo check` and visible desktop-window verification; NSIS packaging remains a separately documented release blocker.

### Final Phase 1 runtime verification

- `npm.cmd run check`: PASS.
- `npm.cmd test`: PASS, 1 test.
- `npm.cmd run build`: PASS.
- `cargo check` from `src-tauri`: PASS.
- `npm.cmd run tauri -- info` with Cargo on PATH: toolchains, WebView2, MSVC, packages, app config, and CSP detected.
- `npm.cmd run tauri dev` from Visual Studio Developer Command Prompt: PASS after Vite was configured to ignore `src-tauri/target`; the Daymark desktop window opened and the Today/Settings shell was verified.
- Release frontend and Rust executable build succeeded via `npm.cmd run tauri build`; NSIS bundling separately failed during NSIS extraction with Windows `Access is denied. (os error 5)`. Exact details are in `docs/AGENT_HANDOFF.md`.
- Phase 1 runtime and development gates are complete. NSIS packaging remains a known separate blocker. Do not start Phase 2 until the packaging decision is resolved or the owner explicitly accepts it as a follow-up.

- The scaffold is not yet buildable: `package.json` has no scripts or dependencies, `vite.config.ts` and `vitest.config.ts` are placeholders, `tsconfig.json` has empty compiler options, `src-tauri/Cargo.toml` has no dependencies, and `src-tauri/tauri.conf.json` contains only the schema reference.
- `docs/architecture.md`, `docs/data-contracts.md`, `docs/privacy.md`, `docs/release-checklist.md`, and `docs/ux-flows.md` are currently empty.
- The repository contains more scaffolded service, command, domain, and storage files than the brief’s suggested compact layout. Preserve useful structure and reconcile selectively; do not perform broad renames for cosmetic consistency.
- No `docs/implementation-status.md` existed before this phase.

## Exact next task

Start Phase 1 only. First inspect the relevant scaffold files and write a short Phase 1 checklist in this document. Then establish the minimal Tauri 2 + React + TypeScript + Vite build path, strict TypeScript, Biome, Vitest, Tailwind design tokens, local-only content security policy, least-privilege Tauri capabilities, Windows NSIS bundling, and a minimal Today and Settings shell. Do not implement domain persistence or product features in this phase. Run the Phase 1 gate checks and update this handoff before considering Phase 2.

## Suggested first command

```powershell
Get-Content -Raw package.json, vite.config.ts, vitest.config.ts, tsconfig.json, src-tauri\Cargo.toml, src-tauri\tauri.conf.json, src-tauri\capabilities\default.json
```

---

## Authoritative project scope

This status file follows `Planning documents/final_prompt.md`, which is the current product and implementation authority.

### Locked Version 1 decisions

- Windows-only Tauri 2 desktop application.
- React + TypeScript + Vite frontend.
- Rust backend owns SQLite; the frontend never runs SQL.
- SQLite lives in the standard Tauri application-data directory.
- NSIS is the initial installer target.
- MIT license.
- Dark default theme plus light and system options.
- No account, cloud sync, telemetry, ads, remote APIs, browser/PWA release, mobile app, health integrations, attachments, timers, AI, app passcode, or at-rest encryption in Version 1.
- Routine use must make zero network requests. Bundle assets locally, use system fonts, enforce a strict CSP, and do not add a networking plugin.
- Backups are plaintext in Version 1 and must be accompanied by a clear warning.

### Product areas

- Today dashboard for intention, scheduled habits, mood/energy timeline, and journal preview.
- Habit management and accessible monthly grid, with schedules, categories, time-of-day buckets, and explicit states.
- Hourly mood and energy entries, emotions, factors, and inspectable deterministic daily summaries.
- Daily Markdown journal with a supported rich-text subset, autosave, templates, tags, links, preview/source modes, and local search.
- Transparent deterministic insights, charts, table alternatives, evidence tiers, and inspectable source records.
- Settings for theme, week start, prompts, vocabularies, grace days, reminders, and preferences.
- Versioned JSON backups, CSV exports, Markdown journal exports, validated merge/replace import, and confirmed purge.
- Gentle opt-in reminders and system tray behavior in Phase 7.

### Required engineering practices

- Strict TypeScript; no unexplained `any`.
- Zod schemas at application boundaries.
- Typed Rust errors and typed serialized IPC payloads.
- Validate UI input, IPC requests and responses, Rust command input, database conversion, and backup imports.
- Parameterized SQLite statements only; SQL remains in Rust repositories/migrations.
- Additive transactional migrations; never delete records outside explicit purge.
- SQLite WAL and foreign keys enabled on every connection.
- Rust services call repositories; Tauri commands do not contain SQL.
- Keep `README.md` and this implementation status current.
- Do not claim validation passed unless its command ran and the result is recorded.

### Scaffold inventory recorded in Phase 0

- Root contains `.gitignore`, `.nvmrc`, `biome.json`, `index.html`, `package.json`, `README.md`, `tsconfig.json`, `vite.config.ts`, and `vitest.config.ts`.
- Existing directories: `.github`, `.vscode`, `docs`, `Planning documents`, `public`, `scripts`, `src`, `src-tauri`, and `tests`.
- Frontend scaffold includes `src/domain`, `src/storage`, `src/state`, `src/search`, `src/types`, styles, and `src/App.tsx`/`main.tsx`.
- Rust scaffold includes commands, models, services, database modules, a Tauri capability file, Tauri configuration, and `migrations/001_initial.sql`.
- Existing `package.json` has no scripts or dependencies; the Vite, Vitest, and Tauri configuration files are placeholders or incomplete. Rust manifest has no dependencies and Tauri config has only a schema reference.
- Existing product documentation files are present but empty.

### Sequential phase gates

0. **Repository audit and plan alignment** — inventory recorded, no destructive changes, next steps clear. Complete.
1. **Foundation and app shell** — frontend formatting/lint, type check, Vitest baseline, Cargo check, production build, and Tauri Windows build path succeed or have precise environmental blockers documented.
2. **Domain engine and SQLite** — domain and database tests pass, persistence survives restart, and no arbitrary SQL boundary exists.
3. **Habit management and monthly grid** — CRUD, schedules, grid, completion, and keyboard interactions are tested and work after restart.
4. **Hourly mood and energy** — persistence, hourly uniqueness, missing-data averages, and summary sources are tested.
5. **Journal and local search** — autosave/reload, safe Markdown, search lifecycle, date navigation, and error recovery are tested.
6. **Insights, exports, import, settings, purge** — round trips, checksums, conflict rules, rollback, evidence labels, chart alternatives, and purge are tested.
7. **Reminder, tray, packaging, documentation** — Windows package builds, offline flows work, reminder behavior is validated as possible, and ordinary use makes no network requests.
