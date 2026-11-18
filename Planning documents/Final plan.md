# Daymark — Codex Continuation Prompt

## Context

You have been building this project already. Continue from the repository; do **not** recap, recreate completed work, or re-read broad planning documents unless a current file points to them.

**Project:** `C:\Daily Use\Imperial\Side projects\habittracker`

First read only:

```text
docs/AGENT_HANDOFF.md
docs/implementation-status.md
README.md
```

Then run `git status`, inspect the files relevant to the current dashboard/theme work, and continue from the real code state.

Keep all working features intact:

- Tauri + React + TypeScript Windows desktop app.
- Rust-owned local SQLite.
- Checkbox and numeric habits.
- Hourly mood/energy entries.
- Per-day Markdown journal with autosave.
- JSON backup and replacement restore.
- Date-specific daily views.
- Existing dark/light/system themes and monthly dashboard work.

## Boundaries

- Stay local-first: no accounts, sync, telemetry, analytics, ads, remote APIs, remote fonts, remote images, or cloud app features.
- Do not work on notifications, tray, installer/NSIS, PWA, encryption, AI, export formats, or new product areas.
- Do not use broad upgrades, `npm audit fix`, destructive Git resets, or unrelated refactors.
- Work only in the project, Daymark, localhost, the configured Git remote, and the approved Gmail status plugin.
- Do not access unrelated applications, files, browser accounts, or system settings.

### Approved status emails

Send a concise status email to `ysshubh15@gmail.com` at most every 15 minutes while active, and one final email. Include only: current task, done, blocker, next task. Never include personal app data, journal content, backups, credentials, screenshots, or file contents. Do not add email code, credentials, dependencies, or automation to the repository. Stop updates when done or blocked.

## Work style

- Use one agent; do not delegate routine work.
- Do not stop for plans or routine progress reports.
- Work in small units: inspect → implement → validate → fix → continue.
- Do not claim tests or manual checks you did not run.
- Near a limit, finish the current small unit, run its nearest check, update `docs/AGENT_HANDOFF.md`, send one status email, then stop.

# Active task — Dashboard polish and beginner documentation

Finish the monthly dashboard and refine the frontend across the app. The result should be a **dark, calm, compact, professional personal workspace**: minimalist but information-dense, never flashy, childish, generic-SaaS, or empty.

The reference image is information-layout inspiration only: habit names left, dates across top, trend below, per-habit progress right. Do not imitate spreadsheet toolbars, branding, or chrome.

## Dashboard

Make Dashboard the default opening view.

### Header

Include a compact month title, previous/next buttons, Today button, Add Habit near month controls, and only real metrics:

- active habits;
- completed entries;
- monthly completion percentage.

### Monthly matrix

- Show actual days for the chosen month, including leap years.
- Fixed habit-name column; horizontally scrollable date section only; no page-level horizontal overflow.
- Compact weekday plus date number headers.
- Subtly distinguish today, weekends, selected/hover/focus, and future dates.
- Date header click opens daily detail for **that exact local date**.
- Daily detail must load that date's habits, mood, and journal—not always today—and provide a clear Dashboard return action.
- Active habits only.
- Checkbox cells toggle/save immediately.
- Numeric cells show value/state and use the smallest practical inline editor or popover.
- Blank means neutral/unlogged, never failed.
- Preserve saved habit colours; new habits default to slate blue.
- Use practical keyboard controls, labels, tooltips, and visible focus. Do not build a complex ARIA spreadsheet.

### Completion trend

Directly beneath the matrix, show a quiet local SVG/existing chart of daily completion percentage for the chosen month.

- Clearly distinguish true zero, missing data, and future dates.
- Hover/focus detail: date, percent, completed count, applicable total.
- Nearby summary: month average, best tracked day, tracked-day count.
- A chart point may open its day only if it is clean and reliable.
- No large chart library, heavy axes, noisy legends, or distracting animation.

### Per-habit monthly summary

On wide windows, show each active habit, its percentage, and a compact progress bar at the right. Move this below the matrix on narrow desktop windows.

For percentages: use existing boolean/numeric completion rules; use elapsed days only for the current month; exclude future dates; do not invent data. Use a neutral no-data state where appropriate.

# Design rules

## Theme tokens

Consolidate values into the existing token system; avoid scattered hard-coded colours.

```css
/* dark target */
--bg-canvas: #0d1117;
--bg-surface: #141a23;
--bg-raised: #1a2230;
--bg-control: #202a38;
--border-subtle: #2a3647;
--border-strong: #3a4a60;
--text-primary: #f1f5f9;
--text-secondary: #b1bdcd;
--text-muted: #7f8ca0;
--accent: #7aa2f7;
--accent-hover: #93b5ff;
```

- Dark is default. Keep intentional Light and System themes.
- Use muted teal/green for completed states and muted orange/red only for warning/destructive states.
- Never rely on colour alone.
- No pure black everywhere, neon, gradients, glassmorphism, glows, thick shadows, or decorative clutter.

## Type

Use local fonts only:

```css
font-family: "Segoe UI Variable", "Segoe UI", Inter, system-ui, sans-serif;
```

Use monospace only for code/path text:

```css
font-family: "Cascadia Code", "Cascadia Mono", Consolas, monospace;
```

| Use | Size | Weight |
|---|---:|---:|
| Page title | 28–32px | 650–700 |
| Major heading | 20–22px | 600–650 |
| Panel title | 15–16px | 600 |
| Body | 14–15px | normal |
| Label/button | 13–14px | medium |
| Helper/meta | minimum 12px | readable contrast |

Use tabular numerals for dates, scores, counts, and percentages. Use sentence case; avoid all-caps UI labels.

## Spacing and density

