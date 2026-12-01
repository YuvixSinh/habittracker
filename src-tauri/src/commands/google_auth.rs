use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::async_runtime;
use url::Url;
use uuid::Uuid;

const AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const AUTH_SCOPES: &str =
    "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/tasks";
const CREDENTIAL_TARGET: &str = "Daymark.GoogleCalendar.OAuth";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);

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
pub async fn google_calendar_auth_status() -> GoogleAuthStatus {
    match read_tokens() {
        Ok(Some(tokens)) => {
            let now = unix_now();
            GoogleAuthStatus {
                connected: true,
                expires_at: Some(tokens.expires_at),
                needs_reconnect: tokens.needs_reconnect
                    || (tokens.refresh_token.is_none() && tokens.expires_at <= now + 30),
                notice: None,
            }
        }
        _ => GoogleAuthStatus {
            connected: false,
            expires_at: None,
            needs_reconnect: false,
            notice: None,
        },
    }
}

#[tauri::command]
pub async fn google_calendar_connect(client_id: String) -> Result<GoogleAuthStatus, String> {
    let client_id = validate_client_id(&client_id)?;
    let oauth_client_id = client_id.clone();
    let pending = async_runtime::spawn_blocking(move || begin_oauth(&oauth_client_id))
        .await
        .map_err(|error| format!("Google sign-in could not start: {error}"))??;
    let mut tokens = exchange_code(pending, client_id.clone()).await?;
    if tokens.refresh_token.is_none() {
        if let Ok(Some(previous)) = read_tokens() {
            if previous.client_id == client_id {
                tokens.refresh_token = previous.refresh_token;
            }
        }
    }
    write_tokens(&tokens)?;
    Ok(GoogleAuthStatus {
        connected: true,
        expires_at: Some(tokens.expires_at),
        needs_reconnect: tokens.refresh_token.is_none(),
        notice: None,
    })
}

#[tauri::command]
pub async fn google_calendar_disconnect() -> Result<GoogleAuthStatus, String> {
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
        .form(&[
            ("client_id", tokens.client_id.as_str()),
            ("refresh_token", refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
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
        .form(&[
            ("client_id", client_id.as_str()),
            ("code", pending.code.as_str()),
            ("code_verifier", pending.verifier.as_str()),
            ("redirect_uri", pending.redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
        ])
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
        CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC,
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
    let credential = unsafe { &*raw };
    let bytes = unsafe {
        std::slice::from_raw_parts(
            credential.CredentialBlob,
            credential.CredentialBlobSize as usize,
        )
    };
    let parsed = serde_json::from_slice(bytes)
        .map_err(|error| format!("Saved Google sign-in data is invalid: {error}"));
    unsafe {
        CredFree(raw.cast());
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
        CredWriteW, CREDENTIALW, CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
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
    use windows_sys::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};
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

    #[test]
    fn verifier_is_valid_pkce_length_and_challenge_is_url_safe() {
        let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        assert!((43..=128).contains(&verifier.len()));
        assert_eq!(challenge.len(), 43);
        assert!(!challenge.contains('='));
        assert!(challenge
            .chars()
            .all(|character| character.is_ascii_alphanumeric()
                || character == '-'
                || character == '_'));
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
}
