# Windows desktop app

This is the platform that is built and tested on this computer. Use this guide to rebuild it on
another Windows machine.

## Install (once)

1. **Node.js 20+** and npm (`node -v`).
2. **Python tools** for the analyzer: [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv`).
3. **Visual Studio 2022 Build Tools** with the C++ workload (MSVC, Windows 10/11 SDK):
   ```bash
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
4. **Rust** with the MSVC toolchain (the GNU toolchain does not build Tauri):
   ```bash
   winget install Rustlang.Rustup
   ```
   ```bash
   rustup default stable-x86_64-pc-windows-msvc
   ```
5. **WebView2** is part of Windows 11. On Windows 10 the installer bootstraps it.

## Build

From the repo root:

```bash
npm install
```

```bash
npm run build -w @keysutra/desktop
```

The installer is `apps/desktop/src-tauri/target/release/bundle/nsis/KeySutra_0.1.0_x64-setup.exe`
(unsigned: Windows SmartScreen will warn until it is signed — see SIGNING_AND_UPDATES.md).
`npm run build:exe -w @keysutra/desktop` builds only the program, without the installer.

## Run with the analyzer

The app works offline. For song analysis, draft notes and the examples list, start the analyzer:

```bash
npm run dev:analyzer
```

## Check it

```bash
npx playwright test -c playwright.desktop.config.ts
```

This launches the built program with an empty data folder and drives it. By hand: plug in a USB
MIDI keyboard, open Learn, play a few notes — the keys light up; unplug and replug it — the app
notices within 2 seconds.

## Where things are

- Data: `%APPDATA%\io.keysutra.studio\keysutra.db` (SQLite). `KEYSUTRA_DATA_DIR=<folder>` moves it.
- Logs: `%LOCALAPPDATA%\io.keysutra.studio\logs`. The app shows them on **Privacy & data**.
- Uninstall: Windows Settings → Apps. Your data folder stays unless you delete it.
