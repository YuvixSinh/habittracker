use std::{env, fs, path::PathBuf};

const GOOGLE_CLIENT_SECRET_ENV: &str = "DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET";

fn main() {
    load_local_google_client_secret();
    tauri_build::build()
}

fn load_local_google_client_secret() {
    println!("cargo:rerun-if-env-changed={GOOGLE_CLIENT_SECRET_ENV}");
    let manifest_dir = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let Some(repo_root) = manifest_dir.parent() else {
        return;
    };
    let env_file = repo_root.join(".env.local");
    println!("cargo:rerun-if-changed={}", env_file.display());

    let secret = env::var(GOOGLE_CLIENT_SECRET_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| read_env_file_value(&env_file, GOOGLE_CLIENT_SECRET_ENV));
    let generated =
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("daymark_google_client_secret.rs");
    let generated_value = match secret {
        Some(secret) => {
            let secret = secret.trim();
            if secret.contains('\r') || secret.contains('\n') {
                panic!("{GOOGLE_CLIENT_SECRET_ENV} must be a single-line value");
            }
            format!("Some({secret:?})\n")
        }
        None => "None\n".to_owned(),
    };
    fs::write(generated, generated_value).expect("could not write generated Google OAuth config");
}

fn read_env_file_value(path: &std::path::Path, key: &str) -> Option<String> {
    let contents = fs::read_to_string(path).ok()?;
    contents.lines().find_map(|line| {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            return None;
        }
        let (name, value) = line.split_once('=')?;
        if name.trim() != key {
            return None;
        }
        let value = value.trim();
        let value = value
            .strip_prefix('"')
            .and_then(|value| value.strip_suffix('"'))
            .or_else(|| {
                value
                    .strip_prefix('\'')
                    .and_then(|value| value.strip_suffix('\''))
            })
            .unwrap_or(value)
            .trim();
        (!value.is_empty()).then(|| value.to_owned())
    })
}
