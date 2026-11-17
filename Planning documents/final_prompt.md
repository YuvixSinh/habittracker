# Daymark — Codex Build Prompt

## Mission

You are the primary implementation agent for **Daymark**, a Windows-only, local-first desktop application for habit tracking, hourly mood/energy logging, Markdown journaling, and transparent personal insights.

Work inside this existing repository only:

```text
C:\Daily Use\Imperial\Side projects\habittracker
```

The project directories have already been scaffolded. Inspect them before editing. You may create any additional directory or file that is genuinely needed. Do not wait for approval to create a sensible missing file.

Build the application **sequentially by phase**. Do **not** attempt the entire product in one pass. Complete, test, and document one phase before starting the next.

---

## Agent Operating Rules

### Work style and token discipline

1. Use **one primary agent**. Do not delegate broad implementation or research tasks to multiple agents. Use a narrow sub-agent only if it is clearly necessary for a bounded, independent verification task.
2. Prefer repository inspection, existing local documentation, and direct implementation over internet research. Do not add dependencies merely because they are fashionable.
3. Before changing code in a phase, inspect the relevant files and write a short implementation checklist in `docs/implementation-status.md`.
4. Keep diffs coherent: finish a vertical slice, run its checks, fix failures, then proceed.
5. Do not leave a feature half-wired. If the usage limit or context limit is approaching:
   - stop starting new work;
   - finish the smallest currently active unit if possible;
   - run the most relevant available checks;
   - update `docs/implementation-status.md` with **completed work**, **files changed**, **tests run and results**, **known issue**, and **the exact next command/task**;
   - add a concise `NEXT AGENT HANDOFF` section at the top of that file;
   - leave the repository building or clearly explain the exact blocker.
6. Never claim a test, build, installer, notification, or accessibility audit passed unless you actually ran it and recorded the result.
7. Never replace a working implementation with a placeholder merely to move faster.
8. Preserve user data: migrations must be additive and transactional. Never delete user records except through the explicit purge flow.

### General quality rules

- Use strict TypeScript; no `any` unless an interop boundary truly requires it and it is documented.
- Use Rust error types and typed serializable IPC result/error payloads.
- Validate data at every boundary: UI form input, TypeScript IPC request/response, Rust command input, database row conversion, and backup import.
- Use parameterized SQLite statements only. The frontend must never provide raw SQL, table names, migration text, or arbitrary file paths to the backend.
- Avoid remote assets entirely: no CDN, web fonts, analytics, telemetry, ads, HTTP clients, or external APIs.
- Do not use `dangerouslySetInnerHTML` for journal rendering.
- Keep the app usable offline from first launch onward.
- Favor accessible native HTML controls and small focused components over a large component library.

---

## Authoritative Product Requirements

### Product position

Daymark is a calm, private reflection workspace helping users connect:

1. what they intended to do;
2. what they completed;
3. how their mood and energy changed across the day; and
4. what they learned through journaling.

It must be local-first, non-punitive, inspectable, and private by default.

### Locked Version 1 scope

- **Windows only.**
- **Tauri 2 desktop application.**
- React + TypeScript + Vite frontend.
- Rust backend.
- SQLite only, owned by Rust.
- Local database in the standard Tauri application-data directory.
- NSIS installer as the initial distribution target.
- MIT license.
- Default dark theme plus intentional light theme and system setting.
- No account, cloud, sync, telemetry, ads, external health integration, mobile app, browser/PWA build, attachment support, timer, AI, application passcode, or at-rest encryption in Version 1.

### Privacy and security

- Routine use must make **zero network requests**.
- Bundle all icons/assets locally; use a system font stack only.
- Configure a strict CSP. No remote `connect-src`, remote script, remote font, or remote image sources.
- Use no networking Tauri plugin.
- Backups are plaintext in Version 1. Warn users before exporting and recommend storing backups securely.
- Rely on the user’s Windows account and disk protection, not app encryption.

---

