ALTER TABLE habits ADD COLUMN starts_on TEXT;
ALTER TABLE habits ADD COLUMN ends_on TEXT;
ALTER TABLE habits ADD COLUMN archived_at TEXT;
UPDATE habits SET starts_on = substr(created_at, 1, 10) WHERE starts_on IS NULL;
CREATE INDEX IF NOT EXISTS idx_habits_schedule ON habits(starts_on, ends_on, archived_at);
