pub mod connection;
pub mod migrations;

use std::sync::Mutex;

use rusqlite::Connection;

pub struct Database(pub Mutex<Connection>);
