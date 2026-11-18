use rusqlite::{Connection, OptionalExtension};

const INITIAL_SCHEMA: &str = include_str!("../../migrations/001_initial.sql");
const MOOD_SCHEMA: &str = include_str!("../../migrations/002_mood_entries.sql");
const JOURNAL_SCHEMA: &str = include_str!("../../migrations/003_journal_entries.sql");

pub fn apply_migrations(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (\
           version INTEGER PRIMARY KEY NOT NULL,\
           applied_at TEXT NOT NULL\
         );",
    )?;

    for (version, schema) in [(1, INITIAL_SCHEMA), (2, MOOD_SCHEMA), (3, JOURNAL_SCHEMA)] {
        let applied: Option<i64> = connection
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = ?1",
                [version],
                |row| row.get(0),
            )
            .optional()?;
        if applied.is_none() {
            let transaction = connection.unchecked_transaction()?;
            transaction.execute_batch(schema)?;
            transaction.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                rusqlite::params![version, chrono::Utc::now().to_rfc3339()],
            )?;
            transaction.commit()?;
        }
    }
    Ok(())
}
