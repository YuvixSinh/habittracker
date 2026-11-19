import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { type BackupSummary, backupApi, errorMessage } from "../api/backup";
import { formatLocalDate } from "../domain/dates";

interface BackupRestorePanelProps {
  onRestored: () => Promise<void>;
}

function SummaryList({ summary }: { summary: BackupSummary }) {
  return (
    <dl className="backup-summary">
      <div className="backup-summary-row">
        <dt>Exported</dt>
        <dd>
          <time dateTime={summary.exportedAt}>{new Date(summary.exportedAt).toLocaleString()}</time>
        </dd>
      </div>
      <div className="backup-summary-row">
        <dt>Habits</dt>
        <dd>{summary.habitsCount}</dd>
      </div>
      <div className="backup-summary-row">
        <dt>Habit entries</dt>
        <dd>{summary.habitEntriesCount}</dd>
      </div>
      <div className="backup-summary-row">
        <dt>Mood entries</dt>
        <dd>{summary.moodEntriesCount}</dd>
      </div>
      <div className="backup-summary-row">
        <dt>Journal entries</dt>
        <dd>{summary.journalEntriesCount}</dd>
      </div>
    </dl>
  );
}

export function BackupRestorePanel({ onRestored }: BackupRestorePanelProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [summary, setSummary] = useState<BackupSummary | null>(null);

  async function exportBackup() {
    setBusy(true);
    setError("");
    setMessage("");
    // A validation summary is tied to the selected import path. Clear both before
    // exporting so the replace action can never describe a different file.
    setPendingPath(null);
    setSummary(null);
    try {
      const destinationPath = await save({
        defaultPath: `daymark-backup-${formatLocalDate(new Date())}.json`,
        filters: [{ name: "Daymark JSON backup", extensions: ["json"] }],
      });
      if (!destinationPath) return;
      await backupApi.exportTo(destinationPath);
      setMessage("Backup exported successfully. The JSON file is saved on this computer.");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function selectBackup() {
    setBusy(true);
    setError("");
    setMessage("");
    setPendingPath(null);
    setSummary(null);
    try {
      const path = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Daymark JSON backup", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      const result = await backupApi.validate(path);
      setPendingPath(path);
      setSummary(result);
      setMessage("Backup validated. Review its contents before replacing current data.");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function confirmAndRestore() {
    if (!pendingPath) return;
    setBusy(true);
    setError("");
    try {
      const accepted = await confirm("This will replace all current Daymark data. Continue?", {
        title: "Replace Daymark data",
        kind: "warning",
        okLabel: "Replace data",
        cancelLabel: "Cancel",
      });
      if (!accepted) return;
      const result = await backupApi.replaceWith(pendingPath);
      setSummary(result);
      setPendingPath(null);
      setMessage("Daymark data was restored from the selected backup.");
      await onRestored();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel backup-panel" aria-labelledby="backup-title">
      <p className="eyebrow">KEEP A LOCAL COPY</p>
      <h2 id="backup-title">Backup &amp; Restore</h2>
      <p>
        Export habits, check-ins, and journal entries to one JSON file, or replace your current
        Daymark data from a backup. The file stays wherever you choose to save or open it.
      </p>
      <div className="backup-actions">
        <button className="primary-button" onClick={() => void exportBackup()} disabled={busy}>
          {busy ? "Working…" : "Export backup"}
        </button>
        <button className="secondary-button" onClick={() => void selectBackup()} disabled={busy}>
          Choose backup to import
        </button>
      </div>
      {message && (
        <p className="backup-message" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error-message backup-error" role="alert">
          {error}
        </p>
      )}
      {summary && <SummaryList summary={summary} />}
      {pendingPath && (
        <div className="backup-replace">
          <p>
            This import replaces all current Daymark data. Continue only if this is the backup you
            want.
          </p>
          <button
            className="danger-button"
            onClick={() => void confirmAndRestore()}
            disabled={busy}
          >
            Review and replace data
          </button>
        </div>
      )}
    </section>
  );
}