**Minimalist does not mean empty.** Remove dead space: no oversized panels, giant margins, large gaps under headings, empty decorative containers, card-inside-card nesting, or unnecessary divider lines.

Use these gaps consistently:

- $$4$$px micro
- $$8$$px tight
- $$12$$px standard inner
- $$16$$px panel/control padding
- $$20$$–$$24$$px related sections
- $$28$$–$$32$$px major sections only

Avoid $$48$$px+ empty space unless it has a clear usability reason. Maximise useful month/habit information above the fold without making it cramped. Use concise empty states with a direct next action.

Use $$8$$–$$12$$px panel radii, $$6$$–$$8$$px control radii, quiet $$1$$px borders, and sparse soft shadows.

## Controls and motion

- Standardise buttons, inputs, popovers, radii, height, borders, and focus rings.
- Clearly distinguish primary, secondary, quiet, and destructive controls.
- Every interactive element needs hover, pressed, selected, disabled, error, and `:focus-visible` states.
- Icon-only controls require a label and tooltip.
- Use CSS motion only where useful: hover/press, completion, progress, popover/modal, minor content transition.
- Use $$120$$–$$220$$ms natural easing.
- Respect `prefers-reduced-motion`; reduce/disable nonessential motion.
- No bouncing, confetti, loops, dramatic slide-ins, layout shift, or distracting chart animation.

## Whole-app quality pass

Review in the native app:

1. Dashboard
2. Daily detail
3. Habits
4. Mood
5. Journal
6. Settings
7. Backup & Restore

Fix visible inconsistency, clipping, overlap, weak contrast, too-small text, unclear empty states/copy, missing focus styling, redundant borders, and navigation friction. Preserve behaviour; do not add features to fill space.

# README — beginner friendly

Rewrite or improve `README.md`. It must describe the real current code, use plain English, and include copy-paste-ready Windows Command Prompt commands.

Include:

1. **What it is:** local-first Windows habit, mood, and journal app; local SQLite; no accounts, cloud sync, telemetry, or analytics in this MVP.
2. **Current features:** monthly dashboard, checkbox/numeric habits, selected-date detail, mood/energy, journal autosave, themes, JSON backup/restore.
3. **Not yet built:** only genuinely missing features, clearly marked unavailable.
4. **Requirements:** Windows, Node/npm, Rust/Cargo, Visual Studio C++ Build Tools, WebView2; briefly explain why each is needed.
5. **Project folder:** `C:\Daily Use\Imperial\Side projects\habittracker`
6. **First-time setup:**

```bat
cd /d "C:\Daily Use\Imperial\Side projects\habittracker"
call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
node --version
npm.cmd --version
cargo --version
cl
npm.cmd install
```

Explain what successful output means.

7. **Start development app:**

```bat
cd /d "C:\Daily Use\Imperial\Side projects\habittracker"
call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
npm.cmd run tauri dev
```

Explain: this opens Daymark; keep the terminal open; stop safely with `Ctrl+C`; do not edit/delete the database while Daymark runs.

8. **Data and backup:** database path is `%APPDATA%\app.daymark.local\daymark.sqlite3`; explain Settings → Backup & Restore; save permanent backups in Documents/backed-up/encrypted storage, not `%TEMP%`; restore replaces current data after confirmation; do not commit databases/backups.
9. **Checks:** explain these commands and state the correct working directory for Rust commands if needed:

```bat
npm.cmd run check
npm.cmd test
npm.cmd run build
cargo fmt --check
cargo test
cargo check
```

10. **Troubleshooting:** beginner-safe advice for `npm` PowerShell policy (`npm.cmd`), missing Cargo, missing `cl`, busy port $$5173$$, blank native window, missing WebView2, backup precautions, and optional/unresolved installer packaging. Do not advise weakening Windows security or killing arbitrary processes.
11. **Privacy/Git safety:** normal use needs no internet after dependencies are installed; local files must not be committed; explain `.gitignore` without unsupported claims.
12. Link `docs/implementation-status.md` and `docs/AGENT_HANDOFF.md`.

Do not document fake commands, links, or unbuilt features. Verify commands against the repository.

# Validate and finish

Run and fix failures:

```bat
npm.cmd run check
npm.cmd test
npm.cmd run build
cargo fmt --check
cargo test
cargo check
git diff --check
```

Manual native checks:

1. Dashboard opens by default and is cohesive in Dark mode.
2. Light/System themes work.
3. Month lengths/navigation work.
4. Matrix scrolls inside its own area.
5. Date header opens the exact date.
6. Habit edits update matrix, trend, and summary.
7. Mood/journal remain date-specific.
8. Narrow desktop width has no clipped/overlapping important controls.
9. Keyboard focus is visible.
10. Reduced motion is respected.
11. Backup/restore smoke test has no regression.

Update `README.md`, `docs/implementation-status.md`, and `docs/AGENT_HANDOFF.md` if a genuine handoff is needed.

After all validation:

1. Run `git status` and inspect the diff.
2. Do not stage databases, backups, logs, temp files, `node_modules`, Rust `target`, secrets, or unrelated artifacts.
3. Commit with an accurate message, e.g. `feat: polish monthly dashboard and beginner setup guide`.
4. Push only to the existing origin/current branch if authentication already works. Do not alter remotes, ask for credentials, or access GitHub in a browser.
5. Record commit and push result in status/handoff docs.

## Stop only when

- this task is implemented, manually checked, tested, documented, committed, and pushed;
- a real external action is required;
- the same blocker survives two safe, evidence-based fixes; or
- the execution limit is close.

On forced stop, update `docs/AGENT_HANDOFF.md` with: exact status, changed files, commands/results, blockers/fixes tried, exact next task, and exact next command. Then send the final status email and reply concisely.
