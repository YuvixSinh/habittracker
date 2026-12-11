use daymark_lib::database::migrations::apply_migrations;
use rusqlite::{Connection, params};

fn database() -> Connection {
    let connection = Connection::open_in_memory().unwrap();
    apply_migrations(&connection).unwrap();
    connection
}

#[test]
fn todo_items_support_create_complete_and_delete() {
    let connection = database();
    connection
        .execute(
            "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES (?1,?2,?3,0,?4,?4)",
            params!["todo-1", "2026-11-25", "Send the note", "now"],
        )
        .unwrap();
    connection
        .execute("UPDATE todo_items SET completed=1 WHERE id='todo-1'", [])
        .unwrap();
    let completed: bool = connection
        .query_row(
            "SELECT completed FROM todo_items WHERE id='todo-1'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(completed);
    connection
        .execute("DELETE FROM todo_items WHERE id='todo-1'", [])
        .unwrap();
    let count: i64 = connection
        .query_row("SELECT COUNT(*) FROM todo_items", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 0);
}

#[test]
fn daily_captures_keep_kinds_separate_and_allow_reminder_completion() {
    let connection = database();
    for (id, kind, content) in [
        ("c1", "thought", "A thought"),
        ("c2", "moment", "A moment"),
        ("c3", "reminder", "A reminder"),
    ] {
        connection
            .execute(
                "INSERT INTO daily_captures (id,date,kind,content,completed,created_at,updated_at) VALUES (?1,'2026-11-25',?2,?3,0,'now','now')",
                params![id, kind, content],
            )
            .unwrap();
    }
    connection
        .execute("UPDATE daily_captures SET completed=1 WHERE id='c3'", [])
        .unwrap();
    let kinds: Vec<String> = {
        let mut statement = connection
            .prepare("SELECT kind FROM daily_captures WHERE date='2026-11-25' ORDER BY id")
            .unwrap();
        statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    assert_eq!(kinds, vec!["thought", "moment", "reminder"]);
    let completed: bool = connection
        .query_row(
            "SELECT completed FROM daily_captures WHERE id='c3'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(completed);
}

#[test]
fn scheduled_habit_is_active_on_inclusive_bounds_and_can_be_restored() {
    let connection = database();
    connection
        .execute(
            "INSERT INTO habits (id,name,color,starts_on,ends_on,created_at,updated_at) VALUES ('h1','Read','#89A9CC','2026-11-05','2026-11-07','now','now')",
            [],
        )
        .unwrap();
    let active_before: bool = connection
        .query_row("SELECT '2026-11-04' >= starts_on AND ('2026-11-04' <= ends_on) FROM habits WHERE id='h1'", [], |row| row.get(0))
        .unwrap();
    let active_end: bool = connection
        .query_row("SELECT '2026-11-07' >= starts_on AND ('2026-11-07' <= ends_on) FROM habits WHERE id='h1'", [], |row| row.get(0))
        .unwrap();
    assert!(!active_before);
    assert!(active_end);
    connection
        .execute(
            "UPDATE habits SET archived_at='2026-11-08' WHERE id='h1'",
            [],
        )
        .unwrap();
    connection
        .execute(
            "UPDATE habits SET archived_at=NULL, ends_on=NULL WHERE id='h1'",
            [],
        )
        .unwrap();
    let (archived, end): (Option<String>, Option<String>) = connection
        .query_row(
            "SELECT archived_at, ends_on FROM habits WHERE id='h1'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert!(archived.is_none());
    assert!(end.is_none());
}
