// the native command the web side calls (`plugin:keysutra-midi|start`); permissions are generated from it
const COMMANDS: &[&str] = &["start", "open_bluetooth", "paired_devices"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").ios_path("ios").build();
}
