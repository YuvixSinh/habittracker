use rusqlite::{Connection, OptionalExtension};

const INITIAL_SCHEMA: &str = include_str!("../../migrations/001_initial.sql");

pub fn apply_migrations(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (\
           version INTEGER PRIMARY KEY NOT NULL,\
           applied_at TEXT NOT NULL\
         );",
    )?;

    let applied: Option<i64> = connection
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = ?1",
            [1],
            |row| row.get(0),
        )
        .optional()?;

    if applied.is_none() {
        let transaction = connection.unchecked_transaction()?;
        transaction.execute_batch(INITIAL_SCHEMA)?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            rusqlite::params![1, chrono::Utc::now().to_rfc3339()],
        )?;
        transaction.commit()?;
    }
    Ok(())
}
