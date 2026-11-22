import { describe, expect, it } from "vitest";
import { errorMessage, parseBackupSummary } from "../api/backup";

describe("backup summary validation", () => {
  it("accepts a safe summary with export time and category counts", () => {
    expect(
      parseBackupSummary({
        exportedAt: "2026-11-18T10:00:00Z",
        habitsCount: 2,
        habitEntriesCount: 5,
        moodEntriesCount: 3,
        journalEntriesCount: 1,
      }),
    ).toEqual({
      exportedAt: "2026-11-18T10:00:00Z",
      habitsCount: 2,
      habitEntriesCount: 5,
      moodEntriesCount: 3,
      journalEntriesCount: 1,
    });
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
    expect(() => parseBackupSummary({ exportedAt: valid.exportedAt })).toThrow();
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
