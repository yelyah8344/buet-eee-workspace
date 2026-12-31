use base64::{alphabet, engine::general_purpose::{GeneralPurpose, PAD}, Engine as _};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

#[cfg(windows)]
mod account;
#[cfg(windows)]
mod assistant;
#[cfg(windows)]
mod learn;
#[cfg(windows)]
mod learn_cli;

mod storage;
#[cfg(windows)]
mod study;
#[cfg(windows)]
mod updater;

use tauri_plugin_notification::NotificationExt;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const OCR_PS_SCRIPT: &str = r#"
param([string]$DirPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod
} | Select-Object -First 1)

function Await-WinRt($op, $type) {
  $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait()
  $t.Result
}

$ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $ocr) {
  $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  if ($langs.Count -eq 0) {
    throw "No Windows OCR language pack installed."
  }
  $en = $langs | Where-Object { $_.LanguageTag -like 'en*' } | Select-Object -First 1
  if ($null -eq $en) { $en = $langs[0] }
  $ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($en)
}

$files = Get-ChildItem -LiteralPath $DirPath -Filter '*.png' | Sort-Object Name
$out = New-Object System.Collections.ArrayList
foreach ($f in $files) {
  $fs = [System.IO.File]::OpenRead($f.FullName)
  try {
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    $dec = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await-WinRt ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await-WinRt ($ocr.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $words = New-Object System.Collections.ArrayList
    foreach ($line in $res.Lines) {
      foreach ($w in $line.Words) {
        $null = $words.Add(@{
          text = $w.Text
          x = [Math]::Round($w.BoundingRect.X, 1)
          y = [Math]::Round($w.BoundingRect.Y, 1)
          w = [Math]::Round($w.BoundingRect.Width, 1)
          h = [Math]::Round($w.BoundingRect.Height, 1)
        })
      }
    }
    $null = $out.Add(@{
      id = [System.IO.Path]::GetFileNameWithoutExtension($f.Name)
      width = $bmp.PixelWidth
      height = $bmp.PixelHeight
      words = @($words)
    })
  } finally {
    $fs.Dispose()
  }
}
ConvertTo-Json -InputObject @($out) -Depth 6 -Compress
"#;

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    // Leftover bits in the last symbol are ignored.
    const ENGINE: GeneralPurpose =
        GeneralPurpose::new(&alphabet::STANDARD, PAD.with_decode_allow_trailing_bits(true));
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.len() % 4 != 0 {
        return Err("Invalid base64 image payload".into());
    }
    ENGINE.decode(clean).map_err(|_| "Invalid base64 character".into())
}

fn is_safe_ocr_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 48
        && id.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[tauri::command]
async fn ocr_routine_images(items: Vec<(String, String)>) -> Result<String, String> {
    if items.is_empty() {
        return Ok("[]".into());
    }
    if items.len() > 80 {
        return Err("Too many OCR regions in one scan".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "buet-ocr-{}-{}",
            std::process::id(),
            nanos
        ));
        fs::create_dir_all(&dir).map_err(|e| format!("Failed creating temp dir: {e}"))?;
        let _guard = TempDirGuard(dir.clone());

        let mut total_bytes: usize = 0;
        for (id, b64) in items {
            if !is_safe_ocr_id(&id) {
                return Err("Invalid OCR region id".into());
            }
            let payload = b64
                .split_once(',')
                .map(|(_, rest)| rest)
                .unwrap_or(b64.as_str());
            let bytes = decode_base64(payload)?;
            total_bytes = total_bytes.saturating_add(bytes.len());
            if total_bytes > 30 * 1024 * 1024 {
                return Err("Uploaded routine image payload is too large".into());
            }
            fs::write(dir.join(format!("{id}.png")), bytes)
                .map_err(|e| format!("Failed writing temp image: {e}"))?;
        }

        let ps_path = dir.join("ocr.ps1");
        fs::write(&ps_path, OCR_PS_SCRIPT)
            .map_err(|e| format!("Failed writing OCR script: {e}"))?;

        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&ps_path)
        .arg("-DirPath")
        .arg(&dir);

        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed launching Windows OCR: {e}"))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Windows OCR failed: {}", err.trim()));
        }
        let json = String::from_utf8(output.stdout)
            .map_err(|e| format!("OCR output was not UTF-8: {e}"))?;
        Ok(json.trim().to_string())
    })
    .await
    .map_err(|e| format!("OCR task failed: {e}"))?
}

/// Study session transcripts ("<session title>.md").
fn is_valid_transcript_filename(filename: &str) -> bool {
    filename.len() > 3 && filename.len() <= 300 && filename.ends_with(".md")
}

