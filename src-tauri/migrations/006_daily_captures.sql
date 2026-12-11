CREATE TABLE IF NOT EXISTS daily_captures (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL CHECK(length(date) = 10),
  kind TEXT NOT NULL CHECK(kind IN ('thought', 'moment', 'reminder')),
  content TEXT NOT NULL CHECK(length(trim(content)) BETWEEN 1 AND 500),
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_daily_captures_date ON daily_captures(date, created_at);
