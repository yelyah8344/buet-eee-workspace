// Learn workspace (Study tab): one generic chat call. Prompts, schemas and the teaching flow
// live in the frontend (learn-store.js) so the learner can edit the prompts.
// Cloud models only: the learner's ChatGPT or Claude plan ("chatgpt:…", "claude:…", see
// learn_cli.rs), a provider with their own key ("openai:…", "anthropic:…", "gemini:…",
// "openrouter:…"), or Ollama Cloud ("gpt-oss:120b-cloud").
// Keys live in learn-keys.bin in the app data folder, outside planner data and backups, encrypted
// with Windows DPAPI for this Windows user only. They never go back to the webview, into errors,
// into prompts or to any program the tutor starts.
use crate::assistant::{main_window, ollama_models, response_json, Assistant, OLLAMA};
use crate::learn_cli;
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Map, Value};
use std::fs;
use std::path::PathBuf;
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, State, WebviewWindow};

const PROVIDERS: [&str; 4] = ["openai", "anthropic", "gemini", "openrouter"];
const CLI_PROVIDERS: [&str; 2] = ["chatgpt", "claude"];
const NO_MODEL: &str = "Connect ChatGPT, Claude, Gemini or another cloud model in Study settings first.";
const KEYS_FILE: &str = "learn-keys.bin";
// Plain-text file from 1.10 and 1.11; encrypted and removed on first read.
const OLD_KEYS_FILE: &str = "learn-keys.json";
const MAX_KEY: usize = 400;

const MAX_SYSTEM: usize = 40_000;
const MAX_IMAGE_BASE64: usize = 4_000_000;
// Four full-size images and the longest session.
const MAX_BODY: usize = 20_000_000;

/// Tickets the frontend has stopped (the running call with that ticket returns early), and the HTTPS client for provider APIs.
pub struct LearnState {
    cancel: Mutex<HashSet<u64>>,
    cloud: Result<Client, String>,
    models: Mutex<Option<Value>>,
}

impl LearnState {
    pub fn new() -> Self {
        let cloud = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(300))
            .https_only(true)
            .build()
            .map_err(|_| "The cloud model client could not start.".to_owned());
        Self { cancel: Mutex::new(HashSet::new()), cloud, models: Mutex::new(None) }
    }
}

fn keys_path(window: &WebviewWindow) -> Result<PathBuf, String> {
    let dir = window.app_handle().path().app_data_dir().map_err(|_| "The app data folder is unavailable.".to_owned())?;
    Ok(dir.join(KEYS_FILE))
}

/// Windows DPAPI: only this Windows user on this PC can decrypt, so a copied app data folder or
/// backup of it does not carry usable keys.
mod dpapi {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    const ENTROPY: &[u8] = b"buet-eee-workspace study tutor keys";

    fn run(data: &[u8], protect: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: u32::try_from(data.len()).ok()?, pbData: data.as_ptr().cast_mut() };
        let entropy = CRYPT_INTEGER_BLOB { cbData: ENTROPY.len() as u32, pbData: ENTROPY.as_ptr().cast_mut() };
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // SAFETY: the blobs point at live buffers; the output is copied, then freed with LocalFree as documented.
        unsafe {
            let ok = if protect {
                CryptProtectData(&input, std::ptr::null(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            } else {
                CryptUnprotectData(&input, std::ptr::null_mut(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            };
            if ok == 0 || out.pbData.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            std::ptr::write_bytes(out.pbData, 0, out.cbData as usize);
            LocalFree(out.pbData.cast());
            Some(bytes)
        }
    }

    pub fn protect(data: &[u8]) -> Option<Vec<u8>> {
        run(data, true)
    }

    pub fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
        run(data, false)
    }
}

fn parse_keys(bytes: &[u8]) -> Option<Map<String, Value>> {
    serde_json::from_slice::<Value>(bytes).ok()?.as_object().cloned()
}

fn write_keys(path: &PathBuf, keys: Map<String, Value>) -> Result<(), String> {
    let failed = |_| "Could not save the key.".to_owned();
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(failed)?;
    }
    let sealed = dpapi::protect(Value::Object(keys).to_string().as_bytes()).ok_or("Could not save the key.")?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, sealed).map_err(failed)?;
    fs::rename(&tmp, path).map_err(failed)
}

