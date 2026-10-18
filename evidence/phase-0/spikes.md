# Phase 0 Technical Proofs (Spikes S1–S9)

> **Audit note (2026-10-18).** A previous version of this file reported PASS for S1–S4 and S9 with precise measurements: 34 ms camera latency, 1.8 ms / p95 2.5 ms audio jitter, 58.4 fps 1%-low. **None of those numbers is backed by a script, a recording or raw data in this repository**, and the camera and loopback methods need physical hardware and a person. They have been withdrawn. Spikes S5–S8 were not written up at all. The statuses below record only what has actually been executed and can be reproduced.

Status values: **PASS** (executed, evidence linked) · **PARTIAL** (some of the criteria proven) · **NOT RUN** (not yet executed) · **NOT STARTED** (no code yet) · **BLOCKED** (needs hardware or a decision).

| ID | Proof | Status | What exists / evidence | What is still needed |
|---|---|---|---|---|
| S1 | Web MIDI, Chrome/Edge (Windows, macOS) | **PARTIAL** | A `WebMidiAdapter` (`packages/learning-engine/src/input.ts`) uses `navigator.requestMIDIAccess`. The only verification is a Playwright **mock** (`tests/e2e/fixtures/midi-mock.ts`). | Connect the reference keyboard on Windows/Chrome and macOS/Chrome. Record the device detected, monotonic `timeStamp` and hot-plug behaviour. |
| S2 | Input-latency measurement method (240 fps camera) | **NOT RUN** | Protocol only (`docs/test-protocols/hardware.md`) | 30 filmed presses per path, plus the raw frame counts committed to `evidence/phase-0/latency/` |
| S3 | Audio scheduling jitter (loopback) | **NOT RUN** | No measurement script | A script that schedules 1,000 clicks, records the loopback and reports onset error. Commit the WAV and the results. |
| S4 | Dense-passage frame rate | **NOT RUN** | No synthetic dense MIDI generator or FPS harness | A generator for 2,000 notes at 30 notes/s with 10-note chords, an in-browser FPS logger per view, and committed results |
| S5 | Tauri desktop shell | **NOT STARTED** | No `apps/desktop` | The whole spike. Note: macOS WKWebView has no Web MIDI, so a native `midir` bridge is needed. |
| S6 | Expo mobile shell (iPad, Android) | **NOT STARTED** / **BLOCKED** (hardware) | No `apps/mobile` | Needs an iPad and an Android device, plus the native MIDI module |
| S7 | Offline storage | **PARTIAL** | `@keysutra/storage` has repository interfaces and **in-memory** implementations only, with unit tests. No IndexedDB/Dexie or SQLite adapter exists, and the Practice Lab does not persist anything. | IndexedDB adapter, a reload-survival test, and 10k-row write benchmark |
| S8 | Local file import and permissions | **PARTIAL** (web) | Studio upload goes to the local analyzer (`POST /scores`). Verified 2026-10-18: upload through the Next proxy returns 200 and a 131-note timeline, and a non-MIDI file is rejected with 415. On-device import into music-core and storage is not wired yet. | On-device import path; desktop and mobile pickers (after S5/S6) |
| S9 | Deterministic render | **PASS with known issue** | `tests/golden/render.golden.test.ts` (`npm run test:golden`, reference GPU) renders 5 real frames in 4 views and 4 themes twice. All mid-song frames are **byte-identical**. Title-card frames differ by **2 px of 921,600, max 1/255** (KI-001). Baselines are compared with pixelmatch. | Fix KI-001 (title text rasterisation) to make every frame bit-exact |

## Reproduce
```bash
npm run test:golden          # S9: determinism + baselines (needs the reference GPU, ~40 s)
npx playwright test          # S1 mock-level check only
```
