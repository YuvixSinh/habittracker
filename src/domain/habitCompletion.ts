export type CompletionHabit = { target: number | null; completed: boolean; value: number | null };

export function isHabitComplete(habit: CompletionHabit): boolean {
  return habit.target === null
    ? habit.completed
    : habit.value !== null && habit.value >= habit.target;
}

export function completionSummary(habits: CompletionHabit[]) {
  const completed = habits.filter(isHabitComplete).length;
  return {
    completed,
    total: habits.length,
    percentage: habits.length ? Math.round((completed / habits.length) * 100) : 0,
  };
}
