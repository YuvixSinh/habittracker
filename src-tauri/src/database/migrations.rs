use rusqlite::{Connection, OptionalExtension};

const INITIAL_SCHEMA: &str = include_str!("../../migrations/001_initial.sql");
const MOOD_SCHEMA: &str = include_str!("../../migrations/002_mood_entries.sql");
const JOURNAL_SCHEMA: &str = include_str!("../../migrations/003_journal_entries.sql");
const MOOD_ACTIVITY_SCHEMA: &str = include_str!("../../migrations/004_mood_activity.sql");
const TODO_ITEMS_SCHEMA: &str = include_str!("../../migrations/005_todo_items.sql");
const DAILY_CAPTURES_SCHEMA: &str = include_str!("../../migrations/006_daily_captures.sql");
const HABIT_SCHEDULE_SCHEMA: &str = include_str!("../../migrations/007_habit_schedule.sql");
const TODO_DETAILS_SCHEMA: &str = include_str!("../../migrations/008_todo_details.sql");
const CALENDAR_EVENTS_SCHEMA: &str = include_str!("../../migrations/009_calendar_events.sql");

pub fn apply_migrations(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (\
           version INTEGER PRIMARY KEY NOT NULL,\
           applied_at TEXT NOT NULL\
         );",
    )?;

    for (version, schema) in [
        (1, INITIAL_SCHEMA),
        (2, MOOD_SCHEMA),
        (3, JOURNAL_SCHEMA),
        (4, MOOD_ACTIVITY_SCHEMA),
        (5, TODO_ITEMS_SCHEMA),
        (6, DAILY_CAPTURES_SCHEMA),
        (7, HABIT_SCHEDULE_SCHEMA),
        (8, TODO_DETAILS_SCHEMA),
        (9, CALENDAR_EVENTS_SCHEMA),
    ] {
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