## Required Technology Choices

Use these unless an installed/scaffolded version is already compatible and a change is required to make the project build:

- Tauri 2.
- React with TypeScript and Vite.
- Tailwind CSS plus CSS custom properties for design tokens. Use this consistently; do not build a second styling system.
- `zod` for canonical runtime schemas and inferred types.
- `zustand` only for ephemeral UI/session state, never as the persistence source of truth.
- `rusqlite` with bundled SQLite in Rust; do **not** expose a frontend SQL plugin.
- SQLite migrations managed by Rust using a `schema_migrations` table and embedded migration SQL files.
- SQLite WAL mode and foreign keys enabled on each connection.
- `react-markdown` and `remark-gfm` for safe Markdown preview rendering.
- Tiptap for the rich editor, configured to serialize a deliberately supported subset to canonical Markdown.
- MiniSearch for an in-memory journal index.
- Recharts for SVG charts, only when Phase 6 begins.
- Lucide React for locally bundled icons.
- Vitest + React Testing Library for frontend/domain tests.
- Rust unit tests for repository/migration behavior where practical.
- Playwright only after core features are stable; do not block early phases on elaborate E2E infrastructure.
- Biome for formatting/linting if the existing scaffold is configured for it; otherwise configure it in Phase 1.

Pin compatible versions in manifests. Use Node LTS compatible with the selected Vite/Tauri toolchain. Do not chase unreleased versions.

---

## Design and Accessibility Contract

### Visual direction

Use a calm editorial workspace called **Warm Paper & Tactile Slate**:

- Dark default: charcoal canvas, layered slate surfaces, soft off-white text, restrained accent colors.
- Light: warm off-white canvas, graphite text, equally intentional rather than simple inversion.
- No gradients, neon, cartoon illustrations, gamified confetti, excessive badges, or cluttered productivity-dashboard styling.
- System font stack only. Use tabular figures for dates, times, metrics, and grids.
- Optional serif writing mode only within the journal editor.
- Respect `prefers-reduced-motion`.

### Accessibility requirements

- Meet WCAG 2.2 AA: at least $$4.5:1$$ for normal text and at least $$3:1$$ for meaningful UI boundaries and graphics.
- Use an Okabe-Ito-derived color-safe palette. Never encode a habit state by color alone.
- Desktop interactive targets: minimum $$32 \times 32$$ CSS pixels; prefer $$44 \times 44$$ for touch-capable layouts.
- All controls keyboard operable with logical focus order and a visible, offset focus indicator.
- Use semantic form labels and `aria-live` announcements for saves/errors.
- Charts need textual summaries and an accessible HTML-table alternative.
- The monthly grid uses `role="grid"`, roving tabindex, arrow navigation, Home/End, Space for quick cycle, and Enter for detailed editing.

### Habit state rendering

Every cell needs a visible glyph/pattern plus an exact accessible label:

| State | Meaning | Required visual distinction |
|---|---|---|
| `done` | target met | solid fill plus check glyph |
| `partial` | some progress but below target | partial tint/border plus ring or numerical progress |
| `skipped` | intentional rest, travel, illness, grace skip | striped tint plus skip/pause glyph |
| `missed` | explicitly not completed | dashed border plus minus/X glyph |
| `unlogged` | no entry exists | hollow/dotted outline, no failure wording |
| `not_scheduled` | schedule does not apply | transparent/quiet cell with off-schedule marker |

---

## Application Information Architecture

### App shell

Desktop navigation rail:

- Today
- Habits
- Mood
- Journal
- Insights
- Settings

Implement `Ctrl+K` command palette for navigation, quick mood entry, habit completion, journal search, and Settings. Use it after the main route shell is stable, not before.

Persist theme choice: Dark, Light, System.

### Today

The primary daily dashboard contains:

1. **Intention:** optional daily priority and reflection prompt.
2. **Execution:** habits grouped as Morning, Afternoon, Evening, Anytime.
3. **State:** compact 24-hour mood/energy timeline.
4. **Reflection:** journal preview with a direct link to the complete editor.

