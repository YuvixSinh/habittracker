# Agent handoff

## Branch workflow

Use `main` as the shared integration branch unless the owner requests a separate review branch. Confirm the tested commit before publishing a Windows tester build.

## Verification

    npm run check
    npm test -- --run
    npm run build
    cd src-tauri
    cargo fmt --check
    cargo test
    cargo check

For a Windows tester build, run npm run tauri build.

## Known product boundaries

Daymark remains local-first. Do not add cloud sync, telemetry, remote scripts, or a Pomodoro/life-tracking system until the owner approves a separate design. Preserve backup compatibility and historical habit records when adding migrations.

## Exact next task

Prepare a plan-only proposal for calendar/list to-dos and a Pomodoro life tracker, then wait for explicit confirmation before editing application code.
