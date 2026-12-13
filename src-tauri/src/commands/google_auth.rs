use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{State, async_runtime};
use url::Url;
use uuid::Uuid;

use crate::database::Database;

const AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const AUTH_SCOPES: &str = "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/tasks";
const CALENDAR_EVENTS_READ_SCOPE: &str = "https://www.googleapis.com/auth/calendar.events.readonly";
const CREDENTIAL_TARGET: &str = "Daymark.GoogleCalendar.OAuth";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);
const MAX_OAUTH_TOKEN_BLOB_BYTES: usize = 64 * 1024;
const GOOGLE_CLIENT_SECRET: Option<&str> =
    include!(concat!(env!("OUT_DIR"), "/daymark_google_client_secret.rs"));
const AUTH_STATUS_READ_ERROR: &str =
    "Could not check Google Calendar sign-in status. Retry the status check.";

/// Serializes Google account changes with calendar sync so a sync started with
/// the previous account cannot write stale events or sync tokens after cleanup.
pub(crate) static GOOGLE_CALENDAR_OPERATION_LOCK: async_runtime::Mutex<()> =
    async_runtime::Mutex::const_new(());
#[cfg(test)]
pub(crate) static GOOGLE_CALENDAR_OPERATION_TEST_LOCK: std::sync::Mutex<()> =
    std::sync::Mutex::new(());
static GOOGLE_CALENDAR_ACCOUNT_ACTION_GENERATION: AtomicU64 = AtomicU64::new(0);

fn begin_google_calendar_account_action() -> u64 {
    GOOGLE_CALENDAR_ACCOUNT_ACTION_GENERATION
        .fetch_add(1, Ordering::AcqRel)
        .wrapping_add(1)
}

fn configured_client_secret() -> Option<&'static str> {
    GOOGLE_CLIENT_SECRET
        .map(str::trim)
        .filter(|secret| !secret.is_empty())
}

fn token_request_form<'a>(
    mut fields: Vec<(&'a str, &'a str)>,
    client_secret: Option<&'a str>,
) -> Vec<(&'a str, &'a str)> {
    if let Some(secret) = client_secret
        .map(str::trim)
        .filter(|secret| !secret.is_empty())
    {
        fields.push(("client_secret", secret));
    }
    fields
}