Quick mood flow: select hour, mood from $$1$$ through $$10$$, energy from $$1$$ through $$10$$, save. Details are optional: emotions, tags, note.

### Habits

- Monthly grid is the primary habit view and supports correct month length and leap years.
- Fixed habit rows/columns as appropriate while day columns scroll horizontally.
- Unlimited habits.
- Optional category and one time-of-day bucket: Morning, Afternoon, Evening, Anytime.
- Editor shows schedule preview and plain-language validation.
- Add secondary $$7$$, $$14$$, $$30$$, $$90$$ day views and Year in Pixels only after the monthly grid is solid.

### Mood

- A selected date exposes all hours $$00{:}00$$ through $$23{:}00$$.
- Exactly one editable entry per date/hour.
- Mood and energy are integer scores from $$1$$ through $$10$$.
- Starter factors: Sleep, Work, Exercise, Social, Screen Time, Caffeine, Outdoors, Stress. Support user-created factors.
- Include curated emotion words plus unlimited user-created emotion words.
- Produce a deterministic daily emotion summary only from mood entries: emotions, scores, hour distribution, and factors. Never inspect journal text. Make source entries inspectable.

### Journal

- Rich Tiptap editing surface: headings, paragraphs, bold, italic, links, bulleted/ordered/task lists, blockquotes, code blocks, thematic rules, and line breaks.
- Persist canonical Markdown, not editor JSON, as the durable format.
- Include source inspection/editing mode and safe rendered preview.
- Autosave using a $$500$$ ms debounce, showing Saving locally, Saved locally, and error status.
- Configurable daily prompts, templates, word count, daily navigation, tags, date filters, and full-text search.
- Templates: Evening Wins & Friction, Morning Clarity, Weekly Review, Free Write.
- Each date has one default journal entry.

### Insights

- Deterministic, local only, never AI.
- Use careful language: “Your logged mood tended to be higher on days when …”
- Always show comparison period, raw averages, both group sample counts, and “correlation is not causation.”
- Evidence tier:
  - Limited evidence: either group has fewer than $$5$$ dates.
  - Emerging pattern: both groups have $$5$$–$$13$$ dates.
  - Established pattern: both groups have at least $$14$$ dates.
- Clicking an insight must reveal underlying dates/records.
- Implement same-day and next-day comparisons for habits and factor tags.
- Charts: completion/mood/energy trends, strength curve, mood-energy distribution, annual heatmap, and correlation delta bars. Every chart has a table alternative.

### Settings

- Theme, week start, prompts, custom factors/emotions, grace-day allowance, reminder settings, and UI preferences.
- Display the local database path with a copy button.
- Explain backup plaintext risk.
- Export/import/purge controls.

---

## Domain Rules — Implement Exactly

### Calendar convention

- Persist calendar dates as local `YYYY-MM-DD` strings.
- Use ISO UTC timestamps for lifecycle fields.
- Parse calendar-only dates at local noon.
- Calculate day differences using integer epoch-day arithmetic to prevent DST issues.
- Centralize this in pure `src/domain/dates.ts`; do not spread date math around components.

### Habit types

1. `boolean`: completion habit.
2. `at_least`: measurable target; complete at or above target.
3. `at_most`: maximum/avoidance target; complete at or below target.
4. `avoided`: binary no-action habit.
5. `reduction`: an `at_most` measurable goal with optional baseline/progress copy.

No timers in Version 1. Numeric values are manual.

### Schedule types

A habit has **exactly one** schedule type in Version 1:

1. `daily`.
2. `weekdays`: selected weekday integers from Sunday $$0$$ through Saturday $$6$$.
3. `every_n_days`: integer interval $$2$$ through $$90$$, evaluated from an anchor date.
4. `times_per_week`: target integer $$1$$ through $$7$$, evaluated against the configured week-start day.
5. `rolling_window`: target count $$n$$ in the preceding $$m$$ calendar days; constrain $$m$$ to a sensible range such as $$2$$ through $$90$$ and require $$n \le m$$.

