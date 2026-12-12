use reqwest::Method;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use url::Url;

use crate::commands::google_auth::{GOOGLE_CALENDAR_OPERATION_LOCK, google_access_token};

const GOOGLE_TASKS_API: &str = "https://tasks.googleapis.com/tasks/v1";
const TASK_LIST_PAGE_SIZE: &str = "1000";
const TASK_PAGE_SIZE: &str = "100";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleTasksSnapshot {
    task_lists: Vec<GoogleTaskListSnapshot>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleTaskListSnapshot {
    id: String,
    title: String,
    tasks: Vec<GoogleTaskSnapshot>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleTaskSnapshot {
    id: String,
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    due: Option<String>,
    completed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    updated: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    web_view_link: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleTaskListsPage {
    #[serde(default)]
    items: Vec<GoogleTaskListRecord>,
    next_page_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleTaskListRecord {
    id: String,
    #[serde(default)]
    title: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleTasksPage {
    #[serde(default)]
    items: Vec<GoogleTaskRecord>,
    next_page_token: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleTaskRecord {
    id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    due: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    updated: Option<String>,
    #[serde(default)]
    web_view_link: Option<String>,
    #[serde(default)]
    deleted: bool,
    #[serde(default)]
    hidden: bool,
}

struct GoogleTasksApi {
    client: reqwest::Client,
    token: String,
    base: String,
}

impl GoogleTasksApi {
    fn new(token: String) -> Result<Self, String> {
        Self::with_base(token, GOOGLE_TASKS_API.to_owned())
    }

    fn with_base(token: String, base: String) -> Result<Self, String> {
        let mut builder = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(25))
            .https_only(base.starts_with("https://"));
        if base.starts_with("http://127.0.0.1:") {
            builder = builder.no_proxy();
        }
        let client = builder.build().map_err(|error| error.to_string())?;
        Ok(Self {
            client,
            token,
            base,
        })
    }

    fn url(&self, segments: &[&str]) -> Result<Url, String> {
        let mut url = Url::parse(self.base.trim_end_matches('/'))
            .map_err(|_| "Google Tasks API URL is invalid.".to_owned())?;
        url.path_segments_mut()
            .map_err(|_| "Google Tasks API URL is invalid.".to_owned())?
            .extend(segments.iter().copied());
        Ok(url)
    }

    fn request(
        &self,
        method: Method,
        segments: &[&str],
    ) -> Result<reqwest::RequestBuilder, String> {
        Ok(self
            .client
            .request(method, self.url(segments)?)
            .bearer_auth(&self.token))
    }
}

/// Fetches Google task lists and their visible tasks for the connected account.
#[tauri::command]
pub async fn google_tasks_snapshot() -> Result<GoogleTasksSnapshot, String> {
    let _operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().map_err(|_| {
        "Google account is busy with another operation. Try again shortly.".to_owned()
    })?;
    let token = google_access_token().await?;
    let api = GoogleTasksApi::new(token)?;
    snapshot_from_api(&api).await
}

/// Updates a Google task's completion status without changing its other fields.
#[tauri::command]
pub async fn google_task_set_completed(
    task_list_id: String,
    task_id: String,
    completed: bool,
) -> Result<(), String> {
    validate_identifier(&task_list_id, "task list")?;
    validate_identifier(&task_id, "task")?;
    let _operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.try_lock().map_err(|_| {
        "Google account is busy with another operation. Try again shortly.".to_owned()
    })?;
    let token = google_access_token().await?;
    let api = GoogleTasksApi::new(token)?;
    set_task_completed(&api, &task_list_id, &task_id, completed).await
}

async fn snapshot_from_api(api: &GoogleTasksApi) -> Result<GoogleTasksSnapshot, String> {
    let task_lists = fetch_task_lists(api).await?;
    let mut snapshot_lists = Vec::with_capacity(task_lists.len());
    for task_list in task_lists {
        let tasks = fetch_tasks(api, &task_list.id).await?;
        snapshot_lists.push(GoogleTaskListSnapshot {
            id: task_list.id,
            title: task_list.title,
            tasks,
        });
    }
    Ok(GoogleTasksSnapshot {
        task_lists: snapshot_lists,
    })
}

async fn fetch_task_lists(api: &GoogleTasksApi) -> Result<Vec<GoogleTaskListRecord>, String> {
    let mut lists = Vec::new();
    let mut page_token: Option<String> = None;
    let mut seen_page_tokens = HashSet::new();

    loop {
        let mut request = api
            .request(Method::GET, &["users", "@me", "lists"])?
            .query(&[("maxResults", TASK_LIST_PAGE_SIZE)]);
        if let Some(token) = page_token.as_deref() {
            request = request.query(&[("pageToken", token)]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| format!("Could not load Google task lists: {error}"))?;
        if !response.status().is_success() {
            return Err(response_error(response, "Could not load Google task lists").await);
        }
        let page: GoogleTaskListsPage = response
            .json()
            .await
            .map_err(|error| format!("Google returned an invalid task-list response: {error}"))?;
        lists.extend(page.items);

        let Some(next_page_token) = page.next_page_token.filter(|token| !token.is_empty()) else {
            break;
        };
        if !seen_page_tokens.insert(next_page_token.clone()) {
            return Err("Google repeated a task-list page token. Try syncing again.".into());
        }
        page_token = Some(next_page_token);
    }

    Ok(lists)
}

async fn fetch_tasks(
    api: &GoogleTasksApi,
    task_list_id: &str,
) -> Result<Vec<GoogleTaskSnapshot>, String> {
    let mut tasks = Vec::new();
    let mut page_token: Option<String> = None;
    let mut seen_page_tokens = HashSet::new();

    loop {
        let mut request = api
            .request(Method::GET, &["lists", task_list_id, "tasks"])?
            .query(&[
                ("maxResults", TASK_PAGE_SIZE),
                ("showCompleted", "true"),
                ("showDeleted", "false"),
                ("showHidden", "false"),
            ]);
        if let Some(token) = page_token.as_deref() {
            request = request.query(&[("pageToken", token)]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| format!("Could not load Google tasks: {error}"))?;
        if !response.status().is_success() {
            return Err(response_error(response, "Could not load Google tasks").await);
        }
        let page: GoogleTasksPage = response
            .json()
            .await
            .map_err(|error| format!("Google returned an invalid task response: {error}"))?;
        tasks.extend(
            page.items
                .into_iter()
                .filter(|task| !task.deleted && !task.hidden)
                .map(|task| GoogleTaskSnapshot {
                    id: task.id,
                    title: task.title,
                    notes: task.notes,
                    due: task.due,
                    completed: task.status.as_deref() == Some("completed"),
                    updated: task.updated,
                    web_view_link: task.web_view_link,
                }),
        );

        let Some(next_page_token) = page.next_page_token.filter(|token| !token.is_empty()) else {
            break;
        };
        if !seen_page_tokens.insert(next_page_token.clone()) {
            return Err("Google repeated a task page token. Try syncing again.".into());
        }
        page_token = Some(next_page_token);
    }

    Ok(tasks)
}

async fn set_task_completed(
    api: &GoogleTasksApi,
    task_list_id: &str,
    task_id: &str,
    completed: bool,
) -> Result<(), String> {
    let response = api
        .request(Method::PATCH, &["lists", task_list_id, "tasks", task_id])?
        .json(&serde_json::json!({
            "status": if completed { "completed" } else { "needsAction" }
        }))
        .send()
        .await
        .map_err(|error| format!("Could not update Google task: {error}"))?;
    if !response.status().is_success() {
        return Err(response_error(response, "Could not update Google task").await);
    }
    Ok(())
}

fn validate_identifier(value: &str, label: &str) -> Result<(), String> {
    if value.trim().is_empty() || value.chars().count() > 512 {
        return Err(format!("Google {label} ID is invalid."));
    }
    Ok(())
}

async fn response_error(response: reqwest::Response, fallback: &str) -> String {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .and_then(|message| message.as_str())
                .map(str::to_owned)
        });
    format!(
        "{} (HTTP {}{})",
        fallback,
        status,
        detail.map(|value| format!(": {value}")).unwrap_or_default()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        thread,
    };

    fn mock_http_server(
        responses: Vec<(u16, &'static str)>,
    ) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let mut requests = Vec::new();
            for (status, body) in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request_line = String::new();
                let mut recorded_request = String::new();
                {
                    let mut reader = BufReader::new(&mut stream);
                    reader.read_line(&mut request_line).unwrap();
                    recorded_request.push_str(&request_line);
                    let mut content_length = 0usize;
                    loop {
                        let mut header = String::new();
                        reader.read_line(&mut header).unwrap();
                        recorded_request.push_str(&header);
                        if header == "\r\n" || header.is_empty() {
                            break;
                        }
                        if let Some((name, value)) = header.split_once(':')
                            && name.eq_ignore_ascii_case("content-length")
                        {
                            content_length = value.trim().parse().unwrap_or(0);
                        }
                    }
                    let mut payload = vec![0; content_length];
                    reader.read_exact(&mut payload).unwrap();
                    if !payload.is_empty() {
                        recorded_request.push_str(std::str::from_utf8(&payload).unwrap());
                    }
                }
                requests.push(recorded_request);
                let reason = if status == 200 { "OK" } else { "Error" };
                let response = format!(
                    "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(response.as_bytes()).unwrap();
            }
            requests
        });
        (format!("http://{address}/tasks/v1"), server)
    }

    #[test]
    fn snapshot_paginates_task_lists_and_tasks_and_maps_visible_fields() {
        let (base, server) = mock_http_server(vec![
            (
                200,
                r#"{"items":[{"id":"school","title":"School"}],"nextPageToken":"list-page-2"}"#,
            ),
            (200, r#"{"items":[{"id":"personal","title":"Personal"}]}"#),
            (
                200,
                r#"{"items":[{"id":"essay","title":"Write essay","notes":"Draft intro","due":"2026-12-20T00:00:00.000Z","status":"needsAction","updated":"2026-12-12T09:00:00.000Z","webViewLink":"https://tasks.google.com/task/essay"}],"nextPageToken":"task-page-2"}"#,
            ),
            (
                200,
                r#"{"items":[{"id":"review","title":"Review notes","status":"completed"},{"id":"hidden","title":"Cleared task","status":"completed","hidden":true},{"id":"deleted","title":"Deleted task","deleted":true}]}"#,
            ),
            (200, r#"{"items":[]}"#),
        ]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        let snapshot = tauri::async_runtime::block_on(snapshot_from_api(&api)).unwrap();
        let requests = server.join().unwrap();

        assert_eq!(snapshot.task_lists.len(), 2);
        assert_eq!(snapshot.task_lists[0].id, "school");
        assert_eq!(snapshot.task_lists[0].title, "School");
        assert_eq!(snapshot.task_lists[0].tasks.len(), 2);
        assert_eq!(snapshot.task_lists[0].tasks[0].id, "essay");
        assert_eq!(
            snapshot.task_lists[0].tasks[0].notes.as_deref(),
            Some("Draft intro")
        );
        assert_eq!(
            snapshot.task_lists[0].tasks[0].due.as_deref(),
            Some("2026-12-20T00:00:00.000Z")
        );
        assert!(!snapshot.task_lists[0].tasks[0].completed);
        assert_eq!(snapshot.task_lists[0].tasks[1].id, "review");
        assert!(snapshot.task_lists[0].tasks[1].completed);
        assert!(snapshot.task_lists[1].tasks.is_empty());
        let serialized = serde_json::to_value(&snapshot).unwrap();
        assert!(serialized["taskLists"].is_array());
        assert_eq!(
            serialized["taskLists"][0]["tasks"][0]["webViewLink"],
            "https://tasks.google.com/task/essay"
        );
        assert!(serialized.get("task_lists").is_none());
        assert_eq!(requests.len(), 5);
        assert!(requests[0].contains("GET /tasks/v1/users/@me/lists?maxResults=1000"));
        assert!(
            requests[0]
                .to_ascii_lowercase()
                .contains("authorization: bearer test-access-token")
        );
        assert!(requests[1].contains("pageToken=list-page-2"));
        assert!(requests[3].contains("pageToken=task-page-2"));
    }

    #[test]
    fn set_completed_patches_only_the_status_and_escapes_ids_as_segments() {
        let (base, server) = mock_http_server(vec![(200, r#"{"id":"task","status":"completed"}"#)]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        tauri::async_runtime::block_on(set_task_completed(&api, "list one", "task/one", true))
            .unwrap();
        let requests = server.join().unwrap();
        let request = &requests[0];

        assert!(request.starts_with("PATCH /tasks/v1/lists/list%20one/tasks/task%2Fone HTTP/1.1"));
        assert!(request.contains("\"status\":\"completed\""));
        assert!(
            request
                .to_ascii_lowercase()
                .contains("authorization: bearer test-access-token")
        );
    }

    #[test]
    fn set_completed_can_reopen_a_task() {
        let (base, server) =
            mock_http_server(vec![(200, r#"{"id":"task","status":"needsAction"}"#)]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        tauri::async_runtime::block_on(set_task_completed(&api, "list", "task", false)).unwrap();
        let requests = server.join().unwrap();

        assert!(requests[0].contains("\"status\":\"needsAction\""));
    }

    #[test]
    fn forbidden_task_list_request_surfaces_google_error_details() {
        let (base, server) = mock_http_server(vec![(
            403,
            r#"{"error":{"code":403,"message":"Insufficient Permission"}}"#,
        )]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        let error = tauri::async_runtime::block_on(snapshot_from_api(&api)).unwrap_err();
        let requests = server.join().unwrap();

        assert!(error.contains("Could not load Google task lists"));
        assert!(error.contains("HTTP 403"));
        assert!(error.contains("Insufficient Permission"));
        assert_eq!(requests.len(), 1);
    }

    #[test]
    fn rate_limited_task_update_surfaces_google_error_details() {
        let (base, server) = mock_http_server(vec![(
            429,
            r#"{"error":{"code":429,"message":"Rate Limit Exceeded"}}"#,
        )]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        let error = tauri::async_runtime::block_on(set_task_completed(&api, "list", "task", true))
            .unwrap_err();
        let requests = server.join().unwrap();

        assert!(error.contains("Could not update Google task"));
        assert!(error.contains("HTTP 429"));
        assert!(error.contains("Rate Limit Exceeded"));
        assert_eq!(requests.len(), 1);
    }

    #[test]
    fn failure_on_a_later_task_page_rejects_the_partial_snapshot() {
        let (base, server) = mock_http_server(vec![
            (200, r#"{"items":[{"id":"school","title":"School"}]}"#),
            (
                200,
                r#"{"items":[{"id":"essay","title":"Write essay","status":"needsAction"}],"nextPageToken":"task-page-2"}"#,
            ),
            (
                503,
                r#"{"error":{"code":503,"message":"Tasks temporarily unavailable"}}"#,
            ),
        ]);
        let api = GoogleTasksApi::with_base("test-access-token".into(), base).unwrap();

        let error = tauri::async_runtime::block_on(snapshot_from_api(&api)).unwrap_err();
        let requests = server.join().unwrap();

        assert!(error.contains("Could not load Google tasks"));
        assert!(error.contains("HTTP 503"));
        assert!(error.contains("Tasks temporarily unavailable"));
        assert_eq!(requests.len(), 3);
        assert!(requests[2].contains("pageToken=task-page-2"));
    }

    #[test]
    fn invalid_identifiers_are_rejected_before_a_request() {
        assert!(validate_identifier(" ", "task").is_err());
        assert!(validate_identifier(&"x".repeat(513), "task").is_err());
        assert!(validate_identifier("valid-id", "task").is_ok());
    }
}