fn is_current_google_calendar_account_action(generation: u64) -> bool {
    GOOGLE_CALENDAR_ACCOUNT_ACTION_GENERATION.load(Ordering::Acquire) == generation
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OAuthTokens {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    expires_at: u64,
    #[serde(default)]
    token_type: String,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    needs_reconnect: bool,
    client_id: String,
}

fn parse_token_blob(bytes: &[u8]) -> Result<OAuthTokens, String> {
    if bytes.is_empty() {
        return Err("Saved Google sign-in data is empty. Reconnect Google Calendar.".into());
    }
    if bytes.len() > MAX_OAUTH_TOKEN_BLOB_BYTES {
        return Err("Saved Google sign-in data is too large. Reconnect Google Calendar.".into());
    }
    serde_json::from_slice(bytes)
        .map_err(|error| format!("Saved Google sign-in data is invalid: {error}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthStatus {
    connected: bool,
    expires_at: Option<u64>,
    needs_reconnect: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    token_type: String,
    #[serde(default)]
    scope: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OAuthError {
    error: String,
    #[serde(default)]
    error_description: Option<String>,
}

struct PendingOAuth {
    code: String,
    redirect_uri: String,
    verifier: String,
}

#[tauri::command]
pub async fn google_calendar_auth_status() -> Result<GoogleAuthStatus, String> {
    google_auth_status_from_tokens(read_tokens())
}

fn google_auth_status_from_tokens(
    tokens_result: Result<Option<OAuthTokens>, String>,
) -> Result<GoogleAuthStatus, String> {
    let tokens = tokens_result.map_err(|_| AUTH_STATUS_READ_ERROR.to_owned())?;
    Ok(match tokens {
        Some(tokens) => google_auth_status_for_token(&tokens),
        None => GoogleAuthStatus {
            connected: false,
            expires_at: None,
            needs_reconnect: false,
            notice: None,
        },
    })
}

fn google_auth_status_for_token(tokens: &OAuthTokens) -> GoogleAuthStatus {
    let now = unix_now();
    let missing_events_scope =
        calendar_event_read_scope_granted_for_scope(tokens.scope.as_deref()) == Some(false);
    GoogleAuthStatus {
        connected: true,
        expires_at: Some(tokens.expires_at),
        needs_reconnect: tokens.needs_reconnect
            || (tokens.refresh_token.is_none() && tokens.expires_at <= now + 30)
            || missing_events_scope,
        notice: missing_events_scope.then(|| {
            "Your saved Google connection is missing permission to read calendar events. Refresh permissions and reconnect Google Calendar.".to_owned()
        }),
    }
}

fn calendar_event_read_scope_granted_for_scope(scope: Option<&str>) -> Option<bool> {
    scope.map(|scope| {
        scope
            .split_whitespace()
            .any(|item| item == CALENDAR_EVENTS_READ_SCOPE)
    })
}

#[tauri::command]
pub async fn google_calendar_connect(
    client_id: String,
    database: State<'_, Database>,
) -> Result<GoogleAuthStatus, String> {
    let client_id = validate_client_id(&client_id)?;
    let operation_generation = begin_google_calendar_account_action();
    let oauth_client_id = client_id.clone();
    let pending = async_runtime::spawn_blocking(move || begin_oauth(&oauth_client_id))
        .await
        .map_err(|error| format!("Google sign-in could not start: {error}"))??;
    let tokens = exchange_code(pending, client_id.clone()).await?;
    let _operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
    if !is_current_google_calendar_account_action(operation_generation) {
        return Err("Google Calendar sign-in was canceled by a newer account action.".into());
    }
    clear_google_calendar_cache(&database)?;
    write_tokens(&tokens)?;
    Ok(google_auth_status_for_token(&tokens))
}

#[tauri::command]
pub async fn google_calendar_disconnect(
    database: State<'_, Database>,
) -> Result<GoogleAuthStatus, String> {
    begin_google_calendar_account_action();
    let _operation_guard = GOOGLE_CALENDAR_OPERATION_LOCK.lock().await;
    clear_google_calendar_cache(&database)?;
    let mut notice = None;
    match read_tokens() {
        Ok(Some(tokens)) => {
            if let Err(error) = revoke_token(token_to_revoke(&tokens)).await {
                notice = Some(format!(
                    "Disconnected on this device, but Google could not confirm token revocation: {error}"
                ));
            }
        }
        Ok(None) => {}
        Err(error) => {
            notice = Some(format!(
                "Disconnected on this device, but Daymark could not check whether Google sign-in was revoked: {error}"
            ));
        }
    }
    delete_tokens()?;
    Ok(GoogleAuthStatus {
        connected: false,
        expires_at: None,
        needs_reconnect: false,
        notice,
    })
}

/// Drop imported events and detach local events from the old Google account.
/// Keep local Daymark events so they can be created in the next account's calendar.
fn clear_google_calendar_cache(database: &Database) -> Result<(), String> {
    let mut connection = database
        .0
        .lock()
        .map_err(|_| "Local database is unavailable.".to_owned())?;
    let transaction = connection
        .transaction()
        .map_err(|error| format!("Could not clear Google Calendar data: {error}"))?;
    transaction
        .execute("DELETE FROM calendar_events WHERE source='google'", [])
        .map_err(|error| format!("Could not clear imported Google events: {error}"))?;
    // Keep last_synced_at as a local marker for app-created events. On the next
    // full sync it lets the calendar importer reattach an unchanged event from
    // this account without confusing it with an unrelated local-ID collision.
    transaction
        .execute(
            "UPDATE calendar_events SET google_event_id=NULL WHERE source='daymark'",
            [],
        )
        .map_err(|error| format!("Could not reset local event sync state: {error}"))?;
    transaction
        .execute("DELETE FROM google_calendar_sync_state", [])
        .map_err(|error| format!("Could not clear Google sync state: {error}"))?;
    transaction
        .commit()
        .map_err(|error| format!("Could not save Google Calendar cleanup: {error}"))
}

/// Supplies a valid access token to later Google Calendar/Tasks commands.
/// Refresh credentials remain inside Windows Credential Manager.
pub async fn google_access_token() -> Result<String, String> {
    let mut tokens =
        read_tokens()?.ok_or_else(|| "Connect Google Calendar before syncing.".to_owned())?;
    if tokens.expires_at > unix_now() + 60 {
        return Ok(tokens.access_token);
    }
    let refresh_token = match tokens.refresh_token.clone() {
        Some(refresh_token) => refresh_token,
        None => {
            tokens.needs_reconnect = true;
            write_tokens(&tokens)?;
            return Err("Google sign-in expired. Reconnect your account.".into());
        }
    };
    let response = http_client()?
        .post(TOKEN_ENDPOINT)
        .form(&token_request_form(
            vec![
                ("client_id", tokens.client_id.as_str()),
                ("refresh_token", refresh_token.as_str()),
                ("grant_type", "refresh_token"),
            ],
            configured_client_secret(),
        ))
        .send()
        .await
        .map_err(|error| format!("Could not refresh Google sign-in: {error}"))?;
    if !response.status().is_success() {
        let body = response.text().await.unwrap_or_default();
        let error_code = google_error_code(&body);
        let error = parse_google_error(&body);
        if error_code.as_deref() == Some("invalid_grant") {
            tokens.needs_reconnect = true;
            write_tokens(&tokens)?;
            return Err("Google sign-in expired or was revoked. Reconnect your account.".into());
        }
        return Err(error.unwrap_or_else(|| "Could not refresh Google sign-in".into()));
    }
    let refreshed: TokenResponse = response
        .json()
        .await
        .map_err(|error| format!("Google returned an invalid refresh response: {error}"))?;
    tokens.access_token = refreshed.access_token;
    tokens.expires_at = unix_now().saturating_add(refreshed.expires_in);
    tokens.token_type = refreshed.token_type;
    if refreshed.scope.is_some() {
        tokens.scope = refreshed.scope;
    }
    tokens.needs_reconnect = false;
    write_tokens(&tokens)?;
    Ok(tokens.access_token)
}

/// Reports only whether the saved OAuth grant includes Calendar event reads.
/// This intentionally does not expose any credential or token contents.
pub(crate) fn calendar_event_read_scope_granted() -> Result<Option<bool>, String> {
    Ok(read_tokens()?
        .and_then(|tokens| calendar_event_read_scope_granted_for_scope(tokens.scope.as_deref())))
}

pub(crate) fn google_calendar_has_saved_tokens() -> Result<bool, String> {
    Ok(read_tokens()?.is_some())
}

fn validate_client_id(value: &str) -> Result<String, String> {
    let client_id = value.trim();
    if client_id.is_empty() {
        return Err(
            "Add the public Google OAuth desktop client ID to the Daymark build before connecting."
                .into(),
        );
    }
    if !client_id.ends_with(".apps.googleusercontent.com") || client_id.len() > 512 {
        return Err(
            "The Google OAuth client ID does not look valid. Use the public Desktop app client ID."
                .into(),
        );
    }
    Ok(client_id.to_owned())
}

fn begin_oauth(client_id: &str) -> Result<PendingOAuth, String> {
    let listener = TcpListener::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0)).map_err(
        |error| format!("Could not open the temporary Google sign-in callback: {error}"),
    )?;
    listener
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth2callback");
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let state = Uuid::new_v4().simple().to_string();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));

    let mut authorization_url = Url::parse(AUTH_ENDPOINT).map_err(|error| error.to_string())?;
    authorization_url
        .query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", AUTH_SCOPES)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("state", &state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    open_system_browser(authorization_url.as_str())?;
    let code = wait_for_callback(&listener, CALLBACK_TIMEOUT, &state)?;
    Ok(PendingOAuth {
        code,
        redirect_uri,
        verifier,
    })
}