Do not implement arbitrary Boolean schedule combinations, overlapping schedule rules, calendar exception rules, or recurrence-language parsing in Version 1.

Archived habits remain visible in historical records but are excluded from new schedules, current completion totals, and new entries.

### Entry state and completion fraction

Only persist explicit states `done`, `partial`, `skipped`, and `missed`. Derive `unlogged` when no entry exists and `not_scheduled` from schedule evaluation.

For scheduled, non-skipped entries:

- Boolean or avoided done: completion fraction $$1$$.
- At-least/reduction numeric:

$$
\text{fraction}=\min\left(1,\max\left(0,\frac{V}{T}\right)\right)
$$

- At-most numeric, for target $$T$$ and observed value $$V$$:

$$
\text{fraction}=\begin{cases}
1, & V\leq T \\
\max\left(0,1-\frac{V-T}{T}\right), & V>T
\end{cases}
$$

- `missed` and past scheduled unlogged dates: $$0$$.
- Current-day unlogged: pending, not failure.
- `skipped`: excluded from daily completion denominator.

Daily completion:

$$
\text{daily completion}=\frac{\sum \text{scheduled non-skipped completion fractions}}{\text{number of scheduled non-skipped habits}}\times100
$$

Return no percentage if denominator equals $$0$$.

### Grace days, strength, and streaks

- Default grace-day allowance is $$1$$ per calendar month; user setting range is $$0$$ through $$2$$.
- A grace day is never consumed automatically. The user explicitly marks `skipped`.
- A skipped day does not increase completion, strength, or streak but does not decrease/break strength or streak.
- For a weekly target, each skipped scheduled day reduces that week’s required count by $$1$$, never below $$0$$.
- Implement transparent EMA habit strength with a $$13$$-day half-life for ordinary schedules. Completed days increase it, misses reduce it gradually, and skipped/off-schedule/current-day-pending dates freeze it.
- Current/best completion streaks are secondary motivational context. Partial, missed, and past scheduled unlogged break a completed-day streak. Skipped/off-schedule days pass through without incrementing.
- For `times_per_week`, streak counts completed calendar weeks and renders in weeks.
- Place all formula logic in pure domain modules and lock expected values with tests before UI display.

### Mood aggregation and correlations

Daily mood/energy averages include logged hourly entries only:

$$
\text{daily average mood}=\frac{\sum\text{logged mood scores}}{\text{number of logged mood scores}}
$$

Unlogged hours are missing values, never zero.

For each eligible habit/factor and eligible date, calculate both:

- Same-day association: factor on date $$d$$ versus mood/energy on date $$d$$.
- Next-day association: factor on date $$d$$ versus mood/energy on date $$d+1$$.

Exclude skipped habit dates from both present and absent groups. For habits, `done` is present; missed/past-unlogged scheduled is absent. Show exact rules in the UI/help text.

---

## Data and Database Contract

### Canonical Zod models

Create strict schemas and inferred types for:

- `Habit`
- `HabitEntry`
- `MoodEntry`
- `JournalEntry`
- `AppSetting`
- versioned backup snapshot/import preview models
- all IPC request/response models

Minimum fields:

- **Habit:** id, title, description, category nullable, bucket, kind, target value nullable, unit nullable, goal direction, reduction baseline nullable, schedule JSON/configuration, color, icon, sort order, created/updated/archived timestamps.
- **HabitEntry:** id, habit id, calendar date, state, numeric value nullable, note, created/updated timestamps.
- **MoodEntry:** id, date, hour integer $$0$$–$$23$$, mood $$1$$–$$10$$, energy $$1$$–$$10$$, emotion array, factor array, note, created/updated timestamps.
- **JournalEntry:** id, unique date, title, body Markdown, prompt id nullable, tags, linked habit ids, linked mood-entry ids, priority nullable, pinned, created/updated timestamps.
- **AppSetting:** key and JSON value.

