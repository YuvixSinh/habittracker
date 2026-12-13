import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: isTauriMock }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}));

import App from "../App";

const today = new Date().toISOString().slice(0, 10);

type MockArgs = {
  id?: string;
  date?: string;
  hour?: number;
  startDate?: string;
  endDate?: string;
  input?: Record<string, unknown>;
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function localDateOffset(offset: number) {
  const value = new Date();
  value.setDate(value.getDate() + offset);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function makeHabit(input: Record<string, unknown>, id = "habit-1") {
  return {
    id,
    name: String(input.name ?? "Habit"),
    target: (input.target as number | null) ?? null,
    unit: (input.unit as string | null) ?? null,
    color: String(input.color ?? "#89A9CC"),
    startsOn: String(input.startsOn ?? today),
    endsOn: (input.endsOn as string | null) ?? null,
    archivedAt: null as string | null,
    createdAt: "2026-11-18T10:00:00Z",
    updatedAt: "2026-11-18T10:00:00Z",
  };
}

function installMockBridge() {
  const state = {
    habits: [] as ReturnType<typeof makeHabit>[],
    moods: [] as Array<Record<string, unknown>>,
    todos: [] as Array<Record<string, unknown>>,
    calendarEvents: [] as Array<Record<string, unknown>>,
    calendarEventsListFailure: null as string | null,
    calendarEventsListGate: null as Promise<void> | null,
    calendarEventsListHandler: null as
      | ((args?: MockArgs) => Promise<Array<Record<string, unknown>>>)
      | null,
    calendarCreateGate: null as Promise<void> | null,
    calendarCreateFailure: null as string | null,
    calendarSyncGate: null as Promise<void> | null,
    calendarSyncFailure: null as string | null,
    calendarEventSyncError: null as string | null,
    calendarEventDeleteResult: null as {
      deleted: boolean;
      remoteEvent: boolean;
      synced: boolean;
      syncError: string | null;
    } | null,
    googleConnectFailure: null as string | null,
    googleConnectGate: null as Promise<void> | null,
    googleConnectStatus: null as {
      connected: boolean;
      expiresAt: number | null;
      needsReconnect: boolean;
    } | null,
    googlePrimaryEvents: [] as Array<Record<string, unknown>>,
    captures: [] as Array<Record<string, unknown>>,
    journal: null as { id: string; date: string; content: string } | null,
  };
  invokeMock.mockImplementation(async (command: string, args?: MockArgs) => {
    switch (command) {
      case "database_startup_status":
      case "database_startup_retry":
        return { ready: true, problem: null, details: null };
      case "habit_archive_expired":
      case "habit_entries_list":
        return command === "habit_entries_list" ? [] : undefined;
      case "habit_list":
        return state.habits;
      case "habit_create": {
        const habit = makeHabit(args?.input ?? {}, `habit-${state.habits.length + 1}`);
        state.habits.push(habit);
        return habit;
      }
      case "habit_update": {
        const habit = state.habits.find((item) => item.id === args?.input?.id);
        if (habit) Object.assign(habit, args?.input);
        return habit;
      }
      case "habit_restore": {
        const habit = state.habits.find((item) => item.id === args?.id);
        if (habit) habit.archivedAt = null;
        return habit;
      }
      case "mood_entries_list":
      case "mood_entries_list_range":
        return state.moods;
      case "mood_entry_upsert": {
        const input = args?.input ?? {};
        const entry = { id: "mood-1", createdAt: "now", updatedAt: "now", ...input };
        state.moods = state.moods.filter(
          (item) => !(item.date === input.date && item.hour === input.hour),
        );
        state.moods.push(entry);
        return entry;
      }
      case "mood_entry_delete":
        state.moods = state.moods.filter(
          (item) => !(item.date === args?.date && item.hour === args?.hour),
        );
        return undefined;
      case "journal_entry_get":
        return state.journal;
      case "daily_captures_list":
        return state.captures.filter((item) => item.date === args?.date);
      case "daily_capture_create": {
        const input = args?.input ?? {};
        const capture = {
          id: `capture-${state.captures.length + 1}`,
          completed: false,
          createdAt: "now",
          updatedAt: "now",
          ...input,
        };
        state.captures.push(capture);
        return capture;
      }
      case "daily_capture_update": {
        const capture = state.captures.find((item) => item.id === args?.input?.id);
        if (capture) Object.assign(capture, args?.input);
        return capture;
      }
      case "daily_capture_delete":
        state.captures = state.captures.filter((item) => item.id !== args?.id);
        return undefined;
      case "todo_items_list":
        return state.todos.filter((item) => item.date === args?.date);
      case "todo_item_create": {
        const input = args?.input ?? {};
        const item = {
          id: `todo-${state.todos.length + 1}`,
          completed: false,
          createdAt: "now",
          updatedAt: "now",
          ...input,
        };
        state.todos.push(item);
        return item;
      }
      case "todo_item_update": {
        const item = state.todos.find((entry) => entry.id === args?.input?.id);
        if (item) Object.assign(item, args?.input);
        return item;
      }
      case "todo_item_delete":
        state.todos = state.todos.filter((item) => item.id !== args?.id);
        return undefined;
      case "google_tasks_snapshot":
        return { taskLists: [] };
      case "calendar_events_for_linked_tasks":
        return [];
      case "google_calendar_auth_status":
        return (
          state.googleConnectStatus ?? {
            connected: true,
            expiresAt: Date.now() + 60_000,
            needsReconnect: false,
          }
        );
      case "calendar_events_list":
        if (state.calendarEventsListHandler) return state.calendarEventsListHandler(args);
        if (state.calendarEventsListGate) await state.calendarEventsListGate;
        if (state.calendarEventsListFailure) throw new Error(state.calendarEventsListFailure);
        return state.calendarEvents.filter(
          (event) =>
            String(event.startDate) < String(args?.endDate) &&
            String(event.endDate) >= String(args?.startDate),
        );
      case "google_calendar_primary_events_list":
        return state.googlePrimaryEvents.filter(
          (event) =>
            String(event.startDate) < String(args?.endDate) &&
            String(event.endDate) >= String(args?.startDate),
        );
      case "calendar_event_create": {
        if (state.calendarCreateGate) await state.calendarCreateGate;
        if (state.calendarCreateFailure) throw new Error(state.calendarCreateFailure);
        const input = args?.input ?? {};
        const start = new Date(String(input.startAt ?? ""));
        const end = new Date(String(input.endAt ?? ""));
        const event = {
          id: `event-${state.calendarEvents.length + 1}`,
          title: input.title,
          details: input.details,
          location: input.location,
          startAt: input.startAt,
          endAt: input.endAt,
          allDay: false,
          startDate: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`,
          endDate: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`,
          todoId: input.todoId ?? null,
          googleEventId: state.calendarEventSyncError ? null : "event-google-id",
          source: "daymark",
          synced: !state.calendarEventSyncError,
        };
        state.calendarEvents.push(event);
        return {
          event,
          synced: !state.calendarEventSyncError,
          syncError: state.calendarEventSyncError,
        };
      }
      case "calendar_event_update": {
        const event = state.calendarEvents.find((item) => item.id === args?.id);
        if (!event)
          throw new Error("This Daymark event could not be found or is no longer editable.");
        const input = args?.input ?? {};
        const start = new Date(String(input.startAt ?? ""));
        const end = new Date(String(input.endAt ?? ""));
        Object.assign(event, {
          title: input.title,
          details: input.details,
          location: input.location,
          startAt: input.startAt,
          endAt: input.endAt,
          startDate: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`,
          endDate: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`,
          synced: !state.calendarEventSyncError,
        });
        return {
          event,
          synced: !state.calendarEventSyncError,
          syncError: state.calendarEventSyncError,
        };
      }
      case "calendar_event_delete": {
        const event = state.calendarEvents.find((item) => item.id === args?.id);
        if (!event) throw new Error("This Daymark event could not be found or deleted.");
        if (state.calendarEventDeleteResult) return state.calendarEventDeleteResult;
        state.calendarEvents = state.calendarEvents.filter((item) => item.id !== event.id);
        const remoteEvent = typeof event.googleEventId === "string";
        return {
          deleted: true,
          remoteEvent,
          synced: !remoteEvent || !state.calendarEventSyncError,
          syncError: remoteEvent ? state.calendarEventSyncError : null,
        };
      }
      case "google_calendar_connect":
        if (state.googleConnectGate) await state.googleConnectGate;
        if (state.googleConnectFailure) throw new Error(state.googleConnectFailure);
        return (
          state.googleConnectStatus ?? {
            connected: true,
            expiresAt: Date.now() + 60_000,
            needsReconnect: false,
          }
        );
      case "calendar_events_sync":
        if (state.calendarSyncGate) await state.calendarSyncGate;
        if (state.calendarSyncFailure) {
          const date = localDateOffset(0);
          state.calendarEvents.push({
            id: "google-imported-1",
            title: "Imported from Google",
            details: null,
            location: null,
            startAt: new Date(`${date}T13:00:00`).toISOString(),
            endAt: new Date(`${date}T14:00:00`).toISOString(),
            allDay: false,
            startDate: date,
            endDate: date,
            googleEventId: "google-imported-1",
            source: "google",
            synced: true,
          });
          throw new Error(state.calendarSyncFailure);
        }
        return {
          imported: 1,
          sent: 0,
          removed: 0,
          calendarName: "Daymark",
          syncedAt: new Date().toISOString(),
        };
      default:
        return undefined;
    }
  });
  return state;
}

let mockState: ReturnType<typeof installMockBridge>;

async function renderReadyApp() {
  vi.useFakeTimers();
  render(<App />);
  await act(async () => {});
  fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
    target: { value: "Alex" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  act(() => vi.advanceTimersByTime(4500));
  await act(async () => {});
}

beforeEach(() => {
  window.localStorage.clear();
  isTauriMock.mockReturnValue(false);
  mockState = installMockBridge();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("new rendered Daymark flows", () => {
  it("orders the daily journal, study summary, tasks, and habits sections", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Daily journal" })).toBeTruthy();

    const main = document.querySelector(".main-content");
    expect(main).toBeTruthy();
    const selectors = [".journal-panel", ".daily-study-panel", ".todo-panel", ".habit-panel"];
    const sections = selectors.map((selector) => main!.querySelector(selector));
    expect(sections.every(Boolean)).toBe(true);
    expect(Array.from(main!.querySelectorAll(selectors.join(", ")))).toEqual(sections);
  });

  it("creates and edits a habit, then restores an archived habit", async () => {
    const archivedHabit = {
      ...makeHabit({ name: "Archived walk" }, "habit-archived"),
      archivedAt: localDateOffset(-1),
    };
    mockState.habits.push(archivedHabit);

    await renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: "Add habit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Habit name" }), {
      target: { value: "Read daily" },
    });
    fireEvent.click(screen.getByRole("button", { name: "# Count toward a target" }));
    fireEvent.change(screen.getByLabelText("Target"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Unit (optional)"), {
      target: { value: "pages" },
    });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "7" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save habit" }));
    await act(async () => {});
    expect(mockState.habits).toHaveLength(2);
    expect(mockState.habits[1]).toMatchObject({ name: "Read daily", target: 12, unit: "pages" });
    expect(mockState.habits[1].endsOn).toBeTruthy();
    act(() => vi.advanceTimersByTime(160));

    const navigation = screen.getByRole("navigation");
    fireEvent.click(within(navigation).getByRole("button", { name: "Habits" }));
    const createdRow = screen.getByText("Read daily").closest(".habit-row") as HTMLElement | null;
    expect(createdRow).toBeTruthy();
    fireEvent.click(within(createdRow!).getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Habit name" }), {
      target: { value: "Read twenty pages" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save habit" }));
    await act(async () => {});
    expect(mockState.habits.find((habit) => habit.id === "habit-2")?.name).toBe(
      "Read twenty pages",
    );
    act(() => vi.advanceTimersByTime(160));

    fireEvent.click(screen.getByText("Archived habits (1)"));
    const archivedRow = screen
      .getByText("Archived walk")
      .closest(".habit-row") as HTMLElement | null;
    fireEvent.click(within(archivedRow!).getByRole("button", { name: "Restore" }));
    await act(async () => {});
    expect(mockState.habits.find((habit) => habit.id === archivedHabit.id)?.archivedAt).toBeNull();
    expect(screen.queryByText("Archived habits (1)")).toBeNull();
    expect(
      screen.getByText("Archived walk").closest(".habit-row")?.classList.contains("archived"),
    ).toBe(false);
  });

  it("switches the habit type control and expands numeric fields", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    const checkOff = screen
      .getAllByRole("button")
      .find((button) => button.textContent?.includes("Check off"));
    expect(checkOff).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "# Count toward a target" }));
    expect(screen.getByLabelText("Target")).toBeTruthy();
    expect(screen.getByPlaceholderText("glasses, pages…")).toBeTruthy();
    fireEvent.click(checkOff!);
    expect(screen.queryByLabelText("Target")).toBeNull();
  });

  it("moves between dashboard tabs with arrow keys and keeps the panel associated", async () => {
    await renderReadyApp();
    const focusTab = screen.getByRole("tab", { name: "Focus" });
    const habitsTab = screen.getByRole("tab", { name: "Habits" });
    expect(focusTab.getAttribute("aria-controls")).toBe("dashboard-section-panel");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(focusTab.id);
    expect(habitsTab.tabIndex).toBe(-1);
    focusTab.focus();
    fireEvent.keyDown(focusTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(habitsTab);
    expect(habitsTab.getAttribute("aria-selected")).toBe("true");
    expect(habitsTab.tabIndex).toBe(0);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(habitsTab.id);
  });

  it("contains focus in session details, closes on Escape, and restores the opener", async () => {
    const sessionDate = localDateOffset(0);
    const session = {
      id: "session-a",
      startedAt: new Date(`${sessionDate}T09:00:00`).toISOString(),
      endedAt: new Date(`${sessionDate}T09:30:00`).toISOString(),
      durationSeconds: 1800,
      taskId: null,
      taskTitle: null,
      notes: "Review notes",
      subjectId: "subject-a",
      subjectName: "Biology",
      subjectColor: "#a69b82",
    };
    window.localStorage.setItem("daymark.focus.v1", JSON.stringify({ sessions: [session] }));
    await renderReadyApp();
    const opener = screen.getByRole("button", { name: /Biology, .* to .* 30:00/ });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Biology" });
    const closeButton = within(dialog).getByRole("button", { name: "Close session details" });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Done" }));
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    window.localStorage.removeItem("daymark.focus.v1");
  });

  it("adds a task, completes it, and removes it", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    const input = screen.getByRole("textbox", { name: "Add a task" });
    fireEvent.change(input, { target: { value: "Send the note" } });
    fireEvent.click(within(input.closest("form")!).getByRole("button", { name: "Add" }));
    await act(async () => {});
    expect(screen.getByText("Send the note")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mark Send the note complete" }));
    await act(async () => {});
    expect(screen.getByRole("checkbox", { name: "Mark Send the note open" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete Send the note" }));
    await act(async () => {});
    expect(screen.queryByText("Send the note")).toBeNull();
  });

  it("creates an event in Daymark and can sync the dedicated Google calendar", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Study group" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});
    expect(screen.getByText("Study group")).toBeTruthy();
    expect(screen.getByText("Event added to Daymark and Google Calendar.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    expect(screen.getByText("Synced 1 Google event.")).toBeTruthy();
    expect(invokeMock.mock.calls.some(([command]) => command === "calendar_events_sync")).toBe(
      true,
    );
  });

  it("locks event fields while saving and shows save errors beside the form", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    const titleInput = screen.getByRole("textbox", { name: "Event name" });
    fireEvent.change(titleInput, { target: { value: "Locked while saving" } });

    const createGate = deferred<void>();
    mockState.calendarCreateGate = createGate.promise;
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    expect(titleInput.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: "Sync Google Calendar" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByText(
        "Save or close the event form before syncing or reconnecting Google Calendar.",
      ),
    ).toBeTruthy();

    await act(async () => {
      createGate.resolve();
      await createGate.promise;
    });
    expect(screen.getByText("Locked while saving")).toBeTruthy();

    mockState.calendarCreateGate = null;
    mockState.calendarCreateFailure = "Calendar event could not be saved.";
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Keep this draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    expect(screen.getByRole("alert").textContent).toContain("Calendar event could not be saved.");
    expect((screen.getByRole("textbox", { name: "Event name" }) as HTMLInputElement).value).toBe(
      "Keep this draft",
    );
    expect(screen.getByRole("button", { name: "Create event" }).hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("focuses the event name field when opening the create form", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    act(() => vi.advanceTimersToNextFrame());

    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Event name" }));
  });

  it("edits and deletes only Daymark-created calendar events", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Planning meeting" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});
    expect(screen.getByText("Planning meeting")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit event Planning meeting" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Edit event Planning meeting" }));
    const titleInput = screen.getByRole("textbox", { name: "Event name" });
    fireEvent.change(titleInput, { target: { value: "Updated planning meeting" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await act(async () => {});
    expect(screen.getByText("Updated planning meeting")).toBeTruthy();
    expect(screen.queryByText("Planning meeting")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Edit event Updated planning meeting" }),
    );
    expect(screen.getByText("Event updated in Daymark and Google Calendar.")).toBeTruthy();
    expect(invokeMock.mock.calls.some(([command]) => command === "calendar_event_update")).toBe(
      true,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete event Updated planning meeting" }));
    expect(
      screen.getByRole("group", { name: "Confirm deleting Updated planning meeting" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete event" }));
    await act(async () => {});
    expect(screen.queryByText("Updated planning meeting")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add event" }));
    expect(screen.getByText("Event deleted from Daymark and Google Calendar.")).toBeTruthy();
    expect(invokeMock.mock.calls.some(([command]) => command === "calendar_event_delete")).toBe(
      true,
    );
  });

  it("returns focus to the event delete action when its confirmation is canceled", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Keep this event" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    const deleteAction = screen.getByRole("button", { name: "Delete event Keep this event" });
    fireEvent.click(deleteAction);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {});

    expect(screen.getByText("Keep this event")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Confirm deleting Keep this event" })).toBeNull();
    expect(document.activeElement).toBe(deleteAction);
  });

  it("falls back to Add event when an edited event moves outside the visible day", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Move this event" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "Edit event Move this event" }));
    const nextDate = localDateOffset(1);
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: `${nextDate}T11:00` },
    });
    fireEvent.change(screen.getByLabelText("Ends"), {
      target: { value: `${nextDate}T12:00` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await act(async () => {});

    expect(screen.queryByText("Move this event")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add event" }));
  });

  it("restores event focus and blocks Google reconnect during an open form or mutation", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";
    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});

    const reconnectButton = screen.getByRole("button", { name: "Reconnect Google Calendar" });
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    expect((reconnectButton as HTMLButtonElement).disabled).toBe(true);
    expect(reconnectButton.getAttribute("aria-describedby")).toBe("planner-event-sync-hint");
    expect(invokeMock.mock.calls.some(([command]) => command === "google_calendar_connect")).toBe(
      false,
    );

    fireEvent.click(screen.getByRole("button", { name: "Close event form" }));
    expect(
      (screen.getByRole("button", { name: "Reconnect Google Calendar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);

    mockState.calendarEventSyncError =
      "Google sign-in expired or was revoked. Reconnect your account.";
    const refreshGate = deferred<void>();
    mockState.calendarEventsListGate = refreshGate.promise;
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Auth pending event" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    const reconnectWhileSaving = screen.getByRole("button", {
      name: "Reconnect Google Calendar",
    });
    expect((reconnectWhileSaving as HTMLButtonElement).disabled).toBe(true);
    expect(invokeMock.mock.calls.some(([command]) => command === "google_calendar_connect")).toBe(
      false,
    );

    await act(async () => {
      refreshGate.resolve();
      await refreshGate.promise;
    });
    expect(
      (screen.getByRole("button", { name: "Reconnect Google Calendar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    mockState.calendarEventsListGate = null;
  });

  it("keeps local event edits and removals visible as pending when Google sync fails", async () => {
    mockState.calendarEventSyncError = "Google Calendar is offline.";
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Offline appointment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});
    expect(screen.getByText("Offline appointment")).toBeTruthy();
    expect(screen.getByText(/Google Calendar is offline/)).toBeTruthy();
    mockState.calendarEvents[0]!.googleEventId = "previously-synced-event";

    fireEvent.click(screen.getByRole("button", { name: "Edit event Offline appointment" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Offline appointment edited" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await act(async () => {});
    expect(screen.getByText("Offline appointment edited")).toBeTruthy();
    expect(screen.getByText(/Google Calendar is offline/)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete event Offline appointment edited" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete event" }));
    await act(async () => {});
    expect(screen.queryByText("Offline appointment edited")).toBeNull();
    expect(screen.getByText(/Google Calendar is offline/)).toBeTruthy();
  });

  it("keeps imported Google events outside Daymark edit and delete controls", async () => {
    const date = localDateOffset(0);
    mockState.calendarEvents.push({
      id: "google-imported-event",
      title: "Google-owned event",
      details: null,
      location: null,
      startAt: new Date(`${date}T13:00:00`).toISOString(),
      endAt: new Date(`${date}T14:00:00`).toISOString(),
      allDay: false,
      startDate: date,
      endDate: date,
      googleEventId: "remote-google-id",
      source: "google",
      synced: true,
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));

    expect(screen.getByText("Google-owned event")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit event Google-owned event" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete event Google-owned event" })).toBeNull();
  });

  it("keeps a local event visible when a newer Google edit wins a delete conflict", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Conflicted appointment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});
    mockState.calendarEventDeleteResult = {
      deleted: false,
      remoteEvent: true,
      synced: true,
      syncError: "A newer Google Calendar change was kept.",
    };

    fireEvent.click(screen.getByRole("button", { name: "Delete event Conflicted appointment" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete event" }));
    await act(async () => {});

    expect(screen.getByText("Conflicted appointment")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "A newer Google Calendar change was kept.",
    );
  });

  it("refreshes a created event using the current date range after navigation during creation", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    const createGate = deferred<void>();
    mockState.calendarCreateGate = createGate.promise;

    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Delayed event" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});
    const callsBeforeCreateCompletes = invokeMock.mock.calls
      .filter(([command]) => command === "calendar_events_list")
      .map(([, args]) => args as MockArgs);
    const visibleRange = callsBeforeCreateCompletes[callsBeforeCreateCompletes.length - 1];

    await act(async () => {
      createGate.resolve();
      await createGate.promise;
    });
    await act(async () => {});

    const callsAfterCreateCompletes = invokeMock.mock.calls
      .filter(([command]) => command === "calendar_events_list")
      .map(([, args]) => args as MockArgs);
    const refreshedRange = callsAfterCreateCompletes[callsAfterCreateCompletes.length - 1];
    expect(refreshedRange).toMatchObject({
      startDate: visibleRange?.startDate,
      endDate: visibleRange?.endDate,
    });
    expect(screen.queryByText(/calendar list could not refresh/)).toBeNull();
  });

  it("refreshes synced events using the current date range after navigation during sync", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    const syncGate = deferred<void>();
    mockState.calendarSyncGate = syncGate.promise;

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});
    const callsBeforeSyncCompletes = invokeMock.mock.calls
      .filter(([command]) => command === "calendar_events_list")
      .map(([, args]) => args as MockArgs);
    const visibleRange = callsBeforeSyncCompletes[callsBeforeSyncCompletes.length - 1];

    await act(async () => {
      syncGate.resolve();
      await syncGate.promise;
    });
    await act(async () => {});

    const callsAfterSyncCompletes = invokeMock.mock.calls
      .filter(([command]) => command === "calendar_events_list")
      .map(([, args]) => args as MockArgs);
    const refreshedRange = callsAfterSyncCompletes[callsAfterSyncCompletes.length - 1];
    expect(refreshedRange).toMatchObject({
      startDate: visibleRange?.startDate,
      endDate: visibleRange?.endDate,
    });
    expect(screen.queryByText(/Planner could not refresh/)).toBeNull();
  });

  it("does not report a refresh failure when navigation supersedes the sync refresh", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    const listGate = deferred<void>();
    mockState.calendarEventsListGate = listGate.promise;

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});

    await act(async () => {
      listGate.resolve();
      await listGate.promise;
    });
    await act(async () => {});

    expect(screen.queryByText(/Planner could not refresh/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores a rejected stale calendar refresh after navigation", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: /^Day$/ }));
    await act(async () => {});

    const listCalls = invokeMock.mock.calls
      .filter(([command]) => command === "calendar_events_list")
      .map(([, args]) => args as MockArgs);
    const staleRange = listCalls[listCalls.length - 1];
    const nextDate = localDateOffset(1);
    mockState.calendarEvents.push({
      id: "next-day-event",
      title: "Next day calendar event",
      details: null,
      location: null,
      startAt: new Date(`${nextDate}T12:00:00`).toISOString(),
      endAt: new Date(`${nextDate}T13:00:00`).toISOString(),
      allDay: false,
      startDate: nextDate,
      endDate: nextDate,
      googleEventId: "next-day-google-event",
      source: "google",
      synced: true,
    });

    const staleRefresh = deferred<void>();
    const staleRefreshStarted = deferred<void>();
    mockState.calendarEventsListHandler = async (args) => {
      if (args?.startDate === staleRange?.startDate && args?.endDate === staleRange?.endDate) {
        staleRefreshStarted.resolve();
        await staleRefresh.promise;
        throw new Error("Stale range refresh failed");
      }
      return mockState.calendarEvents.filter(
        (event) =>
          String(event.startDate) < String(args?.endDate) &&
          String(event.endDate) >= String(args?.startDate),
      );
    };

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {
      await staleRefreshStarted.promise;
    });

    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    await act(async () => {});
    expect(screen.getByText("Next day calendar event")).toBeTruthy();

    await act(async () => {
      staleRefresh.reject(new Error("Stale range refresh failed"));
      await staleRefresh.promise.catch(() => {});
    });

    expect(screen.getByText("Next day calendar event")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Planner could not refresh/)).toBeNull();
  });

  it("keeps an event in Daymark and shows the sync error when Google is unavailable", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarEventSyncError = "Google sign-in is required to sync events.";
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Offline study group" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    expect(mockState.calendarEvents).toHaveLength(1);
    expect(mockState.calendarEvents[0]).toMatchObject({
      title: "Offline study group",
      source: "daymark",
      synced: false,
      googleEventId: null,
    });
    expect(screen.getByText("Google sign-in is required to sync events.")).toBeTruthy();
    expect(screen.getByText("Offline study group")).toBeTruthy();
    expect(screen.getByText("Pending")).toBeTruthy();
  });

  it("reloads imported events after a partial sync failure and keeps the sync error visible", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    mockState.calendarSyncFailure = "Google event push failed after import";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});

    expect(screen.getByText("Imported from Google")).toBeTruthy();
    expect(
      screen
        .getAllByRole("alert")
        .some((alert) => alert.textContent?.includes("Google event push failed after import")),
    ).toBe(true);
  });

  it("keeps the sync error visible if the post-failure calendar refresh also fails", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    mockState.calendarSyncFailure = "Google event push failed after import";
    mockState.calendarEventsListFailure = "Calendar refresh failed";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});

    const alerts = screen.getAllByRole("alert");
    expect(
      alerts.some((alert) => alert.textContent?.includes("Google event push failed after import")),
    ).toBe(true);
    expect(alerts.some((alert) => alert.textContent?.includes("Calendar refresh failed"))).toBe(
      true,
    );
  });

  it("keeps a locally created event visible without claiming a completed sync when refresh fails", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarEventsListFailure = "Calendar refresh failed";
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Local event while offline" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await act(async () => {});

    expect(mockState.calendarEvents).toHaveLength(1);
    expect(screen.getByText("Local event while offline")).toBeTruthy();
    expect(
      screen.getByText(
        "Event saved in Daymark, but the calendar list could not refresh; Google sync status may be out of date.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Event added to Daymark and Google Calendar.")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Could not load calendar events");
  });

  it("does not show a sync-success message when the post-sync event refresh fails", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarEventsListFailure = "Calendar refresh failed";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});

    expect(
      screen.getByText(
        "Google Calendar sync may have completed, but the Planner could not refresh the event list. Try syncing again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Synced 1 Google event.")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Could not load calendar events");
  });

  it("clears a calendar-load error after a later successful fetch", async () => {
    isTauriMock.mockReturnValue(true);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarEventsListFailure = "Calendar is offline";

    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("Could not load calendar events");

    mockState.calendarEventsListFailure = null;
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers an in-Planner reconnect action after Google auth expires", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Reconnect Google Calendar" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));
    await act(async () => {});

    expect(invokeMock).toHaveBeenCalledWith("google_calendar_connect", {
      clientId: "daymark-test.apps.googleusercontent.com",
    });
    expect(screen.getByText("Google Calendar reconnected. Syncing your events now.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reconnect Google Calendar" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Sync Google Calendar" }),
    );
  });

  it("announces while Google sign-in is opening", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";
    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});

    const connectGate = deferred<void>();
    mockState.googleConnectGate = connectGate.promise;
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));

    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent === "Opening Google sign-in…"),
    ).toBe(true);
    await act(async () => {
      connectGate.resolve();
      await connectGate.promise;
    });
  });

  it("keeps the reconnect action when Google still reports reconnect required", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    mockState.googleConnectStatus = {
      connected: true,
      expiresAt: Date.now() + 60_000,
      needsReconnect: true,
    };
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));
    await act(async () => {});

    expect(screen.getByRole("button", { name: "Reconnect Google Calendar" })).toBeTruthy();
    expect(
      screen.getByText("Google Calendar still needs reconnection. Try reconnecting again."),
    ).toBeTruthy();
    expect(
      screen.queryByText("Google Calendar reconnected. Sync again to finish updating events."),
    ).toBeNull();
  });

  it("keeps reconnect failure visible without reporting success", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    mockState.googleConnectFailure = "OAuth browser could not be opened.";
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));
    await act(async () => {});

    expect(screen.getByRole("alert").textContent).toContain("OAuth browser could not be opened.");
    expect(screen.getByRole("button", { name: "Reconnect Google Calendar" })).toBeTruthy();
    expect(
      screen.queryByText("Google Calendar reconnected. Sync again to finish updating events."),
    ).toBeNull();
  });

  it("asks to connect again when Google reconnect returns connected false", async () => {
    isTauriMock.mockReturnValue(true);
    vi.stubEnv("VITE_GOOGLE_CALENDAR_CLIENT_ID", "daymark-test.apps.googleusercontent.com");
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    mockState.calendarSyncFailure =
      "Google sign-in expired or was revoked. Reconnect your account.";

    fireEvent.click(screen.getByRole("button", { name: "Sync Google Calendar" }));
    await act(async () => {});
    mockState.googleConnectStatus = {
      connected: false,
      expiresAt: null,
      needsReconnect: false,
    };
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google Calendar" }));
    await act(async () => {});

    expect(
      screen.getByText("Google Calendar was not connected. Try connecting again."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect Google Calendar" })).toBeTruthy();
    expect(
      screen.queryByText("Google Calendar reconnected. Sync again to finish updating events."),
    ).toBeNull();
  });

  it("rejects a calendar event whose end is not after its start", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event name" }), {
      target: { value: "Invalid event" },
    });
    const [start, end] = screen.getAllByLabelText(/^(Starts|Ends)/);
    fireEvent.change(start, { target: { value: "2026-12-01T10:00" } });
    fireEvent.change(end, { target: { value: "2026-12-01T09:00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create event" }).closest("form")!);
    expect(screen.getByRole("alert").textContent).toContain(
      "The event end time must be after its start time.",
    );
    expect(invokeMock.mock.calls.some(([command]) => command === "calendar_event_create")).toBe(
      false,
    );
  });

  it("shows the timed mood dialog, activity choices, and the equal-score marker", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    fireEvent.click(screen.getByRole("button", { name: "09:00, not logged" }));
    expect(screen.getByRole("heading", { name: "09:00 check-in" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Mood score" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /7.*Bright/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Focused work" }));
    const energy = screen.getByRole("radiogroup", { name: "Energy score" });
    fireEvent.click(within(energy).getByRole("radio", { name: /7.*Active/ }));
    const rangeCallsBeforeSave = invokeMock.mock.calls.filter(
      ([command]) => command === "mood_entries_list_range",
    ).length;
    fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
    await act(async () => {});
    const overlap = document.querySelector(".mood-point-overlap");
    expect(overlap).toBeTruthy();
    expect(overlap?.querySelector("circle.mood-point-overlap-ring")).toBeTruthy();
    expect(overlap?.querySelector("rect.mood-point-overlap-core")).toBeTruthy();
    expect(
      invokeMock.mock.calls.filter(([command]) => command === "mood_entries_list_range").length,
    ).toBeGreaterThan(rangeCallsBeforeSave);
  });

  it("keeps separate thought, moment, and reminder captures and completes a reminder", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    const composer = screen.getByRole("textbox", { name: "Add a thought" });
    fireEvent.change(composer, { target: { value: "A thought" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Moment" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Add a moment" }), {
      target: { value: "A moment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Reminder" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Add a reminder" }), {
      target: { value: "A reminder" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await act(async () => {});
    expect(screen.getByText("A thought")).toBeTruthy();
    expect(screen.getByText("A moment")).toBeTruthy();
    const reminder = screen.getByRole("checkbox", { name: "Complete A reminder" });
    fireEvent.click(reminder);
    await act(async () => {});
    expect(
      (screen.getByRole("checkbox", { name: "Complete A reminder" }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("uses the journal prompt to fill the draft without saving it", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    fireEvent.click(screen.getByRole("button", { name: "Use prompt" }));
    expect(
      (screen.getByRole("textbox", { name: "Daily journal entry" }) as HTMLTextAreaElement).value,
    ).toContain("What felt worth keeping from today?");
    expect(invokeMock.mock.calls.some(([command]) => command === "journal_entry_upsert")).toBe(
      false,
    );
  });

  it("adds a journal capture to the selected date rather than today", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    await act(async () => {});
    const composer = screen.getByRole("textbox", { name: "Add a thought" });
    fireEvent.change(composer, { target: { value: "Yesterday's note" } });
    fireEvent.click(within(composer.closest("form")!).getByRole("button", { name: "Add" }));
    await act(async () => {});
    const createCall = invokeMock.mock.calls.find(
      ([command]) => command === "daily_capture_create",
    );
    expect(createCall?.[1]?.input.date).toBe(localDateOffset(-1));
    expect(screen.getByText("Yesterday's note")).toBeTruthy();
  });

  it("announces the selected journal date and Planner calendar period", async () => {
    await renderReadyApp();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    const dateNavigation = screen.getByLabelText("Date navigation");
    const dateAnnouncement = dateNavigation.querySelector('[aria-live="polite"]');
    expect(dateAnnouncement?.getAttribute("aria-atomic")).toBe("true");
    const currentDateLabel = dateAnnouncement?.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    await act(async () => {});
    expect(dateAnnouncement?.textContent).not.toBe(currentDateLabel);

    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("tab", { name: "Focus" }));
    const periodAnnouncement = document.querySelector(
      ".planner-month-nav strong",
    ) as HTMLElement | null;
    expect(periodAnnouncement).toBeTruthy();
    expect(periodAnnouncement?.getAttribute("aria-live")).toBe("polite");
    expect(periodAnnouncement?.getAttribute("aria-atomic")).toBe("true");
    const currentPeriod = periodAnnouncement?.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await act(async () => {});
    expect(periodAnnouncement?.textContent).not.toBe(currentPeriod);
  });
});
