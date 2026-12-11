import { invoke } from "@tauri-apps/api/core";
import type { TodoItem } from "../types/models";

function validateDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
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
    });
  },
  update: (id: string, changes: { title?: string; details?: string | null; completed?: boolean }) =>
    invoke<TodoItem>("todo_item_update", { input: { id, ...changes } }),
  remove: (id: string) => invoke<void>("todo_item_delete", { id }),
};
