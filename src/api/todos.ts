import { invoke } from "@tauri-apps/api/core";
import { parseLocalDate } from "../domain/dates";
import type { TodoItem } from "../types/models";

export const TODO_ITEMS_CHANGED_EVENT = "daymark:todo-items-changed";

function validateDate(date: string) {
  if (!parseLocalDate(date)) throw new Error("Date must use YYYY-MM-DD format.");
}

function notifyTodoItemsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TODO_ITEMS_CHANGED_EVENT));
}

export const todosApi = {
  list: (date: string) => {
    validateDate(date);
    return invoke<TodoItem[]>("todo_items_list", { date });
  },
  create: (date: string, title: string, details?: string) => {
    validateDate(date);
    const clean = title.trim();
    if (!clean || clean.length > 160) throw new Error("Task must be between 1 and 160 characters.");
    return invoke<TodoItem>("todo_item_create", {
      input: { date, title: clean, details: details?.trim() || null },
    }).then((task) => {
      notifyTodoItemsChanged();
      return task;
    });
  },
  update: (
    id: string,
    changes: { date?: string; title?: string; details?: string | null; completed?: boolean },
  ) => {
    if (changes.date !== undefined) validateDate(changes.date);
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