/// The stem without the " (1)" the webview adds when the name is taken; None for any other " (".
fn without_copy_number(stem: &str) -> Option<&str> {
    match stem.rsplit_once(" (") {
        Some((base, n)) => n.strip_suffix(')')
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
            .then_some(base),
        None => Some(stem),
    }
}

fn is_valid_circuit_lab_filename(filename: &str) -> bool {
    let Some((stem, extension)) = filename.strip_prefix("circuit-lab-").and_then(|name| name.rsplit_once('.')) else {
        return false;
    };
    let Some(stem) = without_copy_number(stem) else { return false };
    matches!(extension, "cir" | "svg" | "png" | "csv")
        && !stem.is_empty()
        && stem.len() <= 300
        && stem.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' '))
}

fn is_valid_lab_sheet_filename(filename: &str) -> bool {
    let Some(stem) = filename.strip_prefix("buet-lab-sheet-").and_then(|name| name.strip_suffix(".pdf")) else { return false };
    let Some(stem) = without_copy_number(stem) else { return false };
    !stem.is_empty() && stem.len() <= 150 &&
        stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Numeric Lab scripts; `exportName` in numlab.js limits the name to these characters.
fn is_valid_script_filename(filename: &str) -> bool {
    filename.strip_suffix(".m").and_then(without_copy_number).is_some_and(|stem| {
        !stem.is_empty()
            && stem.chars().count() <= 120
            && stem.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' '))
    })
}

/// Numeric Lab figures ("figure-2.png").
fn is_valid_figure_filename(filename: &str) -> bool {
    filename.strip_prefix("figure-").and_then(|name| name.strip_suffix(".png")).and_then(without_copy_number)
        .is_some_and(|n| !n.is_empty() && n.len() <= 16 && n.bytes().all(|b| b.is_ascii_digit()))
}

/// Course handbooks ("EEE205.pdf"), with the course codes handbook-files.js accepts.
fn is_valid_handbook_filename(filename: &str) -> bool {
    filename.strip_suffix(".pdf").and_then(without_copy_number)
        .and_then(|code| code.len().checked_sub(3).and_then(|at| code.split_at_checked(at)))
        .is_some_and(|(letters, digits)| {
            matches!(letters.len(), 2..=5)
                && letters.bytes().all(|b| b.is_ascii_uppercase())
                && digits.bytes().all(|b| b.is_ascii_digit())
        })
}

fn is_valid_export_filename(filename: &str) -> bool {
    let Some(stem) = filename.strip_prefix("bsd-export-").and_then(|n| n.strip_suffix(".json")) else {
        return false;
    };
    // The webview names a second export on the same day "bsd-export-2026-12-13 (1).json".
    let date = match stem.split_once(" (") {
        Some((date, n)) if n.strip_suffix(')').is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())) => date,
        Some(_) => return false,
        None => stem,
    };
    if date.len() != 10 {
        return false;
    }
    let date = date.as_bytes();
    date[4] == b'-'
        && date[7] == b'-'
        && date[0].is_ascii_digit()
        && date[1].is_ascii_digit()
        && date[2].is_ascii_digit()
        && date[3].is_ascii_digit()
        && date[5].is_ascii_digit()
        && date[6].is_ascii_digit()
        && date[8].is_ascii_digit()
        && date[9].is_ascii_digit()
}

#[tauri::command]
fn show_planner_reminder(app: tauri::AppHandle, body: String) -> Result<(), String> {
    if body.trim().is_empty() || body.chars().count() > 350 {
        return Err("Invalid reminder text".into());
    }
    app.notification()
        .builder()
        .title("BUET EEE Workspace")
        .body(body)
        .show()
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
#[tauri::command]
fn start_voice_typing(window: tauri::WebviewWindow) -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_H, VK_LWIN,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    // window.is_focused() turns false once the page inside the window takes the focus.
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    if unsafe { GetForegroundWindow() } as isize != hwnd.0 as isize {
        return Err("Click the main window and try again.".into());
    }
    let key = |code, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: code, dwFlags: flags, ..Default::default() },
        },
    };
    let keys = [key(VK_LWIN, 0), key(VK_H, 0), key(VK_H, KEYEVENTF_KEYUP), key(VK_LWIN, KEYEVENTF_KEYUP)];
    let size = std::mem::size_of::<INPUT>() as i32;
    if unsafe { SendInput(4, keys.as_ptr(), size) } < 4 {
        // A partial shortcut can leave either key held down.
        unsafe { SendInput(2, keys[2..].as_ptr(), size) };
        return Err("Windows voice typing did not open. Press Windows key + H.".into());
    }
    Ok(())
}

