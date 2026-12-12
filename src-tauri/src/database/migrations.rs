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
const HABIT_HISTORY_FLOOR_SCHEMA: &str =
    include_str!("../../migrations/010_habit_history_floor.sql");
const TODO_SCHEDULE_TIMES_SCHEMA: &str =
    include_str!("../../migrations/011_todo_schedule_times.sql");
const CALENDAR_EVENT_TODO_LINK_SCHEMA: &str =
    include_str!("../../migrations/012_calendar_event_todo_link.sql");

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
    (10, HABIT_HISTORY_FLOOR_SCHEMA),
    (11, TODO_SCHEDULE_TIMES_SCHEMA),
    (12, CALENDAR_EVENT_TODO_LINK_SCHEMA),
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
    fn todo_schedule_migration_keeps_existing_tasks_untimed_and_enforces_pairs() {
        let connection = Connection::open_in_memory().unwrap();
        for &(version, schema) in MIGRATIONS.iter().filter(|(version, _)| *version <= 10) {
            connection.execute_batch(schema).unwrap();
            connection
                .execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    (version, "2026-12-11T00:00:00Z"),
                )
                .unwrap();
        }
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES ('legacy-task','2026-12-11','Legacy task',0,'now','now')",
                [],
            )
            .unwrap();

        apply_migrations(&connection).unwrap();

        let existing: (Option<String>, Option<String>) = connection
            .query_row(
                "SELECT start_time,end_time FROM todo_items WHERE id='legacy-task'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(existing, (None, None));
        assert!(
            connection
                .execute(
                    "UPDATE todo_items SET start_time='09:00' WHERE id='legacy-task'",
                    [],
                )
                .is_err()
        );
        assert!(connection
            .execute(
                "UPDATE todo_items SET start_time='10:00',end_time='09:00' WHERE id='legacy-task'",
                [],
            )
            .is_err());
        connection
            .execute(
                "UPDATE todo_items SET start_time='09:00',end_time='10:00' WHERE id='legacy-task'",
                [],
            )
            .unwrap();
    }

    #[test]
    fn calendar_event_todo_link_is_nullable_and_unique_per_task() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES ('task-1','2026-12-11','Task',0,'now','now')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES ('normal-event','Event','2026-12-11T09:00:00Z','2026-12-11T10:00:00Z',0,1,2,'2026-12-11','2026-12-11','daymark','now','now')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO calendar_events (id,todo_id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES ('task-event','task-1','Task','2026-12-11T09:00:00Z','2026-12-11T10:00:00Z',0,1,2,'2026-12-11','2026-12-11','daymark','now','now')",
                [],
            )
            .unwrap();
        let normal_link: Option<String> = connection
            .query_row(
                "SELECT todo_id FROM calendar_events WHERE id='normal-event'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(normal_link, None);
        assert!(connection
            .execute(
                "INSERT INTO calendar_events (id,todo_id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,source,created_at,updated_at) VALUES ('duplicate-task-event','task-1','Task','2026-12-11T11:00:00Z','2026-12-11T12:00:00Z',0,3,4,'2026-12-11','2026-12-11','daymark','now','now')",
                [],
            )
            .is_err());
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

    #[test]
    fn habit_history_floor_upgrade_preserves_entries_near_utc_local_boundary() {
        let connection = Connection::open_in_memory().unwrap();
        for &(version, schema) in MIGRATIONS.iter().filter(|(version, _)| *version <= 6) {
            connection.execute_batch(schema).unwrap();
            connection
                .execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    (version, "2026-12-11T00:00:00Z"),
                )
                .unwrap();
        }

        connection
            .execute(
                "INSERT INTO habits (id,name,color,created_at,updated_at) VALUES ('boundary','Boundary habit','#EFB366','2026-12-12T07:30:00Z','2026-12-12T07:30:00Z')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO habit_entries (id,habit_id,date,completed,value,updated_at) VALUES ('boundary-entry','boundary','2026-12-11',1,NULL,'2026-12-11T23:30:00-08:00')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO habits (id,name,color,created_at,updated_at) VALUES ('later-entry','Later entry habit','#EFB366','2026-11-01T12:00:00Z','2026-11-01T12:00:00Z')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO habit_entries (id,habit_id,date,completed,value,updated_at) VALUES ('later-entry-checkin','later-entry','2026-11-05',1,NULL,'2026-11-05T12:00:00Z')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO habits (id,name,color,created_at,updated_at) VALUES ('no-entry','No entry habit','#EFB366','2026-12-12T07:30:00Z','2026-12-12T07:30:00Z')",
                [],
            )
            .unwrap();

        for &(version, schema) in MIGRATIONS
            .iter()
            .filter(|(version, _)| (7..=9).contains(version))
        {
            connection.execute_batch(schema).unwrap();
            connection
                .execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    (version, "2026-12-11T00:00:00Z"),
                )
                .unwrap();
        }

        let legacy_start: String = connection
            .query_row(
                "SELECT starts_on FROM habits WHERE id='boundary'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(legacy_start, "2026-12-12");
        let original_entry: (String, String, bool, Option<f64>) = connection
            .query_row(
                "SELECT id,date,completed,value FROM habit_entries WHERE id='boundary-entry'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();

        apply_migrations(&connection).unwrap();

        let corrected_start: String = connection
            .query_row(
                "SELECT starts_on FROM habits WHERE id='boundary'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(corrected_start, "2026-12-11");
        assert!(original_entry.1 >= corrected_start);
        let restored_entry: (String, String, bool, Option<f64>) = connection
            .query_row(
                "SELECT id,date,completed,value FROM habit_entries WHERE id='boundary-entry'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(restored_entry, original_entry);

        let starts: Vec<(String, String)> = ["later-entry", "no-entry"]
            .into_iter()
            .map(|habit_id| {
                connection
                    .query_row(
                        "SELECT id,starts_on FROM habits WHERE id=?1",
                        [habit_id],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )
                    .unwrap()
            })
            .collect();
        assert_eq!(
            starts,
            vec![
                ("later-entry".into(), "2026-11-01".into()),
                ("no-entry".into(), "2026-12-12".into())
            ]
        );
    }
}
