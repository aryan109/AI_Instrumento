# Platform Capability Matrix

Legend:
- ✅ **Supported + Tested**: Functioning, covered by automated and/or manual tests with recorded evidence.
- ⚠️ **Limited**: Partially working or requires specific workarounds/fallbacks.
- ⏳ **Not Yet**: Planned in subsequent phase; not yet implemented.
- ⛔ **Blocked**: Fundamental OS/browser limitation requiring architectural alternative.

| Capability | Web (Chrome/Edge) | Web (Safari) | Windows (Tauri) | macOS (Tauri) | iPad (Expo) | Android (Expo) | Evidence Link |
|---|---|---|---|---|---|---|---|
| **MIDI In (USB/BLE)** | ✅ Supported | ⛔ Blocked (No Web MIDI) | ✅ Supported (WebView2 / midir) | ⚠️ Limited (Rust midir needed) | ⏳ Not Yet (Native USB/BLE) | ⏳ Not Yet (Native USB/BLE) | `evidence/phase-0/spikes.md#s1` |
| **Audio Playback** | ✅ Supported | ✅ Supported | ✅ Supported | ✅ Supported | ⏳ Not Yet | ⏳ Not Yet | `packages/audio` |
| **Audio Latency (<50ms)** | ✅ Supported | ⚠️ Limited | ✅ Supported | ✅ Supported | ⏳ Not Yet | ⏳ Not Yet | `evidence/phase-0/spikes.md#s2` |
| **Virtual Keyboard (2D Touch/Mouse)** | ✅ Supported | ✅ Supported | ✅ Supported | ✅ Supported | ⏳ Not Yet | ⏳ Not Yet | `packages/ui` |
| **Live Visuals (60 fps)** | ✅ Supported | ✅ Supported | ✅ Supported | ✅ Supported | ⏳ Not Yet | ⏳ Not Yet | `packages/engine` |
| **Offline Storage** | ✅ Supported (IndexedDB) | ✅ Supported (IndexedDB) | ⏳ Not Yet (SQLite) | ⏳ Not Yet (SQLite) | ⏳ Not Yet (SQLite) | ⏳ Not Yet (SQLite) | `packages/storage` |
| **Local File Import** | ✅ Supported (File API) | ✅ Supported | ⏳ Not Yet (Native dialog) | ⏳ Not Yet (Native dialog) | ⏳ Not Yet (DocumentPicker) | ⏳ Not Yet (DocumentPicker) | `services/analyzer` |
| **Video Export** | ✅ Supported (WebCodecs) | ⛔ Blocked (WebCodecs limitations) | ✅ Supported (FFmpeg/Local) | ✅ Supported (FFmpeg/Local) | ⛔ Blocked (Cloud export only) | ⛔ Blocked (Cloud export only) | `services/exporter` |
| **OBS Stream Overlay** | ✅ Supported (Browser Source) | ⛔ Blocked | ✅ Supported (Window capture) | ✅ Supported (Window capture) | ⛔ Blocked | ⛔ Blocked | `docs/adr/004-render-architecture.md` |
| **Cross-Device Sync** | ⏳ Not Yet | ⏳ Not Yet | ⏳ Not Yet | ⏳ Not Yet | ⏳ Not Yet | ⏳ Not Yet | `docs/adr/005-local-persistence-and-sync.md` |
| **Packaging & Code Signing** | N/A (Web) | N/A (Web) | ⏳ Not Yet (MSIX / Inno) | ⏳ Not Yet (Apple Developer ID) | ⏳ Not Yet (TestFlight) | ⏳ Not Yet (Play Store AAB) | `docs/adr/009-platform-capability-tiers-and-release-criteria.md` |
