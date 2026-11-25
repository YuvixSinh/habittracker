import { invoke } from "@tauri-apps/api/core";
import type { MoodEntry } from "../types/models";

export type MoodInput = {
  date: string;
  hour: number;
  mood: number;
  energy: number;
  note: string | null;
  activity?: string | null;
};
export function validateMoodDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day)
    throw new Error("Enter a valid local date.");
  return date;
}
export function validateMoodHour(hour: number): number {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23)
    throw new Error("Hour must be from 0 to 23.");
  return hour;
}
export function validateMoodInput(input: MoodInput): MoodInput {
  validateMoodDate(input.date);
  validateMoodHour(input.hour);
  for (const score of [input.mood, input.energy])
    if (!Number.isInteger(score) || score < 1 || score > 10)
      throw new Error("Mood and energy must be whole numbers from 1 to 10.");
  if (input.note !== null && input.note.length > 500)
    throw new Error("Note must be 500 characters or fewer.");
  if (input.activity != null && input.activity.length > 40)
    throw new Error("Activity must be 40 characters or fewer.");
  return { ...input, note: input.note?.trim() || null, activity: input.activity?.trim() || null };
}

export const moodApi = {
  list: (date: string) =>
    invoke<MoodEntry[]>("mood_entries_list", { date: validateMoodDate(date) }),
  listRange: (startDate: string, endDate: string) =>
    invoke<MoodEntry[]>("mood_entries_list_range", {
      startDate: validateMoodDate(startDate),
      endDate: validateMoodDate(endDate),
    }),
  save: (input: MoodInput) =>
    invoke<MoodEntry>("mood_entry_upsert", { input: validateMoodInput(input) }),
  remove: (date: string, hour: number) =>
    invoke<void>("mood_entry_delete", {
      date: validateMoodDate(date),
      hour: validateMoodHour(hour),
    }),
};
