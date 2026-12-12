import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import {
  type BackupSummary,
  backupApi,
  errorMessage,
  normalizeStudyBackupData,
  type StudyBackupData,
} from "../api/backup";
import { formatLocalDate } from "../domain/dates";
import {
  normalizeStudySessions,
  normalizeStudySubjects,
  publishStudySessions,
  STUDY_STORAGE_KEY,
} from "../domain/studySessions";

function getCurrentStudyData(): StudyBackupData {
  let serialized: string | null;
  try {
    serialized = localStorage.getItem(STUDY_STORAGE_KEY);
  } catch {
    throw new Error("Study history could not be read on this device. The backup was cancelled.");
  }
  if (serialized === null) return { sessions: [], subjects: [] };

  let stored: unknown;
  try {
    stored = JSON.parse(serialized);
  } catch {
    throw new Error("Study history is unreadable. The backup was cancelled to avoid omitting it.");
  }
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) {
    throw new Error("Study history is malformed. The backup was cancelled to avoid omitting it.");
  }

  const saved = stored as Record<string, unknown>;
  // Older timer state may not have separate session or subject collections.
  // Keep any valid legacy collection and default only the missing one.
  const sessions = Object.hasOwn(saved, "sessions") ? saved.sessions : [];
  const subjects = Object.hasOwn(saved, "subjects") ? saved.subjects : [];
  return normalizeStudyBackupData({ sessions, subjects });
}

function restoreStudyData(data: NonNullable<BackupSummary["studyData"]>) {
  try {
    let current: Record<string, unknown> = {};
    const stored = localStorage.getItem(STUDY_STORAGE_KEY);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        current = parsed as Record<string, unknown>;
      }
    }

    const subjects = normalizeStudySubjects(data.subjects);
    const sessions = normalizeStudySessions(data.sessions);
    const previousSubjectId = typeof current.subjectId === "string" ? current.subjectId : "";
    const subjectId = subjects.some((subject) => subject.id === previousSubjectId)
      ? previousSubjectId
      : (subjects[0]?.id ?? "");
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({ ...current, taskId: "", subjectId, subjects, sessions }),
    );
    publishStudySessions(sessions);
    return true;
  } catch {
    return false;
  }
}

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
      <div className="backup-summary-row">
        <dt>Calendar events</dt>
        <dd>{summary.calendarEventsCount}</dd>
      </div>
      {summary.studyData && (
        <>
          <div className="backup-summary-row">
            <dt>Study sessions</dt>
            <dd>{summary.studyData.sessions.length}</dd>
          </div>
          <div className="backup-summary-row">
            <dt>Study subjects</dt>
            <dd>{summary.studyData.subjects.length}</dd>
          </div>
        </>
      )}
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
      await backupApi.exportTo(destinationPath, getCurrentStudyData());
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
      if (!summary?.sourceSha256) {
        throw new Error("Select the backup file again so Daymark can verify it has not changed.");
      }
      const result = await backupApi.replaceWith(pendingPath, summary.sourceSha256);
      const studyDataSaved = result.studyData ? restoreStudyData(result.studyData) : null;
      setSummary(result);
      setPendingPath(null);
      setMessage(
        studyDataSaved === null
          ? "Daymark data was restored. This older backup has no study timer data, so your local sessions and subjects were left unchanged."
          : studyDataSaved
            ? "Daymark data, study sessions, and subjects were restored from the selected backup."
            : "Daymark records were restored, but local study sessions and subjects could not be saved on this device.",
      );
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
        Export your habits, check-ins, journal entries, calendar events, study sessions, and
        subjects to one JSON file, or replace your current Daymark data from a backup. The file
        stays wherever you choose to save or open it.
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
