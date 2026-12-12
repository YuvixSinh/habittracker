use std::fs;
use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

use super::migrations::apply_migrations;

pub fn open_database(app_data_dir: &Path) -> Result<Connection, String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|error| format!("create app data directory: {error}"))?;
    let db_path = app_data_dir.join("daymark.sqlite3");
    let connection =
        Connection::open(db_path).map_err(|error| format!("open database: {error}"))?;
    connection
        .busy_timeout(Duration::from_secs(5))
        .map_err(|error| format!("configure database busy timeout: {error}"))?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| format!("enable foreign keys: {error}"))?;
    apply_migrations(&connection).map_err(|error| format!("apply database migrations: {error}"))?;
    // Validate/migrate first: opening a database from a newer app must not
    // change its persistent journal mode before we can reject that schema.
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| format!("enable WAL: {error}"))?;
    Ok(connection)
}

#[cfg(test)]
mod tests {
    use std::{
        fs,
        path::PathBuf,
        sync::mpsc,
        thread,
        time::{Duration, Instant},
    };

    use uuid::Uuid;

    use super::open_database;

    struct TestDataDir(PathBuf);

    impl TestDataDir {
        fn new() -> Self {
            Self(
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("target")
                    .join(format!("busy-timeout-test-{}", Uuid::new_v4())),
            )
        }
    }

    impl Drop for TestDataDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn concurrent_database_writer_waits_for_lock_release() {
        let data_dir = TestDataDir::new();
        let first = open_database(&data_dir.0).unwrap();
        let second = open_database(&data_dir.0).unwrap();
        first
            .execute_batch("CREATE TABLE busy_timeout_probe (value TEXT NOT NULL);")
            .unwrap();
        first.execute_batch("BEGIN IMMEDIATE;").unwrap();

        let (started_tx, started_rx) = mpsc::channel();
        let (finished_tx, finished_rx) = mpsc::channel();
        let writer = thread::spawn(move || {
            started_tx.send(()).unwrap();
            let started_at = Instant::now();
            let result = second.execute(
                "INSERT INTO busy_timeout_probe (value) VALUES ('released')",
                [],
            );
            finished_tx.send((started_at.elapsed(), result)).unwrap();
        });

        started_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("second writer should start");
        assert!(
            finished_rx
                .recv_timeout(Duration::from_millis(150))
                .is_err()
        );

        first.execute_batch("COMMIT;").unwrap();
        let (waited, result) = finished_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("writer should finish after the first transaction commits");
        result.expect("second writer should succeed after lock release");
        assert!(waited >= Duration::from_millis(100));
        writer.join().unwrap();

        let row_count: i64 = first
            .query_row("SELECT COUNT(*) FROM busy_timeout_probe", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(row_count, 1);
    }

    #[test]
    fn newer_schema_failure_keeps_existing_database_contents() {
        let data_dir = TestDataDir::new();
        fs::create_dir_all(&data_dir.0).unwrap();
        let database_path = data_dir.0.join("daymark.sqlite3");
        let connection = rusqlite::Connection::open(&database_path).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);
                 INSERT INTO schema_migrations (version, applied_at) VALUES (99, 'future');
                 CREATE TABLE recovery_sentinel (value TEXT NOT NULL);
                 INSERT INTO recovery_sentinel (value) VALUES ('keep-me');",
            )
            .unwrap();
        let journal_mode: String = connection
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        drop(connection);

        let error = open_database(&data_dir.0).expect_err("newer schema must be refused");
        assert!(error.contains("newer than the latest supported version"));

        let preserved = rusqlite::Connection::open(&database_path).unwrap();
        let preserved_journal_mode: String = preserved
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        let version: i64 = preserved
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        let value: String = preserved
            .query_row("SELECT value FROM recovery_sentinel", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 99);
        assert_eq!(value, "keep-me");
        assert_eq!(preserved_journal_mode, journal_mode);
    }

    #[test]
    fn corrupt_database_open_failure_does_not_replace_file_contents() {
        let data_dir = TestDataDir::new();
        fs::create_dir_all(&data_dir.0).unwrap();
        let database_path = data_dir.0.join("daymark.sqlite3");
        let original = b"not a SQLite database; preserve this file";
        fs::write(&database_path, original).unwrap();

        let error = open_database(&data_dir.0).expect_err("corrupt database must fail open");
        assert!(!error.is_empty());
        assert_eq!(fs::read(&database_path).unwrap(), original);
    }
}
