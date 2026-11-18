import type { MoodEntry } from "../types/models";

export function moodAverages(entries: Pick<MoodEntry, "mood" | "energy">[]) {
  if (entries.length === 0) return { mood: null, energy: null };
  return {
    mood: entries.reduce((sum, entry) => sum + entry.mood, 0) / entries.length,
    energy: entries.reduce((sum, entry) => sum + entry.energy, 0) / entries.length,
  };
}
