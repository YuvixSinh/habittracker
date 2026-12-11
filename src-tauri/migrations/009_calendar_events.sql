CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  details TEXT CHECK(details IS NULL OR length(details) <= 2000),
  location TEXT CHECK(location IS NULL OR length(location) <= 300),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0 CHECK(all_day IN (0, 1)),
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  google_event_id TEXT UNIQUE,
  source TEXT NOT NULL CHECK(source IN ('daymark', 'google')),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_synced_at TEXT
);

CREATE INDEX calendar_events_range_idx ON calendar_events(is_deleted, start_ms, end_ms);
CREATE TABLE google_calendar_sync_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  calendar_id TEXT NOT NULL,
  sync_token TEXT,
  updated_at TEXT NOT NULL
);
