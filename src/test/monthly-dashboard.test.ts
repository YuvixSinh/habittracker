import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonthlyDashboard } from "../components/MonthlyDashboard";
import {
  formatLocalDate,
  localDateKeyFromStoredDate,
  parseLocalDate,
  shiftLocalDate,
} from "../domain/dates";
import {
  buildMonthGrid,
  calculateDailyCompletion,
  calculateHabitMonthCompletion,
  getElapsedMonthDates,
  getGridEntry,
  getMonthDates,
  isHabitActiveOnDate,
  monthSummary,
} from "../domain/monthlyDashboard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const habits = [
  { id: "read", name: "Read", target: null, unit: null, color: "#abcdef" },
  { id: "water", name: "Water", target: 8, unit: "glasses", color: "#abcdef" },
];

const shortChartMonths = [
  { label: "February 2025", year: 2025, monthIndex: 1, days: 28 },
  { label: "leap February 2024", year: 2024, monthIndex: 1, days: 29 },
  { label: "April 2026", year: 2026, monthIndex: 3, days: 30 },
] as const;

function localChartDate(year: number, monthIndex: number, day: number) {
  return formatLocalDate(new Date(year, monthIndex, day, 12));
}

describe("monthly calendar dates", () => {
  it.each([
    [2025, 1, 28],
    [2024, 1, 29],
    [2026, 3, 30],
    [2026, 6, 31],
  ])("generates %i-%i with %i days", (year, monthIndex, count) => {
    const dates = getMonthDates(year, monthIndex);
    expect(dates).toHaveLength(count);
    expect(dates[0]).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it("includes only elapsed dates in the current month and no future month dates", () => {
    expect(getElapsedMonthDates(2026, 10, new Date(2026, 10, 18))).toHaveLength(18);
    expect(getElapsedMonthDates(2026, 11, new Date(2026, 10, 18))).toEqual([]);
    expect(getElapsedMonthDates(2026, 9, new Date(2026, 10, 18))).toHaveLength(31);
  });

  it("round-trips a selected local date and moves to the exact previous calendar day", () => {
    const selected = parseLocalDate("2026-11-01");
    expect(selected).not.toBeNull();
    expect(formatLocalDate(selected!)).toBe("2026-11-01");
    expect(formatLocalDate(shiftLocalDate(selected!, -1))).toBe("2026-10-31");
    expect(parseLocalDate("2026-02-30")).toBeNull();
  });

  it("does not reinterpret an invalid date-only value as a timestamp", () => {
    expect(localDateKeyFromStoredDate("2026-02-28")).toBe("2026-02-28");
    expect(localDateKeyFromStoredDate("2026-02-30")).toBeNull();
    expect(localDateKeyFromStoredDate("2026-02-30T10:00:00Z")).toBeNull();
    expect(localDateKeyFromStoredDate("2026-12-01T10:00:00+24:00")).toBeNull();
    const validOffsetTimestamp = "2026-12-01T10:00:00+02:00";
    expect(localDateKeyFromStoredDate(validOffsetTimestamp)).toBe(
      formatLocalDate(new Date(validOffsetTimestamp)),
    );
  });
});

describe("monthly dashboard calculations", () => {
  const entries = [
    { habitId: "read", date: "2026-11-01", completed: true, value: null },
    { habitId: "water", date: "2026-11-01", completed: false, value: 8 },
    { habitId: "read", date: "2026-11-02", completed: false, value: null },
  ];

  it("calculates mixed checkbox and numeric daily completion", () => {
    expect(calculateDailyCompletion(habits, entries, "2026-11-01")).toMatchObject({
      completed: 2,
      total: 2,
      percentage: 100,
    });
    expect(calculateDailyCompletion(habits, entries, "2026-11-02").percentage).toBe(0);
    expect(calculateDailyCompletion(habits, entries, "2026-11-03").percentage).toBeNull();
  });

  it("counts numeric habits by their target percentage in the daily graph", () => {
    const partial = [
      { habitId: "read", date: "2026-11-04", completed: false, value: null },
      { habitId: "water", date: "2026-11-04", completed: false, value: 4 },
    ];
    expect(calculateDailyCompletion(habits, partial, "2026-11-04").percentage).toBe(25);

    const overTarget = [{ ...partial[1], value: 10 }];
    expect(calculateDailyCompletion(habits, overTarget, "2026-11-04").percentage).toBe(50);
  });

  it("maps each entry to its own habit and date cell", () => {
    const grid = buildMonthGrid(entries);
    expect(getGridEntry(grid, "water", "2026-11-01")?.value).toBe(8);
    expect(getGridEntry(grid, "read", "2026-11-02")?.completed).toBe(false);
    expect(getGridEntry(grid, "water", "2026-11-02")).toBeUndefined();
  });

  it("uses elapsed days as the monthly denominator and shows neutral no-data state", () => {
    const elapsed = ["2026-11-01", "2026-11-02"];
    expect(calculateHabitMonthCompletion(habits[0], entries, elapsed)).toEqual({
      completed: 1,
      total: 2,
      percentage: 50,
    });
    expect(calculateHabitMonthCompletion(habits[1], [], elapsed).percentage).toBeNull();
    expect(monthSummary(habits, entries, elapsed)).toMatchObject({
      completedEntries: 2,
      applicableEntries: 4,
      percentage: 50,
    });
    expect(monthSummary(habits, [], elapsed).percentage).toBeNull();
  });

  it("does not treat an empty numeric entry as logged progress", () => {
    const emptyNumeric = [{ habitId: "water", date: "2026-11-01", completed: false, value: null }];
    expect(calculateDailyCompletion(habits, emptyNumeric, "2026-11-01").percentage).toBeNull();
    expect(
      calculateHabitMonthCompletion(habits[1], emptyNumeric, ["2026-11-01"]).percentage,
    ).toBeNull();
    expect(monthSummary(habits, emptyNumeric, ["2026-11-01"]).percentage).toBeNull();
  });

  it("limits scheduled habits to their inclusive tracking window", () => {
    const scheduled = {
      ...habits[0],
      startsOn: "2026-11-05",
      endsOn: "2026-11-07",
    };
    expect(isHabitActiveOnDate(scheduled, "2026-11-04")).toBe(false);
    expect(isHabitActiveOnDate(scheduled, "2026-11-05")).toBe(true);
    expect(isHabitActiveOnDate(scheduled, "2026-11-07")).toBe(true);
    expect(isHabitActiveOnDate(scheduled, "2026-11-08")).toBe(false);
    expect(
      calculateHabitMonthCompletion(
        scheduled,
        [],
        ["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"],
      ),
    ).toMatchObject({ total: 3, percentage: null });
  });
});

describe("monthly dashboard numeric editing", () => {
  it("cancels a numeric draft when Escape is pressed instead of saving on blur", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const onSave = vi.fn();
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 3),
        habits,
        entries: [],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate: vi.fn(),
        onSave,
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const dateLabel = new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date("2026-11-03T12:00:00"));
    const numericCell = screen.getByRole("textbox", {
      name: `Water, ${dateLabel} value; target 8 glasses`,
    });
    fireEvent.change(numericCell, { target: { value: "5" } });
    fireEvent.keyDown(numericCell, { key: "Escape" });

    expect(onSave).not.toHaveBeenCalled();
    expect((numericCell as HTMLInputElement).value).toBe("");
  });

  it("switches the habit summary to an individual daily trend graph", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 3),
        habits,
        entries: [
          { habitId: "read", date: "2026-11-01", completed: true, value: null },
          { habitId: "water", date: "2026-11-01", completed: false, value: 4 },
        ],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate: vi.fn(),
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    const graph = screen.getByRole("group", { name: /Daily completion graph for 2 habits/ });
    const point = within(graph).getByRole("button", { name: "Read: 100% on 2026-11-01" });
    fireEvent.keyDown(point, { key: "Enter" });
    expect(screen.getByText("Read · 100%")).toBeTruthy();
    fireEvent.click(point);
    fireEvent.mouseLeave(point);
    expect(screen.getByText("Read · 100%")).toBeTruthy();
    expect(screen.getByText("2026-11-01")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByText("1 of 3 elapsed days")).toBeTruthy();
  });

  it("keeps mood chart points keyboard-accessible within the labelled graph", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const onSelectDate = vi.fn();
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 3),
        habits,
        entries: [],
        moodEntries: [
          {
            id: "mood-1",
            date: "2026-11-03",
            hour: 9,
            mood: 7,
            energy: 6,
            note: null,
            activity: null,
            createdAt: "2026-11-03T09:00:00.000Z",
            updatedAt: "2026-11-03T09:00:00.000Z",
          },
        ],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate,
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const graph = screen.getByRole("group", {
      name: "Daily average mood and energy for this month",
    });
    const point = within(graph).getByRole("button", { name: /2026-11-03/ });
    fireEvent.keyDown(point, { key: "Enter" });

    expect(onSelectDate).toHaveBeenCalledWith("2026-11-03");
    fireEvent.click(point);
    fireEvent.mouseLeave(point);
    expect(screen.getByText("03 · Mood 7.0 · Energy 6.0")).toBeTruthy();
  });

  it("keeps the daily completion tooltip after a point is clicked", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const onSelectDate = vi.fn();
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 3),
        habits,
        entries: [{ habitId: "read", date: "2026-11-01", completed: true, value: null }],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate,
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const graph = screen.getByRole("group", { name: /Daily habit completion trend/ });
    const point = within(graph).getByRole("button", { name: /50% complete, 1 of 2 habits/ });
    fireEvent.click(point);
    fireEvent.mouseLeave(point);

    expect(onSelectDate).toHaveBeenCalledWith("2026-11-01");
    expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain("50%");
    expect(screen.getByText("1 of 2 habits")).toBeTruthy();
  });

  it("keeps habit chart points interactive through the 24th and 31st of a 31-day month", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 11, 1),
        today: new Date(2026, 11, 31),
        habits,
        entries: [
          { habitId: "read", date: "2026-12-24", completed: true, value: null },
          { habitId: "read", date: "2026-12-31", completed: true, value: null },
          { habitId: "water", date: "2026-12-31", completed: false, value: 8 },
        ],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate: vi.fn(),
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const graph = screen.getByRole("group", { name: /Daily habit completion trend/ });
    const formatLongDate = (date: string) =>
      new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }).format(new Date(`${date}T12:00:00`));
    const point24 = within(graph).getByRole("button", {
      name: `${formatLongDate("2026-12-24")}: 50% complete, 1 of 2 habits`,
    });
    const point31 = within(graph).getByRole("button", {
      name: `${formatLongDate("2026-12-31")}: 100% complete, 2 of 2 habits`,
    });

    const habitViewBox = graph.getAttribute("viewBox")?.trim().split(/\s+/).map(Number);
    expect(habitViewBox).toHaveLength(4);
    const [habitMinX, , habitWidth] = habitViewBox as [number, number, number, number];
    const habitX24 = Number(point24.getAttribute("cx"));
    const habitX31 = Number(point31.getAttribute("cx"));
    const habitDayColumn = (habitWidth - 190) / 31;
    const habitLeft = 190 + habitDayColumn / 2;
    const habitRight = habitWidth - habitDayColumn / 2;

    expect(habitX24).toBeGreaterThanOrEqual(habitMinX);
    expect(habitX31).toBeGreaterThan(habitX24);
    expect(habitX31).toBeLessThanOrEqual(habitMinX + habitWidth);
    expect(habitX24).toBeCloseTo(habitLeft + (23 / 30) * (habitRight - habitLeft), 1);
    expect(habitX31).toBeCloseTo(habitRight, 1);

    fireEvent.mouseEnter(point24);
    expect(point24.classList.contains("is-active")).toBe(true);
    expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain("50%");
    expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain(
      "1 of 2 habits",
    );

    fireEvent.mouseLeave(point24);
    expect(point24.classList.contains("is-active")).toBe(false);

    fireEvent.focus(point31);
    expect(point31.classList.contains("is-active")).toBe(true);
    expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain("100%");
    expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain(
      "2 of 2 habits",
    );
  });

  it("keeps mood and energy chart points interactive through the 24th and 31st", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const onSelectDate = vi.fn();
    const moodEntries = [
      { date: "2026-12-24", mood: 8, energy: 6 },
      { date: "2026-12-31", mood: 5, energy: 9 },
    ].map((entry, index) => ({
      ...entry,
      id: `mood-december-${index}`,
      hour: 9,
      note: null,
      activity: null,
      createdAt: `${entry.date}T09:00:00.000Z`,
      updatedAt: `${entry.date}T09:00:00.000Z`,
    }));
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 11, 1),
        today: new Date(2026, 11, 31),
        habits,
        entries: [],
        moodEntries,
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate,
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const graph = screen.getByRole("group", {
      name: "Daily average mood and energy for this month",
    });
    const point24 = within(graph).getByRole("button", {
      name: "2026-12-24: mood 8.0, energy 6.0",
    });
    const point31 = within(graph).getByRole("button", {
      name: "2026-12-31: mood 5.0, energy 9.0",
    });
    const moodHit24 = point24.querySelector(
      'circle.chart-hit-target[data-chart-date="2026-12-24"]',
    );
    const moodHit31 = point31.querySelector(
      'circle.chart-hit-target[data-chart-date="2026-12-31"]',
    );
    expect(moodHit24).not.toBeNull();
    expect(moodHit31).not.toBeNull();

    const moodViewBox = graph.getAttribute("viewBox")?.trim().split(/\s+/).map(Number);
    expect(moodViewBox).toHaveLength(4);
    const [moodMinX, , moodWidth] = moodViewBox as [number, number, number, number];
    const moodX24 = Number(moodHit24?.getAttribute("cx"));
    const moodX31 = Number(moodHit31?.getAttribute("cx"));
    const moodLeft = moodMinX + 34;
    const moodRight = moodMinX + moodWidth - 12;

    expect(moodX24).toBeGreaterThanOrEqual(moodLeft);
    expect(moodX24).toBeLessThan(moodX31);
    expect(moodX31).toBeLessThanOrEqual(moodRight);
    expect(moodX24).toBeCloseTo(moodLeft + (23 / 30) * (moodRight - moodLeft), 1);
    expect(moodX31).toBeCloseTo(moodRight, 1);

    fireEvent.mouseEnter(point24);
    expect(point24.classList.contains("is-active")).toBe(true);
    expect(screen.getByText("24 · Mood 8.0 · Energy 6.0")).toBeTruthy();
    fireEvent.mouseLeave(point24);

    fireEvent.focus(point31);
    expect(point31.classList.contains("is-active")).toBe(true);
    expect(screen.getByText("31 · Mood 5.0 · Energy 9.0")).toBeTruthy();
  });

  it.each(shortChartMonths)(
    "keeps habit completion points interactive after day 23 and at the end of $label",
    ({ year, monthIndex, days }) => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          disconnect() {}
        },
      );
      const date24 = localChartDate(year, monthIndex, 24);
      const lastDate = localChartDate(year, monthIndex, days);
      const onSelectDate = vi.fn();
      render(
        createElement(MonthlyDashboard, {
          month: new Date(year, monthIndex, 1, 12),
          today: new Date(year, monthIndex, days, 12),
          habits,
          entries: [
            { habitId: "read", date: date24, completed: true, value: null },
            { habitId: "read", date: lastDate, completed: true, value: null },
          ],
          onMonthChange: vi.fn(),
          onToday: vi.fn(),
          onAddHabit: vi.fn(),
          onEditHabit: vi.fn(),
          onSelectDate,
          onSave: vi.fn(),
          onClearNumeric: vi.fn(),
          journalSlot: null,
        }),
      );

      const graph = screen.getByRole("group", { name: /Daily habit completion trend/ });
      const formatLongDate = (date: string) =>
        new Intl.DateTimeFormat(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }).format(new Date(`${date}T12:00:00`));
      const point24 = within(graph).getByRole("button", {
        name: `${formatLongDate(date24)}: 50% complete, 1 of 2 habits`,
      });
      const lastPoint = within(graph).getByRole("button", {
        name: `${formatLongDate(lastDate)}: 50% complete, 1 of 2 habits`,
      });
      const viewBox = graph.getAttribute("viewBox")?.trim().split(/\s+/).map(Number);
      expect(viewBox).toHaveLength(4);
      const [, , width] = viewBox as [number, number, number, number];
      const dayColumn = (width - 190) / days;
      const left = 190 + dayColumn / 2;
      const right = width - dayColumn / 2;
      const point24X = Number(point24.getAttribute("cx"));
      const lastPointX = Number(lastPoint.getAttribute("cx"));

      expect(point24X).toBeCloseTo(left + (23 / (days - 1)) * (right - left), 1);
      expect(lastPointX).toBeCloseTo(right, 1);

      fireEvent.mouseEnter(point24);
      expect(point24.classList.contains("is-active")).toBe(true);
      expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain("50%");
      expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain(
        formatLongDate(date24),
      );

      fireEvent.click(lastPoint);
      fireEvent.mouseLeave(lastPoint);
      expect(onSelectDate).toHaveBeenCalledWith(lastDate);
      expect(lastPoint.classList.contains("is-active")).toBe(true);
      expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain("50%");
      expect(document.querySelector(".chart-value-tooltip-html")?.textContent).toContain(
        formatLongDate(lastDate),
      );
    },
  );

  it.each(shortChartMonths)(
    "keeps mood and energy points interactive after day 23 and at the end of $label",
    ({ year, monthIndex, days }) => {
      const date24 = localChartDate(year, monthIndex, 24);
      const lastDate = localChartDate(year, monthIndex, days);
      const onSelectDate = vi.fn();
      const moodEntries = [
        { date: date24, mood: 8, energy: 6 },
        { date: lastDate, mood: 5, energy: 9 },
      ].map((entry, index) => ({
        ...entry,
        id: `mood-short-month-${index}`,
        hour: 9,
        note: null,
        activity: null,
        createdAt: `${entry.date}T09:00:00.000Z`,
        updatedAt: `${entry.date}T09:00:00.000Z`,
      }));
      render(
        createElement(MonthlyDashboard, {
          month: new Date(year, monthIndex, 1, 12),
          today: new Date(year, monthIndex, days, 12),
          habits,
          entries: [],
          moodEntries,
          onMonthChange: vi.fn(),
          onToday: vi.fn(),
          onAddHabit: vi.fn(),
          onEditHabit: vi.fn(),
          onSelectDate,
          onSave: vi.fn(),
          onClearNumeric: vi.fn(),
          journalSlot: null,
        }),
      );

      const graph = screen.getByRole("group", {
        name: "Daily average mood and energy for this month",
      });
      const point24 = within(graph).getByRole("button", {
        name: `${date24}: mood 8.0, energy 6.0`,
      });
      const lastPoint = within(graph).getByRole("button", {
        name: `${lastDate}: mood 5.0, energy 9.0`,
      });
      const hit24 = point24.querySelector("circle.chart-hit-target");
      const lastHit = lastPoint.querySelector("circle.chart-hit-target");
      expect(hit24).not.toBeNull();
      expect(lastHit).not.toBeNull();
      const viewBox = graph.getAttribute("viewBox")?.trim().split(/\s+/).map(Number);
      expect(viewBox).toHaveLength(4);
      const [minX, , width] = viewBox as [number, number, number, number];
      const left = minX + 34;
      const right = minX + width - 12;
      const point24X = Number(hit24?.getAttribute("cx"));
      const lastPointX = Number(lastHit?.getAttribute("cx"));

      expect(point24X).toBeCloseTo(left + (23 / (days - 1)) * (right - left), 1);
      expect(lastPointX).toBeCloseTo(right, 1);

      fireEvent.mouseEnter(point24);
      expect(point24.classList.contains("is-active")).toBe(true);
      expect(screen.getByText("24 · Mood 8.0 · Energy 6.0")).toBeTruthy();

      fireEvent.keyDown(lastPoint, { key: "Enter" });
      expect(onSelectDate).toHaveBeenCalledWith(lastDate);
      expect(lastPoint.classList.contains("is-active")).toBe(true);
      expect(
        screen.getByText(`${String(days).padStart(2, "0")} · Mood 5.0 · Energy 9.0`),
      ).toBeTruthy();
    },
  );

  it("shows a private descriptive activity and mood comparison when the sample is sufficient", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const moodEntries = [
      { date: "2026-11-01", mood: 8, activity: "Outside" },
      { date: "2026-11-02", mood: 8, activity: "Outside" },
      { date: "2026-11-03", mood: 9, activity: "Outside" },
      { date: "2026-11-04", mood: 4, activity: null },
      { date: "2026-11-05", mood: 5, activity: null },
      { date: "2026-11-06", mood: 5, activity: null },
    ].map((entry, index) => ({
      ...entry,
      id: `mood-${index}`,
      hour: 9,
      energy: 5,
      note: null,
      createdAt: `${entry.date}T09:00:00.000Z`,
      updatedAt: `${entry.date}T09:00:00.000Z`,
    }));
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 6),
        habits,
        entries: [],
        moodEntries,
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate: vi.fn(),
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    const insight = screen.getByRole("region", { name: "Activity and mood pattern" });
    expect(within(insight).getByText("Outside")).toBeTruthy();
    expect(within(insight).getByText("8.3")).toBeTruthy();
    expect(within(insight).getByText("4.7")).toBeTruthy();
    expect(within(insight).getAllByText(/3 distinct days/)).toHaveLength(2);
    expect(within(insight).getByText(/does not show that the activity caused/)).toBeTruthy();
  });
});
