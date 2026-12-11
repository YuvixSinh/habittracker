CREATE TABLE IF NOT EXISTS todo_items (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL CHECK(length(date) = 10),
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_todo_items_date ON todo_items(date, created_at);
