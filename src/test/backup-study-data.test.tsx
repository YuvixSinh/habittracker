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
  todoItemsCount: 2,
  dailyCapturesCount: 3,
  calendarEventsCount: 1,
  calendarBindingMatches: true,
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("study data in backups", () => {
  it("warns in plain language when calendar events are not linked to the connected calendar", async () => {
    validateMock.mockResolvedValue({ ...summary, calendarBindingMatches: false });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));

    expect(
      await screen.findByText(
        /These calendar events aren’t linked to the Google Calendar connected to Daymark.*may create duplicates/i,
      ),
    ).toBeTruthy();
  });

  it("does not warn when a v7 backup matches the connected Google Calendar", async () => {
    validateMock.mockResolvedValue({ ...summary, calendarBindingMatches: true });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));

    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    expect(screen.queryByText(/aren’t linked to the Google Calendar connected/i)).toBeNull();
  });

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

  it("stages study history before SQLite replacement and publishes it after success", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    replaceMock.mockImplementation(async () => {
      const staged = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
      expect(staged.sessions).toEqual([backupSession]);
      expect(staged.subjects).toEqual([backupSubject]);
      return { ...summary, studyData: backupStudyData };
    });
    const studySessionsListener = vi.fn();
    window.addEventListener(STUDY_SESSIONS_EVENT, studySessionsListener);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    expect(screen.getByText("Study sessions").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("To-do items").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Daily captures").nextElementSibling?.textContent).toBe("3");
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
    replaceMock.mockImplementation(async () => {
      expect(JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}").sessions).toEqual([
        backupSession,
      ]);
      throw new Error("Import failed");
    });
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

  it("keeps newer study data written during a failed database restore", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    const newerState = JSON.stringify({
      subjects: [currentSubject],
      sessions: [currentSession, { ...backupSession, id: "new-session" }],
      taskId: "",
      subjectId: currentSubject.id,
    });
    replaceMock.mockImplementation(async () => {
      localStorage.setItem(STUDY_STORAGE_KEY, newerState);
      throw new Error("Import failed");
    });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Newer study history changed while the restore was running, so it was kept.",
    );
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toBe(newerState);
    expect(onRestoredMock).not.toHaveBeenCalled();
  });

  it("does not claim the study snapshot was restored when local history changes during a successful restore", async () => {
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    const newerState = JSON.stringify({
      subjects: [backupSubject],
      sessions: [{ ...backupSession, id: "new-session" }],
      taskId: "",
      subjectId: backupSubject.id,
    });
    replaceMock.mockImplementation(async () => {
      localStorage.setItem(STUDY_STORAGE_KEY, newerState);
      return { ...summary, studyData: backupStudyData };
    });
    const studySessionsListener = vi.fn();
    window.addEventListener(STUDY_SESSIONS_EVENT, studySessionsListener);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    await screen.findByText(
      "Daymark data was restored. Study history changed while the restore was running, so the newer local history was kept. Review your study sessions.",
    );
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toBe(newerState);
    expect(studySessionsListener).not.toHaveBeenCalled();
    await waitFor(() => expect(onRestoredMock).toHaveBeenCalledTimes(1));
    window.removeEventListener(STUDY_SESSIONS_EVENT, studySessionsListener);
  });

  it("reports a post-restore refresh failure without misreporting the backup import", async () => {
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    replaceMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    onRestoredMock.mockRejectedValue(new Error("refresh failed"));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    await screen.findByText(
      "Daymark data, study sessions, and subjects were restored from the selected backup.",
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Your backup was restored, but Daymark could not refresh the screen. Reload the app to see the restored data.",
    );
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toContain("backup-session");
    expect(replaceMock).toHaveBeenCalledTimes(1);
  });

  it("removes staged study history after a database failure when none existed before", async () => {
    localStorage.removeItem(STUDY_STORAGE_KEY);
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    replaceMock.mockRejectedValue(new Error("Import failed"));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Import failed");
    expect(localStorage.getItem(STUDY_STORAGE_KEY)).toBeNull();
    expect(onRestoredMock).not.toHaveBeenCalled();
  });

  it("does not call database replacement when imported study history cannot be written", async () => {
    setCurrentStudyState();
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    const before = localStorage.getItem(STUDY_STORAGE_KEY);
    const storage = window.localStorage;
    const originalSetItem = storage.setItem.bind(storage);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        if (key === STUDY_STORAGE_KEY && value !== before) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        originalSetItem(key, value);
      },
      removeItem: (key: string) => storage.removeItem(key),
    });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Imported study history could not be staged on this device. No Daymark data was replaced.",
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(storage.getItem(STUDY_STORAGE_KEY)).toBe(before);
  });

  it("aborts database replacement when study history cannot be read", async () => {
    validateMock.mockResolvedValue({ ...summary, studyData: backupStudyData });
    const storage = window.localStorage;
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("Storage unavailable", "SecurityError");
      },
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Choose backup to import" }));
    await screen.findByText("Backup validated. Review its contents before replacing current data.");
    fireEvent.click(screen.getByRole("button", { name: "Review and replace data" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Study history could not be read on this device. No Daymark data was replaced.",
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(storage.getItem(STUDY_STORAGE_KEY)).toBeNull();
  });
});
