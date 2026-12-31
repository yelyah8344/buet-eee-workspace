// Study tutor through the learner's own subscriptions: ChatGPT via the installed Codex CLI
// ("chatgpt:gpt-…") and Claude via the installed Claude Code CLI ("claude:opus").
// Each program does its own sign-in; the planner never reads or stores those credentials. One hidden
// process per reply, in an empty temporary folder, with tools, MCP servers and hooks switched off.
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CALL_TIMEOUT: Duration = Duration::from_secs(300);
// Codex is a coding agent; a tutor needs none of these.
const CODEX_OFF: [&str; 15] = [
    "shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "hooks", "multi_agent", "image_generation", "goals",
    "memories", "browser_use", "computer_use", "in_app_browser", "view_image", "tool_suggest",
];

/// An installed command-line program, from PATH or its usual install folders. Only a real .exe.
fn find_exe(name: &str, usual: &[(&str, &str)]) -> Option<PathBuf> {
    let on_path = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).map(|d| d.join(name)).collect::<Vec<_>>()).unwrap_or_default();
    let usual = usual.iter().filter_map(|(var, rest)| Some(PathBuf::from(std::env::var_os(var)?).join(rest)));
    on_path.into_iter().chain(usual).find(|p| p.is_absolute() && p.is_file())
}

fn codex_exe() -> Option<PathBuf> {
    find_exe("codex.exe", &[("LOCALAPPDATA", r"Programs\OpenAI\Codex\bin\codex.exe"), ("LOCALAPPDATA", r"Microsoft\WinGet\Links\codex.exe")])
}

fn claude_exe() -> Option<PathBuf> {
    find_exe("claude.exe", &[
        ("USERPROFILE", r".local\bin\claude.exe"),
        ("LOCALAPPDATA", r"Microsoft\WinGet\Links\claude.exe"),
        ("APPDATA", r"npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"),
    ])
}

// API keys a learner may have set system-wide. The programs must use their own plan sign-in, and
// a key must never reach a model's context or its logs through the environment.
const KEY_VARS: [&str; 9] = [
    "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GEMINI_API_KEY", "GOOGLE_API_KEY",
    "GOOGLE_APPLICATION_CREDENTIALS", "OPENROUTER_API_KEY", "CODEX_API_KEY", "GITHUB_TOKEN",
];

fn hidden(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    for var in KEY_VARS {
        cmd.env_remove(var);
    }
    cmd.creation_flags(CREATE_NO_WINDOW).kill_on_drop(true).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd
}

async fn quick(exe: &Path, args: &[&str]) -> Option<(bool, String)> {
    let out = tokio::time::timeout(Duration::from_secs(15), hidden(exe).args(args).output()).await.ok()?.ok()?;
    Some((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned()))
}

/// `{installed, signedIn, catalog}` for ChatGPT. Blood reads the catalog.
pub async fn chatgpt_status() -> Value {
    let Some(exe) = codex_exe() else { return json!({"installed": false, "signedIn": false}) };
    let signed_in = quick(&exe, &["login", "status"]).await.is_some_and(|r| r.0);
    let catalog = if signed_in { quick(&exe, &["debug", "models"]).await.map(|r| r.1).unwrap_or_default() } else { String::new() };
    json!({"installed": true, "signedIn": signed_in, "catalog": catalog})
}

/// `{installed, signedIn}` for Claude.
pub async fn claude_status() -> Value {
    let Some(exe) = claude_exe() else { return json!({"installed": false, "signedIn": false}) };
    let signed_in = quick(&exe, &["auth", "status"]).await
        .and_then(|r| serde_json::from_str::<Value>(&r.1).ok())
        .is_some_and(|v| v["loggedIn"] == true);
    json!({"installed": true, "signedIn": signed_in})
}

// Setup from Study settings, so a learner never has to open a terminal: the program's own installer
// (winget, from the vendor's package) and the program's own sign-in, each in a visible window where
// the learner can watch it. The planner never sees or stores the sign-in; it stays with the program.
const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

