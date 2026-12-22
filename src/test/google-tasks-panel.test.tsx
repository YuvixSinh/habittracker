import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { GoogleTask, GoogleTaskList } from "../api/googleTasks";
import { GoogleTasksPanel } from "../components/GoogleTasksPanel";
import type { TodoItem } from "../types/models";

let groups: GoogleTaskList[] = [];
let linkedEvents: Array<Record<string, unknown>> = [];
const tasksChanged = vi.fn<(tasks: TodoItem[]) => void>();
const loadingChanged = vi.fn<(loading: boolean) => void>();
const failedChanged = vi.fn<(failed: boolean) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  groups = [{ id: "inbox", title: "Inbox", tasks: [] }];
  linkedEvents = [];
  invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (command === "google_tasks_snapshot") return { taskLists: groups };
    if (command === "calendar_events_for_linked_tasks") {
      const taskIds = args?.taskIds;
      if (!Array.isArray(taskIds)) return [];
      return linkedEvents.filter((event) => taskIds.includes(String(event.todoId)));
    }
    if (command === "google_task_list_create") {
      const group = { id: "university", title: args?.title as string, tasks: [] };
      groups.push(group);
      return group;
    }
    if (command === "google_task_create") {
      const task: GoogleTask = {
        id: "essay",
        title: args?.title as string,
        notes: args?.notes as string | null,
        due: `${args?.due as string}T00:00:00.000Z`,
        completed: false,
      };
      const group = groups.find((entry) => entry.id === args?.taskListId)!;
      group.tasks.push(task);
      return task;
    }
    if (command === "calendar_event_create") {
      const input = args?.input as Record<string, unknown>;
      const event = {
        id: "scheduled-essay",
        todoId: input.todoId,
        title: input.title,
        details: input.details,
        location: null,
        startAt: input.startAt,
        endAt: input.endAt,
        startDate: String(input.startAt).slice(0, 10),
        endDate: String(input.endAt).slice(0, 10),
        allDay: false,
        googleEventId: "google-scheduled-essay",
        source: "daymark",
        synced: true,
      };
      linkedEvents.push(event);
      return { event, synced: true, syncError: null };
    }
    if (command === "google_task_set_completed") {
      const group = groups.find((entry) => entry.id === args?.taskListId)!;
      const task = group.tasks.find((entry) => entry.id === args?.taskId)!;
      task.completed = args?.completed as boolean;
    }
    return undefined;
  });
});

afterEach(cleanup);

