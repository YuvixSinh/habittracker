export type Habit = {
  id: string;
  name: string;
  target: number | null;
  unit: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
};
export type HabitEntry = {
  id: string;
  habitId: string;
  date: string;
  completed: boolean;
  value: number | null;
  updatedAt: string;
};
export type HabitInput = {
  name: string;
  target: number | null;
  unit: string | null;
  color: string;
};
export type MoodEntry = {
  id: string;
  date: string;
  hour: number;
  mood: number;
  energy: number;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};
export type JournalEntry = {
  id: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};
