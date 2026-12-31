//! Planner data file in the app data dir, with rotating backups.
//!
//! Layout (under `app_data_dir`, e.g. %APPDATA%\com.buet.eeeworkspace):
//!   planner-data.json            current data  {format, rev, savedAt, data:{key: string}}
//!   planner-data.prev.json       the version before the last save
//!   backups/planner-data-YYYY-MM-DD.json   one per day (UTC), newest KEEP_DAILY kept
//!   backups/localstorage-migration-<unix>.json   copy taken when data first moved out of localStorage
//!   planner-data.corrupt-<unix>.json   unreadable file set aside, never deleted

use serde_json::{json, Map, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const FILE: &str = "planner-data.json";
const PREV: &str = "planner-data.prev.json";
const BACKUP_DIR: &str = "backups";
const DAILY_PREFIX: &str = "planner-data-";
const KEEP_DAILY: usize = 14;
const FORMAT: u64 = 1;
const MAX_BYTES: usize = 50 * 1024 * 1024;

static LOCK: Mutex<()> = Mutex::new(());

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not find the app data folder: {e}"))?;
    fs::create_dir_all(dir.join(BACKUP_DIR))
        .map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    Ok(dir)
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// UTC calendar date for a unix timestamp (Howard Hinnant's civil_from_days).
fn utc_date(secs: u64) -> String {
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Parse a data file. Returns (rev, data) only if every value is a string.
fn read_file(path: &Path) -> Option<(u64, Map<String, Value>)> {
    let text = fs::read_to_string(path).ok()?;
    let doc: Value = serde_json::from_str(&text).ok()?;
    let data = doc.get("data")?.as_object()?.clone();
    if !data.values().all(Value::is_string) {
        return None;
    }
    Some((doc.get("rev").and_then(Value::as_u64).unwrap_or(0), data))
}

/// Daily backups, oldest first.
fn daily_backups(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = fs::read_dir(dir.join(BACKUP_DIR))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(DAILY_PREFIX) && n.ends_with(".json"))
        })
        .collect();
    files.sort();
    files
}

fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    let written = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, path)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&tmp); // free the space a half-written copy takes
    }
    written
}

/// Copy a file so that an interrupted copy never leaves a damaged backup behind.
fn copy_atomic(from: &Path, to: &Path) -> std::io::Result<()> {
    write_atomic(to, &fs::read(from)?)
}

fn load(app: &AppHandle) -> Value {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    match data_dir(app) {
        Ok(dir) => load_from(&dir, unix_now()),
        Err(message) => json!({"status": "error", "message": message}),
    }
}

fn load_from(dir: &Path, now: u64) -> Value {
    let main = dir.join(FILE);
    let mut aside = None;
    if main.exists() {
        if let Some((rev, data)) = read_file(&main) {
            return json!({"status": "ok", "rev": rev, "data": data});
        }
        // Unreadable: set it aside, never delete it.
        let path = dir.join(format!("planner-data.corrupt-{now}.json"));
        let _ = fs::rename(&main, &path);
        aside = Some(path.display().to_string());
    }
    // Missing or unreadable: use the newest good copy.
    let copies = std::iter::once(dir.join(PREV)).chain(daily_backups(dir).into_iter().rev());
    for path in copies {
        if let Some((rev, data)) = read_file(&path) {
            return json!({"status": "recovered", "rev": rev, "data": data,
                "source": path.display().to_string(), "aside": aside});
        }
    }
    match aside {
        Some(aside) => json!({"status": "corrupt", "aside": aside}),
        None => json!({"status": "missing"}),
    }
}

/// Script run before any page script: hands the stored data to `bsd-store.js`.
pub fn boot_script(app: &AppHandle) -> String {
    format!("window.__BSD_STORE_BOOT__ = {};", load(app))
}

