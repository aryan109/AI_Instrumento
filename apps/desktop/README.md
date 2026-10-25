# KeySutra desktop (plan X1)

A Tauri 2 window around the static web build, with native MIDI (Rust `midir`). Offline by default:
songs, lessons, results and recordings live in the app's own storage, as in the browser.

## Build (Windows)

Needs Rust with the MSVC toolchain (`rustup default stable-x86_64-pc-windows-msvc`), the Visual
Studio 2022 C++ Build Tools, and the WebView2 runtime (built into Windows 11). The GNU toolchain
does not build Tauri here (it needs MinGW's `dlltool`).

```bash
npm install
npm run build:exe -w @keysutra/desktop   # the app: apps/desktop/src-tauri/target/release/keysutra-desktop.exe
npm run build -w @keysutra/desktop       # + an NSIS installer (Tauri downloads NSIS the first time)
```

`beforeBuildCommand` runs `npm run build:static -w @keysutra/web` (Next.js `output: 'export'` into
`apps/web/.next-static`). `npm run dev -w @keysutra/desktop` opens the window on the dev server
(`npm run dev:web`) instead.

## Test the built app

```bash
npx playwright test -c playwright.desktop.config.ts   # launches the exe, drives its window over WebView2's DevTools port
```

## How it fits

- `apps/web/src/components/desktop/bridge.ts` runs before any page code, only inside the app:
  `/api/analyzer/…` goes to the analyzer directly (`http://127.0.0.1:8000`, or localStorage
  `keysutra.analyzer`), and `navigator.requestMIDIAccess` is answered by the native MIDI commands,
  so every page's MIDI code is unchanged.
- `src-tauri/src/lib.rs`: `midi_start` connects to every MIDI input; events `midi-message` and
  `midi-ports` (devices plugged in or out, checked every 2 s).
- The analyzer and the API allow the app's origin (`http://tauri.localhost`).
- Data: `keysutra.db` (SQLite) in the app data folder via `src-tauri/src/store.rs` and the web side's Doc stores; logs in the app log folder. `KEYSUTRA_DATA_DIR=<folder>` moves both.
- Video export runs in the page (WebCodecs + mp4-muxer).

## Other platforms, signing and updates

Written and configured, but they need tools or accounts this machine does not have — Android
Studio, a Mac with Xcode, your certificates, an update host. Step by step: [`docs/setup/`](../../docs/setup/README.md).

- `plugins/keysutra-midi`: MIDI on Android (Kotlin) and iOS (Swift); `npm run android:init|dev|build`, `npm run ios:init|dev|build`.
- `npm run build:signed` (Windows Authenticode via `scripts/sign-windows.ps1`), `npm run build:release` (+ signed updates).
