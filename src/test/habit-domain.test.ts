import { describe, expect, it } from "vitest";
import { formatLocalDate } from "../domain/dates";
import { completionSummary, isHabitComplete } from "../domain/habitCompletion";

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
});
