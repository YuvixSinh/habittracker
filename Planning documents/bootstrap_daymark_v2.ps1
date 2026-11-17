# Daymark project skeleton bootstrapper
# Creates the Windows-only Tauri + React + TypeScript + SQLite project layout.
# Safe to rerun: existing files are never overwritten unless -Force is supplied.

[CmdletBinding()]
param(
    [string]$ProjectRoot = 'C:\Daily Use\Imperial\Side projects\habittracker',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$directories = @(
    '.github/workflows',
    '.vscode',
    'docs',
    'public/icons',
    'scripts',
    'src/assets',
    'src/components/common',
    'src/components/layout',
    'src/components/ui',
    'src/domain',
    'src/features/analytics/components',
    'src/features/analytics/hooks',
    'src/features/analytics/utils',
    'src/features/habits/components',
    'src/features/habits/hooks',
    'src/features/habits/utils',
    'src/features/journal/components',
    'src/features/journal/hooks',
    'src/features/journal/utils',
    'src/features/mood/components',
    'src/features/mood/hooks',
    'src/features/mood/utils',
    'src/features/settings/components',
    'src/features/settings/hooks',
    'src/features/settings/utils',
    'src/hooks',
    'src/lib',
    'src/routes',
    'src/search',
    'src/state',
    'src/storage',
    'src/styles',
    'src/test',
    'src/types',
    'src/utils',
    'src-tauri/capabilities',
    'src-tauri/icons',
    'src-tauri/migrations',
    'src-tauri/src/database',
    'src-tauri/src/commands',
    'src-tauri/src/models',
    'src-tauri/src/services',
    'tests/e2e'
)

$placeholderFiles = @(
    '.github/workflows/ci.yml',
    '.github/workflows/release.yml',
    '.vscode/extensions.json',
    '.vscode/settings.json',
    'docs/architecture.md',
    'docs/data-contracts.md',
    'docs/privacy.md',
    'docs/release-checklist.md',
    'docs/ux-flows.md',
    'public/icons/.gitkeep',
    'scripts/verify-contrast.mjs',
    'src/assets/.gitkeep',
    'src/components/common/.gitkeep',
    'src/components/layout/.gitkeep',
    'src/components/ui/.gitkeep',
    'src/domain/correlations.ts',
    'src/domain/dates.ts',
    'src/domain/habitCompletion.ts',
    'src/domain/habitStrength.ts',
    'src/domain/presets.ts',
    'src/domain/schedules.ts',
    'src/domain/schemas.ts',
    'src/domain/streaks.ts',
    'src/features/analytics/components/.gitkeep',
    'src/features/analytics/hooks/.gitkeep',
    'src/features/analytics/utils/.gitkeep',
    'src/features/habits/components/.gitkeep',
    'src/features/habits/hooks/.gitkeep',
    'src/features/habits/utils/.gitkeep',
    'src/features/journal/components/.gitkeep',
    'src/features/journal/hooks/.gitkeep',
    'src/features/journal/utils/.gitkeep',
    'src/features/mood/components/.gitkeep',
    'src/features/mood/hooks/.gitkeep',
    'src/features/mood/utils/.gitkeep',
    'src/features/settings/components/.gitkeep',
    'src/features/settings/hooks/.gitkeep',
    'src/features/settings/utils/.gitkeep',
    'src/hooks/.gitkeep',
    'src/lib/.gitkeep',
    'src/routes/.gitkeep',
    'src/search/journalIndex.ts',
    'src/state/appStore.ts',
    'src/state/sessionStore.ts',
    'src/storage/StoragePort.ts',
    'src/storage/backup.ts',
    'src/storage/repository.ts',
    'src/styles/theme.css',
    'src/styles/globals.css',
    'src/test/setup.ts',
    'src/types/ipc.ts',
    'src/types/models.ts',
    'src/utils/.gitkeep',
    'src-tauri/capabilities/default.json',
    'src-tauri/icons/.gitkeep',
    'src-tauri/migrations/001_initial.sql',
    'src-tauri/src/commands/analytics.rs',
    'src-tauri/src/commands/app.rs',
    'src-tauri/src/commands/backup.rs',
    'src-tauri/src/commands/habits.rs',
    'src-tauri/src/commands/journal.rs',
    'src-tauri/src/commands/mod.rs',
    'src-tauri/src/commands/mood.rs',
    'src-tauri/src/commands/notifications.rs',
    'src-tauri/src/commands/settings.rs',
    'src-tauri/src/database/connection.rs',
    'src-tauri/src/database/migrations.rs',
    'src-tauri/src/database/mod.rs',
    'src-tauri/src/models/mod.rs',
    'src-tauri/src/services/backup.rs',
    'src-tauri/src/services/notifications.rs',
    'src-tauri/src/services/tray.rs',
    'src-tauri/src/error.rs',
    'src-tauri/src/lib.rs',
    'src-tauri/src/main.rs',
    'tests/e2e/.gitkeep',
    'tests/domain/.gitkeep',
    'tests/integration/.gitkeep'
)

$seedFiles = @{
    '.gitignore' = @'
node_modules/
dist/
coverage/
playwright-report/
test-results/
.env
.env.*
!.env.example
src-tauri/target/
*.db
*.db-shm
*.db-wal
.DS_Store
'@
    '.nvmrc' = "22`n"
    'README.md' = @'
# Daymark

A Windows-only, local-first habit, mood, and Markdown journaling desktop application.

> Implementation scaffold only. See `docs/` and the product working plan before building features.
'@
    'package.json' = @'
{
  "name": "daymark",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {},
  "engines": {
    "node": ">=22.12.0"
  }
}
'@
    'index.html' = @'
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Daymark</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
'@
    'src/main.tsx' = @'
// Entry point: Codex will implement the React bootstrap here.
'@
    'src/App.tsx' = @'
// Root application shell: Codex will implement routes and layout here.
'@
    'tsconfig.json' = @'
{
  "compilerOptions": {},
  "include": ["src"]
}
'@
    'vite.config.ts' = @'
// Vite configuration: Codex will implement this file.
export {};
'@
    'vitest.config.ts' = @'
// Vitest configuration: Codex will implement this file.
export {};
'@
    'biome.json' = @'
{
  "$schema": "https://biomejs.dev/schemas/2.0.0/schema.json"
}
'@
    'src-tauri/Cargo.toml' = @'
[package]
name = "daymark"
version = "0.1.0"
edition = "2024"

[dependencies]
'@
    'src-tauri/tauri.conf.json' = @'
{
  "$schema": "https://schema.tauri.app/config/2"
}
'@
}

function New-ProjectFile {
    param([string]$RelativePath, [string]$Content = '')

    $fullPath = Join-Path $ProjectRoot $RelativePath
    $parent = Split-Path -Parent $fullPath
    New-Item -ItemType Directory -Path $parent -Force | Out-Null

    if ((Test-Path -LiteralPath $fullPath) -and -not $Force) {
        Write-Host "SKIP  $RelativePath" -ForegroundColor DarkYellow
        return
    }

    [System.IO.File]::WriteAllText($fullPath, $Content, [System.Text.UTF8Encoding]::new($false))
    Write-Host "FILE  $RelativePath" -ForegroundColor Green
}

New-Item -ItemType Directory -Path $ProjectRoot -Force | Out-Null
Write-Host "Creating Daymark scaffold in: $ProjectRoot" -ForegroundColor Cyan

foreach ($directory in $directories) {
    $path = Join-Path $ProjectRoot $directory
    New-Item -ItemType Directory -Path $path -Force | Out-Null
    Write-Host "DIR   $directory" -ForegroundColor DarkCyan
}

foreach ($file in $placeholderFiles) {
    New-ProjectFile -RelativePath $file
}

foreach ($item in $seedFiles.GetEnumerator()) {
    New-ProjectFile -RelativePath $item.Key -Content $item.Value
}

Write-Host "`nDaymark scaffold is ready." -ForegroundColor Green
Write-Host "Next: copy your approved working plan into docs/ and ask Codex to implement phase 1." -ForegroundColor Cyan
Write-Host "Existing files were preserved. Use -Force only if you deliberately want to replace scaffold files." -ForegroundColor DarkYellow