fn wait_for_callback(
    listener: &TcpListener,
    timeout: Duration,
    expected_state: &str,
) -> Result<String, String> {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        match listener.accept() {
            Ok((mut stream, remote)) => {
                if !remote.ip().is_loopback() {
                    continue;
                }
                stream.set_read_timeout(Some(Duration::from_secs(5))).ok();
                let mut request_line = String::new();
                BufReader::new(&mut stream)
                    .take(8192)
                    .read_line(&mut request_line)
                    .map_err(|error| format!("Could not read Google sign-in response: {error}"))?;
                if !request_line.ends_with('\n') {
                    continue;
                }
                let mut request_parts = request_line.split_whitespace();
                let method = request_parts.next();
                let path = request_parts
                    .next()
                    .ok_or_else(|| "Google sign-in returned an invalid callback.".to_owned())?;
                if method != Some("GET") {
                    continue;
                }
                let callback_url =
                    Url::parse(&format!("http://127.0.0.1{path}")).map_err(|error| {
                        format!("Google sign-in returned an invalid callback URL: {error}")
                    })?;
                if callback_url.path() != "/oauth2callback" {
                    continue;
                }
                let query: std::collections::HashMap<String, String> =
                    callback_url.query_pairs().into_owned().collect();
                let outcome = callback_outcome(&query, expected_state);
                let (status, page) = match &outcome {
                    Ok(None) => (
                        "400 Bad Request",
                        "<!doctype html><meta charset=utf-8><title>Daymark sign-in</title><p>Invalid sign-in callback. Return to Daymark.</p>",
                    ),
                    _ => (
                        "200 OK",
                        "<!doctype html><meta charset=utf-8><title>Daymark sign-in</title><p>You can return to Daymark now.</p>",
                    ),
                };
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                    page.len(),
                    page
                );
                let _ = stream.write_all(response.as_bytes());
                match outcome {
                    Ok(Some(code)) => return Ok(code),
                    Ok(None) => continue,
                    Err(error) => return Err(error),
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                if std::time::Instant::now() >= deadline {
                    return Err("Google sign-in timed out. Try again.".into());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(format!("Google sign-in callback failed: {error}")),
        }
    }
}

async fn exchange_code(pending: PendingOAuth, client_id: String) -> Result<OAuthTokens, String> {
    let response = http_client()?
        .post(TOKEN_ENDPOINT)
        .form(&token_request_form(
            vec![
                ("client_id", client_id.as_str()),
                ("code", pending.code.as_str()),
                ("code_verifier", pending.verifier.as_str()),
                ("redirect_uri", pending.redirect_uri.as_str()),
                ("grant_type", "authorization_code"),
            ],
            configured_client_secret(),
        ))
        .send()
        .await
        .map_err(|error| format!("Could not finish Google sign-in: {error}"))?;
    if !response.status().is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format_google_error(
            &body,
            "Could not finish Google sign-in",
        ));
    }
    let token: TokenResponse = response
        .json()
        .await
        .map_err(|error| format!("Google returned an invalid token response: {error}"))?;
    Ok(OAuthTokens {
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        expires_at: unix_now().saturating_add(token.expires_in),
        token_type: token.token_type,
        scope: token.scope,
        needs_reconnect: false,
        client_id,
    })
}