fn read_keys(window: &WebviewWindow) -> Map<String, Value> {
    let Ok(path) = keys_path(window) else { return Map::new() };
    if let Some(keys) = fs::read(&path).ok().and_then(|b| dpapi::unprotect(&b)).and_then(|b| parse_keys(&b)) {
        return keys;
    }
    // Move a plain-text file from an older version into the encrypted one.
    let old = path.with_file_name(OLD_KEYS_FILE);
    let Some(keys) = fs::read(&old).ok().and_then(|b| parse_keys(&b)) else { return Map::new() };
    if write_keys(&path, keys.clone()).is_ok() {
        let _ = fs::write(&old, b"{}");
        let _ = fs::remove_file(&old);
    }
    keys
}

/// Hides any saved key, and anything shaped like one, in text that came back from a provider.
pub(crate) fn scrub(text: &str, secrets: &[&str]) -> String {
    let mut text = text.to_owned();
    for s in secrets.iter().filter(|s| s.len() >= 8) {
        text = text.replace(s, "[hidden]");
    }
    let looks_secret = |w: &str| {
        let w = w.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-');
        (w.len() >= 24 && w.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') && w.bytes().any(|b| b.is_ascii_digit()))
            || ["sk-", "AIza", "ya29.", "ghp_", "Bearer"].iter().any(|p| w.starts_with(p) && w.len() > 10)
    };
    text.split(' ').map(|w| if looks_secret(w) { "[hidden]" } else { w }).collect::<Vec<_>>().join(" ")
}

fn valid_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= MAX_KEY && key.bytes().all(|b| b.is_ascii_graphic())
}

/// Which providers have a saved key: `{"openai": true, ...}`. Never returns the keys.
#[tauri::command]
pub fn learn_keys_status(window: WebviewWindow) -> Result<Value, String> {
    main_window(&window)?;
    let keys = read_keys(&window);
    Ok(Value::Object(PROVIDERS.iter().map(|p| (p.to_string(), json!(keys.get(*p).is_some()))).collect()))
}

/// Saves (or with an empty key removes) one provider key.
#[tauri::command]
pub fn learn_key_set(window: WebviewWindow, provider: String, key: String) -> Result<(), String> {
    main_window(&window)?;
    if !PROVIDERS.contains(&provider.as_str()) {
        return Err("Unknown provider.".into());
    }
    let key = key.trim();
    let mut keys = read_keys(&window);
    if key.is_empty() {
        keys.remove(&provider);
    } else if valid_key(key) {
        keys.insert(provider, json!(key));
    } else {
        return Err("That does not look like an API key.".into());
    }
    write_keys(&keys_path(&window)?, keys)
}

/// Splits "openai:gpt-5" into ("openai", "gpt-5"); anything else is an Ollama model.
fn split_model(model: &str) -> (&str, &str) {
    match model.split_once(':') {
        Some((p, rest)) if PROVIDERS.contains(&p) || CLI_PROVIDERS.contains(&p) => (p, rest),
        _ => ("ollama", model),
    }
}

/// Ollama Cloud models end in ":cloud" or "-cloud". Others would run on this PC.
fn is_ollama_cloud(name: &str) -> bool {
    name.ends_with(":cloud") || name.ends_with("-cloud")
}

