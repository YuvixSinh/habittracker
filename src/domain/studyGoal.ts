import { formatLocalDate, parseLocalDate, shiftLocalDate } from "./dates";
import { type StudySession, studySessionSliceForDate } from "./studySessions";

export const WEEKLY_STUDY_GOAL_STORAGE_KEY = "daymark.study-goal.weekly.v1";
export const DAILY_STUDY_GOAL_STORAGE_KEY = "daymark.study-goal.daily.v1";
export const MAX_WEEKLY_STUDY_GOAL_MINUTES = 10_080;
export const MAX_DAILY_STUDY_GOAL_MINUTES = 1_440;

export function normalizeDailyStudyGoalMinutes(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_DAILY_STUDY_GOAL_MINUTES
    ? value
    : null;
}

export function loadDailyStudyGoalMinutes(): number | null {
  try {
    const saved = localStorage.getItem(DAILY_STUDY_GOAL_STORAGE_KEY);
    return saved === null ? null : normalizeDailyStudyGoalMinutes(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function saveDailyStudyGoalMinutes(minutes: number): boolean {
  const normalized = normalizeDailyStudyGoalMinutes(minutes);
  if (normalized === null) return false;
  try {
    localStorage.setItem(DAILY_STUDY_GOAL_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function clearDailyStudyGoal(): boolean {
  try {
    localStorage.removeItem(DAILY_STUDY_GOAL_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export type WeeklyStudyRange = {
  startDate: string;
  endDate: string;
  days: string[];
};

/** Returns the current Monday-to-date range using local calendar dates. */
export function getWeeklyStudyRange(today: Date): WeeklyStudyRange {
  const endDate = formatLocalDate(today);
  const localToday =
    parseLocalDate(endDate) ?? new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = shiftLocalDate(localToday, -((localToday.getDay() + 6) % 7));
  const days: string[] = [];
  for (let date = start; formatLocalDate(date) <= endDate; date = shiftLocalDate(date, 1)) {
    days.push(formatLocalDate(date));
  }
  return { startDate: formatLocalDate(start), endDate, days };
}

/** Counts only the portion of each study session that falls on Monday through today. */
export function calculateWeeklyStudySeconds(today: Date, sessions: readonly StudySession[]) {
  const { days } = getWeeklyStudyRange(today);
  let total = 0;
  for (const session of sessions) {
    for (const date of days) {
      const slice = studySessionSliceForDate(session, date);
      if (slice && slice.durationSeconds > 0) total += slice.durationSeconds;
    }
  }
  return total;
}

export function normalizeWeeklyStudyGoalMinutes(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_WEEKLY_STUDY_GOAL_MINUTES
    ? value
    : null;
}

export function loadWeeklyStudyGoalMinutes(): number | null {
  try {
    const saved = localStorage.getItem(WEEKLY_STUDY_GOAL_STORAGE_KEY);
    return saved === null ? null : normalizeWeeklyStudyGoalMinutes(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function saveWeeklyStudyGoalMinutes(minutes: number): boolean {
  const normalized = normalizeWeeklyStudyGoalMinutes(minutes);
  if (normalized === null) return false;
  try {
    localStorage.setItem(WEEKLY_STUDY_GOAL_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function clearWeeklyStudyGoal(): boolean {
  try {
    localStorage.removeItem(WEEKLY_STUDY_GOAL_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
