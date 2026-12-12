ALTER TABLE calendar_events ADD COLUMN todo_id TEXT;

CREATE UNIQUE INDEX calendar_events_todo_id_idx
  ON calendar_events(todo_id)
  WHERE todo_id IS NOT NULL;