/// (winget package id, product name) for each plan program.
fn package(provider: &str) -> Option<(&'static str, &'static str)> {
    match provider {
        "chatgpt" => Some(("OpenAI.Codex", "Codex (ChatGPT)")),
        "claude" => Some(("Anthropic.ClaudeCode", "Claude Code")),
        _ => None,
    }
}

fn exe_for(provider: &str) -> Option<PathBuf> {
    match provider {
        "chatgpt" => codex_exe(),
        "claude" => claude_exe(),
        _ => None,
    }
}

/// The program's own sign-in command.
fn signin_args(provider: &str) -> &'static [&'static str] {
    match provider {
        "chatgpt" => &["login"],
        _ => &["auth", "login"],
    }
}

fn console(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    for var in KEY_VARS {
        cmd.env_remove(var);
    }
    cmd.creation_flags(CREATE_NEW_CONSOLE).stdin(Stdio::null());
    cmd
}

/// Installs one plan program with winget, in a window the learner can watch. Returns when it ends.
pub async fn install(provider: &str) -> Result<(), String> {
    let (id, name) = package(provider).ok_or("Unknown program.")?;
    if exe_for(provider).is_some() {
        return Ok(());
    }
    let winget = find_exe("winget.exe", &[("LOCALAPPDATA", r"Microsoft\WindowsApps\winget.exe")])
        .ok_or("Windows Package Manager (winget) is missing. Install App Installer from the Microsoft Store, then try again.")?;
    let status = console(&winget)
        .args(["install", "--id", id, "--exact", "--source", "winget", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"])
        .status().await.map_err(|_| format!("Windows could not start the {name} installer."))?;
    if exe_for(provider).is_some() {
        Ok(())
    } else if status.success() {
        Err(format!("{name} was installed but the planner cannot find it yet. Restart the planner, then press Check again."))
    } else {
        Err(format!("Installing {name} did not finish. Check the internet connection and try again."))
    }
}

/// Opens the program's own sign-in in a new window. Returns once the window is open.
pub fn sign_in(provider: &str) -> Result<(), String> {
    let (_, name) = package(provider).ok_or("Unknown program.")?;
    let exe = exe_for(provider).ok_or(format!("{name} is not installed yet. Press Install first."))?;
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    console(&exe).args(signin_args(provider)).current_dir(home).spawn()
        .map(|_| ()).map_err(|_| format!("Windows could not start {name}."))
}

/// Temporary folder for one call, removed when the call ends or is stopped.
struct WorkDir(PathBuf);
impl WorkDir {
    fn new(ticket: u64) -> Result<Self, String> {
        let dir = std::env::temp_dir().join(format!("bsd-tutor-{}-{ticket}", std::process::id()));
        fs::create_dir_all(&dir).map_err(|_| "Could not prepare the question for the model.".to_owned())?;
        Ok(Self(dir))
    }
}
impl Drop for WorkDir {
    fn drop(&mut self) {
        let dir = self.0.clone();
        // A stopped program can hold the folder for a moment.
        std::thread::spawn(move || for _ in 0..10 {
            if fs::remove_dir_all(&dir).is_ok() || !dir.exists() { break; }
            std::thread::sleep(Duration::from_millis(300));
        });
    }
}

fn decode_base64(data: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0);
    for b in data.bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => break,
        };
        acc = (acc << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    out
}

fn codex_args(dir: &Path, model: &str, effort: &str, images: &[PathBuf]) -> Vec<String> {
    let mut args: Vec<String> = ["exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--color", "never", "--json", "-s", "read-only"]
        .map(str::to_owned).to_vec();
    args.extend(images.iter().map(|p| format!("--image={}", p.display())));
    args.extend(["-C".into(), dir.join("empty").display().to_string(), "-m".into(), model.into()]);
    // JSON string escapes are valid in TOML basic strings.
    let instructions = json!(dir.join("system.txt").display().to_string());
    let mut config = vec![
        format!("model_reasoning_effort=\"{effort}\""),
        "approval_policy=\"never\"".into(),
        "web_search=\"disabled\"".into(),
        "project_doc_max_bytes=0".into(),
        format!("model_instructions_file={instructions}"),
    ];
    config.extend(CODEX_OFF.iter().map(|f| format!("features.{f}=false")));
    for c in config {
        args.extend(["-c".into(), c]);
    }
    args.push("-".into());
    args
}

fn claude_args(dir: &Path, model: &str, effort: &str) -> Vec<String> {
    let system = dir.join("system.txt").display().to_string();
    ["-p", "--safe-mode", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--tools", "",
        "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", model, "--effort", effort, "--system-prompt-file", &system]
        .map(str::to_owned).to_vec()
}

/// Runs the program once on the prompt Blood wrote and returns what it printed, for Blood to read. Dropping the future (Stop) ends the program.
pub async fn ask(provider: String, model: String, effort: String, system: String, input: String, images: Vec<String>, ticket: u64) -> Result<String, String> {
    let (_, program) = package(&provider).ok_or("Unknown program.")?;
    let name = if provider == "chatgpt" { "ChatGPT" } else { "Claude" };
    let exe = exe_for(&provider).ok_or_else(|| format!("{program} is not installed. See Connections in Study settings."))?;
    let work = WorkDir::new(ticket)?;
    let dir = &work.0;
    let failed = |_| "Could not prepare the question for the model.".to_owned();
    fs::create_dir_all(dir.join("empty")).map_err(failed)?;
    let args = match provider.as_str() {
        "chatgpt" => {
            fs::write(dir.join("system.txt"), &system).map_err(failed)?;
            let mut paths = Vec::new();
            for (n, data) in images.iter().enumerate() {
                let path = dir.join(format!("image{}.{}", n + 1, if data.starts_with("/9j/") { "jpg" } else { "png" }));
                fs::write(&path, decode_base64(data)).map_err(failed)?;
                paths.push(path);
            }
            codex_args(dir, &model, &effort, &paths)
        }
        _ => {
            fs::write(dir.join("system.txt"), &system).map_err(failed)?;
            claude_args(dir, &model, &effort)
        }
    };
    let mut child = hidden(&exe).args(&args).current_dir(dir.join("empty")).stdin(Stdio::piped()).spawn()
        .map_err(|_| format!("Windows could not start the {name} program."))?;
    let mut stdin = child.stdin.take().ok_or("Could not send the question to the model.")?;
    // Written alongside reading, so a full pipe cannot block both sides.
    let write = async move {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.shutdown().await;
    };
    let (_, out) = tokio::time::timeout(CALL_TIMEOUT, async { tokio::join!(write, child.wait_with_output()) }).await
        .map_err(|_| format!("{name} timed out. Please retry."))?;
    Ok(String::from_utf8_lossy(&out.map_err(|_| format!("The {name} reply was interrupted."))?.stdout).into_owned())
}

const STUDY_URL: &str = "https://workspace.bueteee.workers.dev/study";
const PLANNER_URL: &str = concat!("https://workspace.bueteee.workers.dev", "/mcp");
const SERVER_NAME: &str = "bueteee";

fn connect_address(access: &str) -> Result<&'static str, String> {
    match access {
        "study" => Ok(STUDY_URL),
        "planner" => Ok(PLANNER_URL),
        _ => Err("Unknown access level.".into()),
    }
}

