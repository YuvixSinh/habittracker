import type { MoodEntry } from "../types/models";

export type ActivityMoodInput = Pick<MoodEntry, "date" | "mood" | "activity">;

export type ActivityMoodComparison = {
  activity: string;
  loggedAverageMood: number;
  unloggedAverageMood: number;
  loggedDays: number;
  unloggedDays: number;
};

const MINIMUM_DAYS_PER_GROUP = 3;

/**
 * Compare average mood on recorded days with and without each activity.
 * Each date contributes once per group, regardless of the number of check-ins that day.
 */
export function calculateActivityMoodInsights(
  entries: readonly ActivityMoodInput[],
): ActivityMoodComparison[] {
  const dailyMood = new Map<string, { total: number; count: number }>();
  const activityLabels = new Map<string, string>();
  const activityDays = new Map<string, Set<string>>();

  for (const entry of entries) {
    if (!isDateKey(entry.date) || !Number.isFinite(entry.mood) || entry.mood < 1 || entry.mood > 10)
      continue;

    const day = dailyMood.get(entry.date) ?? { total: 0, count: 0 };
    day.total += entry.mood;
    day.count += 1;
    dailyMood.set(entry.date, day);

    const label = entry.activity?.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (!activityLabels.has(key)) activityLabels.set(key, label);
    const dates = activityDays.get(key) ?? new Set<string>();
    dates.add(entry.date);
    activityDays.set(key, dates);
  }

  if (dailyMood.size < MINIMUM_DAYS_PER_GROUP * 2) return [];

  const comparisons: ActivityMoodComparison[] = [];
  for (const [key, datesWithActivity] of activityDays) {
    const withActivity: number[] = [];
    const withoutActivity: number[] = [];

    for (const [date, mood] of dailyMood) {
      const averageForDay = mood.total / mood.count;
      (datesWithActivity.has(date) ? withActivity : withoutActivity).push(averageForDay);
    }

    if (
      withActivity.length < MINIMUM_DAYS_PER_GROUP ||
      withoutActivity.length < MINIMUM_DAYS_PER_GROUP
    )
      continue;

    comparisons.push({
      activity: activityLabels.get(key) ?? key,
      loggedAverageMood: roundToOneDecimal(average(withActivity)),
      unloggedAverageMood: roundToOneDecimal(average(withoutActivity)),
      loggedDays: withActivity.length,
      unloggedDays: withoutActivity.length,
    });
  }

  return comparisons.sort(
    (left, right) =>
      right.loggedDays - left.loggedDays || left.activity.localeCompare(right.activity),
  );
}

function average(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function isDateKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() + 1 === Number(month) &&
    parsed.getUTCDate() === Number(day)
  );
}
