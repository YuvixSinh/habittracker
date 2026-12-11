import { describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { backupApi, errorMessage, parseBackupSummary } from "../api/backup";

describe("backup summary validation", () => {
  it("accepts a safe summary with export time and category counts", () => {
    expect(
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 2,
        habitEntriesCount: 5,
        moodEntriesCount: 3,
        journalEntriesCount: 1,
        calendarEventsCount: 4,
      }),
    ).toEqual({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 2,
      habitEntriesCount: 5,
      moodEntriesCount: 3,
      journalEntriesCount: 1,
      calendarEventsCount: 4,
    });
  });

  it("keeps legacy backups valid and defaults missing optional study data", () => {
    expect(
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 0,
        habitEntriesCount: 0,
        moodEntriesCount: 0,
        journalEntriesCount: 0,
      }),
    ).toEqual({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      calendarEventsCount: 0,
    });
  });

  it("normalizes local study sessions and subjects from a validated backup", () => {
    const summary = parseBackupSummary({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      calendarEventsCount: 2,
      studyData: {
        sessions: [
          {
            id: "s1",
            startedAt: "2026-11-18T10:00:00Z",
            endedAt: "2026-11-18T10:30:00Z",
            durationSeconds: 1800,
            taskId: null,
            taskTitle: null,
            notes: "Biology",
            subjectId: "bio",
            subjectName: "Biology",
            subjectColor: "#aabbcc",
          },
          { endedAt: "invalid" },
        ],
        subjects: [
          { id: "bio", name: "Biology", color: "#aabbcc" },
          { id: "bad", name: "", color: "red" },
        ],
      },
    });

    expect(summary.calendarEventsCount).toBe(2);
    expect(summary.studyData?.sessions).toHaveLength(1);
    expect(summary.studyData?.sessions[0].notes).toBe("Biology");
    expect(summary.studyData?.subjects).toEqual([{ id: "bio", name: "Biology", color: "#aabbcc" }]);
  });

  it("rejects invalid dates and negative, fractional, or missing counts", () => {
    const valid = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
    };
    expect(() => parseBackupSummary({ ...valid, exportedAt: "not a date" })).toThrow();
    expect(() => parseBackupSummary({ ...valid, habitsCount: -1 })).toThrow();
    expect(() => parseBackupSummary({ ...valid, habitsCount: 0.5 })).toThrow();
    expect(() => parseBackupSummary({ ...valid, calendarEventsCount: -1 })).toThrow();
    expect(() => parseBackupSummary({ exportedAt: valid.exportedAt })).toThrow();
  });
});

describe("backup export API", () => {
  it("sends local study data with the destination path", async () => {
    invokeMock.mockResolvedValue({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 1,
      habitEntriesCount: 2,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      calendarEventsCount: 0,
    });
    const studyData = {
      sessions: [
        {
          id: "s1",
          startedAt: "2026-11-18T10:00:00Z",
          endedAt: "2026-11-18T10:30:00Z",
          durationSeconds: 1800,
          taskId: null,
          taskTitle: null,
          notes: "",
          subjectId: "bio",
          subjectName: "Biology",
          subjectColor: "#aabbcc",
        },
      ],
      subjects: [{ id: "bio", name: "Biology", color: "#aabbcc" }],
    };

    await backupApi.exportTo("C:/backups/daymark.json", studyData);

    expect(invokeMock).toHaveBeenCalledWith("export_backup", {
      destinationPath: "C:/backups/daymark.json",
      studyData,
    });
  });
});

describe("errorMessage", () => {
  it("reads the message from serialized Tauri command errors", () => {
    expect(errorMessage({ kind: "validation", message: "Invalid input: bad" })).toBe(
      "Invalid input: bad",
    );
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
  });
});

describe("date-bound API validation", () => {
  it("rejects invalid or empty todo titles before invoking Tauri", async () => {
    const { todosApi } = await import("../api/todos");
    expect(() => todosApi.list("2026-2-30")).toThrow();
    expect(() => todosApi.create("2026-11-18", "   ")).toThrow();
    expect(() => todosApi.create("2026-11-18", "x".repeat(161))).toThrow();
  });

  it("rejects invalid or empty daily captures before invoking Tauri", async () => {
    const { capturesApi } = await import("../api/captures");
    expect(() => capturesApi.list("2026-2-30")).toThrow();
    expect(() => capturesApi.create("2026-11-18", "thought", "   ")).toThrow();
    expect(() => capturesApi.create("2026-11-18", "moment", "x".repeat(501))).toThrow();
  });
});