// Prepare the entire replacement before touching the user's settings. Study-only
// connections must not inherit authentication or tool settings from planner access.
fn upsert_codex_study(path: &Path) -> Result<(), String> {
    let old = read_optional_settings(path, "ChatGPT")?;
    let mut doc = old.parse::<toml_edit::DocumentMut>()
        .map_err(|_| "Could not read Codex config.toml. It was left unchanged.".to_owned())?;
    let servers = doc.entry("mcp_servers").or_insert_with(|| {
        let mut table = toml_edit::Table::new();
        table.set_implicit(true);
        toml_edit::Item::Table(table)
    }).as_table_mut().ok_or("Unexpected mcp_servers format. Codex settings were left unchanged.")?;
    let mut entry = toml_edit::Table::new();
    entry["url"] = toml_edit::value(STUDY_URL);
    servers.insert(SERVER_NAME, toml_edit::Item::Table(entry));
    let updated = doc.to_string();
    if updated == old { return Ok(()); }
    write_with_backup(path, &updated)
}

/// Sets `mcpServers.bueteee` in Antigravity's `mcp_config.json`, keeping every other entry and order.
fn upsert_antigravity_mcp_json(old: &str, address: &str) -> Result<String, String> {
    let trimmed = old.strip_prefix('\u{feff}').unwrap_or(old).trim();
    let mut root = if trimmed.is_empty() {
        serde_json::Map::new()
    } else {
        match serde_json::from_str::<Value>(trimmed) {
            Ok(Value::Object(map)) => map,
            Ok(_) => return Err("Antigravity's settings file has an unexpected format, so it was left unchanged.".into()),
            Err(_) => return Err("Antigravity's settings file is not valid JSON, so it was left unchanged.".into()),
        }
    };

    if !root.contains_key("mcpServers") {
        root.insert("mcpServers".to_owned(), Value::Object(serde_json::Map::new()));
    }
    let Some(servers) = root.get_mut("mcpServers").and_then(Value::as_object_mut) else {
        return Err("Antigravity's settings file has an unexpected mcpServers entry, so it was left unchanged.".into());
    };
    servers.insert(SERVER_NAME.to_owned(), json!({ "serverUrl": address }));

    let mut out = serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|_| "Could not format Antigravity's settings file.".to_owned())?;
    out.push('\n');
    Ok(out)
}

