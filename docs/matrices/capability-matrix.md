# Platform Capability Matrix

Legend:
- ✅ **Supported + Tested**: works, and the behaviour is covered by automated tests and/or a recorded manual or hardware check (linked).
- ⚠️ **Limited**: partially working, or only verified with mocks/simulation.
- ⏳ **Not Yet**: not implemented or not yet tested on this platform.
- ⛔ **Blocked**: platform limitation, or missing hardware needed for a proof.

> **Audit (2026-10-18).** The previous version marked several cells ✅ for things that do not exist yet: Windows/macOS Tauri MIDI, IndexedDB offline storage, OBS overlay, desktop/web export claims. These are corrected below. Desktop and mobile shells have **not been built** (spikes S5/S6 not started), so every Tauri and Expo cell is ⏳ until those spikes run. Platform *limitations* we know about in advance (e.g. no Web MIDI in Safari/WKWebView) are noted in brackets. They are research notes, not test results.

| Capability | Web (Chrome/Edge, Windows) | Web (Chrome, macOS) | Web (Safari) | Windows (Tauri) | macOS (Tauri) | iPad (Expo) | Android (Expo) | Evidence |
|---|---|---|---|---|---|---|---|---|
| **MIDI in (USB/BLE)** | ⚠️ Adapter with device list + hot-plug, unit- and e2e-tested with a mock; real keyboard pending (owner guide B1) | ⏳ | ⛔ (no Web MIDI in Safari) | ⏳ (WebView2 has Web MIDI, untested) | ⏳ (needs native `midir` bridge) | ⏳ | ⏳ | spikes S1/S5/S6 |
| **Audio playback (sampler)** | ✅ Live studio and offline render, verified on reference PC | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | exporter audio checks; `npm run export` |
| **Audio latency < 50 ms** | ⏳ Not measured | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S2/S3 (not run) |
| **Virtual keyboard (mouse/touch)** | ⚠️ Mouse + computer keys covered by e2e journeys; responsive layout (KI-006 resolved); touch on phone/tablet pending (owner guide C1) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | `packages/ui/src/VirtualPiano.tsx` |
| **Live visuals 60 fps** | ✅ (learning and Performance Mode, `npm run test:perf`) Render cost on the dense S4 file: ≈ 450 fps at 1080p in all views (1 % low ≥ 345), 4K 144 fps ([s4-bench.jsonl](../../evidence/phase-0/s4-bench.jsonl)); on-screen check pending (owner guide B5) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S4 |
| **Offline storage** | ✅ IndexedDB schema v3 (results, songs, positions, events, overrides); 10k rows p95 0.2 ms/write, reload-tested ([s7-storage.json](../../evidence/phase-0/s7-storage.json)) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S7 |
| **Local file import** | ✅ Import builds the lesson on the device (no service needed; analyzer only as fallback), keeps original bytes + timeline, SHA-256 dedupe, reopens after reload (e2e); parser and full-timeline parity with the analyzer on all fixtures | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S8 |
| **Video export (deterministic)** | ✅ Local exporter (headless Chrome + WebCodecs + FFmpeg) up to 4K60; golden/determinism suite | n/a (local CLI) | n/a | ⏳ | ⏳ | ⏳ (likely cloud) | ⏳ (likely cloud) | `tests/golden/render.golden.test.ts`, KI-001 |
| **OBS stream overlay** | ⚠️ `/overlay` (transparent, e2e-tested in Chrome); OBS itself not yet tried (owner guide G5) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | — |
| **Cross-device sync** | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ADR-005 |
| **Packaging & signing** | n/a | n/a | n/a | ⏳ | ⏳ | ⏳ | ⏳ | ADR-009 |
