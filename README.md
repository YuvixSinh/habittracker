# Daymark

Daymark is a private Windows desktop app for habits, mood, energy, and daily journaling. It is local-first: your records stay on this computer in SQLite. There is no account, cloud sync, advertising, analytics, telemetry, or remote API.

## What Daymark includes

- A monthly habit calendar with one column for each date.
- Checkbox habits and numeric habits with targets and units.
- Daily completion percentages and a completion trend.
- Optional hourly mood and energy scores from 1 to 10.
- One plain Markdown journal entry for each date.
- Local JSON backup and restore in **Settings → Backup & Restore**.
- Dark, light, and system appearance modes.

## Beginner setup (Windows)

Daymark currently runs from its source folder. You only need to do the setup once.

### Step 1: Install the required tools

Install these free tools using their normal Windows installers:

1. [Node.js LTS](https://nodejs.org/) (version 22 or newer). Node runs the web interface.
2. [Rust](https://www.rust-lang.org/tools/install). Keep the **stable MSVC** toolchain when the installer asks.
3. [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/). In the installer, select **Desktop development with C++** and a Windows SDK. Rust uses these files to build the Windows desktop host.
4. [Git](https://git-scm.com/download/win), if you want to download the project with a command. Git is optional when you download a ZIP file.

After installing, restart Windows if an installer asks you to. You do not need to install SQLite separately; Daymark includes what it needs.

### Step 2: Download the project

Choose one method.

**Using Git**

Open PowerShell and replace `<repository-url>` with the repository's GitHub URL:

```powershell
git clone <repository-url>
cd habittracker
```

**Using a ZIP file**

On the GitHub page, choose **Code → Download ZIP**. Extract the ZIP to a normal folder such as `C:\Users\YourName\Documents\habittracker`. Open that extracted `habittracker` folder in File Explorer, click the address bar, type `powershell`, and press Enter. The PowerShell window will already be in the correct folder.

### Step 3: Install Daymark's packages

In the project folder, run:

```powershell
npm install
```

Wait for the command to finish. It creates a `node_modules` folder. This folder is generated and should not be edited.

### Step 4: Start Daymark for the first time

Open **Developer Command Prompt for Visual Studio** from the Windows Start menu. This special terminal makes the Windows C++ compiler available. Change to your project folder (use your own path):

```cmd
cd /d "C:\Users\YourName\Documents\habittracker"
npm run tauri dev
```

The Daymark window should open. Keep the terminal open while you use this development version. To close it, close the Daymark window and press `Ctrl+C` in the terminal.

If `npm run tauri dev` says that a port is already in use, close another Daymark/Node terminal and try again. The app expects the local development address `http://127.0.0.1:5173`; it does not need internet access.

## Starting Daymark after setup

Each time you want to run the source version:

1. Open **Developer Command Prompt for Visual Studio**.
2. Run `cd /d "C:\path\to\habittracker"`.
3. Run `npm run tauri dev`.

### Create a desktop shortcut for the source version

The source version needs its terminal open. To create a convenient shortcut:

1. Right-click an empty area of the desktop and choose **New → Shortcut**.
2. For the location, paste this line and replace the folder path:

   ```text
   powershell.exe -NoExit -Command "Set-Location 'C:\Users\YourName\Documents\habittracker'; npm.cmd run tauri dev"
   ```

3. Name it `Daymark (development)` and finish the wizard.
4. Right-click the new shortcut, choose **Properties**, and optionally choose the Daymark icon from `src-tauri\icons\icon.ico`.
5. Double-click the shortcut whenever you want to launch Daymark. On supported Windows versions, right-click it and choose **Pin to taskbar**.

This shortcut starts the development build and a terminal window. It is useful while the project is being developed.

### Optional: build a standalone Windows executable

From Developer Command Prompt for Visual Studio, run:

```cmd
cd /d "C:\path\to\habittracker"
npm run tauri build
```

The generated installer and executable are placed under `src-tauri\target\release\bundle` and `src-tauri\target\release`. Installing the generated Windows package gives you a normal Daymark entry in the Start menu; you can then right-click that entry and choose **Pin to taskbar** or **Open file location** to create a desktop shortcut. Build output is generated locally and is not part of the source files.

## Using the app

Start with **Add habit** on the dashboard. Choose a checkbox habit or a numeric habit with a target. Click a date in the month grid to open that day's detail page. Mood and energy entries are optional; blank hours do not lower averages. The journal saves locally after a short pause, and **Save** also saves immediately.

## Local data and backups

Daymark stores its SQLite database in your Windows application-data folder:

```text
%APPDATA%\app.daymark.local\daymark.sqlite3
```

Paste that path into File Explorer's address bar to find it. The file is local and is never uploaded. Copy it only while Daymark is closed if you need a manual copy.

For the safer supported backup flow, open **Settings → Backup & Restore**:

1. Choose **Export backup** and select a destination. Daymark suggests `daymark-backup-YYYY-MM-DD.json`.
2. To restore, choose **Choose backup to import**, select a Daymark JSON file, and review the counts.
3. Choose **Review and replace data**, then confirm the warning. Import replaces the current habits, habit history, mood entries, and journal entries. An invalid file is rejected before any data is changed.

## Checks for contributors

Run the JavaScript checks from the project folder:

```powershell
npm run check
npm test
npm run build
```

Run the Rust checks from `src-tauri` in Developer Command Prompt for Visual Studio:

```cmd
cd /d "C:\path\to\habittracker\src-tauri"
cargo fmt --check
cargo test
cargo check
```

## Troubleshooting

- **`npm` is not recognized:** close and reopen the terminal after installing Node.js. Confirm with `node --version` and `npm --version`.
- **Rust or linker errors:** use Developer Command Prompt for Visual Studio and check that the Desktop development with C++ workload and Windows SDK are installed.
- **The window does not open:** stop old development terminals with `Ctrl+C`, then run `npm run tauri dev` again. Check that `http://127.0.0.1:5173` is not being used by another project.
- **The app appears empty:** this is the normal first-run state. Choose **Add your first habit** to begin.
- **You need to move computers:** export a JSON backup in Settings, copy that file, install Daymark on the other computer, and import it there.

## Not included yet

Daymark does not currently include mood charts or history views, journal search, CSV export, reminders, tray behavior, encrypted backups, cloud sync, or a web/mobile version.

For the implementation record, see [`docs/AGENT_HANDOFF.md`](docs/AGENT_HANDOFF.md).