/// Installs rustls' ring crypto provider for the whole process. Must run before any
/// reqwest Client is built: without it reqwest panics and the app dies on launch (1.8.0).
#[cfg(windows)]
pub(crate) fn install_tls_provider() {
    // Err only means a provider is already installed, which is fine.
    let _ = rustls::crypto::ring::default_provider().install_default();
}

pub fn run() {
    #[cfg(windows)]
    install_tls_provider();
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let planner_commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![ocr_routine_images, show_planner_reminder, storage::storage_save, account::planner_account_request, account::planner_account_challenge, account::planner_lab_sheet, account::planner_course_book, account::planner_circuit_lab,
        learn::learn_chat, learn::learn_send, learn::learn_models, learn::learn_cancel, learn::learn_keys_status, learn::learn_key_set, learn::learn_cli_setup, learn::learn_connect_app, learn::learn_open_link,
        study::study_handbook,
        start_voice_typing, updater::update_check, updater::update_install];
    #[cfg(windows)]
    let builder = builder.manage(updater::PendingUpdate::default()).plugin(tauri_plugin_updater::Builder::new().build()).invoke_handler(move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
        if invoke.message.webview().label() != "main" {
            invoke.resolver.reject("Planner commands are available only in the main window.");
            return true;
        }
        planner_commands(invoke)
    });
    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![ocr_routine_images, show_planner_reminder, storage::storage_save]);
    builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            #[cfg(windows)]
            app.manage(learn::LearnState::new());
            #[cfg(windows)]
            app.manage(assistant::Assistant::new().map_err(|_| "The AI assistant could not initialize its HTTP client.".to_owned()));
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .initialization_script(storage::boot_script(app.handle()))
            .title("BUET EEE Workspace")
            .inner_size(1200.0, 800.0)
            .background_color(tauri::window::Color(0xae, 0x9d, 0x79, 0xff))
            .zoom_hotkeys_enabled(cfg!(windows))
            .resizable(true)
            .on_navigation(|url| {
                let scheme = url.scheme();
                let allowed_origin = scheme == "tauri"
                    || ((scheme == "http" || scheme == "https")
                        && url.host_str() == Some("tauri.localhost"))
                    // `tauri dev` serves frontendDist from its built-in server on 127.0.0.1:1430.
                    || (cfg!(debug_assertions)
                        && scheme == "http"
                        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
                        && url.port() == Some(1430));
                if !allowed_origin {
                    return false;
                }
                let path = url.path();
                (path == "/" || path == "/index.html") && url.query().is_none()
            })
            .on_new_window(|_url, _features| {
                tauri::webview::NewWindowResponse::Deny
            })
            .on_download(|_webview, event| match event {
                tauri::webview::DownloadEvent::Requested { url, destination } => {
                    if url.scheme() != "blob" {
                        return false;
                    }
                    destination
                        .file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| is_valid_export_filename(n) || is_valid_transcript_filename(n) ||
                            is_valid_circuit_lab_filename(n) || is_valid_lab_sheet_filename(n) ||
                            is_valid_script_filename(n) || is_valid_figure_filename(n) ||
                            is_valid_handbook_filename(n))
                }
                tauri::webview::DownloadEvent::Finished { .. } => true,
                _ => true,
            })
            .build()?;
            #[cfg(windows)]
            paint_frame(&window);
            let _ = window.center();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running BUET EEE Workspace");
}

