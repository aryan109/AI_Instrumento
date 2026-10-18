# Platform Capability Matrix

Legend:
- ✅ **Supported + Tested**: works, and the behaviour is covered by automated tests and/or a recorded manual or hardware check (linked).
- ⚠️ **Limited**: partially working, or only verified with mocks/simulation.
- ⏳ **Not Yet**: not implemented or not yet tested on this platform.
- ⛔ **Blocked**: platform limitation, or missing hardware needed for a proof.

> **Audit (2026-10-18).** The previous version marked several cells ✅ for things that do not exist yet: Windows/macOS Tauri MIDI, IndexedDB offline storage, OBS overlay, desktop/web export claims. These are corrected below. Desktop and mobile shells have **not been built** (spikes S5/S6 not started), so every Tauri and Expo cell is ⏳ until those spikes run. Platform *limitations* we know about in advance (e.g. no Web MIDI in Safari/WKWebView) are noted in brackets. They are research notes, not test results.

| Capability | Web (Chrome/Edge, Windows) | Web (Chrome, macOS) | Web (Safari) | Windows (Tauri) | macOS (Tauri) | iPad (Expo) | Android (Expo) | Evidence |
|---|---|---|---|---|---|---|---|---|
| **MIDI in (USB/BLE)** | ⚠️ Adapter + mock test only; real keyboard not yet tested | ⏳ | ⛔ (no Web MIDI in Safari) | ⏳ (WebView2 has Web MIDI, untested) | ⏳ (needs native `midir` bridge) | ⏳ | ⏳ | spikes S1/S5/S6 |
| **Audio playback (sampler)** | ✅ Live studio and offline render, verified on reference PC | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | exporter audio checks; `npm run export` |
| **Audio latency < 50 ms** | ⏳ Not measured | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S2/S3 (not run) |
| **Virtual keyboard (mouse/touch)** | ⚠️ Mouse click verified at desktop width (2026-10-18, C4 → pitch 60). No automated test; touch not tested; layout collapses below ~800 px (KI-006) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | `packages/ui/src/VirtualPiano.tsx` |
| **Live visuals 60 fps** | ⚠️ ~140 fps observed in the studio on the reference PC (typical song); dense-passage stress not run | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S4 (not run) |
| **Offline storage** | ⏳ In-memory only (no IndexedDB adapter) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S7 |
| **Local file import** | ⚠️ Upload to the local analyzer verified; no on-device import | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | spike S8 |
| **Video export (deterministic)** | ✅ Local exporter (headless Chrome + WebCodecs + FFmpeg) up to 4K60; golden/determinism suite | n/a (local CLI) | n/a | ⏳ | ⏳ | ⏳ (likely cloud) | ⏳ (likely cloud) | `tests/golden/render.golden.test.ts`, KI-001 |
| **OBS stream overlay** | ⏳ No `/overlay` page yet (plan P4.7) | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | — |
| **Cross-device sync** | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ADR-005 |
| **Packaging & signing** | n/a | n/a | n/a | ⏳ | ⏳ | ⏳ | ⏳ | ADR-009 |
