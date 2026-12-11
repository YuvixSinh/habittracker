import type { MoodEntry, TodoItem } from "../types/models";
import { formatLocalDate, parseLocalDate, shiftLocalDate } from "./dates";
import { isHabitComplete } from "./habitCompletion";
import { isHabitActiveOnDate, type MonthEntry, type MonthHabit } from "./monthlyDashboard";
import { type StudySession, studySessionSliceForDate } from "./studySessions";

export type WeeklyReviewInput = {
  habits: readonly MonthHabit[];
  habitEntries: readonly MonthEntry[];
  moodEntries: readonly Pick<MoodEntry, "date" | "mood" | "energy">[];
  tasks: readonly Pick<TodoItem, "date" | "completed">[];
  studySessions: readonly StudySession[];
};

export type WeeklyReviewMetrics = {
  startDate: string;
  endDate: string;
  days: string[];
  habits: { completed: number; total: number; percentage: number | null; hasData: boolean };
  tasks: { completed: number; total: number; percentage: number | null };
  mood: number | null;
  energy: number | null;
  moodCheckIns: number;
  studySeconds: number;
  studySessions: number;
};

/** Summarize the current Monday-to-date week using only the supplied local records. */
export function calculateWeeklyReview(today: Date, input: WeeklyReviewInput): WeeklyReviewMetrics {
  const todayKey = formatLocalDate(today);
  const localToday =
    parseLocalDate(todayKey) ?? new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysSinceMonday = (localToday.getDay() + 6) % 7;
  const start = shiftLocalDate(localToday, -daysSinceMonday);
  const days: string[] = [];
  for (
    let cursor = start;
    formatLocalDate(cursor) <= todayKey;
    cursor = shiftLocalDate(cursor, 1)
  ) {
    days.push(formatLocalDate(cursor));
  }
  const daySet = new Set(days);

  const entryByCell = new Map(
    input.habitEntries
      .filter((entry) => daySet.has(entry.date))
      .map((entry) => [`${entry.habitId}\u0000${entry.date}`, entry]),
  );
  const archivedDateByHabit = new Map(
    input.habits.map((habit) => {
      const archivedAt = habit.archivedAt ? new Date(habit.archivedAt) : null;
      return [
        habit.id,
        archivedAt && Number.isFinite(archivedAt.getTime()) ? formatLocalDate(archivedAt) : null,
      ] as const;
    }),
  );
  let habitCompleted = 0;
  let habitTotal = 0;
  let hasHabitData = false;
  for (const day of days) {
    for (const habit of input.habits) {
      const archivedDate = archivedDateByHabit.get(habit.id) ?? null;
      if (!isHabitActiveOnDate(habit, day) || (archivedDate !== null && day > archivedDate))
        continue;
      habitTotal += 1;
      const entry = entryByCell.get(`${habit.id}\u0000${day}`);
      if (!entry || (habit.target !== null && entry.value === null)) continue;
      hasHabitData = true;
      if (isHabitComplete({ target: habit.target, completed: entry.completed, value: entry.value }))
        habitCompleted += 1;
    }
  }

  const tasks = input.tasks.filter((task) => daySet.has(task.date));
  const completedTasks = tasks.filter((task) => task.completed).length;
  const moodEntries = input.moodEntries.filter((entry) => daySet.has(entry.date));
  const moodAverage = moodEntries.length
    ? Math.round(
        (moodEntries.reduce((sum, entry) => sum + entry.mood, 0) / moodEntries.length) * 10,
      ) / 10
    : null;
  const energyAverage = moodEntries.length
    ? Math.round(
        (moodEntries.reduce((sum, entry) => sum + entry.energy, 0) / moodEntries.length) * 10,
      ) / 10
    : null;

  let studySeconds = 0;
  const sessionIds = new Set<string>();
  for (const session of input.studySessions) {
    for (const day of days) {
      const slice = studySessionSliceForDate(session, day);
      if (!slice || slice.durationSeconds <= 0) continue;
      studySeconds += slice.durationSeconds;
      sessionIds.add(session.id);
    }
  }

  return {
    startDate: formatLocalDate(start),
    endDate: todayKey,
    days,
    habits: {
      completed: habitCompleted,
      total: habitTotal,
      percentage:
        hasHabitData && habitTotal > 0 ? Math.round((habitCompleted / habitTotal) * 100) : null,
      hasData: hasHabitData,
    },
    tasks: {
      completed: completedTasks,
      total: tasks.length,
      percentage: tasks.length ? Math.round((completedTasks / tasks.length) * 100) : null,
    },
    mood: moodAverage,
    energy: energyAverage,
    moodCheckIns: moodEntries.length,
    studySeconds,
    studySessions: sessionIds.size,
  };
}
