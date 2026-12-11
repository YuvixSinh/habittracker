import { isHabitComplete } from "./habitCompletion";

export type MonthHabit = {
  id: string;
  name: string;
  target: number | null;
  unit: string | null;
  color: string;
  startsOn?: string;
  endsOn?: string | null;
  archivedAt?: string | null;
};

export function isHabitActiveOnDate(habit: MonthHabit, date: string): boolean {
  return date >= (habit.startsOn ?? "0000-01-01") && (!habit.endsOn || date <= habit.endsOn);
}

export type MonthEntry = {
  habitId: string;
  date: string;
  completed: boolean;
  value: number | null;
};

export type DayCompletion = {
  date: string;
  completed: number;
  total: number;
  percentage: number | null;
};

export function getMonthDates(year: number, monthIndex: number): string[] {
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const month = String(monthIndex + 1).padStart(2, "0");
  return Array.from({ length: days }, (_, index) => {
    return `${String(year).padStart(4, "0")}-${month}-${String(index + 1).padStart(2, "0")}`;
  });
}

export function getElapsedMonthDates(year: number, monthIndex: number, today: Date): string[] {
  const days = getMonthDates(year, monthIndex);
  const todayKey = formatDateParts(today.getFullYear(), today.getMonth(), today.getDate());
  const monthKey = formatDateParts(year, monthIndex, 1);
  const todayMonthKey = formatDateParts(today.getFullYear(), today.getMonth(), 1);
  if (monthKey > todayMonthKey) return [];
  if (monthKey < todayMonthKey) return days;
  return days.filter((date) => date <= todayKey);
}

export function buildMonthGrid(entries: MonthEntry[]): Map<string, MonthEntry> {
  return new Map(entries.map((entry) => [cellKey(entry.habitId, entry.date), entry]));
}

export function getGridEntry(
  grid: Map<string, MonthEntry>,
  habitId: string,
  date: string,
): MonthEntry | undefined {
  return grid.get(cellKey(habitId, date));
}

export function calculateDailyCompletion(
  habits: readonly MonthHabit[],
  entries: readonly MonthEntry[],
  date: string,
): DayCompletion {
  const activeHabits = habits.filter((habit) => isHabitActiveOnDate(habit, date));
  const entriesByHabit = new Map(
    entries
      .filter((entry) => {
        if (entry.date !== date) return false;
        const habit = activeHabits.find((item) => item.id === entry.habitId);
        return habit?.target === null || (habit !== undefined && entry.value !== null);
      })
      .map((entry) => [entry.habitId, entry]),
  );
  const completed = activeHabits.filter((habit) => {
    const entry = entriesByHabit.get(habit.id);
    return entry
      ? isHabitComplete({ ...habit, completed: entry.completed, value: entry.value })
      : false;
  }).length;
  const progress = activeHabits.reduce((sum, habit) => {
    const entry = entriesByHabit.get(habit.id);
    return sum + (entry ? getHabitDailyProgress(habit, entry) : 0);
  }, 0);
  return {
    date,
    completed,
    total: activeHabits.length,
    percentage:
      entriesByHabit.size === 0 || habits.length === 0
        ? null
        : Math.round(progress / activeHabits.length),
  };
}

/** Return a logged habit's progress as 0–100; numeric values count proportionally to target. */
export function getHabitDailyProgress(habit: MonthHabit, entry: MonthEntry): number {
  if (habit.target === null) return entry.completed ? 100 : 0;
  if (entry.value === null || !Number.isFinite(entry.value)) return 0;
  return Math.max(0, Math.min(100, (entry.value / habit.target) * 100));
}

export function calculateHabitMonthCompletion(
  habit: MonthHabit,
  entries: readonly MonthEntry[],
  applicableDates: readonly string[],
) {
  const entryByDate = new Map(
    entries
      .filter(
        (entry) => entry.habitId === habit.id && (habit.target === null || entry.value !== null),
      )
      .map((entry) => [entry.date, entry]),
  );
  const activeDates = applicableDates.filter((date) => isHabitActiveOnDate(habit, date));
  const completed = activeDates.filter((date) => {
    const entry = entryByDate.get(date);
    return entry
      ? isHabitComplete({ ...habit, completed: entry.completed, value: entry.value })
      : false;
  }).length;
  const hasMeaningfulData = activeDates.some((date) => entryByDate.has(date));
  return {
    completed,
    total: activeDates.length,
    percentage:
      !hasMeaningfulData || activeDates.length === 0
        ? null
        : Math.round((completed / activeDates.length) * 100),
  };
}

export function monthSummary(
  habits: readonly MonthHabit[],
  entries: readonly MonthEntry[],
  applicableDates: readonly string[],
) {
  const completedEntries = habits.reduce((sum, habit) => {
    return (
      sum +
      applicableDates.filter((date) => {
        if (!isHabitActiveOnDate(habit, date)) return false;
        const entry = entries.find((item) => item.habitId === habit.id && item.date === date);
        return (
          entry && isHabitComplete({ ...habit, completed: entry.completed, value: entry.value })
        );
      }).length
    );
  }, 0);
  const denominator = habits.reduce(
    (sum, habit) => sum + applicableDates.filter((date) => isHabitActiveOnDate(habit, date)).length,
    0,
  );
  const hasMeaningfulData = entries.some((entry) => {
    if (!applicableDates.includes(entry.date)) return false;
    const habit = habits.find((item) => item.id === entry.habitId);
    return habit?.target === null || (habit !== undefined && entry.value !== null);
  });
  return {
    completedEntries,
    applicableEntries: denominator,
    percentage:
      !hasMeaningfulData || denominator === 0
        ? null
        : Math.round((completedEntries / denominator) * 100),
  };
}

export function formatDateParts(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function cellKey(habitId: string, date: string): string {
  return `${habitId}\u0000${date}`;
}
