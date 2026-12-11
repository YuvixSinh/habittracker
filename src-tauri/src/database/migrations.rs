use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};

const INITIAL_SCHEMA: &str = include_str!("../../migrations/001_initial.sql");
const MOOD_SCHEMA: &str = include_str!("../../migrations/002_mood_entries.sql");
const JOURNAL_SCHEMA: &str = include_str!("../../migrations/003_journal_entries.sql");
const MOOD_ACTIVITY_SCHEMA: &str = include_str!("../../migrations/004_mood_activity.sql");
const TODO_ITEMS_SCHEMA: &str = include_str!("../../migrations/005_todo_items.sql");
const DAILY_CAPTURES_SCHEMA: &str = include_str!("../../migrations/006_daily_captures.sql");
const HABIT_SCHEDULE_SCHEMA: &str = include_str!("../../migrations/007_habit_schedule.sql");
const TODO_DETAILS_SCHEMA: &str = include_str!("../../migrations/008_todo_details.sql");
const CALENDAR_EVENTS_SCHEMA: &str = include_str!("../../migrations/009_calendar_events.sql");

const MIGRATIONS: &[(i64, &str)] = &[
    (1, INITIAL_SCHEMA),
    (2, MOOD_SCHEMA),
    (3, JOURNAL_SCHEMA),
    (4, MOOD_ACTIVITY_SCHEMA),
    (5, TODO_ITEMS_SCHEMA),
    (6, DAILY_CAPTURES_SCHEMA),
    (7, HABIT_SCHEDULE_SCHEMA),
    (8, TODO_DETAILS_SCHEMA),
    (9, CALENDAR_EVENTS_SCHEMA),
];

pub fn apply_migrations(connection: &Connection) -> rusqlite::Result<()> {
    let transaction = Transaction::new_unchecked(connection, TransactionBehavior::Immediate)?;
    transaction.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (\
           version INTEGER PRIMARY KEY NOT NULL,\
           applied_at TEXT NOT NULL\
         );",
    )?;

    let latest_supported = MIGRATIONS
        .iter()
        .map(|(version, _)| *version)
        .max()
        .unwrap_or(0);
    let latest_applied: Option<i64> =
        transaction.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })?;
    if let Some(version) = latest_applied.filter(|version| *version > latest_supported) {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_SCHEMA),
            Some(format!(
                "database schema version {version} is newer than the latest supported version {latest_supported}"
            )),
        ));
    }

    for &(version, schema) in MIGRATIONS {
        let applied: Option<i64> = transaction
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = ?1",
                [version],
                |row| row.get(0),
            )
            .optional()?;
        if applied.is_none() {
            transaction.execute_batch(schema)?;
            transaction.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                rusqlite::params![version, chrono::Utc::now().to_rfc3339()],
            )?;
        }
    }
    transaction.commit()
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;
    use std::{
        fs,
        path::PathBuf,
        sync::{Arc, Barrier},
        thread,
        time::Duration,
    };
    use uuid::Uuid;

    use super::{MIGRATIONS, apply_migrations};

    struct TestDatabaseDir(PathBuf);

    impl TestDatabaseDir {
        fn new() -> Self {
            let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("target")
                .join(format!("migration-race-test-{}", Uuid::new_v4()));
            fs::create_dir_all(&directory).unwrap();
            Self(directory)
        }
    }

    impl Drop for TestDatabaseDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn refuses_a_database_with_a_newer_schema_version() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        let latest_supported = MIGRATIONS.last().unwrap().0;
        let future_version = latest_supported + 1;
        connection
            .execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                (future_version, "2026-12-11T00:00:00Z"),
            )
            .unwrap();

        let error = apply_migrations(&connection).unwrap_err();
        assert!(error.to_string().contains(&format!(
            "newer than the latest supported version {latest_supported}"
        )));
    }

    #[test]
    fn concurrent_connections_serialize_startup_migrations() {
        let directory = TestDatabaseDir::new();
        let database_path = directory.0.join("daymark.sqlite3");
        let first = Connection::open(&database_path).unwrap();
        let second = Connection::open(&database_path).unwrap();
        first.busy_timeout(Duration::from_secs(5)).unwrap();
        second.busy_timeout(Duration::from_secs(5)).unwrap();

        let barrier = Arc::new(Barrier::new(3));
        let first_barrier = Arc::clone(&barrier);
        let first_start = thread::spawn(move || {
            first_barrier.wait();
            apply_migrations(&first)
        });
        let second_barrier = Arc::clone(&barrier);
        let second_start = thread::spawn(move || {
            second_barrier.wait();
            apply_migrations(&second)
        });

        barrier.wait();
        first_start.join().unwrap().unwrap();
        second_start.join().unwrap().unwrap();

        let connection = Connection::open(&database_path).unwrap();
        let applied_versions: i64 = connection
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(applied_versions, MIGRATIONS.len() as i64);
        assert!(
            connection
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='calendar_events'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .is_ok()
        );
    }
}
