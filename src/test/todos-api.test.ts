import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { TODO_ITEMS_CHANGED_EVENT, todosApi } from "../api/todos";

const task = {
  id: "task-1",
  date: "2026-12-11",
  title: "Read",
  details: null,
  completed: false,
  createdAt: "2026-12-11T09:00:00.000Z",
  updatedAt: "2026-12-11T09:00:00.000Z",
};

beforeEach(() => invokeMock.mockReset());

afterEach(() => {
  vi.clearAllMocks();
});

describe("todo mutation change signal", () => {
  it("dispatches the named event once after each successful mutation", async () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "todo_item_delete" ? undefined : task,
    );
    const listener = vi.fn();
    window.addEventListener(TODO_ITEMS_CHANGED_EVENT, listener);

    try {
      await expect(todosApi.create(task.date, "  Read  ")).resolves.toEqual(task);
      expect(listener).toHaveBeenCalledTimes(1);
      await expect(todosApi.update(task.id, { completed: true })).resolves.toEqual(task);
      expect(listener).toHaveBeenCalledTimes(2);
      await expect(todosApi.remove(task.id)).resolves.toBeUndefined();
      expect(listener).toHaveBeenCalledTimes(3);
      expect(invokeMock.mock.calls.map(([command]) => command)).toEqual([
        "todo_item_create",
        "todo_item_update",
        "todo_item_delete",
      ]);
    } finally {
      window.removeEventListener(TODO_ITEMS_CHANGED_EVENT, listener);
    }
  });

  it("accepts a strict ISO destination date when moving a task", async () => {
    invokeMock.mockResolvedValue({ ...task, date: "2026-12-12" });

    await expect(todosApi.update(task.id, { date: "2026-12-12" })).resolves.toMatchObject({
      date: "2026-12-12",
    });
    expect(invokeMock).toHaveBeenCalledWith("todo_item_update", {
      input: { id: task.id, date: "2026-12-12" },
    });
    expect(() => todosApi.update(task.id, { date: "2026-02-30" })).toThrow(
      "Date must use YYYY-MM-DD format.",
    );
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("does not signal for reads or input validation failures", async () => {
    invokeMock.mockResolvedValue([task]);
    const listener = vi.fn();
    window.addEventListener(TODO_ITEMS_CHANGED_EVENT, listener);

    try {
      await todosApi.list(task.date);
      expect(() => todosApi.create(task.date, "   ")).toThrow(
        "Task must be between 1 and 160 characters.",
      );
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(TODO_ITEMS_CHANGED_EVENT, listener);
    }
  });

  it("does not signal for reads", async () => {
    invokeMock.mockResolvedValue([task]);
    const listener = vi.fn();
    window.addEventListener(TODO_ITEMS_CHANGED_EVENT, listener);

    try {
      await expect(todosApi.list(task.date)).resolves.toEqual([task]);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(TODO_ITEMS_CHANGED_EVENT, listener);
    }
  });
});
