//! KeySutra desktop (plan X1): the static web build in a native window, plus native MIDI.
//!
//! The page asks for MIDI with `navigator.requestMIDIAccess` as in a browser; inside this app the
//! web side (apps/web/src/components/desktop/bridge.ts) answers it with these commands and events:
//!   `midi_start` → connect to every input, return the ports
//!   event `midi-message` {id, data} for every message, event `midi-ports` when a device is
//!   plugged in or out (checked every 2 s)
//! Native MIDI is required on macOS (the system webview has no Web MIDI) and gives the same path
//! on Windows.

mod store;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use midir::{MidiInput, MidiInputConnection};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct Port {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Serialize)]
struct Message {
    id: String,
    data: Vec<u8>,
}

#[derive(Default)]
struct Midi {
    connections: Mutex<HashMap<String, MidiInputConnection<()>>>,
    watching: Mutex<bool>,
}

/// a stable id for a port: its name, numbered when two devices share one
pub fn port_ids(names: &[String]) -> Vec<Port> {
    let mut seen: HashMap<&str, usize> = HashMap::new();
    names
        .iter()
        .map(|n| {
            let k = seen.entry(n.as_str()).or_insert(0);
            *k += 1;
            let id = if *k == 1 { n.clone() } else { format!("{n} #{k}") };
            Port { id, name: n.clone() }
        })
        .collect()
}

fn list() -> Vec<(Port, usize)> {
    let Ok(input) = MidiInput::new("KeySutra") else { return vec![] };
    let ports = input.ports();
    let names: Vec<String> = ports.iter().map(|p| input.port_name(p).unwrap_or_else(|_| "MIDI device".into())).collect();
    port_ids(&names).into_iter().enumerate().map(|(i, p)| (p, i)).collect()
}

/// connect to inputs not connected yet, drop the ones that went away; true when anything changed
fn refresh(app: &AppHandle, midi: &Midi) -> bool {
    let now = list();
    let mut conns = midi.connections.lock().unwrap();
    let ids: Vec<String> = now.iter().map(|(p, _)| p.id.clone()).collect();
    let before = conns.len();
    conns.retain(|id, _| ids.contains(id));
    let mut changed = conns.len() != before;
    for (port, index) in now {
        if conns.contains_key(&port.id) {
            continue;
        }
        let Ok(mut input) = MidiInput::new("KeySutra") else { continue };
        input.ignore(midir::Ignore::SysexAndTime);
        let Some(p) = input.ports().get(index).cloned() else { continue };
        let app2 = app.clone();
        let id = port.id.clone();
        if let Ok(conn) = input.connect(
            &p,
            "keysutra-in",
            move |_stamp, data, _| {
                let _ = app2.emit("midi-message", Message { id: id.clone(), data: data.to_vec() });
            },
            (),
        ) {
            conns.insert(port.id.clone(), conn);
            changed = true;
        }
    }
    changed
}

fn ports(midi: &Midi) -> Vec<Port> {
    let conns = midi.connections.lock().unwrap();
    let mut out: Vec<Port> = list().into_iter().map(|(p, _)| p).filter(|p| conns.contains_key(&p.id)).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

#[tauri::command]
fn midi_start(app: AppHandle, midi: State<'_, Arc<Midi>>) -> Vec<Port> {
    refresh(&app, &midi);
    let mut watching = midi.watching.lock().unwrap();
    if !*watching {
        *watching = true;
        let midi = Arc::clone(&midi);
        let app = app.clone();
        thread::spawn(move || loop {
            thread::sleep(Duration::from_secs(2));
            if refresh(&app, &midi) {
                let _ = app.emit("midi-ports", ports(&midi));
            }
        });
    }
    ports(&midi)
}

// ------------------------------------------------------------------ error and crash logs

/// the app's log folder (e.g. %LOCALAPPDATA%\io.keysutra.app\logs); nothing in it is sent anywhere
fn log_dir(app: &AppHandle) -> std::path::PathBuf {
    let dir = data_override().map(|d| d.join("logs")).unwrap_or_else(|| app.path().app_log_dir().unwrap_or_else(|_| std::env::temp_dir().join("keysutra-logs")));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// append one line to errors.log, keeping it under 1 MB (the older half moves to errors.1.log)
pub fn append_log(dir: &std::path::Path, line: &str) -> std::io::Result<()> {
    use std::io::Write;
    let path = dir.join("errors.log");
    if std::fs::metadata(&path).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        let _ = std::fs::rename(&path, dir.join("errors.1.log"));
    }
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(f, "{line}")
}

#[tauri::command]
fn log_client_error(app: AppHandle, message: String, stack: String, page: String) {
    let one_line = |s: &str| s.replace(['\r', '\n'], " | ");
    let _ = append_log(&log_dir(&app), &format!("{} page={} {} :: {}", now_secs(), one_line(&page), one_line(&message), one_line(&stack)));
}

#[tauri::command]
fn logs_dir(app: AppHandle) -> String {
    log_dir(&app).display().to_string()
}

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "os": std::env::consts::OS, "arch": std::env::consts::ARCH })
}

