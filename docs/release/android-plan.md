# Android app plan (X2, Tauri 2 mobile)

Decision (2026-10-25): one shell for every platform — **Tauri 2** around the same static web build
the desktop app uses (`npm run build:static -w @keysutra/web`), instead of Expo or Flutter. The
engine, music core, learning engine, sync and every page stay one TypeScript code base; only the
native parts differ per platform.

## What carries over unchanged

- All pages and the WebGL engine (Android System WebView is Chromium; WebGL 2 on any phone from
  the last ~6 years), Tone.js audio, IndexedDB storage, sync with the API, on-device import and
  lesson building (no analyzer needed), the guitar and drum views.
- The desktop bridge (`apps/web/src/components/desktop/bridge.ts`): the analyzer address and the
  `navigator.requestMIDIAccess` replacement. On Android it talks to a Kotlin plugin instead of Rust.

## What Android needs that the desktop app does not

| Need | Why | Plan |
|---|---|---|
| **MIDI plugin (Kotlin)** | Android's WebView has no Web MIDI, and `midir` does not support Android | A Tauri mobile plugin on `android.media.midi` (`MidiManager`): USB (OTG) and Bluetooth LE MIDI keyboards, guitars and e-kits; same `midi_start` / `midi-message` / `midi-ports` contract as the desktop, so the bridge needs no change. BLE pairing through the system's MIDI Bluetooth picker. |
| **Audio latency** | WebAudio on Android adds ~20–40 ms output latency | Measure with the L2.6 calibration; if too high, a native low-latency piano voice through AAudio / Oboe behind the same `PianoChain` interface. |
| **The analyzer** | Python does not run on the phone | On-device TS analysis covers import and lessons; song analysis, the composer's beat tracking and the examples list call an analyzer on your computer (same Wi-Fi) or the server, set in the app (`keysutra.analyzer`). Bundle the example songs in the app. |
| **Touch** | Fingers, not a mouse | The virtual piano and drum pads already take pointer events; check sizes on a phone, larger pads in landscape. |
| **Screen** | Small, any orientation | The engine's `fitKeyboard` already keeps all keys visible at any aspect; the side panels collapse below 900 px (check on device). |
| **Signing** | Play Store / side-loading | A release keystore (yours; never in the repo). |

## Steps

1. **You:** install Android Studio (SDK, NDK, platform tools, JDK 17 — accepting Google's
   licences), enable *USB debugging* on an Android phone or tablet, have a USB-OTG cable or a BLE
   MIDI keyboard.
2. Rust targets: `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android`.
3. `npx tauri android init` in `apps/desktop` (Tauri 2 generates `src-tauri/gen/android`);
   the app id stays `io.keysutra.studio`.
4. The Kotlin MIDI plugin (`apps/desktop/src-tauri/plugins/midi-android`), registered for
   Android only; desktop keeps `midir`.
5. `npx tauri android dev` on your device: library → import → Learn with a USB keyboard; the
   capability matrix gets FPS, input latency and audio latency for the device.
6. Release: `npx tauri android build --apk` (or `--aab` for the Play Store) signed with your keystore.

## Tests

- **[AUTO]** The web suite already covers the pages; the bridge contract (ports, messages,
  hot-plug) gets a unit test with a fake plugin; the Kotlin plugin gets an instrumented test with
  Android's virtual MIDI device.
- **[HW]** Session P in the owner guide (added when the build exists): a USB keyboard, a BLE
  keyboard, a MIDI guitar and the e-kit on your phone; latency and a 30-minute soak.

## iPad / iPhone and macOS

Same Tauri shell; needs a Mac with Xcode. macOS uses the desktop app's `midir` (CoreMIDI); iOS
needs a Swift plugin on CoreMIDI with the same contract. Signing needs an Apple Developer account.
