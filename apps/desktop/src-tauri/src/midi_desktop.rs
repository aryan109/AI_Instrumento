//! Desktop MIDI with `midir` (CoreMIDI on macOS, WinMM on Windows, ALSA on Linux): every input,
//! re-checked every 2 s for devices plugged in or out. Phones and tablets use the keysutra-midi
//! plugin instead (Android's and iOS's own MIDI APIs).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use midir::{MidiInput, MidiInputConnection};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::{port_ids, Port};

#[derive(Clone, Serialize)]
struct Message {
    id: String,
    data: Vec<u8>,
}

#[derive(Default)]
pub struct Midi {
    connections: Mutex<HashMap<String, MidiInputConnection<()>>>,
    watching: Mutex<bool>,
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
pub fn midi_start(app: AppHandle, midi: State<'_, Arc<Midi>>) -> Vec<Port> {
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

