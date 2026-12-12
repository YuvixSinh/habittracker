ALTER TABLE todo_items ADD COLUMN start_time TEXT
  CHECK (start_time IS NULL OR (
    length(start_time) = 5
    AND start_time GLOB '[0-2][0-9]:[0-5][0-9]'
    AND CAST(substr(start_time, 1, 2) AS INTEGER) BETWEEN 0 AND 23
  ));

ALTER TABLE todo_items ADD COLUMN end_time TEXT
  CHECK (end_time IS NULL OR (
    length(end_time) = 5
    AND end_time GLOB '[0-2][0-9]:[0-5][0-9]'
    AND CAST(substr(end_time, 1, 2) AS INTEGER) BETWEEN 0 AND 23
  ));

CREATE TRIGGER todo_items_schedule_insert_check
BEFORE INSERT ON todo_items
WHEN (NEW.start_time IS NULL) != (NEW.end_time IS NULL)
  OR (NEW.start_time IS NOT NULL AND NEW.end_time <= NEW.start_time)
BEGIN
  SELECT RAISE(ABORT, 'todo schedule times must be paired and end after start');
END;

CREATE TRIGGER todo_items_schedule_update_check
BEFORE UPDATE OF start_time, end_time ON todo_items
WHEN (NEW.start_time IS NULL) != (NEW.end_time IS NULL)
  OR (NEW.start_time IS NOT NULL AND NEW.end_time <= NEW.start_time)
BEGIN
  SELECT RAISE(ABORT, 'todo schedule times must be paired and end after start');
END;
