# Data contracts

The frontend calls narrow typed APIs in src/api. Rust validates command inputs before writing to SQLite. Calendar dates use local YYYY-MM-DD strings; timestamps use ISO strings.

Current data areas are habits and habit entries, mood and energy check-ins, journal entries, daily captures, to-do items, and versioned backup records. Entries use unique date or date/hour keys where the product requires one record per time slot. Archived habits keep their history and cannot receive entries outside their tracking period.

Backup imports are versioned and validated before transactional replacement. Future migrations should preserve compatibility with existing backups where practical.