/// Where a provider answers one call, with the headers for the learner's key. Blood makes the body.
fn chat_request(provider: &str, model: &str, key: &str) -> (String, Vec<(&'static str, String)>) {
    let url = match provider {
        "anthropic" => "https://api.anthropic.com/v1/messages".into(),
        "gemini" => format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"),
        "openrouter" => "https://openrouter.ai/api/v1/chat/completions".into(),
        _ => "https://api.openai.com/v1/chat/completions".into(),
    };
    (url, models_request(provider, key).1)
}

/// Where a provider lists its models, with the headers for the learner's key.
fn models_request(provider: &str, key: &str) -> (&'static str, Vec<(&'static str, String)>) {
    match provider {
        "anthropic" => ("https://api.anthropic.com/v1/models?limit=100", vec![("x-api-key", key.into()), ("anthropic-version", "2023-06-01".into())]),
        "gemini" => ("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", vec![("x-goog-api-key", key.into())]),
        "openrouter" => ("https://openrouter.ai/api/v1/models", vec![("authorization", format!("Bearer {key}"))]),
        _ => ("https://api.openai.com/v1/models", vec![("authorization", format!("Bearer {key}"))]),
    }
}

async fn provider_send(mut request: RequestBuilder, provider: &str, headers: Vec<(&'static str, String)>) -> Result<Value, String> {
    let secrets: Vec<String> = headers.iter().filter(|(n, _)| *n != "anthropic-version").map(|(_, v)| v.trim_start_matches("Bearer ").to_owned()).collect();
    for (name, value) in headers {
        let mut value = reqwest::header::HeaderValue::from_str(&value).map_err(|_| format!("The saved {provider} key is not valid. Save it again in Study settings."))?;
        value.set_sensitive(true);
        request = request.header(name, value);
    }
    let mut response = request.send().await.map_err(|e| {
        if e.is_timeout() { format!("{provider} timed out. Please retry.") } else { format!("Could not reach {provider}. Check the internet connection.") }
    })?;
    let status = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| format!("The {provider} reply was interrupted."))? {
        if bytes.len() + chunk.len() > 4 * 1_048_576 {
            return Err(format!("The {provider} reply was too large."));
        }
        bytes.extend(chunk);
    }
    let data: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if !status.is_success() {
        let detail = data["error"]["message"].as_str().or(data["error"].as_str()).unwrap_or("");
        let secrets: Vec<&str> = secrets.iter().map(String::as_str).collect();
        let detail: String = scrub(detail, &secrets).chars().take(300).collect();
        return Err(format!("{provider} returned HTTP {}{}{}", status.as_u16(), if detail.is_empty() { "" } else { ": " }, detail));
    }
    Ok(data)
}

/// Bare base64 PNG or JPEG (no data: prefix): checks the signature and alphabet only.
pub(crate) fn valid_image_base64(data: &str) -> bool {
    data.len() <= MAX_IMAGE_BASE64
        && data.len() % 4 == 0
        && (data.starts_with("iVBORw0KGgo") || data.starts_with("/9j/"))
        && data.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
}

pub(crate) fn valid_model_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b':' | b'/' | b'-' | b'_'))
}

// Blood checks the conversation itself (blood/provider.blood); these are the limits for anything sent from here.
fn check_request(system: &str, input: &str, images: &[String]) -> Result<(), String> {
    if system.trim().is_empty() || system.len() > MAX_SYSTEM {
        return Err("The tutor instructions are empty or too long.".into());
    }
    if input.is_empty() || input.len() > MAX_BODY || images.iter().map(String::len).sum::<usize>() > MAX_BODY {
        return Err("This session is too long to send. Summarise it or start a new one.".into());
    }
    if !images.iter().all(|i| valid_image_base64(i)) {
        return Err("Attach at most four PNG or JPEG images under 3 MB each.".into());
    }
    Ok(())
}

