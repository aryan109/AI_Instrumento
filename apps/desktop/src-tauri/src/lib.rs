//! KeySutra desktop (plan X1): the static web build in a native window, plus native MIDI.
//!
//! The page asks for MIDI with `navigator.requestMIDIAccess` as in a browser; inside this app the
//! web side (apps/web/src/components/desktop/bridge.ts) answers it with these commands and events:
//!   `midi_start` → connect to every input, return the ports
//!   event `midi-message` {id, data} for every message, event `midi-ports` when a device is
//!   plugged in or out (checked every 2 s)
//! Native MIDI is required on macOS (the system webview has no Web MIDI) and gives the same path
//! on Windows.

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

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "os": std::env::consts::OS, "arch": std::env::consts::ARCH })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(Arc::new(Midi::default()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![midi_start, app_info])
        .run(tauri::generate_context!())
        .expect("error while running KeySutra");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_devices_with_one_name_get_different_ids() {
        let ids = port_ids(&["Piano".into(), "Drums".into(), "Piano".into()]);
        assert_eq!(ids.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), vec!["Piano", "Drums", "Piano #2"]);
        assert_eq!(ids[2].name, "Piano");
    }
}
