import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { confirmMock, exportMock, onRestoredMock, openMock, replaceMock, saveMock, validateMock } =
  vi.hoisted(() => ({
    confirmMock: vi.fn(),
    exportMock: vi.fn(),
    onRestoredMock: vi.fn(),
    openMock: vi.fn(),
    replaceMock: vi.fn(),
    saveMock: vi.fn(),
    validateMock: vi.fn(),
  }));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  confirm: confirmMock,
  open: openMock,
  save: saveMock,
}));
vi.mock("../api/backup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/backup")>();
  return {
    ...actual,
    backupApi: { exportTo: exportMock, replaceWith: replaceMock, validate: validateMock },
    errorMessage: (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)),
  };
});

import { BackupRestorePanel } from "../components/BackupRestorePanel";
import {
  STUDY_SESSIONS_EVENT,
  STUDY_STORAGE_KEY,
  type StudySession,
  type StudySubject,
} from "../domain/studySessions";

const currentSubject: StudySubject = {
  id: "current-subject",
  name: "Old subject",
  color: "#112233",
};
const backupSubject: StudySubject = { id: "biology", name: "Biology", color: "#aabbcc" };
const currentSession: StudySession = {
  id: "current-session",
  startedAt: "2026-12-01T09:00:00.000Z",
  endedAt: "2026-12-01T09:25:00.000Z",
  durationSeconds: 1500,
  taskId: "old-task",
  taskTitle: "Old task",
  notes: "Old notes",
  subjectId: currentSubject.id,
  subjectName: currentSubject.name,
  subjectColor: currentSubject.color,
};
const backupSession: StudySession = {
  id: "backup-session",
  startedAt: "2026-12-02T10:00:00.000Z",
  endedAt: "2026-12-02T10:35:00.000Z",
  durationSeconds: 1800,
  taskId: null,
  taskTitle: null,
  notes: "Cell structure",
  subjectId: backupSubject.id,
  subjectName: backupSubject.name,
  subjectColor: backupSubject.color,
  activeSegments: [
    { startedAt: "2026-12-02T10:00:00.000Z", endedAt: "2026-12-02T10:15:00.000Z" },
    { startedAt: "2026-12-02T10:20:00.000Z", endedAt: "2026-12-02T10:35:00.000Z" },
  ],
};
const backupStudyData = { sessions: [backupSession], subjects: [backupSubject] };
const summary = {
  exportedAt: "2026-12-03T12:00:00.000Z",
  sourceSha256: "c".repeat(64),
  habitsCount: 2,
  habitEntriesCount: 4,
  moodEntriesCount: 3,
  journalEntriesCount: 1,
  calendarEventsCount: 1,
};

function renderPanel() {
  return render(<BackupRestorePanel onRestored={() => onRestoredMock()} />);
}

function setCurrentStudyState() {
  localStorage.setItem(
    STUDY_STORAGE_KEY,
    JSON.stringify({
      style: "pomodoro",
      mode: "focus",
      remainingMs: 900000,
      endsAt: null,
      startedAt: "2026-12-04T11:00:00.000Z",
      taskId: "old-task",
      subjectId: currentSubject.id,
      subjects: [currentSubject],
      sessions: [currentSession],
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
  confirmMock.mockReset().mockResolvedValue(true);
  exportMock.mockReset().mockResolvedValue(summary);
  onRestoredMock.mockReset().mockResolvedValue(undefined);
  openMock.mockReset().mockResolvedValue("C:/backups/daymark.json");
  replaceMock.mockReset();
  saveMock.mockReset().mockResolvedValue("C:/backups/daymark.json");
  validateMock.mockReset();
});

afterEach(cleanup);

describe("study data in backups", () => {
  it("exports normalized local study sessions and subjects", async () => {
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({ sessions: [backupSession], subjects: [backupSubject] }),
    );
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Export backup" }));

    await screen.findByText(
      "Backup exported successfully. The JSON file is saved on this computer.",
    );
    expect(exportMock).toHaveBeenCalledWith("C:/backups/daymark.json", backupStudyData);
  });

  it("cancels export when the local study history is malformed JSON", async () => {
    localStorage.setItem(STUDY_STORAGE_KEY, "{not valid JSON");
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Export backup" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Study history is unreadable");
    expect(exportMock).not.toHaveBeenCalled();
  });

  it("cancels export rather than dropping an invalid study session row", async () => {
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        sessions: [backupSession, { endedAt: "invalid" }],
        subjects: [backupSubject],
      }),
    );
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Export backup" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "invalid sessions or subjects",
    );
    expect(exportMock).not.toHaveBeenCalled();
  });

  it("preserves empty and legacy study storage when collections are missing", async () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Export backup" }));
    await screen.findByText(
      "Backup exported successfully. The JSON file is saved on this computer.",
    );
    expect(exportMock).toHaveBeenCalledWith("C:/backups/daymark.json", {
      sessions: [],
      subjects: [],
    });

    exportMock.mockClear();
    localStorage.setItem(STUDY_STORAGE_KEY, JSON.stringify({ sessions: [currentSession] }));
    fireEvent.click(screen.getByRole("button", { name: "Export backup" }));
    await waitFor(() => {
      expect(exportMock).toHaveBeenCalledWith("C:/backups/daymark.json", {
        sessions: [currentSession],
        subjects: [],
      });
    });
  });

  it("restores timer sessions and subjects only after the database import succeeds", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    replaceMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    const studySessionsListener = vi.fn();
    window.addEventListener(STUDY_SESSIONS_EVENT, studySessionsListener);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    expect(screen.getByText("Study sessions").nextElementSibling?.textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    await screen.findByText(
      "Daymark data, study sessions, and subjects were restored from the selected backup.",
    );
    await waitFor(() => expect(onRestoredMock).toHaveBeenCalledTimes(1));
    expect(replaceMock).toHaveBeenCalledWith("C:/backups/daymark.json", summary.sourceSha256);
    const restored = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
    expect(restored.sessions).toEqual([backupSession]);
    expect(restored.subjects).toEqual([backupSubject]);
    expect(restored.taskId).toBe("");
    expect(restored.subjectId).toBe(backupSubject.id);
    expect(restored.remainingMs).toBe(900000);
    expect(restored.mode).toBe("focus");
    expect(studySessionsListener).toHaveBeenCalledTimes(1);
    window.removeEventListener(STUDY_SESSIONS_EVENT, studySessionsListener);
  });

  it("leaves local study data untouched for legacy backups without studyData", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue(summary);
    replaceMock.mockResolvedValue(summary);
    const before = localStorage.getItem(STUDY_STORAGE_KEY);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    await screen.findByText(/This older backup has no study timer data/);
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toBe(before);
  });

  it("does not modify local study data if replacing database records fails", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    replaceMock.mockRejectedValue(new Error("Import failed"));
    const before = localStorage.getItem(STUDY_STORAGE_KEY);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toBe("Import failed");
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toBe(before);
    expect(onRestoredMock).not.toHaveBeenCalled();
  });
});