fn format_google_error(body: &str, fallback: &str) -> String {
    parse_google_error(body).unwrap_or_else(|| fallback.to_owned())
}

fn parse_google_error(body: &str) -> Option<String> {
    serde_json::from_str::<OAuthError>(body)
        .map(|error| {
            error
                .error_description
                .filter(|description| !description.trim().is_empty())
                .unwrap_or(error.error)
        })
        .ok()
}

fn google_error_code(body: &str) -> Option<String> {
    serde_json::from_str::<OAuthError>(body)
        .ok()
        .map(|error| error.error)
}

fn token_to_revoke(tokens: &OAuthTokens) -> &str {
    tokens
        .refresh_token
        .as_deref()
        .unwrap_or(tokens.access_token.as_str())
}

fn callback_outcome(
    query: &std::collections::HashMap<String, String>,
    expected_state: &str,
) -> Result<Option<String>, String> {
    let received_state = query.get("state").map(String::as_str).unwrap_or_default();
    if !state_matches(expected_state, received_state) {
        return Ok(None);
    }
    if let Some(error) = query.get("error") {
        return Err(if error == "access_denied" {
            "Google sign-in was cancelled.".into()
        } else {
            format!("Google sign-in failed: {error}")
        });
    }
    query
        .get("code")
        .filter(|value| !value.is_empty())
        .cloned()
        .map(Some)
        .ok_or_else(|| "Google did not return an authorization code.".to_owned())
}

