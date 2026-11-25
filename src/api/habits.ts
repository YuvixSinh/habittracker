import { invoke } from "@tauri-apps/api/core";
import type { Habit, HabitEntry, HabitInput } from "../types/models";

function validateInput(input: HabitInput) {
  const name = input.name.trim();
  if (!name || name.length > 80) throw new Error("Habit name must be 1–80 characters.");
  if (input.target !== null && (!Number.isFinite(input.target) || input.target <= 0)) {
    throw new Error("Target must be a positive number.");
  }
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error("Choose a valid habit color.");
  if (input.unit && input.unit.trim().length > 24)
    throw new Error("Unit must be 24 characters or fewer.");
  return { ...input, name, unit: input.unit?.trim() || null };
}

export const habitsApi = {
  list: () => invoke<Habit[]>("habit_list"),
  create: (input: HabitInput) => invoke<Habit>("habit_create", { input: validateInput(input) }),
  update: (id: string, input: HabitInput) =>
    invoke<Habit>("habit_update", { input: { id, ...validateInput(input) } }),
  remove: (id: string) => invoke<void>("habit_delete", { id }),
  restore: (id: string) => invoke<Habit>("habit_restore", { id }),
  archiveExpired: (today: string) => invoke<void>("habit_archive_expired", { today }),
  entries: (startDate: string, endDate: string) =>
    invoke<HabitEntry[]>("habit_entries_list", { startDate, endDate }),
  saveToday: (habitId: string, date: string, completed: boolean, value: number | null) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
    if (value !== null && (!Number.isFinite(value) || value < 0))
      throw new Error("Value must be zero or greater.");
    return invoke<HabitEntry>("habit_entry_save_today", {
      input: { habitId, date, completed, value },
    });
  },
  deleteEntry: (habitId: string, date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
    if (!habitId.trim()) throw new Error("Habit id is required.");
    return invoke<void>("habit_entry_delete", { habitId, date });
  },
};