Store custom tags, custom emotions, prompts, categories, preferences, and reminder state as validated JSON values in `settings` for Version 1. Do not normalize these into extra tables unless clearly necessary.

### Required SQLite tables

- `schema_migrations`
- `habits`
- `habit_entries`
- `mood_entries`
- `journal_entries`
- `settings`

Requirements:

- `habit_entries` unique on `(habit_id, date)`.
- `mood_entries` unique on `(date, hour)`.
- `journal_entries` unique on `date`.
- Foreign key from entries to habits.
- Index date-range lookups and habit/date lookup.
- Index active habit ordering and archive status.
- Use text ISO values for timestamps and text calendar keys.
- Keep schema fields explicit rather than putting the entire record in opaque JSON blobs.
- Keep all SQL in Rust repository modules/migration files.

### Rust storage architecture

Use a small Rust database service/repository layer. Commands call services; services call repositories. Do not place SQL in Tauri command handlers.

Use a single app-owned database file and ensure parent directories exist. Migrations run on application startup before commands become available.

All multi-record writes, import replace/merge, and purge actions must execute in transactions.

### IPC command surface

Use narrow typed commands comparable to:

```text
app_get_bootstrap_state
app_get_database_path
habit_list
habit_create
habit_update
habit_archive
habit_delete
habit_entry_upsert
habit_entry_delete
mood_list_by_date_range
mood_upsert
mood_delete
journal_get_by_date
journal_list
journal_upsert
journal_delete
settings_get_all
settings_update
backup_export_json
backup_export_csv
backup_export_markdown
backup_validate_import
backup_import
data_purge
notification_get_settings
notification_update_settings
notification_snooze
```

Names can differ slightly if they remain clear and feature-scoped. Each command must validate inputs, return serialized typed errors, and never allow arbitrary SQL or arbitrary filesystem access.

---

## Search, Editor, Import, and Export Contract

### Journal editor and search

- Tiptap is a WYSIWYG input method only; Markdown is the canonical persisted field.
- Only support the specified Markdown subset. Do not claim full fidelity for arbitrary pasted rich HTML.
- Sanitize/normalize content during conversion. Do not preserve arbitrary HTML.
- Preview with `react-markdown` + `remark-gfm` without unsafe HTML handling.
- Build MiniSearch in memory after application start.
- Index journal title, Markdown body, tags, and date.
- Update index only after successful save/import/delete/purge.
- Rebuild it from SQLite after restart.
- Search result snippets must be escaped plain text.

### Backups and exports

Provide:

1. Versioned master JSON containing all tables, export metadata, schema version, and SHA-256 checksum.
2. CSV for habit definitions, habit entries, mood entries, and journals.
3. One Markdown file per journal entry, with YAML front matter, for portability/Obsidian-friendly use.

Checksum procedure:

1. Construct snapshot excluding `checksum`.
2. Canonically serialize by recursively sorting object keys.
3. Encode UTF-8.
4. SHA-256 hash those exact bytes.
5. Store lower-case hexadecimal digest as `checksum`.
6. Recompute and compare before import.

Import process:

1. Read through a native open dialog.
2. Validate strict shape/schema/version/checksum.
3. Display a non-destructive preview: record counts, warnings, conflict count.
4. User explicitly selects Merge or Replace.
5. Execute entire operation in one transaction.
6. Merge same ID by newest `updatedAt` and report decision counts.
7. Roll back fully on any error.

CSV must correctly escape comma, quote, line break, and Unicode data.

### Purge

Require exact uppercase text `DELETE` before permanent removal. Explain that it cannot be undone absent a backup. Purge all user tables transactionally and reset in-memory search/state afterward.

---

## Notifications and System Tray Contract

Implement only in Phase 7, after core data features are stable.