/// Title bar and border in the page's cream (`--c-bg`). Windows 10 ignores these attributes.
#[cfg(windows)]
fn paint_frame(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
    };
    let Ok(hwnd) = window.hwnd() else { return };
    // COLORREF is 0x00BBGGRR.
    const CREAM: u32 = 0x0079_9dae;
    const INK: u32 = 0x0010_181c;
    for (attribute, color) in [(DWMWA_BORDER_COLOR, CREAM), (DWMWA_CAPTION_COLOR, CREAM), (DWMWA_TEXT_COLOR, INK)] {
        // SAFETY: hwnd is a live window owned by this process; the pointer and size describe one u32.
        unsafe { DwmSetWindowAttribute(hwnd.0 as _, attribute as u32, std::ptr::from_ref(&color).cast(), 4) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_images_decode_and_bad_payloads_are_refused() {
        assert_eq!(decode_base64("iVBO\r\nRw0K Ggo=").unwrap(), b"\x89PNG\r\n\x1a\n");
        assert_eq!(decode_base64("+/8=").unwrap(), [0xfb, 0xff]);
        assert_eq!(decode_base64("QR==").unwrap(), b"A");
        assert_eq!(decode_base64("").unwrap(), b"");
        assert_eq!(decode_base64("QUI").unwrap_err(), "Invalid base64 image payload");
        for bad in ["QU!D", "-_8=", "====", "QQ==QQ=="] {
            assert_eq!(decode_base64(bad).unwrap_err(), "Invalid base64 character", "{bad}");
        }
    }

    #[test]
    fn download_names_are_limited_to_app_labelled_lab_pdfs() {
        assert!(is_valid_lab_sheet_filename("buet-lab-sheet-simple-pendulum.pdf"));
        assert!(is_valid_lab_sheet_filename("buet-lab-sheet-simple-pendulum (2).pdf"));
        assert!(!is_valid_lab_sheet_filename("buet-lab-sheet-../simple-pendulum.pdf"));
        assert!(!is_valid_lab_sheet_filename("buet-lab-sheet-simple-pendulum.exe"));
        assert!(!is_valid_lab_sheet_filename("simple-pendulum.pdf"));
    }

    #[test]
    fn downloads_allow_planner_exports_transcripts_and_circuit_lab_files() {
        assert!(is_valid_export_filename("bsd-export-2026-12-13.json"));
        assert!(is_valid_export_filename("bsd-export-2026-12-13 (1).json"));
        assert!(!is_valid_export_filename("bsd-export-2026-12-13 (x).json"));
        assert!(!is_valid_export_filename("bsd-export-2026-12-13 ().json"));
        assert!(!is_valid_export_filename("bsd-export-2026-12-1.json"));
        assert!(!is_valid_export_filename("evil.exe"));
        assert!(is_valid_transcript_filename("EEE 205 1.1 Windings (1).md"));
        assert!(!is_valid_transcript_filename(".md"));
        assert!(!is_valid_transcript_filename("a.md.exe"));
        assert!(is_valid_circuit_lab_filename("circuit-lab-RC low-pass (2).csv"));
        assert!(is_valid_circuit_lab_filename("circuit-lab-Voltage divider.png"));
        assert!(!is_valid_circuit_lab_filename("circuit-lab-Voltage divider.exe"));
        assert!(!is_valid_circuit_lab_filename("circuit-lab-../divider.svg"));
        assert!(!is_valid_circuit_lab_filename("circuit-lab-.cir"));
        assert!(!is_valid_circuit_lab_filename("diagram.svg"));
    }

    #[test]
    fn downloads_allow_scripts_figures_and_handbooks_by_exact_name() {
        type Check = fn(&str) -> bool;
        let checks: [(Check, &[&str]); 3] = [
            (is_valid_script_filename, &["script.m", "Untitled2.m", "lab 3_a-b.m", "lab 3 (2).m", "\u{9b2}\u{9be}\u{9ac}.m"]),
            (is_valid_figure_filename, &["figure-1.png", "figure-12 (3).png"]),
            (is_valid_handbook_filename, &["EEE205.pdf", "ME267.pdf", "MATH357 (1).pdf"]),
        ];
        for (valid, names) in checks {
            for name in names {
                assert!(valid(name), "{name}");
                let (stem, extension) = name.rsplit_once('.').unwrap();
                for bad in [
                    format!("../{name}"), format!("..\\{name}"), format!("C:{name}"), format!(".{name}"),
                    format!("{name}.exe"), format!("{stem}.exe"), format!(".{extension}"), format!(" (1).{extension}"),
                    format!("{name}:x"), format!("{name}:x.{extension}"), format!("{stem}:x.{extension}"),
                    format!("{name}."), format!("{name} "), format!("{stem} (x).{extension}"), format!("{stem} ().{extension}"),
                    format!("{}{name}", "A".repeat(121)), format!("{stem}{}.{extension}", "1".repeat(121)),
                ] {
                    assert!(!valid(&bad), "{bad}");
                }
            }
        }
        assert!(is_valid_script_filename(&format!("{}.m", "a".repeat(120))));
        assert!(!is_valid_script_filename("lab.exe.m"));
        assert!(!is_valid_figure_filename("figure-.png"));
        assert!(!is_valid_figure_filename("figure-1e+21.png"));
        assert!(!is_valid_handbook_filename("eee205.pdf"));
        assert!(!is_valid_handbook_filename("\u{e9}\u{e9}05.pdf"));
        assert!(!is_valid_handbook_filename("205.pdf"));
    }
}