/// Copies an existing settings file to `<name>.bueteee-backup`, writes a temp file beside it,
/// and renames it into place. Never logs or returns the file's contents.
fn write_with_backup(path: &Path, content: &str) -> Result<(), String> {
    let file_name = path.file_name().and_then(|n| n.to_str()).ok_or("Invalid settings file path.")?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "Could not create the settings folder.".to_owned())?;
    }
    if path.exists() {
        let backup = path.with_file_name(format!("{file_name}.bueteee-backup"));
        fs::copy(path, &backup).map_err(|_| "Could not back up the existing settings file.".to_owned())?;
    }
    let tmp = path.with_file_name(format!("{file_name}.bueteee-tmp-{}", std::process::id()));
    fs::write(&tmp, content.as_bytes()).map_err(|_| "Could not write the updated settings file.".to_owned())?;
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(&tmp);
        return Err("Could not save the updated settings file.".into());
    }
    Ok(())
}

fn read_optional_settings(path: &Path, label: &str) -> Result<String, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(_) => Err(format!("Could not read {label}'s settings file.")),
    }
}

fn codex_config_path() -> Result<PathBuf, String> {
    if let Some(home) = std::env::var_os("CODEX_HOME").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(home).join("config.toml"));
    }
    let profile = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty())
        .ok_or("Could not find your Windows user folder.")?;
    Ok(PathBuf::from(profile).join(".codex").join("config.toml"))
}

fn antigravity_config_path() -> Result<PathBuf, String> {
    let profile = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty())
        .ok_or("Could not find your Windows user folder.")?;
    let gemini_dir = PathBuf::from(profile).join(".gemini");
    if !gemini_dir.is_dir() {
        return Err("Antigravity is not set up on this PC.".into());
    }
    Ok(gemini_dir.join("config").join("mcp_config.json"))
}

async fn connect_chatgpt(access: &str, address: &str) -> Result<String, String> {
    let Some(exe) = codex_exe() else {
        return Err("ChatGPT's program is not installed on this PC. Install it under Other ways, or copy the address instead.".into());
    };
    if access == "planner" {
        let run = tokio::time::timeout(
            CALL_TIMEOUT,
            hidden(&exe).args(["mcp", "add", SERVER_NAME, "--url", address]).output(),
        ).await;
        return match run {
            Ok(Ok(out)) if out.status.success() => {
                Ok("Added to ChatGPT. If ChatGPT is open, close it and open it again.".into())
            }
            _ => Err("The ChatGPT sign-in did not finish. Press the button again to retry.".into()),
        };
    }

    // The CLI starts an unnecessary OAuth flow for the study-only address.
    upsert_codex_study(&codex_config_path()?)?;
    Ok("Added to ChatGPT. If ChatGPT is open, close it and open it again.".into())
}