- Use the official Tauri notification plugin and tray API.
- Ask notification permission during onboarding/settings; gracefully handle denial.
- Default time: 8:00 PM local, configurable.
- Message: “A moment for Daymark — review today’s habits when you’re ready.”
- Closing the main window minimizes to system tray by default only when reminders are enabled.
- Tray Quit fully exits, so reminders no longer run; communicate this plainly.
- Persist reminder date, sent state, snooze timestamp, and dismissal state in Settings.
- Never send more than one normal reminder per local date.
- “Remind me in 30 minutes” schedules only one extra reminder.
- Dismiss suppresses remainder of that date.
- If the device was asleep at reminder time, send once shortly after resume if not completed/dismissed.
- Provide in-app fallback status if notifications are denied.
- Test notification actions from a packaged installed build where feasible; do not assume development-mode behavior proves Windows installer behavior.
- No guilt language, overdue notices, or repeated nags.

---

## Required Repository Practices

- Preserve and use the prepared directory structure; create additional files only where they improve cohesion.
- Maintain `README.md` with prerequisites, development commands, production build instructions, local-data location, privacy behavior, backup warning, and troubleshooting.
- Add `LICENSE` with MIT text.
- Maintain `docs/implementation-status.md` throughout build.
- Add sensible `.gitignore`, `.editorconfig`, and `.nvmrc` if missing.
- GitHub Actions: Windows-only CI with format/lint, TypeScript check, frontend tests, Rust checks/tests, and production build. Add release workflow only after a local Windows package works.

---

## Sequential Delivery Plan

Execute phases in exact order. At every phase: inspect, implement, test, fix, update `docs/implementation-status.md`, then stop and report the gate result before continuing to the next phase. If operating autonomously with sufficient context, proceed after a successful gate; otherwise pause cleanly at the gate.

### Phase 0 — Repository audit and plan alignment

1. Inspect all files, existing package/Cargo manifests, scaffold placeholders, and docs.
2. Confirm actual project root and whether the scaffold has valid initial config.
3. Create or update `docs/implementation-status.md` with the authoritative scope and a checklist.
4. Reconcile directory names with this prompt without unnecessary churn.
5. Do not implement product features yet.

**Gate:** repository inventory recorded; no destructive changes; next implementation steps clear.

### Phase 1 — Foundation and app shell

1. Establish the Tauri/React/Vite application build path.
2. Configure strict TypeScript, Biome, Vitest, Tailwind tokens, CSP, local assets, basic route shell, themes, and navigation rail.
3. Configure base Rust Tauri app, capabilities with least privilege, NSIS Windows bundling basics, and no network permissions.
4. Add base unit-test setup and Windows CI workflow.
5. Implement a minimal Today route and Settings route to verify frontend/Rust integration, but no domain persistence yet.
6. Validate that the production frontend has no remote URLs/assets.

**Gate:** formatting/lint, TypeScript check, Vitest baseline, Cargo check, `npm run build`, and Tauri Windows build path all succeed or have documented environmental blockers.

### Phase 2 — Domain engine and SQLite foundation

1. Implement Zod models and pure domain modules for dates, schedules, completion, strength, streaks, mood aggregates, and correlations.
2. Write exhaustive domain tests first or alongside implementation, including DST, leap-year, zero denominator, schedules, exact at-most formula, skipped behavior, current-day pending behavior, and evidence tiers.
3. Implement Rust migrations, SQLite initialization, repositories, typed errors, and narrow CRUD/query commands.
4. Add repository tests for constraints, migration repeatability, transactions, invalid inputs, and persistence across reopen where feasible.
5. Build the typed TypeScript Tauri client.

**Gate:** domain and database tests pass; database persists after desktop restart; no arbitrary SQL boundary exists.

### Phase 3 — Habit management and monthly grid

1. Build habit create/edit/archive UI and schedule preview.
2. Implement all habit kinds, entry state operations, grace-day configuration, manual numeric entry, bucket/category/order behavior.
3. Implement accessible monthly grid with fixed row labels and horizontal date scrolling.
4. Add summary completion, strength, current/best streak displays.
5. Add keyboard grid operations and full ARIA labels.

