import { describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import {
  backupApi,
  errorMessage,
  normalizeStudyBackupData,
  parseBackupSummary,
} from "../api/backup";

describe("backup summary validation", () => {
  it("accepts a safe summary with export time and category counts", () => {
    expect(
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 2,
        habitEntriesCount: 5,
        moodEntriesCount: 3,
        journalEntriesCount: 1,
        todoItemsCount: 0,
        dailyCapturesCount: 0,
        calendarEventsCount: 4,
        calendarBindingMatches: true,
      }),
    ).toEqual({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 2,
      habitEntriesCount: 5,
      moodEntriesCount: 3,
      journalEntriesCount: 1,
      todoItemsCount: 0,
      dailyCapturesCount: 0,
      calendarEventsCount: 4,
      calendarBindingMatches: true,
    });
  });

  it("preserves a validated source hash and rejects malformed hashes", () => {
    const valid = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      sourceSha256: "a".repeat(64),
    };
    expect(parseBackupSummary(valid).sourceSha256).toBe("a".repeat(64));
    expect(() => parseBackupSummary({ ...valid, sourceSha256: "not-a-hash" })).toThrow();
    expect(() => parseBackupSummary({ ...valid, calendarBindingMatches: "yes" })).toThrow();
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
      todoItemsCount: 0,
      dailyCapturesCount: 0,
      calendarEventsCount: 0,
    });
  });

  it("accepts record-count boundaries and rejects per-collection or total overflow", () => {
    const base = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      todoItemsCount: 0,
      dailyCapturesCount: 0,
      calendarEventsCount: 0,
    };
    expect(
      parseBackupSummary({
        ...base,
        habitsCount: 250_000,
        habitEntriesCount: 250_000,
      }),
    ).toMatchObject({ habitsCount: 250_000, habitEntriesCount: 250_000 });
    expect(() => parseBackupSummary({ ...base, habitsCount: 250_001 })).toThrow(
      "safe restore limits",
    );
    expect(() =>
      parseBackupSummary({
        ...base,
        habitsCount: 250_000,
        habitEntriesCount: 250_000,
        moodEntriesCount: 1,
      }),
    ).toThrow("safe restore limits");
  });

  it("bounds study collections, active intervals, and IDs without truncation", () => {
    const endedAt = "2026-11-18T10:30:00Z";
    const session = {
      id: "s".repeat(160),
      startedAt: "2026-11-18T10:00:00Z",
      endedAt,
      durationSeconds: 1800,
    };
    expect(
      normalizeStudyBackupData({
        sessions: [session],
        subjects: [{ id: "i".repeat(160), name: "Biology", color: "#aabbcc" }],
      }).sessions,
    ).toHaveLength(1);
    expect(() =>
      normalizeStudyBackupData({
        sessions: [session, session],
        subjects: [],
      }),
    ).toThrow("ID that is too long");
    expect(() =>
      normalizeStudyBackupData({
        sessions: [{ ...session, id: "s".repeat(161) }],
        subjects: [],
      }),
    ).toThrow("invalid session details");
    expect(() =>
      normalizeStudyBackupData({
        sessions: [],
        subjects: [{ id: "i".repeat(161), name: "Biology", color: "#aabbcc" }],
      }),
    ).toThrow("ID that is too long");
    expect(() =>
      normalizeStudyBackupData({
        sessions: Array(100_001).fill(session),
        subjects: [],
      }),
    ).toThrow("safe restore limits");
    expect(() =>
      normalizeStudyBackupData({
        sessions: [
          {
            ...session,
            activeSegments: Array(250_001).fill({
              startedAt: "2026-11-18T10:00:00Z",
              endedAt,
            }),
          },
        ],
        subjects: [],
      }),
    ).toThrow("safe restore limits");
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
        ],
        subjects: [{ id: "bio", name: "Biology", color: "#aabbcc" }],
      },
    });

    expect(summary.calendarEventsCount).toBe(2);
    expect(summary.studyData?.sessions).toHaveLength(1);
    expect(summary.studyData?.sessions[0].notes).toBe("Biology");
    expect(summary.studyData?.subjects).toEqual([{ id: "bio", name: "Biology", color: "#aabbcc" }]);
  });

  it("rejects malformed study data instead of treating it as a legacy backup", () => {
    expect(() =>
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 0,
        habitEntriesCount: 0,
        moodEntriesCount: 0,
        journalEntriesCount: 0,
        studyData: { sessions: [] },
      }),
    ).toThrow("Study data is incomplete");
  });

  it("rejects a study summary that would drop an invalid session row", () => {
    expect(() =>
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 0,
        habitEntriesCount: 0,
        moodEntriesCount: 0,
        journalEntriesCount: 0,
        studyData: {
          sessions: [{ endedAt: "invalid" }],
          subjects: [],
        },
      }),
    ).toThrow("invalid sessions or subjects");
  });

  it("rejects a study summary that would drop an invalid subject row", () => {
    expect(() =>
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 0,
        habitEntriesCount: 0,
        moodEntriesCount: 0,
        journalEntriesCount: 0,
        studyData: {
          sessions: [],
          subjects: [{ id: "bad", name: "", color: "red" }],
        },
      }),
    ).toThrow("invalid sessions or subjects");
  });

  it("recovers missing legacy IDs but rejects ambiguous duplicate subject IDs", () => {
    const base = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
    };
    const legacyStudyData = {
      sessions: [
        {
          startedAt: "2026-11-18T10:00:00Z",
          endedAt: "2026-11-18T10:30:00Z",
          durationSeconds: 1800,
        },
      ],
      subjects: [{ name: "Biology", color: "#aabbcc" }],
    };
    const recovered = parseBackupSummary({ ...base, studyData: legacyStudyData }).studyData;
    expect(recovered?.sessions[0].id).toBe("2026-11-18T10:30:00Z-1800");
    expect(recovered?.subjects[0].id).toBe("recovered-subject-1");

    expect(() =>
      parseBackupSummary({
        ...base,
        studyData: {
          sessions: [],
          subjects: [
            { id: "bio", name: "Biology", color: "#aabbcc" },
            { id: "bio", name: "Biology II", color: "#ccbbaa" },
          ],
        },
      }),
    ).toThrow("duplicate subject IDs");
  });

  it("rejects overlong study notes and subject names instead of truncating them", () => {
    const validSummary = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
    };
    const baseSession = {
      id: "session-1",
      startedAt: "2026-11-18T10:00:00Z",
      endedAt: "2026-11-18T10:30:00Z",
      durationSeconds: 1800,
    };

    expect(() =>
      parseBackupSummary({
        ...validSummary,
        studyData: {
          sessions: [{ ...baseSession, notes: "n".repeat(1001) }],
          subjects: [],
        },
      }),
    ).toThrow("invalid session details");
    expect(() =>
      parseBackupSummary({
        ...validSummary,
        studyData: {
          sessions: [],
          subjects: [{ id: "subject-1", name: "s".repeat(37), color: "#aabbcc" }],
        },
      }),
    ).toThrow("subject name that is too long");
  });

  it("rejects unsupported study fields that the restore normalizer would drop", () => {
    const base = {
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 0,
      habitEntriesCount: 0,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
    };
    expect(() =>
      parseBackupSummary({
        ...base,
        studyData: { sessions: [], subjects: [], futureMetadata: "preserve me" },
      }),
    ).toThrow("unsupported fields");
    expect(() =>
      parseBackupSummary({
        ...base,
        studyData: {
          sessions: [
            {
              id: "session-1",
              startedAt: "2026-11-18T10:00:00Z",
              endedAt: "2026-11-18T10:30:00Z",
              durationSeconds: 1800,
              futureMetadata: "preserve me",
            },
          ],
          subjects: [],
        },
      }),
    ).toThrow("unsupported fields");
  });

  it.each([
    ["notes", { notes: 42 }],
    ["task ID", { taskId: 42 }],
    ["subject color", { subjectColor: "yellow" }],
  ])(
    "rejects malformed present session %s without rejecting absent legacy fields",
    (_, metadata) => {
      const baseSession = {
        id: "session-1",
        startedAt: "2026-11-18T10:00:00Z",
        endedAt: "2026-11-18T10:30:00Z",
        durationSeconds: 1800,
      };
      const validSummary = {
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 0,
        habitEntriesCount: 0,
        moodEntriesCount: 0,
        journalEntriesCount: 0,
      };

      expect(() =>
        parseBackupSummary({
          ...validSummary,
          studyData: { sessions: [{ ...baseSession, ...metadata }], subjects: [] },
        }),
      ).toThrow("invalid session details");
      expect(
        parseBackupSummary({
          ...validSummary,
          studyData: { sessions: [baseSession], subjects: [] },
        }).studyData?.sessions,
      ).toHaveLength(1);
      expect(
        parseBackupSummary({
          ...validSummary,
          studyData: { sessions: [{ ...baseSession, notes: null }], subjects: [] },
        }).studyData?.sessions[0].notes,
      ).toBe("");
    },
  );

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

  it("does not invoke export when study data contains an invalid row", async () => {
    invokeMock.mockClear();
    await expect(
      backupApi.exportTo("C:/backups/daymark.json", {
        sessions: [
          {
            id: "invalid-session",
            startedAt: "2026-11-18T10:00:00Z",
            endedAt: "invalid",
            durationSeconds: 1800,
            taskId: null,
            taskTitle: null,
            notes: "",
          },
        ],
        subjects: [],
      }),
    ).rejects.toThrow("invalid sessions or subjects");
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe("backup import file binding", () => {
  it("requires and sends the hash returned by validation before replacing", async () => {
    const sourceSha256 = "b".repeat(64);
    invokeMock.mockResolvedValue({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 1,
      habitEntriesCount: 2,
      moodEntriesCount: 0,
      journalEntriesCount: 0,
      sourceSha256,
    });

    await expect(backupApi.validate("C:/backups/daymark.json")).resolves.toMatchObject({
      sourceSha256,
    });
    expect(invokeMock).toHaveBeenLastCalledWith("validate_backup", {
      path: "C:/backups/daymark.json",
    });

    await backupApi.replaceWith("C:/backups/daymark.json", sourceSha256);
    expect(invokeMock).toHaveBeenLastCalledWith("import_backup_replace", {
      path: "C:/backups/daymark.json",
      expectedSha256: sourceSha256,
    });
  });

  it("does not replace a backup without a valid review hash", async () => {
    invokeMock.mockClear();
    await expect(backupApi.replaceWith("C:/backups/daymark.json", "invalid")).rejects.toThrow(
      "verify it has not changed",
    );
    expect(invokeMock).not.toHaveBeenCalled();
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
