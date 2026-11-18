CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL CHECK(length(date) = 10),
  content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(date)
);
