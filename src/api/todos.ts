import { invoke } from "@tauri-apps/api/core";
import { parseLocalDate } from "../domain/dates";
import type { TodoItem } from "../types/models";

export const TODO_ITEMS_CHANGED_EVENT = "daymark:todo-items-changed";

function validateDate(date: string) {
  if (!parseLocalDate(date)) throw new Error("Date must use YYYY-MM-DD format.");
}

function validateSchedule(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  allowOmitted = false,
) {
  if (allowOmitted && startTime === undefined && endTime === undefined) return;
  if (startTime === undefined || endTime === undefined) {
    throw new Error("Add both a start time and an end time, or leave both empty.");
  }
  if (startTime === null && endTime === null) return;
  if (startTime === null || endTime === null) {
    throw new Error("Add both a start time and an end time, or leave both empty.");
  }
  const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (!validTime(startTime) || !validTime(endTime)) {
    throw new Error("Task times must use a valid 24-hour time.");
  }
  if (endTime <= startTime) {
    throw new Error("The task end time must be later than its start time.");
  }
}

function notifyTodoItemsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TODO_ITEMS_CHANGED_EVENT));
}

export const todosApi = {
  list: (date: string) => {
    validateDate(date);
    return invoke<TodoItem[]>("todo_items_list", { date });
  },
  create: (
    date: string,
    title: string,
    details?: string,
    schedule?: { startTime: string | null; endTime: string | null },
  ) => {
    validateDate(date);
    const clean = title.trim();
    if (!clean || clean.length > 160) throw new Error("Task must be between 1 and 160 characters.");
    validateSchedule(schedule?.startTime, schedule?.endTime, schedule === undefined);
    return invoke<TodoItem>("todo_item_create", {
      input: {
        date,
        title: clean,
        details: details?.trim() || null,
        ...(schedule ? { startTime: schedule.startTime, endTime: schedule.endTime } : {}),
      },
    }).then((task) => {
      notifyTodoItemsChanged();
      return task;
    });
  },
  update: (
    id: string,
    changes: {
      date?: string;
      title?: string;
      details?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      completed?: boolean;
    },
  ) => {
    if (changes.date !== undefined) validateDate(changes.date);
    if (changes.startTime !== undefined || changes.endTime !== undefined) {
      validateSchedule(changes.startTime, changes.endTime);
    }
    return invoke<TodoItem>("todo_item_update", { input: { id, ...changes } }).then((task) => {
      notifyTodoItemsChanged();
      return task;
    });
  },
  remove: (id: string) =>
    invoke<void>("todo_item_delete", { id }).then((result) => {
      notifyTodoItemsChanged();
      return result;
    }),
};
