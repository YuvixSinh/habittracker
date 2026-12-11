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
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| format!("enable WAL: {error}"))?;
    apply_migrations(&connection).map_err(|error| format!("apply database migrations: {error}"))?;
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
}