/// What the learner can pick: `{lists: {provider: its own answer}, ollama: [cloud model], chatgpt, claude}`.
/// Blood picks the chat models and the first one to use.
/// Kept after the first look; `refresh` looks again.
#[tauri::command]
pub async fn learn_models(window: WebviewWindow, state: State<'_, Result<Assistant, String>>, learn: State<'_, LearnState>, refresh: bool) -> Result<Value, String> {
    main_window(&window)?;
    if !refresh {
        if let Some(known) = learn.models.lock().ok().and_then(|m| m.clone()) {
            return Ok(known);
        }
    }
    let state = state.inner().as_ref().map_err(Clone::clone)?;
    let keys = read_keys(&window);
    let client = learn.cloud.as_ref().map_err(Clone::clone)?;
    let listed = |provider: &'static str| {
        let key = keys.get(provider).and_then(Value::as_str).map(str::to_owned);
        async move {
            let (url, headers) = models_request(provider, &key?);
            let data = provider_send(client.get(url).timeout(Duration::from_secs(15)), provider, headers).await;
            // With a key but no list, the learner can still type a model id.
            Some(data.unwrap_or_else(|_| json!({})))
        }
    };
    let (chatgpt, claude, ollama, openai, anthropic, gemini, openrouter) = tokio::join!(
        learn_cli::chatgpt_status(), learn_cli::claude_status(), ollama_models(&state.local),
        listed("openai"), listed("anthropic"), listed("gemini"), listed("openrouter"));
    let mut lists = Map::new();
    for (name, list) in [("openai", openai), ("anthropic", anthropic), ("gemini", gemini), ("openrouter", openrouter)] {
        if let Some(list) = list {
            lists.insert(name.into(), list);
        }
    }
    if chatgpt["signedIn"] == true {
        lists.insert("chatgpt".into(), chatgpt["catalog"].clone());
    }
    if claude["signedIn"] == true {
        lists.insert("claude".into(), true.into());
    }
    let ollama: Vec<String> = ollama.unwrap_or_default().into_iter().filter(|m| is_ollama_cloud(m)).collect();
    let found = json!({"lists": lists, "ollama": ollama, "chatgpt": chatgpt, "claude": claude});
    if let Ok(mut known) = learn.models.lock() {
        *known = Some(found.clone());
    }
    Ok(found)
}

/// Opens an approved external page in the default browser.
#[tauri::command]
pub fn learn_open_link(window: WebviewWindow, link: String) -> Result<(), String> {
    use crate::assistant::wide;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    main_window(&window)?;
    let drive_url;
    let url = match link.as_str() {
        "gemini-key" => "https://aistudio.google.com/apikey",
        "ollama" => "https://ollama.com/",
        "programming" => "https://workspace.bueteee.workers.dev",
        "claude-study" => "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BUET%20EEE&connectorUrl=https%3A%2F%2Fworkspace.bueteee.workers.dev%2Fstudy",
        "claude-planner" => concat!("https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BUET%20EEE&connectorUrl=https%3A%2F%2Fworkspace.bueteee.workers.dev", "%2Fmcp"),
        "passkey-settings" => "https://workspace.bueteee.workers.dev/#passkeys",
        link if link.starts_with("passkey:") => {
            let binding = &link["passkey:".len()..];
            if binding.len() != 64 || !binding.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("Invalid sign-in request.".into());
            }
            drive_url = format!("https://workspace.bueteee.workers.dev/desktop-sign-in#passkey={binding}");
            drive_url.as_str()
        }
        link if link.starts_with("drive-folder:") => {
            let id = &link["drive-folder:".len()..];
            if !(1..=128).contains(&id.len()) ||
                !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err("Invalid Drive folder.".into());
            }
            drive_url = format!("https://drive.google.com/drive/folders/{id}");
            drive_url.as_str()
        }
        _ => return Err("Unknown link.".into()),
    };
    let operation = wide("open");
    let target = wide(url);
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), operation.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), 1)
    } as isize;
    if result <= 32 {
        return Err("Windows could not open your browser. Go to ".to_string() + url + " yourself.");
    }
    Ok(())
}

/// Installs a plan program ("install") or opens its own sign-in window ("signin") for ChatGPT
/// or Claude. The sign-in stays with that program; nothing about it reaches the planner.
#[tauri::command]
pub async fn learn_cli_setup(window: WebviewWindow, learn: State<'_, LearnState>, provider: String, action: String) -> Result<(), String> {
    main_window(&window)?;
    if !CLI_PROVIDERS.contains(&provider.as_str()) {
        return Err("Unknown program.".into());
    }
    let result = match action.as_str() {
        "install" => learn_cli::install(&provider).await,
        "signin" => learn_cli::sign_in(&provider),
        _ => Err("Unknown action.".into()),
    };
    if let Ok(mut known) = learn.models.lock() {
        *known = None;
    }
    result
}

