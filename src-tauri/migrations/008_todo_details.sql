ALTER TABLE todo_items ADD COLUMN details TEXT CHECK(details IS NULL OR length(details) <= 2000);
