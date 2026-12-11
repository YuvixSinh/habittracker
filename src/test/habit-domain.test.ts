import { describe, expect, it } from "vitest";
import { validateMoodDate, validateMoodHour, validateMoodInput } from "../api/mood";
import { formatLocalDate, localDateAndHour, msUntilNextLocalDay } from "../domain/dates";
import {
  completionSummary,
  isHabitComplete,
  numericHabitProgress,
} from "../domain/habitCompletion";
import { moodAverages } from "../domain/mood";

describe("local date formatting", () => {
  it("formats the local calendar date as YYYY-MM-DD", () => {
    const date = new Date(2026, 0, 7, 23, 59);
    expect(formatLocalDate(date)).toBe("2026-01-07");
  });
});

describe("habit completion", () => {
  it("returns zero percent when there are no habits", () => {
    expect(completionSummary([])).toEqual({ completed: 0, total: 0, percentage: 0 });
  });

  it("counts checkbox and numeric habits together", () => {
    const result = completionSummary([
      { target: null, completed: true, value: null },
      { target: 8, completed: false, value: 8 },
      { target: 3, completed: false, value: 2 },
    ]);
    expect(result).toEqual({ completed: 2, total: 3, percentage: 67 });
  });

  it("uses the target for numeric completion", () => {
    expect(isHabitComplete({ target: 5, completed: true, value: 4 })).toBe(false);
    expect(isHabitComplete({ target: 5, completed: false, value: 5 })).toBe(true);
  });

  it("shows numeric target progress as a capped percentage", () => {
    expect(numericHabitProgress(null, 8)).toBe(0);
    expect(numericHabitProgress(2, 8)).toBe(25);
    expect(numericHabitProgress(10, 8)).toBe(100);
    expect(numericHabitProgress(2, 0)).toBe(0);
  });
});

describe("mood averages and validation", () => {
  it("averages logged mood and energy only", () => {
    expect(
      moodAverages([
        { mood: 4, energy: 6 },
        { mood: 8, energy: 2 },
      ]),
    ).toEqual({ mood: 6, energy: 4 });
  });
  it("returns no average for an empty day", () => {
    expect(moodAverages([])).toEqual({ mood: null, energy: null });
  });
  it("rejects mood and energy outside 1 through 10", () => {
    const base = { date: "2026-11-18", hour: 9, mood: 5, energy: 5, note: null };
    expect(() => validateMoodInput({ ...base, mood: 0 })).toThrow();
    expect(() => validateMoodInput({ ...base, energy: 11 })).toThrow();
  });
  it("normalizes an optional mood activity and validates its length", () => {
    const input = validateMoodInput({
      date: "2026-11-18",
      hour: 9,
      mood: 7,
      energy: 6,
      note: "  calm  ",
      activity: "  Outside  ",
    });
    expect(input).toMatchObject({ note: "calm", activity: "Outside" });
    expect(() => validateMoodInput({ ...input, activity: "x".repeat(41) })).toThrow();
  });
  it("uses local date and hour at midnight boundaries", () => {
    expect(localDateAndHour(new Date(2026, 10, 18, 23, 59))).toEqual({
      date: "2026-11-18",
      hour: 23,
    });
    expect(localDateAndHour(new Date(2026, 10, 19, 0, 0))).toEqual({ date: "2026-11-19", hour: 0 });
  });
  it("validates dates and hours at the list and delete API boundary", () => {
    expect(validateMoodDate("2026-11-18")).toBe("2026-11-18");
    expect(() => validateMoodDate("2026-02-30")).toThrow();
    expect(validateMoodHour(0)).toBe(0);
    expect(validateMoodHour(23)).toBe(23);
    expect(() => validateMoodHour(-1)).toThrow();
    expect(() => validateMoodHour(24)).toThrow();
  });
});

describe("msUntilNextLocalDay", () => {
  it("counts down to the next local midnight", () => {
    expect(msUntilNextLocalDay(new Date(2026, 10, 22, 23, 59, 0))).toBe(60_000);
    expect(msUntilNextLocalDay(new Date(2026, 10, 22, 0, 0, 0))).toBe(24 * 60 * 60 * 1000);
  });

  it("rolls over month and year boundaries", () => {
    const now = new Date(2026, 11, 31, 23, 0, 0);
    const next = new Date(now.getTime() + msUntilNextLocalDay(now));
    expect(formatLocalDate(next)).toBe("2027-01-01");
  });
});