**Gate:** habit CRUD, monthly grid, schedule behavior, keyboard navigation, and completion calculations are covered by tests and function after restart.

### Phase 4 — Hourly mood and energy

1. Implement 24-hour date view and quick check-in flow.
2. Enforce one entry per date/hour with edit/delete behavior.
3. Add emotions, context factors, custom vocabulary management, notes, daily averages, and source-linked deterministic summary.
4. Integrate compact Today timeline.

**Gate:** mood persistence, hourly uniqueness, missing-data average behavior, and summary-source tests pass.

### Phase 5 — Journal and local search

1. Configure Tiptap supported extensions and deterministic Markdown serialization.
2. Implement date-bound daily journal, prompts/templates, priority, tags, linked records, source/preview modes, and $$500$$ ms autosave state handling.
3. Implement safe Markdown preview and in-memory MiniSearch lifecycle.
4. Implement search filters and clear accessible results.

**Gate:** autosave/reload, Markdown safety, search update/rebuild, date navigation, and error recovery tests pass.

### Phase 6 — Insights, exports, import, settings, purge

1. Build transparent insights using established pure calculations.
2. Add accessible SVG charts with fixed-size wrappers, summary text, and table alternatives.
3. Implement native dialogs and all export formats.
4. Implement canonical checksum, import preview, merge/replace transaction flow, conflict reporting, and rollback handling.
5. Finish Settings including DB path copy, theme, week start, prompts, custom vocabularies, grace settings, and backup warning.
6. Implement `DELETE`-confirmed purge.

**Gate:** export/import round trips, checksum rejection, merge conflict rules, transactional rollback, analytics evidence labels, chart alternatives, and purge tests pass.

### Phase 7 — Reminder, tray, packaging, documentation

1. Implement reminder preferences, scheduling, snooze/dismiss state, notification permission experience, actions, and system tray lifecycle.
2. Test tray-resident closing behavior and data persistence.
3. Finalize NSIS packaging, application icons, README, MIT license, CI, and Windows release workflow.
4. Run a clean production build/package test. If a second Windows environment is unavailable, document this limitation and provide an exact manual verification checklist.
5. Audit for zero normal-use network requests and remove accidental remote references.

**Gate:** Windows package builds; core offline workflows work after install; tray reminder behavior is validated as far as environment permits; README is complete.

---

## Definition of Done

Do not call Version 1 complete unless, while offline, a Windows user can:

1. Install and launch Daymark.
2. Create unlimited boolean, measurable, avoidance, and reduction habits with the defined schedule types.
3. Use a monthly matrix that distinguishes done, partial, skipped, missed, unlogged, and off-schedule cells without relying solely on color.
4. Log mood and energy for any of $$24$$ hours with scores $$1$$–$$10$$, emotions, context factors, and optional note.
5. Create daily rich journal entries persisted as Markdown, autosaved locally, and searched locally.
6. See transparent trend/correlation results with group sizes, averages, evidence labels, underlying records, and no causal claims.
7. Close/reopen without data loss.
8. Export JSON/CSV/Markdown; validate and restore backups by merge or replace.
9. Purge only after exact `DELETE` confirmation.
10. Use coherent dark/light themes with accessible contrast and keyboard support.
11. Receive a gentle end-of-day reminder while the app remains tray-resident.
12. Confirm ordinary use sends no network requests.

---

## Final Handoff Requirement

At the end of every work session—especially if token/usage limits are near—update `docs/implementation-status.md` before responding. It must contain:

```markdown
# NEXT AGENT HANDOFF

## Current phase

## Completed in this session

## Validation run
- command:
- result:

## Known blockers or failures

## Exact next task

## Suggested first command
```

Do not end with an ambiguous statement such as “continue implementation.” State the exact next bounded task, files likely involved, and the first verification command to run.
