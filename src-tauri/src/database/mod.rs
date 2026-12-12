pub mod connection;
pub mod migrations;
pub mod startup;

use std::sync::Mutex;

use rusqlite::Connection;

pub struct Database(pub Mutex<Connection>);
