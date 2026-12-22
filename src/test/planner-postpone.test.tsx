import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: isTauriMock }));

import { FocusPage } from "../components/FocusPage";
import { PlannerPage } from "../components/PlannerPage";
import { formatLocalDate, shiftLocalDate } from "../domain/dates";
import { STUDY_SESSIONS_EVENT, STUDY_STORAGE_KEY } from "../domain/studySessions";
import type { CalendarEvent, TodoItem } from "../types/models";

const tasks: TodoItem[] = [];

function localToday() {
  return formatLocalDate(new Date());
}

function localTomorrow() {
  return formatLocalDate(shiftLocalDate(new Date(), 1));
}

function localClockRange(start: Date, end: Date) {
  const format = (date: Date) =>
    date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${format(start)}–${format(end)}`;
}

beforeEach(() => {
  isTauriMock.mockReturnValue(false);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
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
  it("animates newly created tasks without animating loaded tasks", async () => {
    const original = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(
      (command: string, args?: { date?: string; input?: Partial<TodoItem> }) => {
        if (command !== "todo_item_create") return original(command, args);
        const date = args?.input?.date ?? localToday();
        const task: TodoItem = {
          id: "new-task",
          date,
          title: args?.input?.title ?? "New task",
          details: null,
          completed: false,
          createdAt: `${date}T09:00:00.000Z`,
          updatedAt: `${date}T09:00:00.000Z`,
        };
        tasks.push(task);
        return Promise.resolve(task);
      },
    );
    render(<PlannerPage />);
    const existing = await screen.findByRole("button", {
      name: "View or edit details for Finish notes",
    });
    expect(existing.closest("li")?.classList.contains("task-entering")).toBe(false);
    fireEvent.change(screen.getByRole("textbox", { name: "Add a task" }), {
      target: { value: "New task" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const created = await screen.findByRole("button", {
      name: "View or edit details for New task",
    });
    await waitFor(() =>
      expect(created.closest("li")?.classList.contains("task-entering")).toBe(true),
    );
    expect(existing.closest("li")?.classList.contains("task-entering")).toBe(false);
  });

  it("saves expanded task details and reloads the saved note", async () => {
    const firstRender = render(<PlannerPage />);
    const detailsToggle = await screen.findByRole("button", {
      name: "View or edit details for Finish notes",
    });

    fireEvent.click(detailsToggle);
    const detailsInput = screen.getByLabelText(/A note for this task/);
    expect((detailsInput as HTMLTextAreaElement).value).toBe("Review the lecture");
    fireEvent.change(detailsInput, { target: { value: "Read chapter three" } });
    fireEvent.click(screen.getByRole("button", { name: "Save task" }));

    await waitFor(() => expect(tasks[0].details).toBe("Read chapter three"));
    expect(invokeMock).toHaveBeenCalledWith("todo_item_update", {
      input: {
        id: "task-open",
        title: "Finish notes",
        date: localToday(),
        details: "Read chapter three",
        startTime: null,
        endTime: null,
      },
    });
    expect(screen.getByText("Read chapter three")).toBeTruthy();

    firstRender.unmount();
    render(<PlannerPage />);
    expect(
      await screen.findByRole("button", { name: "View or edit details for Finish notes" }),
    ).toBeTruthy();
    expect(screen.getByText("Read chapter three")).toBeTruthy();
  });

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

describe("Planner all-day calendar items", () => {
  it("spans a multi-day all-day event across date columns and opens around 6 AM", async () => {
    const event: CalendarEvent = {
      id: "three-day-event",
      todoId: null,
      title: "Three day project",
      details: "",
      location: null,
      startAt: "2026-12-07",
      endAt: "2026-12-10",
      allDay: true,
      startDate: "2026-12-07",
      endDate: "2026-12-10",
      googleEventId: null,
      source: "daymark",
      synced: false,
    };
    invokeMock.mockImplementation(async (command: string, args?: { date?: string }) => {
      if (command === "todo_items_list") return tasks.filter((task) => task.date === args?.date);
      if (command === "calendar_events_list") return [event];
      return undefined;
    });

    const { container } = render(<PlannerPage />);
    const calendar = await screen.findByRole("region", { name: "Weekly hourly calendar" });
    const block = await screen.findByRole("button", {
      name: /Event: Three day project, all day, 2026-12-07 to 2026-12-10/,
    });

    expect(block.style.gridColumn).toBe("3 / 6");
    expect(calendar.scrollTop).toBe(360);
    expect(
      container.querySelector(".hourly-calendar-all-day")?.nextElementSibling?.className,
    ).toContain("hourly-calendar-body");
  });
});

describe("Planner Google-connected source", () => {
  it("uses Google task groups instead of the local list and loads primary calendar events", async () => {
    const date = localToday();
    isTauriMock.mockReturnValue(true);
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "google_calendar_auth_status")
        return { connected: true, expiresAt: Date.now() + 60_000, needsReconnect: false };
      if (command === "google_tasks_snapshot")
        return {
          taskLists: [
            {
              id: "university",
              title: "University",
              tasks: [
                {
                  id: "essay",
                  title: "Write essay",
                  notes: "Draft the introduction",
                  due: `${date}T00:00:00.000Z`,
                  completed: false,
                },
              ],
            },
          ],
        };
      if (command === "calendar_events_for_linked_tasks") return [];
      if (command === "calendar_events_list") return [];
      if (command === "google_calendar_primary_events_list")
        return [
          {
            id: "primary:lecture",
            title: "Google lecture",
            details: null,
            location: null,
            startAt: `${date}T13:00:00.000Z`,
            endAt: `${date}T14:00:00.000Z`,
            allDay: false,
            startDate: date,
            endDate: date,
            googleEventId: "lecture",
            todoId: null,
            source: "google",
            synced: true,
          },
        ];
      if (command === "calendar_events_sync")
        return {
          imported: 0,
          sent: 0,
          removed: 0,
          calendarName: "Daymark",
          syncedAt: new Date().toISOString(),
        };
      return [];
    });

    render(<PlannerPage />);

    expect(await screen.findAllByText("Google lecture")).toHaveLength(2);
    expect(await screen.findByText("Write essay", { selector: "strong" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Add a task" })).toBeNull();
    expect(invokeMock).toHaveBeenCalledWith(
      "google_calendar_primary_events_list",
      expect.objectContaining({ startDate: expect.any(String), endDate: expect.any(String) }),
    );
    expect(invokeMock).toHaveBeenCalledWith("calendar_events_sync");
  });
});

describe("Planner period navigation", () => {
  it("moves the selected date by day, week, and month according to the active view", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 31, 12));
    const { container } = render(<PlannerPage />);

    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(
      container.querySelector('.hourly-calendar-date[aria-pressed="true"] strong')?.textContent,
    ).toBe("7");

    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    const nextDay = formatLocalDate(new Date(2027, 0, 8, 12));
    expect(
      screen.getByRole("heading", {
        name: new Date(`${nextDay}T12:00:00`).toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
        }),
      }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(
      screen.getByText(
        new Date(2027, 1, 1).toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
        }),
      ),
    ).toBeTruthy();
    expect(
      container.querySelector('.planner-calendar.month-view .planner-day[aria-pressed="true"] span')
        ?.textContent,
    ).toBe("8");
  });
});

describe("Planner active study blocks", () => {
  it("renders a saved 30-second study session at its real time with a small calendar block", () => {
    const date = localToday();
    const startedAt = new Date(`${date}T10:00:30`);
    const endedAt = new Date(startedAt.getTime() + 30_000);
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        subjects: [],
        sessions: [
          {
            id: "short-study",
            startedAt: startedAt.toISOString(),
            endedAt: endedAt.toISOString(),
            durationSeconds: 30,
            notes: "Quick review",
            activeSegments: [
              { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString() },
            ],
          },
        ],
      }),
    );

    const { container } = render(<PlannerPage />);
    fireEvent.click(screen.getByRole("button", { name: "Day" }));

    const block = container.querySelector<HTMLButtonElement>(".hourly-calendar-block.is-study");
    expect(block?.getAttribute("aria-label")).toContain("Study session: General study");
    expect(block?.getAttribute("aria-label")).toContain("00:30");
    expect(block?.title).toContain("General study");
    expect(block?.title).toContain("00:30");
    // ISO timestamp round-tripping can carry a small sub-minute offset; the
    // grid preserves that precision when positioning the short session.
    expect(Number.parseFloat(block?.style.top ?? "NaN")).toBeCloseTo((600 / 1440) * 100, 1);
    expect(Number.parseFloat(block?.style.height ?? "NaN")).toBeCloseTo(0.36, 3);
    expect(Number.parseFloat(block?.style.height ?? "NaN")).toBeLessThan(1);
  });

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
    const timeline = screen.getByRole("region", { name: "Daily hourly calendar" });
    expect(timeline.tabIndex).toBe(0);
    const blocks = timeline.querySelectorAll<HTMLButtonElement>(".hourly-calendar-block.is-study");

    expect(blocks).toHaveLength(2);
    expect(Array.from(blocks, (block) => block.getAttribute("aria-label"))).toEqual([
      expect.stringContaining(`${localClockRange(firstStart, firstEnd)}, 10:00`),
      expect.stringContaining(`${localClockRange(secondStart, secondEnd)}, 10:00`),
    ]);
    for (const block of blocks) {
      expect(Number.parseFloat(block.style.height)).toBeCloseTo(0.6944, 3);
    }

    blocks[1].focus();
    fireEvent.click(blocks[1]);
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Close session details" });
    const done = within(dialog).getByRole("button", { name: "Done" });
    expect(document.activeElement).toBe(close);
    expect(within(dialog).getByText("Reviewed the lecture notes")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(done);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(blocks[1]);
  });

  it("provides touch-sized controls for each separate active interval", () => {
    const date = localToday();
    const firstStart = new Date(`${date}T10:00:00`);
    const firstEnd = new Date(`${date}T10:10:00`);
    const secondStart = new Date(`${date}T10:50:00`);
    const secondEnd = new Date(`${date}T11:00:00`);
    localStorage.setItem(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        sessions: [
          {
            id: "paused-study-touch",
            startedAt: firstStart.toISOString(),
            endedAt: secondEnd.toISOString(),
            durationSeconds: 1200,
            taskId: null,
            taskTitle: null,
            notes: "Session notes",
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
    const accessibleBlocks = screen.getByRole("region", { name: "Daily hourly calendar" });
    const firstBlock = screen.getByRole("button", {
      name: (name) =>
        name.startsWith("Study session: General study, ") &&
        name.includes(`${localClockRange(firstStart, firstEnd)}, 10:00`),
    });
    const secondBlock = screen.getByRole("button", {
      name: (name) =>
        name.startsWith("Study session: General study, ") &&
        name.includes(`${localClockRange(secondStart, secondEnd)}, 10:00`),
    });
    expect(accessibleBlocks.contains(firstBlock)).toBe(true);
    expect(accessibleBlocks.contains(secondBlock)).toBe(true);
    fireEvent.click(secondBlock);
    expect(
      within(screen.getByRole("dialog")).getByText("Session notes", { selector: "p" }),
    ).toBeTruthy();
  });

  it("keeps a custom subject colour on a saved session in day, week, and month views", async () => {
    const date = localToday();
    const colour = "#123456";
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${date}T09:00:00`));
    const focused = render(<FocusPage tasks={[]} onSessionsChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Add subject" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Subject name" }), {
      target: { value: "Biology" },
    });
    fireEvent.change(screen.getByLabelText("Choose subject colour"), {
      target: { value: colour },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add subject" }));
    const subjectSelect = screen.getByRole("combobox", { name: "Study subject" });
    expect((subjectSelect as HTMLSelectElement).value).not.toBe("");

    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    fireEvent.click(screen.getByRole("button", { name: "Save session" }));

    const saved = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
    expect(saved.sessions).toHaveLength(1);
    expect(saved.sessions[0]).toMatchObject({
      subjectId: (subjectSelect as HTMLSelectElement).value,
      subjectName: "Biology",
      subjectColor: colour,
    });

    focused.unmount();
    const { container } = render(<PlannerPage />);
    await act(async () => {});
    const weekSubject = container.querySelector(
      ".hourly-calendar-block.is-study",
    ) as HTMLElement | null;
    expect(weekSubject?.textContent).toContain("Biology");
    expect(weekSubject?.style.getPropertyValue("--calendar-block-color")).toBe(colour);

    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    const dayBlock = container.querySelector(
      ".hourly-calendar-block.is-study",
    ) as HTMLButtonElement | null;
    expect(dayBlock?.getAttribute("aria-label")).toContain("Biology");
    expect(dayBlock?.style.getPropertyValue("--calendar-block-color")).toBe(colour);

    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    const monthDot = container.querySelector(
      '.planner-calendar.month-view .planner-day[aria-pressed="true"] .planner-subject-dots i',
    ) as HTMLElement | null;
    expect(monthDot?.style.backgroundColor).toBe("rgb(18, 52, 86)");
  });
});