/// Adds the BUET EEE site to ChatGPT (Codex) or Antigravity on this PC.
#[tauri::command]
pub async fn learn_connect_app(window: WebviewWindow, app: String, access: String) -> Result<String, String> {
    main_window(&window)?;
    learn_cli::connect_app(&app, &access).await
}

/// Stops the running learn_chat call with this ticket; other sessions keep going.
#[tauri::command]
pub fn learn_cancel(window: WebviewWindow, learn: State<'_, LearnState>, ticket: u64) -> Result<(), String> {
    main_window(&window)?;
    learn.cancel.lock().map_err(|_| "Could not stop the model.".to_owned())?.insert(ticket);
    Ok(())
}

type Reply<T> = std::pin::Pin<Box<dyn std::future::Future<Output = Result<T, String>> + Send>>;

/// Waits for a call unless the learner stops it. Dropping the request closes the connection or ends the program.
async fn until_stopped<T>(learn: &LearnState, ticket: u64, mut request: Reply<T>) -> Result<T, String> {
    loop {
        if learn.cancel.lock().is_ok_and(|mut stopped| stopped.remove(&ticket)) {
            return Err("Stopped.".into());
        }
        if let Ok(result) = tokio::time::timeout(Duration::from_millis(200), &mut request).await {
            return result;
        }
    }
}

/// Sends one call with the learner's own key and returns the provider's answer. Blood makes the
/// body and reads the answer; the key and the address stay here.
#[tauri::command]
pub async fn learn_send(window: WebviewWindow, learn: State<'_, LearnState>, model: String, body: String, ticket: u64) -> Result<Value, String> {
    main_window(&window)?;
    let (provider, name) = split_model(&model);
    if !valid_model_name(&model) || !PROVIDERS.contains(&provider) {
        return Err("Choose a model in Study settings.".into());
    }
    if body.len() > MAX_BODY {
        return Err("This session is too long to send. Summarise it or start a new one.".into());
    }
    let key = read_keys(&window).get(provider).and_then(Value::as_str).map(str::to_owned)
        .ok_or_else(|| format!("Add your {provider} key in Study settings first."))?;
    let client = learn.cloud.as_ref().map_err(Clone::clone)?;
    let (url, headers) = chat_request(provider, name, &key);
    let request = client.post(url).header("content-type", "application/json").body(body);
    let provider = provider.to_owned();
    until_stopped(&learn, ticket, Box::pin(async move { provider_send(request, &provider, headers).await })).await
}

