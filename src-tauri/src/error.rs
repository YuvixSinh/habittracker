use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum AppError {
    #[error("Invalid input: {0}")]
    Validation(String),
    #[error("The requested habit was not found")]
    NotFound,
    #[error("Local database error: {0}")]
    Database(String),
    #[error("Backup operation failed: {0}")]
    Backup(String),
    #[error("Local application state is unavailable")]
    StateUnavailable,
}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Database(error.to_string())
    }
}
