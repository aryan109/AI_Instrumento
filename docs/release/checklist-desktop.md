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
| Storage survives a restart | ✅ | — | IndexedDB in the app's WebView2 profile (desktop test) |
| SQLite storage adapter | ❌ | ❌ | IndexedDB meanwhile; same contract tests when added |
| Video export | ❌ | ❌ | needs the Node exporter: a sidecar later; the button says it is unavailable |
| Auto-update · crash reporting | ❌ | ❌ | need a release server |
| First-run onboarding | ❌ | ❌ | the web app's library is the first screen |
| Latency report, 1-hour soak, sleep/wake with the keyboard plugged in | ❌ **[HW]** | ❌ **[HW]** | Session P |
| Accessibility and privacy lines of the web checklist | ✅ same pages | — | axe runs on the web build of the same pages |
