CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
  target REAL CHECK(target IS NULL OR target > 0),
  unit TEXT CHECK(unit IS NULL OR length(unit) <= 24),
  color TEXT NOT NULL DEFAULT '#EFB366',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_entries (
  id TEXT PRIMARY KEY NOT NULL,
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK(length(date) = 10),
  completed INTEGER NOT NULL CHECK(completed IN (0, 1)),
  value REAL,
  updated_at TEXT NOT NULL,
  UNIQUE(habit_id, date)
);

CREATE INDEX IF NOT EXISTS idx_habits_updated ON habits(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_habit_entries_date ON habit_entries(date);
CREATE INDEX IF NOT EXISTS idx_habit_entries_habit_date ON habit_entries(habit_id, date);
