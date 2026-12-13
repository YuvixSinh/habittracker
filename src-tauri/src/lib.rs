use tauri::Manager;

pub mod commands;
pub mod database;
pub mod error;
pub mod models;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if !app.manage(database::startup::DatabaseStartup::default()) {
                return Err(std::io::Error::other("register database startup state").into());
            }
            let startup = app.state::<database::startup::DatabaseStartup>();
            let app_data_dir = app.path().app_data_dir().map_err(|error| error.to_string());
            startup.open_and_manage(app.handle(), app_data_dir);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            database::startup::database_startup_status,
            database::startup::database_retry_startup,
            commands::backup::export_backup,
            commands::backup::validate_backup,
            commands::backup::import_backup_replace,
            commands::habits::habit_list,
            commands::habits::habit_archive_expired,
            commands::habits::habit_restore,
            commands::habits::habit_create,
            commands::habits::habit_update,
            commands::habits::habit_delete,
            commands::habits::habit_entries_list,
            commands::habits::habit_entry_save_today,
            commands::habits::habit_entry_delete,
            commands::mood::mood_entries_list,
            commands::mood::mood_entries_list_range,
            commands::mood::mood_entry_upsert,
            commands::mood::mood_entry_delete,
            commands::journal::journal_entry_get,
            commands::journal::journal_entry_upsert,
            commands::journal::journal_entry_delete,
            commands::todos::todo_items_list,
            commands::todos::todo_item_create,
            commands::todos::todo_item_update,
            commands::todos::todo_item_delete,
            commands::captures::daily_captures_list,
            commands::captures::daily_capture_create,
            commands::captures::daily_capture_update,
            commands::captures::daily_capture_delete,
            commands::google_auth::google_calendar_auth_status,
            commands::google_auth::google_calendar_connect,
            commands::google_auth::google_calendar_disconnect,
            commands::google_tasks::google_tasks_snapshot,
            commands::google_tasks::google_task_set_completed,
            commands::google_tasks::google_task_list_create,
            commands::google_tasks::google_task_create,
            commands::google_tasks::google_task_update,
            commands::google_tasks::google_task_delete,
            commands::calendar_events::calendar_events_list,
            commands::calendar_events::calendar_events_for_linked_tasks,
            commands::calendar_events::google_calendar_primary_events_list,
            commands::calendar_events::calendar_event_create,
            commands::calendar_events::calendar_event_update,
            commands::calendar_events::calendar_event_delete,
            commands::calendar_events::calendar_events_sync,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Daymark");
}
