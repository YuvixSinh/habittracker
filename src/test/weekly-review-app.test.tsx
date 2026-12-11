import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: () => false }));

import App from "../App";
import { TODO_ITEMS_CHANGED_EVENT } from "../api/todos";
import { formatLocalDate, shiftLocalDate } from "../domain/dates";
import { STUDY_STORAGE_KEY } from "../domain/studySessions";

const today = new Date();
const todayDate = formatLocalDate(today);
const weekStartDate = formatLocalDate(shiftLocalDate(today, -((today.getDay() + 6) % 7)));

type MockArgs = {
  date?: string;
  startDate?: string;
  endDate?: string;
};

function makeFixture() {
  const habit = {
    id: "habit-read",
    name: "Read",
    target: null,
    unit: null,
    color: "#89A9CC",
    startsOn: weekStartDate,
    endsOn: null,
    archivedAt: null,
    createdAt: `${weekStartDate}T08:00:00.000Z`,
    updatedAt: `${weekStartDate}T08:00:00.000Z`,
  };
  const habitEntries = [
    {
      id: "entry-read",
      habitId: habit.id,
      date: todayDate,
      completed: true,
      value: null,
      updatedAt: `${todayDate}T08:00:00.000Z`,
    },
  ];
  const moodEntries = [
    {
      id: "mood-1",
      date: weekStartDate,
      hour: 9,
      mood: 6,
      energy: 4,
      note: null,
      activity: "Focused work",
      createdAt: `${weekStartDate}T09:00:00.000Z`,
      updatedAt: `${weekStartDate}T09:00:00.000Z`,
    },
    {
      id: "mood-2",
      date: todayDate,
      hour: 12,
      mood: 8,
      energy: 6,
      note: null,
      activity: "Outside",
      createdAt: `${todayDate}T12:00:00.000Z`,
      updatedAt: `${todayDate}T12:00:00.000Z`,
    },
  ];
  const tasks = [
    {
      id: "task-1",
      date: todayDate,
      title: "Read chapter",
      details: null,
      completed: true,
      createdAt: `${todayDate}T08:00:00.000Z`,
      updatedAt: `${todayDate}T08:00:00.000Z`,
    },
    {
      id: "task-2",
      date: todayDate,
      title: "Review notes",
      details: null,
      completed: false,
      createdAt: `${todayDate}T08:00:00.000Z`,
      updatedAt: `${todayDate}T08:00:00.000Z`,
    },
  ];
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 14, 0);
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 14, 30);
  const studySession = {
    id: "session-1",
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationSeconds: 1800,
    taskId: null,
    taskTitle: null,
    notes: "Review biology notes",
    subjectId: "biology",
    subjectName: "Biology",
    subjectColor: "#a69b82",
  };
  return { habit, habitEntries, moodEntries, tasks, studySession };
}

let appFixture: ReturnType<typeof makeFixture>;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.localStorage.setItem("daymark.name", "Yuvraj");
  const fixture = makeFixture();
  appFixture = fixture;
  window.localStorage.setItem(
    STUDY_STORAGE_KEY,
    JSON.stringify({ sessions: [fixture.studySession], subjects: [] }),
  );
  invokeMock.mockImplementation(async (command: string, args?: MockArgs) => {
    switch (command) {
      case "habit_archive_expired":
        return undefined;
      case "habit_list":
        return [fixture.habit];
      case "habit_entries_list":
        return fixture.habitEntries.filter(
          (entry) =>
            entry.date >= String(args?.startDate ?? todayDate) &&
            entry.date <= String(args?.endDate ?? todayDate),
        );
      case "mood_entries_list":
        return fixture.moodEntries.filter((entry) => entry.date === args?.date);
      case "mood_entries_list_range":
        return fixture.moodEntries.filter(
          (entry) =>
            entry.date >= String(args?.startDate ?? todayDate) &&
            entry.date <= String(args?.endDate ?? todayDate),
        );
      case "journal_entry_get":
        return null;
      case "todo_items_list":
        return fixture.tasks.filter((task) => task.date === args?.date);
      case "daily_captures_list":
      case "calendar_events_list":
        return [];
      default:
        return undefined;
    }
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Weekly Review dashboard integration", () => {
  it("renders current-week records and refreshes tasks on the named local event", async () => {
    render(<App />);
    act(() => vi.advanceTimersByTime(4500));
    await act(async () => {});

    const card = screen.getByRole("region", { name: "Weekly review" });
    expect(within(card).getByText("7.0/10")).toBeTruthy();
    expect(within(card).getByText("5.0/10")).toBeTruthy();
    const elapsedWeekDays = ((today.getDay() + 6) % 7) + 1;
    expect(
      within(card)
        .getByRole("progressbar", { name: "Habits completion" })
        .getAttribute("aria-valuenow"),
    ).toBe(String(Math.round(100 / elapsedWeekDays)));
    expect(
      (
        within(card).getByRole("progressbar", { name: "Tasks completion" }) as HTMLDivElement
      ).getAttribute("aria-valuenow"),
    ).toBe("50");
    expect(within(card).getByText("30:00")).toBeTruthy();
    expect(within(card).getByText("1 study session")).toBeTruthy();

    appFixture.tasks.forEach((task) => {
      task.completed = true;
    });
    await act(async () => {
      window.dispatchEvent(new Event(TODO_ITEMS_CHANGED_EVENT));
    });

    expect(
      (
        within(card).getByRole("progressbar", { name: "Tasks completion" }) as HTMLDivElement
      ).getAttribute("aria-valuenow"),
    ).toBe("100");
  });
});