// ------------------------------------------------------------------ the app's database (store.rs)

type Db<'a> = State<'a, store::Store>;
fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

#[tauri::command]
fn doc_get(db: Db, table: String, key: String) -> Result<Option<String>, String> {
    db.get(&table, &key).map_err(err)
}
#[tauri::command]
fn doc_put(db: Db, table: String, key: String, json: String, index: Option<String>) -> Result<(), String> {
    db.put(&table, &key, &json, index.as_deref()).map_err(err)
}
#[tauri::command]
fn doc_delete(db: Db, table: String, key: String) -> Result<(), String> {
    db.delete(&table, &key).map_err(err)
}
#[tauri::command]
fn doc_list(db: Db, table: String, index: Option<String>) -> Result<Vec<String>, String> {
    db.list(&table, index.as_deref()).map_err(err)
}
#[tauri::command]
fn doc_delete_where(db: Db, table: String, index: String) -> Result<(), String> {
    db.delete_where(&table, &index).map_err(err)
}
#[tauri::command]
fn doc_clear(db: Db, table: String) -> Result<(), String> {
    db.clear(&table).map_err(err)
}
#[tauri::command]
fn db_path(app: AppHandle) -> String {
    db_file(&app).display().to_string()
}

/// KEYSUTRA_DATA_DIR puts the database and logs elsewhere (tests; a portable install)
fn data_override() -> Option<std::path::PathBuf> {
    std::env::var_os("KEYSUTRA_DATA_DIR").map(std::path::PathBuf::from)
}

fn db_file(app: &AppHandle) -> std::path::PathBuf {
    let dir = data_override().unwrap_or_else(|| app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("keysutra")));
    let _ = std::fs::create_dir_all(&dir);
    dir.join("keysutra.db")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(Arc::new(Midi::default()));
            app.manage(store::Store::open(&db_file(app.handle()))?);
            // a crash writes crash-<time>.log with the message and a backtrace before the app closes
            let dir = log_dir(app.handle());
            let default = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                let bt = std::backtrace::Backtrace::force_capture();
                let _ = std::fs::write(dir.join(format!("crash-{}.log", now_secs())), format!("KeySutra {} crashed\n{info}\n\n{bt}\n", env!("CARGO_PKG_VERSION")));
                default(info);
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![midi_start, app_info, log_client_error, logs_dir, doc_get, doc_put, doc_delete, doc_list, doc_delete_where, doc_clear, db_path])
        .run(tauri::generate_context!())
        .expect("error while running KeySutra");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_error_log_appends_and_rotates() {
        let dir = std::env::temp_dir().join(format!("keysutra-log-test-{}", now_secs()));
        std::fs::create_dir_all(&dir).unwrap();
        append_log(&dir, "first").unwrap();
        append_log(&dir, "second").unwrap();
        let text = std::fs::read_to_string(dir.join("errors.log")).unwrap();
        assert_eq!(text.lines().collect::<Vec<_>>(), vec!["first", "second"]);
        std::fs::write(dir.join("errors.log"), vec![b'x'; 1_000_001]).unwrap();
        append_log(&dir, "after").unwrap();
        assert!(dir.join("errors.1.log").exists());
        assert_eq!(std::fs::read_to_string(dir.join("errors.log")).unwrap().trim(), "after");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn two_devices_with_one_name_get_different_ids() {
        let ids = port_ids(&["Piano".into(), "Drums".into(), "Piano".into()]);
        assert_eq!(ids.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), vec!["Piano", "Drums", "Piano #2"]);
        assert_eq!(ids[2].name, "Piano");
    }
}
