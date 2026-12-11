CREATE TABLE IF NOT EXISTS mood_entries (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL CHECK(length(date) = 10),
  hour INTEGER NOT NULL CHECK(hour BETWEEN 0 AND 23),
  mood INTEGER NOT NULL CHECK(mood BETWEEN 1 AND 10),
  energy INTEGER NOT NULL CHECK(energy BETWEEN 1 AND 10),
  note TEXT CHECK(note IS NULL OR length(note) <= 500),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(date, hour)
);

CREATE INDEX IF NOT EXISTS idx_mood_entries_date ON mood_entries(date, hour);