async fn revoke_token(token: &str) -> Result<(), String> {
    let response = http_client()?
        .post("https://oauth2.googleapis.com/revoke")
        .form(&[("token", token)])
        .send()
        .await
        .map_err(|error| format!("revocation request failed: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("Google returned HTTP {}", response.status()));
    }
    Ok(())
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .https_only(true)
        .build()
        .map_err(|error| format!("Could not initialize secure Google connection: {error}"))
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn state_matches(expected: &str, received: &str) -> bool {
    !expected.is_empty() && expected == received
}

#[cfg(windows)]
fn open_system_browser(url: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let url: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
    let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            url.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (result as isize) <= 32 {
        return Err("Could not open the system browser for Google sign-in.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_system_browser(_url: &str) -> Result<(), String> {
    Err("Google Calendar sign-in is currently supported in the Windows desktop app only.".into())
}

#[cfg(windows)]
fn read_tokens() -> Result<Option<OAuthTokens>, String> {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt};
    use windows_sys::Win32::Security::Credentials::{
        CRED_TYPE_GENERIC, CREDENTIALW, CredFree, CredReadW,
    };
    let target: Vec<u16> = OsStr::new(CREDENTIAL_TARGET)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut raw: *mut CREDENTIALW = std::ptr::null_mut();
    let read = unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut raw) };
    if read == 0 {
        let error = std::io::Error::last_os_error();
        return if error.raw_os_error() == Some(1168) {
            Ok(None)
        } else {
            Err(format!(
                "Could not read Google sign-in from Windows Credential Manager: {error}"
            ))
        };
    }
    let parsed = if raw.is_null() {
        Err("Windows returned an empty Google sign-in record. Reconnect Google Calendar.".into())
    } else {
        let credential = unsafe { &*raw };
        let size = credential.CredentialBlobSize as usize;
        let blob = credential.CredentialBlob;
        if size == 0 {
            Err("Saved Google sign-in data is empty. Reconnect Google Calendar.".into())
        } else if size > MAX_OAUTH_TOKEN_BLOB_BYTES {
            Err("Saved Google sign-in data is too large. Reconnect Google Calendar.".into())
        } else if blob.is_null() {
            Err("Saved Google sign-in data is invalid. Reconnect Google Calendar.".into())
        } else {
            let bytes = unsafe { std::slice::from_raw_parts(blob, size) };
            parse_token_blob(bytes)
        }
    };
    if !raw.is_null() {
        unsafe { CredFree(raw.cast()) };
    }
    parsed.map(Some)
}

#[cfg(not(windows))]
fn read_tokens() -> Result<Option<OAuthTokens>, String> {
    Ok(None)
}

#[cfg(windows)]
fn write_tokens(tokens: &OAuthTokens) -> Result<(), String> {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt};
    use windows_sys::Win32::Security::Credentials::{
        CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW,
        CredWriteW,
    };
    let mut target: Vec<u16> = OsStr::new(CREDENTIAL_TARGET)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut username: Vec<u16> = OsStr::new("Google OAuth")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut blob = serde_json::to_vec(tokens).map_err(|error| error.to_string())?;
    if blob.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
        blob.fill(0);
        return Err("Google sign-in response is too large for Windows Credential Manager.".into());
    }
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        UserName: username.as_mut_ptr(),
        ..Default::default()
    };
    let result = unsafe { CredWriteW(&credential, 0) };
    blob.fill(0);
    if result == 0 {
        return Err(format!(
            "Could not save Google sign-in in Windows Credential Manager: {}",
            std::io::Error::last_os_error()
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn write_tokens(_tokens: &OAuthTokens) -> Result<(), String> {
    Err("Secure Google token storage is only available in the Windows desktop app.".into())
}

#[cfg(windows)]
fn delete_tokens() -> Result<(), String> {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt};
    use windows_sys::Win32::Security::Credentials::{CRED_TYPE_GENERIC, CredDeleteW};
    let target: Vec<u16> = OsStr::new(CREDENTIAL_TARGET)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let result = unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) };
    if result == 0 {
        let error = std::io::Error::last_os_error();
        if error.raw_os_error() != Some(1168) {
            return Err(format!("Could not disconnect Google Calendar: {error}"));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn delete_tokens() -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::apply_migrations;
    use rusqlite::Connection;
    use std::sync::Mutex;

    #[test]
    fn verifier_is_valid_pkce_length_and_challenge_is_url_safe() {
        let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        assert!((43..=128).contains(&verifier.len()));
        assert_eq!(challenge.len(), 43);
        assert!(!challenge.contains('='));
        assert!(
            challenge
                .chars()
                .all(|character| character.is_ascii_alphanumeric()
                    || character == '-'
                    || character == '_')
        );
    }

    #[test]
    fn client_id_must_be_public_google_desktop_identifier() {
        assert!(validate_client_id("123.apps.googleusercontent.com").is_ok());
        assert!(validate_client_id("").is_err());
        assert!(validate_client_id("private-secret").is_err());
    }

    #[test]
    fn oauth_callback_state_must_match_the_generated_state() {
        assert!(state_matches("fresh-random-state", "fresh-random-state"));
        assert!(!state_matches("fresh-random-state", "other-state"));
        assert!(!state_matches("", ""));
    }

    #[test]
    fn wrong_state_callback_is_ignored_before_code_is_accepted() {
        let query = std::collections::HashMap::from([
            ("code".into(), "untrusted-code".into()),
            ("state".into(), "wrong-state".into()),
        ]);
        assert_eq!(callback_outcome(&query, "expected-state").unwrap(), None);

        let query = std::collections::HashMap::from([
            ("code".into(), "google-code".into()),
            ("state".into(), "expected-state".into()),
        ]);
        assert_eq!(
            callback_outcome(&query, "expected-state").unwrap(),
            Some("google-code".into())
        );
    }

    #[test]
    fn reconnect_marker_is_backward_compatible_and_persistable() {
        let legacy: OAuthTokens =
            serde_json::from_str(r#"{"accessToken":"a","expiresAt":1,"clientId":"id"}"#).unwrap();
        assert!(!legacy.needs_reconnect);
        let reconnect: OAuthTokens = serde_json::from_str(
            r#"{"accessToken":"a","expiresAt":1,"clientId":"id","needsReconnect":true}"#,
        )
        .unwrap();
        assert!(reconnect.needs_reconnect);
    }

    #[test]
    fn credential_blob_parser_rejects_empty_oversized_and_malformed_data() {
        assert!(parse_token_blob(&[]).is_err());
        assert!(parse_token_blob(&vec![b'x'; MAX_OAUTH_TOKEN_BLOB_BYTES + 1]).is_err());
        assert!(parse_token_blob(b"not-json").is_err());
        let token =
            parse_token_blob(br#"{"accessToken":"access","expiresAt":1,"clientId":"id"}"#).unwrap();
        assert_eq!(token.access_token, "access");
    }

    #[test]
    fn auth_status_distinguishes_missing_credentials_from_store_failures() {
        let disconnected = google_auth_status_from_tokens(Ok(None)).unwrap();
        assert!(!disconnected.connected);
        assert!(!disconnected.needs_reconnect);

        let error =
            google_auth_status_from_tokens(Err("internal credential store detail".to_owned()))
                .unwrap_err();
        assert_eq!(error, AUTH_STATUS_READ_ERROR);
        assert!(!error.contains("internal credential store detail"));
    }

    #[test]
    fn auth_status_requires_refresh_when_saved_grant_lacks_calendar_event_read_scope() {
        let tokens: OAuthTokens = serde_json::from_str(
            r#"{"accessToken":"access","refreshToken":"refresh","expiresAt":9999999999,"scope":"https://www.googleapis.com/auth/calendar.calendarlist.readonly","clientId":"id"}"#,
        )
        .unwrap();

        let status = google_auth_status_for_token(&tokens);

        assert!(status.connected);
        assert!(status.needs_reconnect);
        assert!(status.notice.unwrap().contains("missing permission"));
    }

    #[test]
    fn disconnect_uses_refresh_token_or_falls_back_to_access_token() {
        let mut tokens: OAuthTokens = serde_json::from_str(
            r#"{"accessToken":"access","refreshToken":"refresh","expiresAt":1,"clientId":"id"}"#,
        )
        .unwrap();
        assert_eq!(token_to_revoke(&tokens), "refresh");
        tokens.refresh_token = None;
        assert_eq!(token_to_revoke(&tokens), "access");
    }

    #[test]
    fn newer_disconnect_cancels_pending_google_connect() {
        let connect_generation = begin_google_calendar_account_action();
        let disconnect_generation = begin_google_calendar_account_action();

        assert!(disconnect_generation > connect_generation);
        assert!(!is_current_google_calendar_account_action(
            connect_generation
        ));
        assert!(is_current_google_calendar_account_action(
            disconnect_generation
        ));
    }

    #[test]
    fn invalid_grant_code_is_available_even_with_a_description() {
        let body = r#"{"error":"invalid_grant","error_description":"Token revoked"}"#;
        assert_eq!(google_error_code(body).as_deref(), Some("invalid_grant"));
        assert_eq!(parse_google_error(body).as_deref(), Some("Token revoked"));
    }

    #[test]
    fn token_response_never_requires_a_client_secret() {
        let response: TokenResponse = serde_json::from_str(r#"{"access_token":"access","expires_in":3600,"refresh_token":"refresh","token_type":"Bearer"}"#).unwrap();
        assert_eq!(response.refresh_token.as_deref(), Some("refresh"));
    }

    #[test]
    fn token_request_form_includes_a_nonempty_optional_client_secret() {
        let fields = vec![("client_id", "client-id"), ("grant_type", "refresh_token")];

        let without_secret = token_request_form(fields.clone(), None);
        assert_eq!(without_secret, fields);

        let with_secret = token_request_form(fields, Some("desktop-client-secret"));
        assert_eq!(
            with_secret.last(),
            Some(&("client_secret", "desktop-client-secret"))
        );
        assert_eq!(
            token_request_form(vec![("client_id", "client-id")], Some("  ")),
            vec![("client_id", "client-id")]
        );
    }

    #[test]
    fn account_cleanup_removes_imported_events_and_detaches_local_events_but_keeps_marker() {
        let connection = Connection::open_in_memory().unwrap();
        apply_migrations(&connection).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,created_at,updated_at,last_synced_at) VALUES ('local','Daymark event','2026-12-01T09:00:00+00:00','2026-12-01T10:00:00+00:00',0,1,2,'2026-12-01','2026-12-01','remote-local','daymark','now','now','now')",
            [],
        ).unwrap();
        connection.execute(
            "INSERT INTO calendar_events (id,title,start_at,end_at,all_day,start_ms,end_ms,start_date,end_date,google_event_id,source,created_at,updated_at,last_synced_at) VALUES ('imported','Old account event','2026-12-01T11:00:00+00:00','2026-12-01T12:00:00+00:00',0,3,4,'2026-12-01','2026-12-01','remote-imported','google','now','now','now')",
            [],
        ).unwrap();
        connection.execute(
            "INSERT INTO google_calendar_sync_state (id,calendar_id,sync_token,updated_at) VALUES (1,'old-calendar','old-token','now')",
            [],
        ).unwrap();
        connection.execute(
            "INSERT INTO todo_items (id,date,title,completed,created_at,updated_at) VALUES ('task','2026-12-01','Keep task',0,'now','now')",
            [],
        ).unwrap();
        let database = Database(Mutex::new(connection));

        clear_google_calendar_cache(&database).unwrap();

        let connection = database.0.lock().unwrap();
        let local: (Option<String>, Option<String>, String) = connection
            .query_row(
                "SELECT google_event_id,last_synced_at,title FROM calendar_events WHERE id='local'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(local, (None, Some("now".into()), "Daymark event".into()));
        let imported_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM calendar_events WHERE source='google'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let sync_state_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM google_calendar_sync_state",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let tasks_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM todo_items WHERE id='task'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(imported_count, 0);
        assert_eq!(sync_state_count, 0);
        assert_eq!(tasks_count, 1);
    }
}
