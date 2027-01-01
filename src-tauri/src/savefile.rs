//! The app's own files in the app data folder (data.json = the save, fights.json = the DPS Log, dummy-runs.json = the Training Dummy runs), saved so that an app
//! closed mid-save never loses them. tauri-plugin-store wrote them with `fs::write` (the file emptied, then written: a
//! kill in between left it empty) and took an unreadable file as no file, so the next save wrote the defaults over it:
//! the player lost his settings and his static after an update closed the app (2026-11-30). Same file shapes as before
//! (`{ "data": … }`, `{ "fights", "format" }`), so older versions and telemetry.rs still read them.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

/// The only files these commands touch.
const FILES: [&str; 3] = ["data.json", "fights.json", "dummy-runs.json"];

fn checked(name: &str) -> Result<&str, String> {
    FILES.iter().find(|f| **f == name).copied().ok_or_else(|| format!("not an app file: {name}"))
}

fn with_ext(path: &Path, ext: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(ext);
    PathBuf::from(s)
}

/// One save at a time: two at once would share the `.tmp` file and could rename the other's half-written one into place.
static SAVING: Mutex<()> = Mutex::new(());

/// Writes `text` to `path` so that a cut at any point leaves a readable file: the new text goes to `path.tmp` (synced to
/// disk), the current file becomes `path.bak` (the last good one), then the temp file is renamed into place.
pub fn save(path: &Path, text: impl AsRef<[u8]>) -> std::io::Result<()> {
    let _one = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = with_ext(path, ".tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(text.as_ref())?;
        f.sync_all()?;
    }
    if path.exists() {
        fs::rename(path, with_ext(path, ".bak"))?;
    }
    fs::rename(&tmp, path)
}

fn readable(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str::<serde_json::Value>(&text).ok().filter(|v| v.is_object())?;
    Some(text)
}

/// The file's text when it is JSON; else the backup (or a temp file a cut save left whole), and a file that exists but
/// can't be read is moved aside as `path.corrupt-<ms>` so nothing writes over it; None = no file yet (first run).
pub fn load(path: &Path, now_ms: u128) -> Option<String> {
    if let Some(t) = readable(path) {
        return Some(t);
    }
    if path.exists() {
        let _ = fs::rename(path, with_ext(path, &format!(".corrupt-{now_ms}")));
    }
    let found = readable(&with_ext(path, ".bak")).or_else(|| readable(&with_ext(path, ".tmp")))?;
    // Put it back in place at once, so the next start finds it even if this one ends before saving.
    let _ = save(path, &found);
    Some(found)
}

fn path_of(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join(checked(name)?))
}

#[tauri::command]
pub fn file_load(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    Ok(load(&path_of(&app, &name)?, now))
}

/// The file's bytes as the page sent them: raw, or as a JSON list of numbers when the webview can't send bytes (Tauri's
/// postMessage fallback).
fn bytes_of(body: &InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(b) => Ok(b.clone()),
        InvokeBody::Json(v) => Vec::<u8>::deserialize(v).map_err(|e| e.to_string()),
    }
}

/// `name` in a header, the text as the body: as an argument it would be turned into JSON, and read back, once more.
#[tauri::command]
pub async fn file_save(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let name = request.headers().get("name").and_then(|n| n.to_str().ok()).ok_or("no file name")?;
    let path = path_of(&app, name)?;
    let text = bytes_of(request.body())?;
    tauri::async_runtime::spawn_blocking(move || save(&path, &text).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("aion2-savefile-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_save_keeps_the_last_good_file_as_backup() {
        let d = dir("save");
        let p = d.join("data.json");
        save(&p, r#"{"data":1}"#).unwrap();
        save(&p, r#"{"data":2}"#).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), r#"{"data":2}"#);
        assert_eq!(fs::read_to_string(with_ext(&p, ".bak")).unwrap(), r#"{"data":1}"#);
        assert!(!with_ext(&p, ".tmp").exists());
    }

    #[test]
    fn a_save_cut_before_the_rename_leaves_the_file_as_it_was() {
        let d = dir("cut");
        let p = d.join("data.json");
        save(&p, r#"{"data":1}"#).unwrap();
        fs::write(with_ext(&p, ".tmp"), r#"{"da"#).unwrap(); // the app closed while writing the temp file
        assert_eq!(load(&p, 1).as_deref(), Some(r#"{"data":1}"#));
    }

    #[test]
    fn an_empty_or_broken_file_is_moved_aside_and_the_backup_loaded() {
        let d = dir("broken");
        let p = d.join("data.json");
        save(&p, r#"{"data":1}"#).unwrap();
        save(&p, r#"{"data":2}"#).unwrap();
        fs::write(&p, "").unwrap(); // the old plugin-store cut: an emptied file
        assert_eq!(load(&p, 42).as_deref(), Some(r#"{"data":1}"#));
        assert!(with_ext(&p, ".corrupt-42").exists());
        assert_eq!(fs::read_to_string(&p).unwrap(), r#"{"data":1}"#); // back in place
    }

    #[test]
    fn no_file_at_all_is_a_first_run() {
        let d = dir("none");
        assert_eq!(load(&d.join("data.json"), 1), None);
    }

    #[test]
    fn the_page_sends_bytes_or_a_list_of_them() {
        assert_eq!(bytes_of(&InvokeBody::Raw(b"{}".to_vec())).unwrap(), b"{}");
        assert_eq!(bytes_of(&InvokeBody::Json(serde_json::json!([123, 125]))).unwrap(), b"{}");
        assert!(bytes_of(&InvokeBody::Json(serde_json::json!({ "name": "data.json" }))).is_err());
    }

    #[test]
    fn only_the_app_files() {
        assert!(checked("data.json").is_ok());
        assert!(checked("fights.json").is_ok());
        assert!(checked("dummy-runs.json").is_ok(), "checked allows dummy-runs.json");
        assert!(checked("../x.json").is_err());
        assert!(checked("settings.json").is_err());
    }
}