describe("GoogleTasksPanel", () => {
  it("keeps a task in place when Google reorders completed tasks", async () => {
    groups[0].tasks = [
      { id: "first", title: "First task", notes: null, completed: false },
      { id: "second", title: "Second task", notes: null, completed: false },
    ];
    const original = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      const result = await original(command, args);
      if (command === "google_task_set_completed") groups[0].tasks.reverse();
      return result;
    });
    render(<GoogleTasksPanel connected selectedDate="2026-12-13" onTasksChange={tasksChanged} />);
    const second = await screen.findByRole("checkbox", { name: "Complete Second task" });
    expect(second.closest("li")?.classList.contains("task-entering")).toBe(false);
    fireEvent.click(second);
    await screen.findByRole("checkbox", { name: "Reopen Second task" });
    await waitFor(() => expect((second as HTMLInputElement).disabled).toBe(false));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("google_task_set_completed", {
        taskListId: "inbox",
        taskId: "second",
        completed: true,
      }),
    );
    expect(screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual([
      "Complete First task",
      "Reopen Second task",
    ]);
    expect(screen.getByRole("checkbox", { name: "Reopen Second task" })).toBe(second);
    fireEvent.click(second);
    await waitFor(() => expect((second as HTMLInputElement).disabled).toBe(false));
    expect(invokeMock).toHaveBeenCalledWith("google_task_set_completed", {
      taskListId: "inbox",
      taskId: "second",
      completed: false,
    });
    expect(screen.getByRole("checkbox", { name: "Complete Second task" })).toBe(second);
    expect(second.nextElementSibling?.querySelector("svg path")).toBeTruthy();
    expect(screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual([
      "Complete First task",
      "Complete Second task",
    ]);
  });

  it("restores the checkbox if saving completion fails", async () => {
    groups[0].tasks = [{ id: "first", title: "First task", notes: null, completed: false }];
    const original = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "google_task_set_completed") throw new Error("Save failed");
      return original(command, args);
    });
    render(<GoogleTasksPanel connected selectedDate="2026-12-13" onTasksChange={tasksChanged} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Complete First task" }));
    await screen.findByText("Save failed");
    expect(
      (screen.getByRole("checkbox", { name: "Complete First task" }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("uses one connected task group view to create groups, dated tasks, and completion updates", async () => {
    render(
      <GoogleTasksPanel
        connected
        selectedDate="2026-12-13"
        onTasksChange={tasksChanged}
        onLoadingChange={loadingChanged}
        onFailureChange={failedChanged}
      />,
    );

    await waitFor(() => expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New group" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New task group" }), {
      target: { value: "University" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Task group" }).textContent).toContain(
        "University",
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(await screen.findByRole("dialog", { name: "Add to University" })).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Task name" }), {
      target: { value: "Write essay" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Task details" }), {
      target: { value: "Draft an introduction" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(screen.getByText("Write essay")).toBeTruthy());
    await waitFor(() =>
      expect(
        screen.getByText("Write essay").closest("li")?.classList.contains("task-entering"),
      ).toBe(true),
    );
    expect(invokeMock).toHaveBeenCalledWith("google_task_create", {
      taskListId: "university",
      title: "Write essay",
      notes: "Draft an introduction",
      due: "2026-12-13",
    });
    expect(tasksChanged.mock.calls.at(-1)?.[0]).toEqual([
      expect.objectContaining({
        id: "google:university:essay",
        date: "2026-12-13",
        title: "Write essay",
        completed: false,
      }),
    ]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Complete Write essay" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("google_task_set_completed", {
        taskListId: "university",
        taskId: "essay",
        completed: true,
      }),
    );
    expect(failedChanged).toHaveBeenLastCalledWith(false);
    expect(loadingChanged).toHaveBeenLastCalledWith(false);
  });

  it("closes the task form from its backdrop", async () => {
    render(
      <GoogleTasksPanel
        connected
        selectedDate="2026-12-13"
        onTasksChange={tasksChanged}
        onLoadingChange={loadingChanged}
        onFailureChange={failedChanged}
      />,
    );

    await screen.findByRole("heading", { name: "Tasks" });
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(await screen.findByRole("dialog", { name: "Add to Inbox" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss task dialog" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not render a second Google task list while the account is disconnected", () => {
    const { container } = render(
      <GoogleTasksPanel
        connected={false}
        selectedDate="2026-12-13"
        onTasksChange={tasksChanged}
        onLoadingChange={loadingChanged}
        onFailureChange={failedChanged}
      />,
    );
    expect(container.firstChild).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("mirrors an optional task time as a linked synced calendar event", async () => {
    render(
      <GoogleTasksPanel
        connected
        selectedDate="2026-12-13"
        onTasksChange={tasksChanged}
        onCalendarChange={vi.fn()}
        onLoadingChange={loadingChanged}
        onFailureChange={failedChanged}
      />,
    );

    await screen.findByRole("heading", { name: "Tasks" });
    expect(screen.queryByLabelText("Task start time")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Task name" }), {
      target: { value: "Write essay" },
    });
    fireEvent.change(screen.getByLabelText("Task start time"), {
      target: { value: "09:00" },
    });
    fireEvent.change(screen.getByLabelText("Task end time"), {
      target: { value: "10:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "calendar_event_create",
        expect.objectContaining({
          input: expect.objectContaining({
            title: "Write essay",
            todoId: "google:inbox:essay",
          }),
        }),
      ),
    );
    expect(linkedEvents).toHaveLength(1);
    expect(linkedEvents[0].todoId).toBe("google:inbox:essay");
  });
});
