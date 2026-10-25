# Release checklist — Desktop (Tauri 2; plan X1 + R7)

Windows build: 2026-10-26, `apps/desktop` (see its README). macOS needs a Mac (same code).

| Item | Windows | macOS | Evidence / note |
|---|---|---|---|
| App builds (release) | ✅ | ❌ needs a Mac | `npm run build:exe -w @keysutra/desktop` → `keysutra-desktop.exe` (9.5 MB), MSVC toolchain |
| Installer | ✅ unsigned NSIS | ❌ | `npm run build -w @keysutra/desktop` → `target/release/bundle/nsis/` |
| Code signing (Authenticode / Developer ID + notarisation) | ❌ | ❌ | needs your certificates; unsigned installers show a SmartScreen warning |
| Offline launch | ✅ | — | pages come from the app (static build); only the analyzer features need the analyzer running |
| Pages from the static build | ✅ | — | all 16 pages exported; `tests/desktop/desktop.spec.ts` drives the real window |
| WebGL engine | ✅ | — | WebGL 2 in WebView2; screenshot `evidence/desktop/learn-later.png` |
| Native MIDI (`midir`, hot-plug) | ✅ code, ❌ HW check | ❌ (CoreMIDI, same code) | `requestMIDIAccess` answered natively (test: no device → empty list); **[HW]** Session P |
| Storage survives a restart | ✅ | — | the app's SQLite file (desktop test, a fresh database per run) |
| SQLite storage adapter | ✅ | — | `keysutra.db` in the app data folder (Rust `rusqlite`, `apps/desktop/src-tauri/src/store.rs`); the web side's Doc stores pass the same contract tests as IndexedDB; an earlier IndexedDB library is copied across once; path shown on /privacy; *Delete everything* empties it; `KEYSUTRA_DATA_DIR` moves it (portable / tests) |
| Video export | ✅ in the app | — | rendered and encoded in the page (WebCodecs H.264/AAC + mp4-muxer): no Node, Chrome or FFmpeg; piano, guitar and drum views; desktop test renders one |
| Crash and error log | ✅ local | — | crashes write `crash-<time>.log` with a backtrace, page errors go to `errors.log` (rotated at 1 MB) in the app's log folder, shown on /privacy; nothing is sent |
| Auto-update · crash *upload* | ❌ | ❌ | need a release server |
| First-run onboarding | ✅ | — | a welcome on the library until dismissed (web and app) |
| Latency report, 1-hour soak, sleep/wake with the keyboard plugged in | ❌ **[HW]** | ❌ **[HW]** | Session P |
| Accessibility and privacy lines of the web checklist | ✅ same pages | — | axe runs on the web build of the same pages |
