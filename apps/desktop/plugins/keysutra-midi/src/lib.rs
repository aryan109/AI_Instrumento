//! MIDI input on phones and tablets (plan X2). Desktop KeySutra reads MIDI with `midir` in the app
//! itself; Android's WebView has no Web MIDI and `midir` has no Android or iOS backend, so there
//! the native side of this plugin does it:
//!
//!   Android  android.media.midi (MidiManager): USB-OTG devices, and Bluetooth LE MIDI devices
//!            once paired (`openBluetooth`)
//!   iOS      CoreMIDI: USB (camera adapter / USB-C), Bluetooth LE MIDI, network sessions
//!
//! Contract, the same on both (apps/web/src/components/desktop/bridge.ts uses it):
//!   command `plugin:keysutra-midi|start` → `{ ports: [{ id, name }] }`, connecting to every input
//!   event `message` `{ id, data: number[] }` — one complete MIDI message
//!   event `ports`   `{ ports: [...] }` — a device was plugged in or removed
//!
//! On the desktop the plugin registers nothing native (the app's own `midi_start` is used).

use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "io.keysutra.midi";

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_keysutra_midi);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("keysutra-midi")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin(PLUGIN_IDENTIFIER, "MidiPlugin")?;
            #[cfg(target_os = "ios")]
            _api.register_ios_plugin(init_plugin_keysutra_midi)?;
            Ok(())
        })
        .build()
}