#[tauri::command]
pub fn storage_save(
    app: AppHandle,
    data: Map<String, Value>,
    rev: u64,
    migrate: bool,
) -> Result<(), String> {
    let mut size = 0usize;
    for (key, value) in &data {
        let Some(text) = value.as_str() else {
            return Err(format!("Planner data for {key} is not text."));
        };
        if !key.starts_with("bsd_") || key.len() > 100 {
            return Err("Refused to save an unknown storage key.".into());
        }
        size += key.len() + text.len();
    }
    if size > MAX_BYTES {
        return Err("Planner data is too large to save.".into());
    }

    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    save_to(&data_dir(&app)?, &data, rev, migrate, unix_now())
}

fn save_to(
    dir: &Path,
    data: &Map<String, Value>,
    rev: u64,
    migrate: bool,
    now: u64,
) -> Result<(), String> {
    let main = dir.join(FILE);
    let fail = |what: &str, e: std::io::Error| format!("Could not {what} in {}: {e}", dir.display());

    let doc = json!({"format": FORMAT, "rev": rev, "savedAt": now, "data": data});
    let bytes = serde_json::to_vec_pretty(&doc).map_err(|e| e.to_string())?;

    if migrate {
        let copy = dir.join(BACKUP_DIR).join(format!("localstorage-migration-{now}.json"));
        write_atomic(&copy, &bytes).map_err(|e| fail("write the migration backup", e))?;
    }
    if main.exists() && read_file(&main).is_some() {
        let daily = dir.join(BACKUP_DIR).join(format!("{DAILY_PREFIX}{}.json", utc_date(now)));
        if !daily.exists() {
            copy_atomic(&main, &daily).map_err(|e| fail("write the daily backup", e))?;
            let files = daily_backups(dir);
            for old in files.iter().take(files.len().saturating_sub(KEEP_DAILY)) {
                let _ = fs::remove_file(old);
            }
        }
        copy_atomic(&main, &dir.join(PREV)).map_err(|e| fail("write the previous copy", e))?;
    }
    write_atomic(&main, &bytes).map_err(|e| fail("save planner data", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    const NOW: u64 = 1_796_947_200; // 2026-12-11

    /// A data folder of its own for each test, removed afterwards.
    struct Dir(PathBuf);
    impl Dir {
        fn new() -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("planner-storage-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join(BACKUP_DIR)).unwrap();
            Dir(dir)
        }
        fn write(&self, name: &str, text: &str) {
            fs::write(self.0.join(name), text).unwrap();
        }
        /// A healthy data file whose one record says which copy it is.
        fn good(&self, name: &str, rev: u64) {
            self.write(name, &json!({"format": 1, "rev": rev, "data": {"bsd_from": name}}).to_string());
        }
        fn load(&self) -> Value {
            load_from(&self.0, NOW)
        }
        fn save(&self, value: &str, rev: u64, now: u64) -> Result<(), String> {
            save_to(&self.0, &record(value), rev, false, now)
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn record(value: &str) -> Map<String, Value> {
        Map::from_iter([("bsd_from".to_string(), json!(value))])
    }
    fn daily(day: &str) -> String {
        format!("{BACKUP_DIR}/{DAILY_PREFIX}{day}.json")
    }
    fn assert_recovered(loaded: &Value, name: &str) {
        assert_eq!(loaded["status"], "recovered", "{loaded}");
        assert_eq!(loaded["data"]["bsd_from"], name);
    }

    #[test]
    fn first_run_is_missing() {
        assert_eq!(Dir::new().load(), json!({"status": "missing"}));
    }

    #[test]
    fn missing_file_uses_the_previous_copy_then_the_newest_daily() {
        let dir = Dir::new();
        dir.good(&daily("2026-12-08"), 1);
        dir.good(&daily("2026-12-10"), 3);
        dir.good(&daily("2026-12-09"), 2);
        let loaded = dir.load();
        assert_recovered(&loaded, &daily("2026-12-10"));
        assert_eq!(loaded["rev"], 3);
        assert_eq!(loaded["aside"], Value::Null, "there was no damaged file to keep");
        dir.good(PREV, 4);
        assert_recovered(&dir.load(), PREV);
    }

    #[test]
    fn missing_file_with_only_damaged_copies_is_a_first_run() {
        let dir = Dir::new();
        dir.write(PREV, "");
        dir.write(&daily("2026-12-10"), "{");
        assert_eq!(dir.load()["status"], "missing");
    }

    #[test]
    fn damaged_copies_are_skipped_until_a_healthy_daily() {
        let dir = Dir::new();
        dir.write(FILE, "{\"format\":1,\"rev\":9,\"da");
        dir.write(PREV, "");
        dir.write(&daily("2026-12-10"), "not json");
        dir.write(&daily("2026-12-09"), r#"{"rev":3,"data":{"bsd_from":7}}"#);
        dir.good(&daily("2026-12-08"), 2);
        dir.good(&daily("2026-12-07"), 1);
        let loaded = dir.load();
        assert_recovered(&loaded, &daily("2026-12-08"));
        let aside = loaded["aside"].as_str().unwrap();
        assert!(fs::read_to_string(aside).unwrap().ends_with("\"da"), "damaged file is kept");
        assert!(!dir.0.join(FILE).exists());
    }

    #[test]
    fn nothing_readable_is_reported_as_corrupt() {
        let dir = Dir::new();
        dir.write(FILE, "{");
        dir.write(&daily("2026-12-10"), "{");
        let loaded = dir.load();
        assert_eq!(loaded["status"], "corrupt");
        assert!(Path::new(loaded["aside"].as_str().unwrap()).exists());
    }

    #[test]
    fn an_interrupted_write_leaves_the_saved_data_in_use() {
        let dir = Dir::new();
        dir.save("one", 1, NOW).unwrap();
        // The app stopped while writing: only the temporary file is incomplete.
        dir.write("planner-data.json.tmp", "{\"format\":1,\"rev\":2,");
        let loaded = dir.load();
        assert_eq!(loaded["status"], "ok");
        assert_eq!(loaded["data"]["bsd_from"], "one");
        dir.save("two", 2, NOW).unwrap();
        assert_eq!(dir.load()["data"]["bsd_from"], "two");
        assert!(!dir.0.join("planner-data.json.tmp").exists());
    }

    #[test]
    fn an_interrupted_backup_copy_is_never_taken_for_a_backup() {
        let dir = Dir::new();
        dir.good(&daily("2026-12-09"), 1);
        dir.write(&format!("{}.tmp", daily("2026-12-10")), "{");
        assert_recovered(&dir.load(), &daily("2026-12-09"));
    }

    #[test]
    fn a_failed_save_keeps_the_saved_data() {
        let dir = Dir::new();
        dir.save("one", 1, NOW).unwrap();
        // A folder in the way makes the write fail on every platform.
        fs::create_dir(dir.0.join("planner-data.json.tmp")).unwrap();
        assert!(dir.save("two", 2, NOW).is_err());
        assert_eq!(dir.load()["data"]["bsd_from"], "one");
    }

    #[test]
    fn recovery_then_save_keeps_the_backup_it_came_from() {
        let dir = Dir::new();
        dir.write(FILE, "{");
        dir.good(&daily("2026-12-08"), 5);
        assert_recovered(&dir.load(), &daily("2026-12-08"));
        dir.save("again", 5, NOW).unwrap();
        assert_eq!(dir.load()["status"], "ok");
        assert!(read_file(&dir.0.join(daily("2026-12-08"))).is_some());
    }

    #[test]
    fn saves_rotate_the_previous_copy_and_daily_backups() {
        let dir = Dir::new();
        for day in 0..20 {
            dir.save(&day.to_string(), day, NOW + day * 86_400).unwrap();
        }
        assert_eq!(daily_backups(&dir.0).len(), KEEP_DAILY);
        fs::remove_file(dir.0.join(FILE)).unwrap();
        assert_recovered(&dir.load(), "18");
    }

    #[test]
    fn utc_dates() {
        assert_eq!(utc_date(0), "1970-01-01");
        assert_eq!(utc_date(951_782_400), "2000-02-29");
        assert_eq!(utc_date(1_796_947_200), "2026-12-11");
    }
}
