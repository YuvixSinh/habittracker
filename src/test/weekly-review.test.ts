import { describe, expect, it, vi } from "vitest";
import { calculateWeeklyReview } from "../domain/weeklyReview";

function inTimeZone<T>(timeZone: string, run: () => T): T {
  vi.stubEnv("TZ", timeZone);
  try {
    return run();
  } finally {
    vi.unstubAllEnvs();
  }
}

describe("weekly review calculations", () => {
  it("summarizes only Monday through today and respects habit tracking windows", () => {
    const result = calculateWeeklyReview(new Date(2026, 11, 9, 12), {
      habits: [
        {
          id: "read",
          name: "Read",
          target: null,
          unit: null,
          color: "#abcdef",
          startsOn: "2026-12-07",
          endsOn: null,
        },
        {
          id: "water",
          name: "Water",
          target: 8,
          unit: "glasses",
          color: "#abcdef",
          startsOn: "2026-12-08",
          endsOn: "2026-12-08",
        },
      ],
      habitEntries: [
        { habitId: "read", date: "2026-12-07", completed: true, value: null },
        { habitId: "read", date: "2026-12-08", completed: false, value: null },
        { habitId: "water", date: "2026-12-08", completed: false, value: 4 },
        { habitId: "read", date: "2026-12-13", completed: true, value: null },
      ],
      moodEntries: [
        { date: "2026-12-07", mood: 6, energy: 4 },
        { date: "2026-12-09", mood: 8, energy: 6 },
        { date: "2026-12-10", mood: 1, energy: 1 },
      ],
      tasks: [
        { date: "2026-12-07", completed: true },
        { date: "2026-12-08", completed: true },
        { date: "2026-12-09", completed: false },
        { date: "2026-12-10", completed: true },
      ],
      studySessions: [
        {
          id: "overnight",
          startedAt: new Date(2026, 11, 8, 23, 30).toISOString(),
          endedAt: new Date(2026, 11, 9, 0, 30).toISOString(),
          durationSeconds: 3600,
          taskId: null,
          taskTitle: null,
          notes: "",
        },
      ],
    });

    expect(result).toMatchObject({
      startDate: "2026-12-07",
      endDate: "2026-12-09",
      days: ["2026-12-07", "2026-12-08", "2026-12-09"],
      habits: { completed: 1, total: 4, percentage: 25, hasData: true },
      tasks: { completed: 2, total: 3, percentage: 67 },
      mood: 7,
      energy: 5,
      moodCheckIns: 2,
      studySeconds: 3600,
      studySessions: 1,
    });
  });

  it("starts a new week on Monday and returns no-data percentages when records are absent", () => {
    const result = calculateWeeklyReview(new Date(2026, 11, 14, 9), {
      habits: [
        {
          id: "walk",
          name: "Walk",
          target: null,
          unit: null,
          color: "#abcdef",
          startsOn: "2026-12-14",
          endsOn: null,
        },
      ],
      habitEntries: [],
      moodEntries: [],
      tasks: [],
      studySessions: [],
    });

    expect(result.startDate).toBe("2026-12-14");
    expect(result.days).toEqual(["2026-12-14"]);
    expect(result.habits).toEqual({ completed: 0, total: 1, percentage: null, hasData: false });
    expect(result.tasks.percentage).toBeNull();
    expect(result.mood).toBeNull();
    expect(result.studySeconds).toBe(0);
  });

  it("keeps a partial week across the year boundary and clips overnight sessions to local dates", () => {
    const result = calculateWeeklyReview(new Date(2027, 0, 1, 12), {
      habits: [
        {
          id: "walk",
          name: "Walk",
          target: null,
          unit: null,
          color: "#abcdef",
          startsOn: "2026-12-30",
          endsOn: null,
        },
      ],
      habitEntries: [
        { habitId: "walk", date: "2026-12-31", completed: true, value: null },
        { habitId: "walk", date: "2027-01-01", completed: false, value: null },
        { habitId: "walk", date: "2027-01-02", completed: true, value: null },
      ],
      moodEntries: [
        { date: "2026-12-31", mood: 8, energy: 5 },
        { date: "2027-01-01", mood: 6, energy: 7 },
        { date: "2027-01-02", mood: 10, energy: 10 },
      ],
      tasks: [
        { date: "2026-12-28", completed: false },
        { date: "2027-01-01", completed: true },
        { date: "2027-01-02", completed: true },
      ],
      studySessions: [
        {
          id: "week-start-boundary",
          startedAt: new Date(2026, 11, 27, 23, 30).toISOString(),
          endedAt: new Date(2026, 11, 28, 0, 30).toISOString(),
          durationSeconds: 3600,
          taskId: null,
          taskTitle: null,
          notes: "",
        },
        {
          id: "year-crossing",
          startedAt: new Date(2026, 11, 31, 23, 30).toISOString(),
          endedAt: new Date(2027, 0, 1, 0, 30).toISOString(),
          durationSeconds: 3600,
          taskId: null,
          taskTitle: null,
          notes: "",
        },
        {
          id: "week-end-boundary",
          startedAt: new Date(2027, 0, 1, 23, 30).toISOString(),
          endedAt: new Date(2027, 0, 2, 0, 30).toISOString(),
          durationSeconds: 3600,
          taskId: null,
          taskTitle: null,
          notes: "",
        },
      ],
    });

    expect(result.startDate).toBe("2026-12-28");
    expect(result.endDate).toBe("2027-01-01");
    expect(result.days).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(result.habits).toMatchObject({ completed: 1, total: 3, percentage: 33 });
    expect(result.tasks).toEqual({ completed: 1, total: 2, percentage: 50 });
    expect(result.mood).toBe(7);
    expect(result.energy).toBe(6);
    expect(result.studySeconds).toBe(7200);
    expect(result.studySessions).toBe(3);
  });

  it("stops counting an archived habit after its archive date", () => {
    const result = calculateWeeklyReview(new Date(2026, 11, 9, 12), {
      habits: [
        {
          id: "archived",
          name: "Archived habit",
          target: null,
          unit: null,
          color: "#abcdef",
          startsOn: "2026-12-07",
          endsOn: null,
          archivedAt: "2026-12-08T15:00:00.000Z",
        },
      ],
      habitEntries: [
        { habitId: "archived", date: "2026-12-07", completed: true, value: null },
        { habitId: "archived", date: "2026-12-08", completed: true, value: null },
        { habitId: "archived", date: "2026-12-09", completed: true, value: null },
      ],
      moodEntries: [],
      tasks: [],
      studySessions: [],
    });

    expect(result.habits).toEqual({ completed: 2, total: 2, percentage: 100, hasData: true });
  });

  it.each(["America/Los_Angeles", "Asia/Tokyo"])(
    "treats date-only archive keys as local dates in %s",
    (timeZone) =>
      inTimeZone(timeZone, () => {
        const result = calculateWeeklyReview(new Date(2026, 11, 9, 12), {
          habits: [
            {
              id: "archived-local-day",
              name: "Archived habit",
              target: null,
              unit: null,
              color: "#abcdef",
              startsOn: "2026-12-07",
              archivedAt: "2026-12-08",
            },
          ],
          habitEntries: [
            { habitId: "archived-local-day", date: "2026-12-07", completed: true, value: null },
            { habitId: "archived-local-day", date: "2026-12-08", completed: true, value: null },
            { habitId: "archived-local-day", date: "2026-12-09", completed: true, value: null },
          ],
          moodEntries: [],
          tasks: [],
          studySessions: [],
        });

        expect(result.habits).toEqual({ completed: 2, total: 2, percentage: 100, hasData: true });
      }),
  );
});
