export type Habit = {
  id: string;
  name: string;
  target: number | null;
  unit: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
  startsOn: string;
  endsOn: string | null;
  archivedAt: string | null;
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
  startsOn?: string;
  endsOn?: string | null;
};
export type MoodEntry = {
  id: string;
  date: string;
  hour: number;
  mood: number;
  energy: number;
  note: string | null;
  activity: string | null;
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

export type TodoItem = {
  id: string;
  date: string;
  title: string;
  details: string | null;
  startTime?: string | null;
  endTime?: string | null;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CalendarEvent = {
  id: string;
  todoId?: string | null;
  title: string;
  details: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  googleEventId: string | null;
  source: "daymark" | "google";
  synced: boolean;
};

export type DailyCapture = {
  id: string;
  date: string;
  kind: "thought" | "moment" | "reminder";
  content: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
};