describe("Planner asynchronous loading", () => {
  it("shows loading and retry states instead of a false empty list on task fetch failure", async () => {
    let rejectFirstList = true;
    invokeMock.mockImplementation(async (command: string, _args?: { date?: string }) => {
      if (command === "todo_items_list") {
        if (rejectFirstList) {
          rejectFirstList = false;
          throw new Error("The task list is unavailable.");
        }
        return [];
      }
      if (command === "calendar_events_list") return [];
      return undefined;
    });

    render(<PlannerPage />);
    expect(screen.getByText("Loading tasks…", { selector: "p" })).toBeTruthy();
    const taskSelect = screen.getByRole("combobox", { name: /Task/ }) as HTMLSelectElement;
    expect(taskSelect.disabled).toBe(true);
    expect(taskSelect.selectedOptions[0].textContent).toBe("Loading tasks…");
    expect(await screen.findByText("Tasks could not be loaded.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("task list is unavailable");
    expect(screen.queryByText("No tasks for this day yet.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No tasks for this day yet.")).toBeTruthy();
  });

  it("keeps the latest month tasks when an older month request finishes later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    const requests: Record<string, Array<(value: TodoItem[]) => void>> = {
      december: [],
      january: [],
    };
    invokeMock.mockImplementation((command: string, args?: { date?: string }) => {
      if (command === "todo_items_list") {
        const month = args?.date?.startsWith("2026-12") ? "december" : "january";
        return new Promise<TodoItem[]>((resolve) => requests[month].push(resolve));
      }
      if (command === "calendar_events_list") return Promise.resolve([]);
      return Promise.resolve(undefined);
    });

    render(<PlannerPage />);
    expect(screen.getByText("Loading tasks…", { selector: "p" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    await waitFor(() => expect(requests.january).toHaveLength(31));

    await act(async () => {
      requests.january.forEach((resolve, index) => {
        const date = new Date(2027, 0, index + 1);
        const dateKey = formatLocalDate(date);
        resolve(
          dateKey === "2027-01-15"
            ? [
                {
                  id: "january-task",
                  date: dateKey,
                  title: "January plan",
                  details: null,
                  completed: false,
                  createdAt: `${dateKey}T09:00:00.000Z`,
                  updatedAt: `${dateKey}T09:00:00.000Z`,
                },
              ]
            : [],
        );
      });
    });
    expect(
      await screen.findByRole("button", { name: "View or edit details for January plan" }),
    ).toBeTruthy();

    await act(async () => {
      requests.december.forEach((resolve, index) => {
        const date = formatLocalDate(new Date(2026, 11, index + 1));
        resolve(
          date === "2026-12-15"
            ? [
                {
                  id: "stale-december-task",
                  date,
                  title: "Stale December task",
                  details: null,
                  completed: false,
                  createdAt: `${date}T09:00:00.000Z`,
                  updatedAt: `${date}T09:00:00.000Z`,
                },
              ]
            : [],
        );
      });
    });
    expect(
      screen.getByRole("button", { name: "View or edit details for January plan" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "View or edit details for Stale December task" }),
    ).toBeNull();
  });

  it("preserves tasks across the visible month when a postpone refresh overlaps a month load", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    const selectedDate = "2026-12-15";
    tasks[0].date = selectedDate;
    render(<PlannerPage />);
    expect(
      await screen.findByRole("button", { name: "Move Finish notes to tomorrow" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Month" }));

    const otherDate = "2026-12-20";
    tasks.push({
      id: "task-other-date",
      date: otherDate,
      title: "Plan the week",
      details: null,
      completed: false,
      createdAt: `${otherDate}T09:00:00.000Z`,
      updatedAt: `${otherDate}T09:00:00.000Z`,
    });
    const requests: Array<{ date: string; resolve: (value: TodoItem[]) => void }> = [];
    const staleSnapshot = tasks.filter((task) => task.id !== "task-other-date");
    invokeMock.mockImplementation(
      (command: string, args?: { date?: string; input?: Partial<TodoItem> }) => {
        if (command === "todo_items_list") {
          return new Promise<TodoItem[]>((resolve) => {
            requests.push({ date: args?.date ?? "", resolve });
          });
        }
        if (command === "todo_item_update") {
          const task = tasks.find((item) => item.id === args?.input?.id);
          if (!task) return Promise.resolve(undefined);
          Object.assign(task, args?.input);
          return Promise.resolve(task);
        }
        if (command === "todo_item_create") {
          const date = String(args?.input?.date ?? selectedDate);
          const task: TodoItem = {
            id: "task-created-during-reload",
            date,
            title: String(args?.input?.title ?? "New task"),
            details: null,
            completed: false,
            createdAt: `${date}T09:00:00.000Z`,
            updatedAt: `${date}T09:00:00.000Z`,
          };
          tasks.push(task);
          return Promise.resolve(task);
        }
        if (command === "calendar_events_list") return Promise.resolve([]);
        return Promise.resolve(undefined);
      },
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Add a task" }), {
      target: { value: "New task" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(requests).toHaveLength(31));
    fireEvent.click(screen.getByRole("button", { name: "Move Finish notes to tomorrow" }));
    await waitFor(() => expect(requests).toHaveLength(62));

    await act(async () => {
      for (const request of requests.slice(31)) {
        request.resolve(tasks.filter((task) => task.date === request.date));
      }
      for (const request of requests.slice(0, 31)) {
        request.resolve(staleSnapshot.filter((task) => task.date === request.date));
      }
    });

    const otherDayLabel = new Date(`${otherDate}T12:00:00`).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    expect(
      screen.getByRole("button", { name: new RegExp(`${otherDayLabel}, 1 open tasks`) }),
    ).toBeTruthy();
  });

  it("keeps the newly navigated month and selection when a postpone update is still pending", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    const januaryDate = "2027-01-20";
    tasks[0].date = "2026-12-15";
    tasks.push({
      id: "january-task",
      date: januaryDate,
      title: "Plan next month",
      details: null,
      completed: false,
      createdAt: `${januaryDate}T09:00:00.000Z`,
      updatedAt: `${januaryDate}T09:00:00.000Z`,
    });
    const { container } = render(<PlannerPage />);
    expect(
      await screen.findByRole("button", { name: "Move Finish notes to tomorrow" }),
    ).toBeTruthy();

    let finishMove!: () => void;
    const requests: Array<{ date: string; resolve: (value: TodoItem[]) => void }> = [];
    invokeMock.mockImplementation(
      (command: string, args?: { date?: string; input?: Partial<TodoItem> }) => {
        if (command === "todo_items_list") {
          return new Promise<TodoItem[]>((resolve) => {
            requests.push({ date: args?.date ?? "", resolve });
          });
        }
        if (command === "todo_item_update") {
          return new Promise<TodoItem | undefined>((resolve) => {
            finishMove = () => {
              const task = tasks.find((item) => item.id === args?.input?.id);
              if (!task) return resolve(undefined);
              Object.assign(task, args?.input);
              resolve(task);
            };
          });
        }
        if (command === "calendar_events_list") return Promise.resolve([]);
        return Promise.resolve(undefined);
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "Move Finish notes to tomorrow" }));
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    await waitFor(() => expect(requests).toHaveLength(31));

    await act(async () => finishMove());
    await waitFor(() => expect(requests).toHaveLength(64));
    await act(async () => {
      for (const request of requests.slice(31)) {
        request.resolve(tasks.filter((task) => task.date === request.date));
      }
      for (const request of requests.slice(0, 31)) {
        request.resolve(tasks.filter((task) => task.date === request.date));
      }
    });

    const januaryDayLabel = new Date(`${januaryDate}T12:00:00`).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    expect(
      screen.getByRole("button", { name: new RegExp(`${januaryDayLabel}, 1 open tasks`) }),
    ).toBeTruthy();
    expect(
      container.querySelector('.planner-calendar.month-view .planner-day[aria-pressed="true"] span')
        ?.textContent,
    ).toBe("15");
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
    const weeklyGoal = screen.getByRole("region", { name: "Weekly study target" });
    fireEvent.click(within(weeklyGoal).getByRole("button", { name: "Set target" }));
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
