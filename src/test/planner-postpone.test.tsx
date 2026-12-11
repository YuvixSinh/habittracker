import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: () => false }));

import { PlannerPage } from "../components/PlannerPage";
import { formatLocalDate, shiftLocalDate } from "../domain/dates";
import { STUDY_SESSIONS_EVENT, STUDY_STORAGE_KEY } from "../domain/studySessions";
import type { TodoItem } from "../types/models";

const tasks: TodoItem[] = [];

function localToday() {
  return formatLocalDate(new Date());
}

function localTomorrow() {
  return formatLocalDate(shiftLocalDate(new Date(), 1));
}

beforeEach(() => {
  localStorage.clear();
  tasks.length = 0;
  tasks.push({
    id: "task-open",
    date: localToday(),
    title: "Finish notes",
    details: "Review the lecture",
    completed: false,
    createdAt: "2026-12-11T09:00:00.000Z",
    updatedAt: "2026-12-11T09:00:00.000Z",
  });
  invokeMock.mockImplementation(
    async (command: string, args?: { date?: string; input?: Partial<TodoItem> }) => {
      switch (command) {
        case "todo_items_list":
          return tasks.filter((task) => task.date === args?.date);
        case "todo_item_update": {
          const task = tasks.find((item) => item.id === args?.input?.id);
          if (!task) return undefined;
          Object.assign(task, args?.input);
          return task;
        }
        case "todo_item_create":
        case "todo_item_delete":
          return undefined;
        case "calendar_events_list":
          return [];
        default:
          return undefined;
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("Planner task postponing", () => {
  it("moves an open task to tomorrow and opens the refreshed destination day", async () => {
    const tomorrow = localTomorrow();
    render(<PlannerPage />);
    const postpone = await screen.findByRole("button", {
      name: "Move Finish notes to tomorrow",
    });

    fireEvent.click(postpone);
    await act(async () => {});

    expect(invokeMock).toHaveBeenCalledWith("todo_item_update", {
      input: { id: "task-open", date: tomorrow },
    });
    expect(tasks[0].date).toBe(tomorrow);
    expect(
      screen.getByRole("button", { name: "View or edit details for Finish notes" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move Finish notes to tomorrow" })).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        name: new Date(`${tomorrow}T12:00:00`).toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
        }),
      }),
    ).toBeTruthy();
  });

  it.each(["2026-01-31", "2026-12-31"])(
    "refreshes both dates when moving a task from %s across a month or year boundary",
    async (sourceDate) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(`${sourceDate}T12:00:00`));
      const tomorrow = formatLocalDate(shiftLocalDate(new Date(), 1));
      tasks[0].date = sourceDate;

      render(<PlannerPage />);
      fireEvent.click(await screen.findByRole("button", { name: "Move Finish notes to tomorrow" }));
      await act(async () => {});

      expect(invokeMock).toHaveBeenCalledWith("todo_items_list", { date: sourceDate });
      expect(invokeMock).toHaveBeenCalledWith("todo_items_list", { date: tomorrow });
      expect(tasks[0].date).toBe(tomorrow);
      expect(
        screen.getByRole("button", { name: "View or edit details for Finish notes" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", {
          name: new Date(`${tomorrow}T12:00:00`).toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
          }),
        }),
      ).toBeTruthy();
    },
  );
});

describe("Planner active study blocks", () => {
  it("renders separate 10-minute blocks for separated active intervals and opens the shared session", () => {
    const date = localToday();
    const firstStart = new Date(`${date}T10:00:00`);
    const firstEnd = new Date(`${date}T10:10:00`);
    const secondStart = new Date(`${date}T10:50:00`);
    const secondEnd = new Date(`${date}T11:00:00`);
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        subjects: [],
        sessions: [
          {
            id: "paused-study",
            startedAt: firstStart.toISOString(),
            endedAt: secondEnd.toISOString(),
            durationSeconds: 1200,
            taskId: null,
            taskTitle: null,
            notes: "Reviewed the lecture notes",
            activeSegments: [
              { startedAt: firstStart.toISOString(), endedAt: firstEnd.toISOString() },
              { startedAt: secondStart.toISOString(), endedAt: secondEnd.toISOString() },
            ],
          },
        ],
      }),
    );

    render(<PlannerPage />);
    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    const timeline = screen.getByRole("region", {
      name: `24-hour study timeline for ${date}`,
    });
    const blocks = timeline.querySelectorAll<HTMLButtonElement>(".study-block");

    expect(blocks).toHaveLength(2);
    expect(Array.from(blocks, (block) => block.getAttribute("aria-label"))).toEqual([
      expect.stringContaining("10:00 to 10:10, 10:00"),
      expect.stringContaining("10:50 to 11:00, 10:00"),
    ]);
    for (const block of blocks) {
      expect(Number.parseFloat(block.style.height)).toBeCloseTo(0.6944, 3);
    }

    fireEvent.click(blocks[1]);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Reviewed the lecture notes")).toBeTruthy();
  });
});

describe("Planner weekly study target integration", () => {
  it("uses local study history and refreshes the target when study sessions change", async () => {
    const startedAt = new Date();
    startedAt.setHours(9, 0, 0, 0);
    const endedAt = new Date(startedAt.getTime() + 60 * 60 * 1000);
    const firstSession = {
      id: "study-first",
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationSeconds: 3600,
      taskId: null,
      taskTitle: null,
      notes: "",
    };
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({ sessions: [firstSession], subjects: [] }),
    );

    render(<PlannerPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Set target" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours per week" }), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save target" }));

    const progress = screen.getByRole("progressbar", { name: "Weekly study time" });
    expect(progress.getAttribute("aria-valuenow")).toBe("3600");

    const secondEnd = new Date(endedAt.getTime() + 30 * 60 * 1000);
    const updatedSessions = [
      firstSession,
      {
        ...firstSession,
        id: "study-second",
        startedAt: endedAt.toISOString(),
        endedAt: secondEnd.toISOString(),
        durationSeconds: 1800,
      },
    ];
    await act(async () => {
      window.dispatchEvent(new CustomEvent(STUDY_SESSIONS_EVENT, { detail: updatedSessions }));
    });
    expect(progress.getAttribute("aria-valuenow")).toBe("5400");
  });
});
