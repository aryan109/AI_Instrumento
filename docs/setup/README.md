# Setting up KeySutra on each platform

The code for every platform is in this repo. What is missing on this computer is the tools and the
accounts that only you can install or own (Android Studio, a Mac with Xcode, certificates, a GPU
model). These guides say what to install, in what order, and how to check that each piece works.

| Guide | You need | Built and tested here? |
|---|---|---|
| [WINDOWS_DESKTOP.md](WINDOWS_DESKTOP.md) | Windows 10/11, Rust (MSVC), VS 2022 C++ Build Tools | **Yes** — the app, the installer and its end-to-end test |
| [ANDROID.md](ANDROID.md) | Android Studio, JDK 17, an Android phone or tablet | No — written against Tauri 2's plugin API; Kotlin not compiled here |
| [APPLE.md](APPLE.md) | A Mac with Xcode 15+, an Apple ID (free) or Developer account (paid) | No — Swift not compiled here; no macOS build here |
| [SIGNING_AND_UPDATES.md](SIGNING_AND_UPDATES.md) | Your certificates and an update host | Partly — the scripts run; no real certificate was used |
| [HUB.md](HUB.md) | This computer (GPU) plus any phone, tablet or laptop on the same network | **Yes** — renders and the Play page checked here |
| [TRANSCRIPTION_MODELS.md](TRANSCRIPTION_MODELS.md) | The DGX (or any machine with Python), a model file | Baseline yes (CPU); the ONNX model path not run with a real model |

## What every platform shares

- The app is one static web build (`npm run build:static -w @keysutra/web`) inside a Tauri 2
  shell (`apps/desktop`). Pages, the 3D engine, sound and storage are the same everywhere.
- **MIDI:** Windows, macOS and Linux use `midir` (Rust); Android and iOS use the
  `keysutra-midi` plugin (`apps/desktop/plugins/keysutra-midi`: Kotlin on `android.media.midi`,
  Swift on CoreMIDI). All of them hand raw bytes to the same `navigator.requestMIDIAccess`
  replacement in `apps/web/src/components/desktop/bridge.ts`.
- **Song analyzer:** Python, so it never runs on a phone. On the same computer the app uses
  `http://127.0.0.1:8000`; a phone or tablet uses the computer's Wi-Fi address, set in the app on
  **Privacy & data → The app → Song analyzer address**. Import, lessons and practice work without it.
- The app id is `io.keysutra.studio` on every platform.

## The order we suggest

1. Windows desktop (already working) — install it, try it with your keyboard.
2. Android — the cheapest device test; no paid account needed to run on your own phone.
3. Apple — needs the Mac; iPad first (larger screen), then macOS.
4. Signing and updates — once you are ready to give the app to other people.
5. The transcription model on the DGX — independent of the rest; do it any time.

Report what you find in `evidence/owner-tests/` as in `docs/OWNER_TEST_GUIDE.md` (session P).
