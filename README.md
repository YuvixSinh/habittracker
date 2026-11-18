# Daymark

Daymark is a private Windows desktop app for tracking daily habits, mood, and energy. It is designed to work entirely on your computer: it has no account, cloud sync, analytics, telemetry, advertising, or remote API.

## What you can do today

- Open Daymark on a monthly habit dashboard with one column for each calendar date. The large habit grid is the main focus of the opening screen.
- Click any date at the top of the grid to open that exact day's habits, mood and energy check-ins, and journal entry.
- See the selected month's daily completion trend and a small progress summary for each active habit. Dates with no saved check-in stay blank rather than counting as failures.
- Collapse the left navigation to a narrow icon rail when you want more space for the dashboard.
- Add checkbox habits, such as “Read”.
- Add numeric habits with a target and unit, such as “Drink 8 glasses”.
- Mark habits complete or enter a numeric value; the daily percentage updates straight away.
- View, edit, and delete habits in the Habits screen.
- Record an optional mood and energy score from 1 to 10 for any hour of the day, with an optional note.
- See daily mood and energy averages calculated from logged hours only. Empty hours never lower an average.
- Write one plain-text Markdown journal entry for each date. Entries save locally after a short pause, or with the Save button, and can be revisited in the Journal view.
- Export your habits, check-ins, and journal entries together into one local JSON backup, or replace your data from a validated backup.
- Choose dark, light, or system appearance.
- Close and reopen the app without losing your habits, check-ins, or journal entries.

## Before you start

Daymark currently runs from its source code. You need a Windows computer and the following free tools:

1. [Node.js LTS](https://nodejs.org/) (used to run the app's user interface).
2. [Rust](https://www.rust-lang.org/tools/install) using the stable MSVC toolchain (used to build the desktop part of the app).
3. Visual Studio Build Tools with the **Desktop development with C++** workload and a Windows SDK. These provide the Windows compiler files Rust needs.
4. Git, if you want to download the project with a command. You can instead download the repository ZIP from GitHub and extract it.

## Download and run Daymark

### Option A: download with Git

Open PowerShell and run the following. Replace `<repository-url>` with the GitHub URL for this repository.

```powershell
git clone <repository-url>
cd habittracker
```

### Option B: download a ZIP

On the repository’s GitHub page, choose **Code** → **Download ZIP**. Extract the ZIP, then open PowerShell in the extracted `habittracker` folder.

### Install the project packages

In the project folder, run:

```powershell
npm install
```

### Start the desktop app

Open **Developer Command Prompt for Visual Studio** from the Windows Start menu. Change into the project folder, then run:

```powershell
cd "C:\path\to\habittracker"
npm run tauri dev
```

Daymark should open in its own desktop window. Leave the command prompt open while using the development version. Press `Ctrl+C` in that prompt when you want to stop it.

## Your local data

All habits, mood check-ins, and journal entries are kept in one SQLite database on your Windows account:

```text
%APPDATA%\app.daymark.local\daymark.sqlite3
```

The database is not uploaded anywhere. If you move to another computer, the project files alone do not bring your records with them; copy this database file separately if you need it later.

## Make or restore a backup

1. Open **Settings** and find **Backup & Restore**.
2. Choose **Export backup** and select where to save the suggested `daymark-backup-YYYY-MM-DD.json` file.
3. To restore a backup, choose **Choose backup to import**, select a Daymark JSON backup, and review the counts shown.
4. Choose **Review and replace data**, then confirm **Replace data** in the warning dialog.

Import replaces the current habits, habit history, mood entries, and journal entries with the records in that backup. Daymark checks the complete file and shows its record counts before asking you to confirm. If the file is invalid, no data is imported. Keep a copy of any data you want to preserve before confirming replacement. The JSON file stays at the location you choose and is not uploaded.

## Checking that changes work

These commands are mainly useful when you are editing the project:

```powershell
npm run check
npm test
npm run build
```

For Rust checks, open Developer Command Prompt for Visual Studio, change into the `src-tauri` folder, and run:

```powershell
cargo fmt --check
cargo test
cargo check
```

## Not included yet

Daymark does not currently include mood charts or history views, journal search, CSV export, reminders, tray behavior, installer packaging, encrypted backups, cloud sync, or a web/mobile version.

For the detailed implementation record, see [`docs/AGENT_HANDOFF.md`](docs/AGENT_HANDOFF.md).
