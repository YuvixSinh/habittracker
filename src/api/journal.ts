import { invoke } from "@tauri-apps/api/core";
import type { JournalEntry } from "../types/models";

export const MAX_JOURNAL_CHARS = 100_000;

export function validateJournalDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    throw new Error("Enter a valid local date.");
  }
  return date;
}

export function validateJournalContent(content: string): string {
  if (Array.from(content).length > MAX_JOURNAL_CHARS)
    throw new Error("Journal entries must be 100,000 characters or fewer.");
  return content;
}

export const journalApi = {
  get: (date: string) =>
    invoke<JournalEntry | null>("journal_entry_get", { date: validateJournalDate(date) }),
  save: (date: string, content: string) =>
    invoke<JournalEntry>("journal_entry_upsert", {
      input: { date: validateJournalDate(date), content: validateJournalContent(content) },
    }),
  remove: (date: string) =>
    invoke<void>("journal_entry_delete", { date: validateJournalDate(date) }),
};
