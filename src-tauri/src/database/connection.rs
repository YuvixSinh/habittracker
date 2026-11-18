use std::fs;
use std::path::Path;

use rusqlite::Connection;

use super::migrations::apply_migrations;

pub fn open_database(app_data_dir: &Path) -> Result<Connection, String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|error| format!("create app data directory: {error}"))?;
    let db_path = app_data_dir.join("daymark.sqlite3");
    let connection =
        Connection::open(db_path).map_err(|error| format!("open database: {error}"))?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| format!("enable foreign keys: {error}"))?;
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| format!("enable WAL: {error}"))?;
    apply_migrations(&connection).map_err(|error| format!("apply database migrations: {error}"))?;
    Ok(connection)
}