/// One chat call to a plan program or Ollama Cloud. Blood writes `input` (the prompt, or the body for Ollama)
/// and reads what comes back. Dropping the request (Stop) closes the connection or ends the program.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn learn_chat(
    window: WebviewWindow,
    state: State<'_, Result<Assistant, String>>,
    learn: State<'_, LearnState>,
    system: String,
    input: String,
    images: Vec<String>,
    model: Option<String>,
    effort: Option<String>,
    ticket: u64,
) -> Result<Value, String> {
    main_window(&window)?;
    check_request(&system, &input, &images)?;
    let model = model.filter(|m| !m.trim().is_empty()).ok_or(NO_MODEL)?;
    if !valid_model_name(&model) {
        return Err("Choose a model in Study settings.".into());
    }
    let (provider, name) = split_model(&model);
    if PROVIDERS.contains(&provider) {
        return Err("Choose a model in Study settings.".into());
    }
    if provider == "ollama" && !is_ollama_cloud(name) {
        return Err("The tutor uses cloud models only. Choose one in Study settings.".into());
    }
    let effort = effort.filter(|e| matches!(e.as_str(), "low" | "medium" | "high")).unwrap_or_else(|| "low".into());
    let request: Reply<Value> = if CLI_PROVIDERS.contains(&provider) {
        let run = learn_cli::ask(provider.to_owned(), name.to_owned(), effort, system, input, images, ticket);
        Box::pin(async move { run.await.map(Value::String) })
    } else {
        let state = state.inner().as_ref().map_err(Clone::clone)?;
        let mut body: Map<String, Value> = serde_json::from_str(&input).map_err(|_| "Invalid request.".to_owned())?;
        body.insert("model".into(), name.into());
        let send = state.local.post(format!("{OLLAMA}/api/chat")).timeout(Duration::from_secs(300)).json(&body).send();
        Box::pin(async move { response_json(send.await).await })
    };
    until_stopped(&learn, ticket, request).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_stay_small_and_carry_only_pictures() {
        assert!(check_request("sys", "hi", &["iVBORw0KGgoA".into()]).is_ok());
        assert!(check_request("", "hi", &[]).is_err());
        assert!(check_request("sys", "", &[]).is_err());
        assert!(check_request("sys", &"x".repeat(MAX_BODY + 1), &[]).is_err());
        assert!(check_request("sys", "hi", &["R0lGODlh".into()]).is_err());
    }

    #[test]
    fn reply_schemas_keep_their_field_order() {
        let schema: Value = serde_json::from_str(r#"{"prompt":1,"explanation":2,"answer":3}"#).unwrap();
        assert_eq!(json!({"format": schema}).to_string(), r#"{"format":{"prompt":1,"explanation":2,"answer":3}}"#);
    }

    #[test]
    fn images_and_model_names_are_checked() {
        assert!(valid_image_base64("iVBORw0KGgoA"));
        assert!(valid_image_base64("/9j/4AAQ"));
        assert!(!valid_image_base64("R0lGODlh"));
        assert!(valid_model_name("qwen3.5:9b"));
        assert!(valid_model_name("library/llava:7b-v1.6"));
        assert!(!valid_model_name("a b"));
        assert!(!valid_model_name(""));
        assert_eq!(split_model("openai:gpt-5.1"), ("openai", "gpt-5.1"));
        assert_eq!(split_model("openrouter:anthropic/claude-x"), ("openrouter", "anthropic/claude-x"));
        assert_eq!(split_model("gpt-oss:120b-cloud"), ("ollama", "gpt-oss:120b-cloud"));
        assert_eq!(split_model("chatgpt:gpt-6.2-sol"), ("chatgpt", "gpt-6.2-sol"));
        assert_eq!(split_model("claude:opus"), ("claude", "opus"));
        assert!(is_ollama_cloud("gpt-oss:120b-cloud") && is_ollama_cloud("glm-5.3:cloud") && !is_ollama_cloud("qwen3.5:9b"));
    }

    #[test]
    fn calls_go_to_the_provider_with_its_key() {
        let (url, headers) = chat_request("anthropic", "claude-x", "k");
        assert!(url.ends_with("/v1/messages") && headers[0] == ("x-api-key", "k".to_owned()));
        assert!(chat_request("gemini", "gemini-x", "k").0.contains("gemini-x:generateContent"));
        assert_eq!(chat_request("openai", "gpt", "k").1, [("authorization", "Bearer k".to_owned())]);
        assert!(chat_request("openrouter", "a/b", "k").0.starts_with("https://openrouter.ai/"));
    }

    #[test]
    fn provider_errors_never_show_a_key() {
        let key = "sk-proj-abcDEF1234567890abcDEF1234567890";
        let said = format!("Incorrect API key provided: {key}. You can find your key at platform.openai.com.");
        let shown = scrub(&said, &[key]);
        assert!(!shown.contains("abcDEF1234"), "{shown}");
        assert!(shown.starts_with("Incorrect API key provided: [hidden]"));
        assert!(!scrub("Invalid key AIzaSyA1234567890abcdefghijklmnopqrstu", &[]).contains("AIzaSy"));
        assert!(!scrub("token ya29.a0AfH6SMBx", &[]).contains("ya29"));
        assert_eq!(scrub("The model gemini-3.8-flash is overloaded.", &[]), "The model gemini-3.8-flash is overloaded.");
    }
}
