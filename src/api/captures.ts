import { invoke } from "@tauri-apps/api/core";
import type { DailyCapture } from "../types/models";

function validateDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
}
export const capturesApi = {
  list: (date: string) => {
    validateDate(date);
    return invoke<DailyCapture[]>("daily_captures_list", { date });
  },
  create: (date: string, kind: DailyCapture["kind"], content: string) => {
    validateDate(date);
    const clean = content.trim();
    if (!clean || clean.length > 500)
      throw new Error("Capture must be between 1 and 500 characters.");
    return invoke<DailyCapture>("daily_capture_create", { input: { date, kind, content: clean } });
  },
  update: (id: string, changes: { content?: string; completed?: boolean }) =>
    invoke<DailyCapture>("daily_capture_update", { input: { id, ...changes } }),
  remove: (id: string) => invoke<void>("daily_capture_delete", { id }),
};
