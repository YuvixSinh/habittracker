ALTER TABLE mood_entries ADD COLUMN activity TEXT CHECK(activity IS NULL OR length(activity) <= 40);
