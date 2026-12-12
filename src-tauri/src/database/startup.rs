use std::{path::PathBuf, sync::Mutex};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State};

use super::Database;
use super::connection::open_database;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseStartupStatus {
    pub ready: bool,
    pub problem: Option<String>,
    pub details: Option<String>,
}

#[derive(Default)]
struct StartupRecord {
    app_data_dir: Option<PathBuf>,
    ready: bool,
    failure: Option<StartupFailure>,
}

#[derive(Clone)]
struct StartupFailure {
    problem: String,
    details: String,
}

pub struct DatabaseStartup(Mutex<StartupRecord>);

impl Default for DatabaseStartup {
    fn default() -> Self {
        Self(Mutex::new(StartupRecord::default()))
    }
}

impl DatabaseStartup {
    fn failure(error: impl Into<String>) -> StartupFailure {
        let details = error.into();
        let is_newer_schema = details
            .to_ascii_lowercase()
            .contains("newer than the latest supported version");
        let problem = if is_newer_schema {
            "This local data was last used with a newer version of Daymark. It has not been changed.".to_owned()
        } else {
            "Daymark could not open your local data. It was not reset or replaced.".to_owned()
        };
        StartupFailure { problem, details }
    }

    fn snapshot_status(record: &StartupRecord) -> DatabaseStartupStatus {
        if record.ready {
            return DatabaseStartupStatus {
                ready: true,
                problem: None,
                details: None,
            };
        }
        let failure = record.failure.clone().unwrap_or_else(|| {
            Self::failure("The database startup state is not available. Retry opening local data.")
        });
        DatabaseStartupStatus {
            ready: false,
            problem: Some(failure.problem),
            details: Some(failure.details),
        }
    }

    pub fn status(&self) -> DatabaseStartupStatus {
        match self.0.lock() {
            Ok(record) => Self::snapshot_status(&record),
            Err(_) => DatabaseStartupStatus {
                ready: false,
                problem: Some(
                    "Daymark could not read its database startup state. Retry opening local data."
                        .to_owned(),
                ),
                details: Some("The database startup state lock is unavailable.".to_owned()),
            },
        }
    }

    fn open_and_register(
        &self,
        app_data_dir: Result<PathBuf, String>,
        register_database: impl FnOnce(Database) -> bool,
    ) -> DatabaseStartupStatus {
        let Ok(mut record) = self.0.lock() else {
            return DatabaseStartupStatus {
                ready: false,
                problem: Some(
                    "Daymark could not update its database startup state. Retry opening local data."
                        .to_owned(),
                ),
                details: Some("The database startup state lock is unavailable.".to_owned()),
            };
        };
        if record.ready {
            return Self::snapshot_status(&record);
        }

        let app_data_dir = if let Some(path) = record.app_data_dir.clone() {
            path
        } else {
            match app_data_dir {
                Ok(path) => path,
                Err(error) => {
                    record.failure = Some(Self::failure(format!(
                        "Could not locate Daymark's application data directory: {error}"
                    )));
                    return Self::snapshot_status(&record);
                }
            }
        };
        record.app_data_dir = Some(app_data_dir.clone());

        match open_database(&app_data_dir) {
            Ok(connection) => {
                if register_database(Database(Mutex::new(connection))) {
                    record.ready = true;
                    record.failure = None;
                } else {
                    record.failure = Some(Self::failure(
                        "Could not register the local database with the application.",
                    ));
                }
            }
            Err(error) => record.failure = Some(Self::failure(error)),
        }
        Self::snapshot_status(&record)
    }

    pub fn open_and_manage<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        app_data_dir: Result<PathBuf, String>,
    ) -> DatabaseStartupStatus {
        self.open_and_register(app_data_dir, |database| app.manage(database))
    }
}

#[tauri::command]
pub fn database_startup_status(startup: State<'_, DatabaseStartup>) -> DatabaseStartupStatus {
    startup.status()
}

#[tauri::command]
pub fn database_retry_startup(
    app: AppHandle,
    startup: State<'_, DatabaseStartup>,
) -> DatabaseStartupStatus {
    let app_data_dir = app.path().app_data_dir().map_err(|error| error.to_string());
    startup.open_and_manage(&app, app_data_dir)
}

#[cfg(test)]
mod tests {
    use std::{fs, path::PathBuf};

    use rusqlite::Connection;
    use uuid::Uuid;

    use super::DatabaseStartup;
    use crate::database::Database;

    struct TestDataDir(PathBuf);

    impl TestDataDir {
        fn new() -> Self {
            Self(
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("target")
                    .join(format!("startup-retry-test-{}", Uuid::new_v4())),
            )
        }
    }

    impl Drop for TestDataDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn retry_uses_the_same_path_and_registers_database_after_future_schema_is_supported() {
        let data_dir = TestDataDir::new();
        fs::create_dir_all(&data_dir.0).unwrap();
        let database_path = data_dir.0.join("daymark.sqlite3");
        let connection = Connection::open(&database_path).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);
                 INSERT INTO schema_migrations (version, applied_at) VALUES (99, 'future');
                 CREATE TABLE startup_sentinel (value TEXT NOT NULL);
                 INSERT INTO startup_sentinel (value) VALUES ('preserve-me');",
            )
            .unwrap();
        drop(connection);

        let startup = DatabaseStartup::default();
        let mut registered_database = None;
        let first = startup.open_and_register(Ok(data_dir.0.clone()), |database| {
            registered_database = Some(database);
            true
        });

        assert!(!first.ready);
        assert!(
            first
                .problem
                .as_deref()
                .unwrap_or_default()
                .contains("newer version of Daymark")
        );
        assert!(
            first
                .details
                .as_deref()
                .unwrap_or_default()
                .contains("newer than the latest supported version")
        );
        assert!(
            registered_database.is_none(),
            "failed open must not register a DB"
        );
        assert!(startup.status().problem.is_some());

        let preserved = Connection::open(&database_path).unwrap();
        let version: i64 = preserved
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        let sentinel: String = preserved
            .query_row("SELECT value FROM startup_sentinel", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 99);
        assert_eq!(sentinel, "preserve-me");
        preserved
            .execute("DELETE FROM schema_migrations WHERE version = 99", [])
            .unwrap();
        drop(preserved);

        let different_path = TestDataDir::new();
        let second = startup.open_and_register(Ok(different_path.0.clone()), |database| {
            registered_database = Some(database);
            true
        });

        assert!(second.ready, "retry should open the original app-data path");
        assert_eq!(second.problem, None);
        assert_eq!(second.details, None);
        assert!(
            !different_path.0.exists(),
            "retry must not switch data paths"
        );
        assert!(startup.status().ready);

        let database: Database = registered_database.expect("retry should register the DB");
        let connection = database.0.lock().unwrap();
        let sentinel: String = connection
            .query_row("SELECT value FROM startup_sentinel", [], |row| row.get(0))
            .unwrap();
        assert_eq!(sentinel, "preserve-me");
        let migration_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(migration_count, 10);
    }
}