fn connect_antigravity(access: &str, address: &str) -> Result<String, String> {
    let path = antigravity_config_path()?;
    let old = read_optional_settings(&path, "Antigravity")?;
    let updated = upsert_antigravity_mcp_json(&old, address)?;
    write_with_backup(&path, &updated)?;
    if access == "planner" {
        Ok("Added to Antigravity. In Antigravity, open MCP servers and press Authenticate next to bueteee.".into())
    } else {
        Ok("Added to Antigravity.".into())
    }
}

/// Adds the fixed BUET EEE MCP server address to ChatGPT (Codex) or Antigravity on this PC.
pub async fn connect_app(app: &str, access: &str) -> Result<String, String> {
    let address = connect_address(access)?;
    match app {
        "chatgpt" => connect_chatgpt(access, address).await,
        "antigravity" => connect_antigravity(access, address),
        _ => Err("Unknown app.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_run_without_tools_and_read_the_prompt_from_stdin() {
        let args = codex_args(Path::new(r"C:\t\it's"), "gpt-x", "low", &[PathBuf::from(r"C:\t\image1.png")]);
        assert_eq!(args.last().unwrap(), "-");
        for want in ["--ephemeral", "--ignore-user-config", "read-only", "features.shell_tool=false", "features.code_mode_host=false", r"--image=C:\t\image1.png"] {
            assert!(args.iter().any(|a| a == want), "{want}");
        }
        assert!(args.contains(&r#"model_instructions_file="C:\\t\\it's\\system.txt""#.to_owned()));
        let args = claude_args(Path::new(r"C:\t"), "opus", "low");
        let tools = args.iter().position(|a| a == "--tools").unwrap();
        assert_eq!(args[tools + 1], "");
        assert!(args.contains(&"--safe-mode".to_owned()) && args.contains(&"--no-session-persistence".to_owned()));
    }

    #[test]
    fn pictures_are_decoded() {
        assert_eq!(decode_base64("aGk="), b"hi");
        assert_eq!(decode_base64("iVBORw0KGgoA")[..4], [0x89, b'P', b'N', b'G']);
    }

    #[test]
    fn connect_address_allows_only_fixed_study_and_planner_urls() {
        assert_eq!(connect_address("study").unwrap(), STUDY_URL);
        assert_eq!(connect_address("planner").unwrap(), PLANNER_URL);
        assert!(connect_address("custom").is_err());
        assert!(connect_address("").is_err());
    }

    #[test]
    fn antigravity_json_keeps_other_entries_order_and_handles_updates() {
        let start = r#"{
  "theme": "dark",
  "mcpServers": {
    "zeta": { "command": "node", "args": ["zeta.js"] },
    "alpha": { "command": "npx", "args": ["-y", "demo"] }
  },
  "extra": 42
}"#;
        // First add (study)
        let after_study = upsert_antigravity_mcp_json(start, STUDY_URL).unwrap();
        let parsed: Value = serde_json::from_str(&after_study).unwrap();
        let top_keys: Vec<&str> = parsed.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(top_keys, ["theme", "mcpServers", "extra"]);
        let server_keys: Vec<&str> = parsed["mcpServers"].as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(server_keys, ["zeta", "alpha", "bueteee"]);
        assert_eq!(parsed["mcpServers"]["zeta"]["command"], "node");
        assert_eq!(parsed["mcpServers"]["alpha"]["command"], "npx");
        assert_eq!(parsed["mcpServers"]["bueteee"]["serverUrl"], STUDY_URL);

        // Pressed twice (idempotent)
        let after_second = upsert_antigravity_mcp_json(&after_study, STUDY_URL).unwrap();
        assert_eq!(after_second, after_study);

        // Study to planner
        let after_planner = upsert_antigravity_mcp_json(&after_study, PLANNER_URL).unwrap();
        let parsed_planner: Value = serde_json::from_str(&after_planner).unwrap();
        let server_keys_planner: Vec<&str> = parsed_planner["mcpServers"].as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(server_keys_planner, ["zeta", "alpha", "bueteee"]);
        assert_eq!(parsed_planner["mcpServers"]["bueteee"]["serverUrl"], PLANNER_URL);
    }

    #[test]
    fn antigravity_json_handles_empty_and_rejects_bad_json() {
        // Empty / whitespace file starts as {}
        let from_empty = upsert_antigravity_mcp_json("   \n\t ", STUDY_URL).unwrap();
        let parsed: Value = serde_json::from_str(&from_empty).unwrap();
        assert_eq!(parsed["mcpServers"]["bueteee"]["serverUrl"], STUDY_URL);

        // Bad JSON is refused without leaking file contents
        let err = upsert_antigravity_mcp_json("{ \"secret_key\": \"top-secret\"", STUDY_URL).unwrap_err();
        assert!(!err.contains("top-secret"));

        // Non-object root or non-object mcpServers is refused
        assert!(upsert_antigravity_mcp_json("[]", STUDY_URL).is_err());
        assert!(upsert_antigravity_mcp_json(r#"{"mcpServers": "nope"}"#, STUDY_URL).is_err());
    }

    #[test]
    fn codex_study_preserves_original_and_other_servers() {
        let dir = std::env::temp_dir().join(format!("buet-study-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.toml");
        let backup = dir.join("config.toml.bueteee-backup");
        for old in ["", "# keep\nmodel = 'x'\n[mcp_servers.other]\ncommand = 'npx'",
                    "[mcp_servers.'bueteee']\nurl = 'old'\n[mcp_servers.bueteee.http_headers]\nX = 'old'",
                    "mcp_servers.bueteee.url = 'old'\nmcp_servers.other.url = 'other'"] {
            fs::write(&path, old).unwrap();
            upsert_codex_study(&path).unwrap();
            let text = fs::read_to_string(&path).unwrap();
            let doc = text.parse::<toml_edit::DocumentMut>().unwrap();
            assert_eq!(doc["mcp_servers"][SERVER_NAME]["url"].as_str(), Some(STUDY_URL));
            assert!(!text.contains("old"));
            if old.contains("other") { assert!(doc["mcp_servers"].get("other").is_some()); }
            if old.contains("# keep") { assert!(text.contains("# keep")); }
            assert_eq!(fs::read_to_string(&backup).unwrap(), old);
        }
        for bad in ["[broken", "mcp_servers = { other = { url = 'x' } }"] {
            fs::write(&path, bad).unwrap();
            assert!(upsert_codex_study(&path).is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), bad);
        }
        let original = "[mcp_servers.bueteee]\nurl = 'old'\n";
        fs::write(&path, original).unwrap();
        let tmp = dir.join(format!("config.toml.bueteee-tmp-{}", std::process::id()));
        fs::create_dir_all(&tmp).unwrap(); // force the replacement write to fail
        assert!(upsert_codex_study(&path).is_err());
        for file in [&path, &backup] { assert_eq!(fs::read_to_string(file).unwrap(), original); }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_with_backup_creates_backup_and_replaces_atomically_in_temp_dir() {
        let dir = std::env::temp_dir().join(format!("bueteee-connect-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let target = dir.join("config").join("mcp_config.json");

        // First write (no existing file yet)
        let first = upsert_antigravity_mcp_json("", STUDY_URL).unwrap();
        write_with_backup(&target, &first).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), first);
        assert!(!dir.join("config").join("mcp_config.json.bueteee-backup").exists());

        // Second write (updates to planner, backs up previous file)
        let second = upsert_antigravity_mcp_json(&first, PLANNER_URL).unwrap();
        write_with_backup(&target, &second).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), second);
        assert_eq!(fs::read_to_string(dir.join("config").join("mcp_config.json.bueteee-backup")).unwrap(), first);

        let _ = fs::remove_dir_all(&dir);
    }

}
