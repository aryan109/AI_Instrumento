# KeySutra / Sutra AI: Implementation Plan

**Source of truth:** `KeySutra_Sutra_AI_—_Master_Product_&_Engineering_document.md` (the "Master Doc"). This plan turns it into dependency-ordered phases, subtasks and test gates, starting from what exists in this repo on 2026-10-18 (commit `9eef147`).

**How to read this plan**
- Phases are ordered by dependency, not by calendar. A phase is done only when its gate passes (§3). Writing the code is not enough.
- Each subtask has an ID (e.g. `L3.4`). Use the IDs in branches, commits, test names and evidence files.
- **[AUTO]** means an automated test. **[MANUAL]** means a manual check that you, the owner, run personally before the phase advances (Master Doc §19). **[HW]** means a check on real devices or hardware. **[HUMAN]** means a session with outside users.
- Sizes are rough relative effort: **S** is under 2 days, **M** is 2–5 days, **L** is 1–2 weeks, **XL** is more than 2 weeks and should be split further.
- Thresholds marked *(hypothesis)* are starting values to validate, as the Master Doc requires. They are not fixed rules.

---

## 1. Current state vs. the Master Doc

### 1.1 What exists today

| Area | What is built | Where |
|---|---|---|
| MIDI parsing | A Python parser. It builds the tempo map once and pairs repeated notes on the same key first-in-first-out. It applies the sustain pedal (CC64) and reads time and key signatures. | `services/analyzer/src/analyzer/midi_parse.py` |
| Main-lead detection | Scores groups of tracks and merges a melody split across several tracks (e.g. 13 "Studio Grand" phrase tracks). | `services/analyzer/.../lead.py` |
| Timeline (v1) | Times are in **seconds**. Includes notes, beats, phrases, dynamics, camera path and effect cues. | `services/analyzer/.../timeline.py`, `packages/timeline-schema` |
| Analyzer API | FastAPI with upload, timeline and lead-only MIDI export. Path traversal is blocked. | `services/analyzer/.../main.py` |
| Visual engine | Three.js. `render(t)` is a pure function of time with seeded randomness. Views: classic, runway, top-down and cinematic. 5 themes. Note and key labels (Western and sargam). HDR post-processing. | `packages/engine` |
| Audio | Tone.js Salamander grand sampler. The real-time scheduler is clocked by the audio context. Speed changes don't shift pitch. Offline render matches live audio. | `packages/engine/src/audio.ts` |
| Offline export | Puppeteer + WebCodecs H.264 + FFmpeg mux, loudness-normalised. Frame-exact. Supports 16:9, 9:16 and 1:1 at up to 4K60, with a bitrate check. | `services/exporter` |
| Studio UI | Next.js web app: library (examples and upload), transport, themes, views, aspect ratios, Shorts safe zone, export panel. | `apps/web` |
| Tests | 8 pytest tests for the analyzer, plus type-checks. No TypeScript unit tests, no end-to-end tests, no golden-frame tests in CI. | `services/analyzer/tests` |

### 1.2 Gap analysis against the Master Doc's required learning MVP (§4.1)

| Master Doc requirement | Status | Gap |
|---|---|---|
| Import MIDI | ✅ Partial | Runs only in the Python service. Offline and local-first (§10.1) needs an on-device parser. |
| Canonical musical timeline (§5) | ⚠️ Partial | Times are in seconds. There is no tick/bar/beat per note, no provenance, and no separation of source, analysis, edits, lessons and progress. No versioning. |
| Segment the song | ⚠️ Partial | Phrases are detected. There are no bar-based segments, no 2–4 bar target and no manual boundary editing. |
| Physical MIDI keyboard | ❌ Missing | No input path at all. |
| On-screen virtual piano | ❌ Missing | Keys are rendered but not interactive. |
| BPM change without pitch change | ⚠️ Partial | The playback rate works without pitch shift. Missing: BPM UI, applying changes at safe musical boundaries, simplified fixed-tempo mode, metronome. |
| Rhythm-only mode | ❌ Missing | |
| Note and timing feedback | ❌ Missing | No scoring engine. |
| Save progress and resume | ❌ Missing | No local persistence. |
| Mastery tracking and next step | ❌ Missing | No mastery model, no cumulative schedule, no coach. |
| Screens: library, lesson, rhythm, results | ⚠️ Partial | Only a studio/library exists. |
| Performance Mode: outward energy (§6) | ⚠️ Partial | Effects are good, but all of them are learning-style (notes travel *toward* the keys). No live-input visuals, no suspense/release, no effect-module architecture. |
| Cross-platform (§9) | ❌ Missing | Web only. No Expo or Tauri shells and no capability matrix. |
| Cloud, sync, accounts (§10–11) | ❌ Missing | |
| Analysis with confidence and correction (§7) | ✅ P5 (2026-10-21) | Key, metre, chords per bar, sections, motifs, mood and hedged raga influences, each with confidence; accept / edit / reject / revert; see §9b. Template/rule based, measured on a synthetic set. |
| Teacher studio, lyrics, arrangements (§7–8) | ❌ Missing | Deliberately deferred. |
| Test framework (§13) | ⚠️ Minimal | Python unit tests only. |

**Conclusion.** Learn is the core product proof, and it is almost entirely unbuilt. Perform is strong but sits in the wrong visual direction for Performance Mode. So the plan runs two tracks in parallel after a short foundation phase:
- **Track L (Learn)** goes Phase 1 → 2 → 3.
- **Track P (Perform)** is Phase 4.
- **Track X (Platform and cloud)** runs Phase 0 proofs early. Real platform packaging comes only after the learning loop works on the web.

### 1.3 Key architectural decisions this plan proposes

Each needs an ADR (architecture decision record) in Phase 0.

1. **The canonical timeline uses musical time (ticks).** Seconds are always *derived*: `seconds = tempoMap(ticks) × practiceTempoScale`. This is what makes these safe:
   - BPM changes
   - "change tempo at bar boundaries"
   - bar/beat positions per note
   - deterministic export
2. **Music core and learning engine are pure TypeScript and run on the device.** Parsing, timeline building, segmentation, scoring, scheduling and mastery go in shared TS packages with no DOM and no network. The Python analyzer becomes the heavier, optional, asynchronous analysis service (chords, sections, transcription). Python fixtures become parity tests for the TS port.
3. **One input clock.** Every input event carries a host timestamp in the `performance.now()` domain. Web MIDI's `event.timeStamp` already uses this domain; native adapters convert into it. Scoring compares those timestamps against expected times mapped through the audio clock, and never against React render time (§4.7).
4. **Web first, then shells.** The Next.js web app becomes the reference client. Tauri (desktop) and Expo (mobile) are validated in Phase 0. They become real targets after the Phase 3 gate, reusing the same packages.
5. **Learning visuals and Performance visuals share the engine but not the default effect set.** Effects become modules (§6.4).

---

## 2. Target repository layout

Created step by step across the phases. The renames happen in `F0.2`.

```
apps/
  web/                    Next.js reference client (library, lesson, rhythm, results, studio, performance)
  desktop/                Tauri shell (Phase X)       — wraps web build + native MIDI/fs/sqlite plugins
  mobile/                 Expo shell (Phase X)        — iPad/iPhone/Android
packages/
  music-core/             SMF parser, tempo map, canonical timeline v2, segmentation, MIDI writer   (pure TS)
  learning-engine/        input normalization, scoring, rhythm mode, schedules, mastery, coach rules (pure TS)
  timeline-schema/        zod schemas + types for every persisted entity (versioned)
  engine/                 Three.js renderer + effect modules (learning + performance)
  audio/                  sampler, scheduler, metronome, offline render (split out of engine)
  storage/                repository interfaces + adapters (IndexedDB web, SQLite desktop/mobile)
  ui/                     shared React components (virtual piano, transport, segment bar)
services/
  analyzer/               Python FastAPI: heavy analysis, transcription experiments (cloud/DGX)
  exporter/               deterministic video export (local CLI + job worker)
  api/                    (Phase X) accounts, sync, sharing, export jobs — FastAPI + Postgres + object storage
docs/
  adr/                    architecture decision records
  gates/                  one gate report per phase (template §3)
  matrices/               capability matrix, workload-placement register
  test-protocols/         manual / hardware / human test scripts
evidence/                 demos, benchmarks, latency reports, user feedback (Master Doc §18.9)
fixtures/midi/            versioned MIDI test corpus with expected-output JSON
```

---

## 3. Phase-gate template (applies to every phase)

Copy `docs/gates/_TEMPLATE.md` to `docs/gates/phase-N.md` and fill in:

1. **Runnable build:** the commit SHA and exact commands that reproduce the build.
2. **Automated results:** test counts, pass/fail, coverage of the phase's packages, and links to CI runs.
3. **Manual checklist:** each item from the phase's [MANUAL] list, with result, date and notes. The owner signs off.
4. **Hardware/human results**, where the phase has any: devices used, measurements, participants (anonymised).
5. **Known limitations and bugs**, with issue links.
6. **Decision:** PASS, FAIL or BLOCKED, with evidence. A BLOCKED or FAIL result must come with a remediation plan.
7. **Evidence:** demo video, screenshots and benchmark files committed to `evidence/phase-N/`.

**Standing rules**
- CI must be green on `main`. A failing **[AUTO]** test blocks merges.
- No feature is described publicly as shipped until its phase gate passes (Master Doc §14).

---

## 4. Phase F0: Foundation and native-capability proofs

*Master Doc Phase 0. Goal: discover blockers before building the app, and set up the test machinery the rest of the plan depends on.*

### F0.1 Test and CI infrastructure (M)
- Add **Vitest** for TS packages, with property-based tests via **fast-check**.
- Add **Playwright** for end-to-end web tests, including a `navigator.requestMIDIAccess` mock fixture.
- Run pytest for the analyzer.
- Add a **golden-frame suite**: `exporter --still` at fixed timestamps, compared with `pixelmatch` against stored PNGs (per theme and view, small set).
- Add a **determinism test**: render frame N twice, hash, and compare. It must be byte-identical on the reference machine.
- Set up **GitHub Actions** on `windows-latest` and `macos-latest`: lint, type-check, Vitest, pytest, Playwright (headless Chromium).
  - Golden frames run on the GPU reference machine (the user's Radeon RX 6700 XT), not in CI, because CI uses software WebGL whose output differs. Record the reference GPU in the test file.
- Add root scripts: `npm run test:unit`, `test:e2e`, `test:golden`, `test:all`.
- **[AUTO]** CI badge is green. A deliberately broken test fails CI (smoke test of the gate itself).

### F0.2 Repo restructuring and naming (S)
- Rename `@instrumento/*` to `@keysutra/*`.
- Create the empty packages from §2.
- Move `audio.ts` into `packages/audio`.
- Add ESLint and Prettier.
- Add `CONTRIBUTING.md` with the branch, commit and gate rules.
- **[AUTO]** Everything still builds. The existing 8 pytest tests and the export still pass.
- **[MANUAL]** Studio loads, plays and exports as before. Run one 1080p export and compare against the previous output.

### F0.3 Architecture decision records (M)
Write the ADRs Master Doc §17 asks for:
- `adr/001-monorepo-boundaries.md`
- `adr/002-timeline-semantics.md`: ticks, tempo map, practice tempo transform, segment boundaries
- `adr/003-input-clock-and-scoring-clock.md`
- `adr/004-render-architecture.md`: live vs. offline, effect modules
- `adr/005-local-persistence-and-sync.md`
- `adr/006-media-storage-and-job-queue.md`
- `adr/007-ai-workload-placement-and-dgx-access.md`
- `adr/008-minimum-device-targets.md`
- `adr/009-platform-capability-tiers-and-release-criteria.md`

### F0.4 Platform capability matrix and workload register (S)
- Create `docs/matrices/capability-matrix.md`.
  - Rows: MIDI in, audio playback, audio latency, virtual keyboard (touch/mouse), live visuals at 60 fps, offline storage, file import, video export, stream overlay, sync, packaging/signing/update.
  - Columns: Web-Chrome, Web-Safari, Windows (Tauri), macOS (Tauri), iPad, iPhone, Android.
  - Each cell is one of: Supported+tested / Limited / Not yet / Blocked, with an evidence link.
- Create `docs/matrices/workload-register.md`, with one row per workload (§10).
  - Columns: latency target, compute, offline behaviour, privacy, fallback, platforms, cost.
  - Seed rows: live scoring (local), playback (local), live visuals (local), timeline parse (local), heavy analysis (cloud/DGX), transcription (DGX experiment), video export (local first, cloud later), sync (cloud).

### F0.5 Technical proofs (spikes)
Each spike is a throwaway branch with a short report in `evidence/phase-0/`. Each ends with a PASS, LIMITED or BLOCKED cell in the matrix.

| ID | Proof | Method | Pass criteria *(hypotheses)* |
|---|---|---|---|
| S1 | **Web MIDI, Chrome/Edge on Windows and macOS** | Minimal page listing devices and logging note-on with `timeStamp`, plus hot-plug | Device detected. Events arrive with monotonic timestamps. Hot-plug works. |
| S2 | **Input latency measurement method** | Film key press and screen at 240 fps on a phone. Count frames from key-bottom to on-screen flash. Repeat 30 presses. | Method is repeatable (stdev < 10 ms). Baseline recorded. |
| S3 | **Audio scheduling jitter** | Schedule 1,000 clicks via Tone; record output by loopback; measure onset error | p95 error < 3 ms vs. schedule |
| S4 | **Dense-passage frame rate** | Synthetic MIDI with 2,000 notes, 30 notes/s and 10-note chords; run all 4 views with key labels | Desktop reference holds ≥ 60 fps. Record the 1% low. |
| S5 | **Tauri desktop shell** | Wrap the web build. Test WebView2 (Windows) Web MIDI. Test a native MIDI plugin (Rust `midir`) on macOS, where WKWebView lacks Web MIDI. Dev-sign a build. | MIDI note reaches JS on both OSes. App launches signed (dev cert). |
| S6 | **Expo mobile shell** | iPad + Android phone: (a) MIDI over USB/BLE through a native module; (b) Three.js via `expo-gl` (or a WebView fallback) rendering the engine; (c) sampler audio | Each sub-proof recorded as PASS, LIMITED or BLOCKED. FPS on a mid-range device recorded. |
| S7 | **Offline storage** | IndexedDB (Dexie) on web; SQLite on Tauri/Expo; write/read 10k attempt rows | Survives reload/restart. Writes < 5 ms each. |
| S8 | **Local file import and permissions** | Pick a `.mid` from disk on each platform | Works or the limitation is documented. |
| S9 | **Deterministic render** | Already true. Formalise as the F0.1 hash test. | Byte-identical frames on the reference GPU |

> **Hardware prerequisites.** Choose **one reference MIDI keyboard** (USB class-compliant, 61+ keys, velocity-sensitive) and record its model in `docs/test-protocols/hardware.md`. A **Mac** (Apple Silicon) and an **iPad** are needed for S5/S6. If they are unavailable, mark those cells BLOCKED (not "untested") and keep going on Windows/web. Do not assume CUDA tooling: the local GPU is an AMD with 12 GB (§10.4).

### F0.6 Validation and evidence scaffolding (S)
- Create `evidence/` and a README index.
- Draft the market-validation plan (§14–15):
  - research groups
  - recruitment channels
  - consent form
  - beginner test protocol outline
- Optionally add a beta signup page. It is a static form; collect only an email address.

### Phase F0 gate
- **[AUTO]** CI is green on Windows and macOS runners. Golden-frame and determinism suites pass locally.
- **[HW]** S1–S4 have reports, S7 and S8 work on web, and S5/S6 each have a decision.
- **[MANUAL]**
  - Read every ADR and accept or amend it.
  - The capability matrix has no empty cells. Every cell has a value, even if that value is "Blocked".
- **Decision:** pick a primary desktop shell (Tauri or a fallback) and a mobile strategy based on the S5/S6 evidence. If a priority platform is BLOCKED, write the remediation plan. Web-only work continues in the meantime.

---

## 5. Track L, Phase L1: Canonical timeline v2 and on-device music core

*Master Doc Phase 1.*

### L1.1 Timeline schema v2 (M)
In `packages/timeline-schema`, define zod schemas for:
- `SourceMedia`: id, sha256, original filename, format, size, import date. The original file bytes are stored untouched.
- `TempoMap`: ticksPerBeat, tempo events (tick, µs/beat), time-signature events, key-signature events.
- `CanonicalNote`:
  - noteId: stable, derived from sourceHash + track + tick + pitch + occurrence
  - pitch, velocity
  - startTick, endTick, keyUpTick
  - bar, beat, beatFraction
  - trackId, channel, program
  - partId, hand
  - provenance: `source` | `userEdit` | `generated`
- `Part`: grouped tracks, role and confidence (from the current lead scorer).
- `Analysis`: versioned and tied to `sourceHash` and `analyzerVersion`. Holds phrases, dynamics, key candidates and the other analysis outputs.
- `Segment` and `Lesson`: segment list with tick ranges, schedule config, mastery config, user overrides.
- `PracticeAttempt`, `MasteryState`, `VisualPreset`, `ExportJob`.
- Every persisted entity gets `id`, `schemaVersion`, `createdAt`, `updatedAt` and `rev` (an integer for sync, §11).
- **Derived (not persisted):** `TimedNote` = CanonicalNote + `startSec`/`endSec` under a given `TempoTransform` (original tempo map × scale, or simplified fixed BPM).
- **[AUTO]** Schema round-trip tests (parse ↔ serialize). Migration test from timeline v1 to v2 (the current `score.json` loads through an adapter).

### L1.2 TypeScript SMF parser (`packages/music-core`) (L) ✅ *parity-tested 2026-10-18 (§7b)*
Port `midi_parse.py` to TypeScript. Use a small SMF reader (own implementation or a vetted library) that handles:
- format 0/1
- running status
- meta events
- tempo changes at any tick, multiple time signatures
- note-on with velocity 0 treated as note-off
- first-in-first-out same-pitch pairing
- CC64 sustain
- dangling notes
- malformed files, which must raise a typed error and never crash
- **[AUTO]** Unit tests per feature, with hand-built byte arrays.
- **[AUTO]** **Parity tests:** for every file in `fixtures/midi/`, TS output == Python analyzer output (note count, pitches, ticks, seconds ±1 ms).

### L1.3 MIDI fixture corpus (M) ✅ *built 2026-10-18 (§7b)*
Build `fixtures/midi/` with 15–25 files, each with `expected.json`. Must include:
- jan gan man (lead and full)
- a type-0 file
- tempo ramp and mid-song tempo change
- time-signature change from 4/4 to 3/4 and to 6/8
- pickup bar (anacrusis)
- sustained-pedal piece
- overlapping same-pitch notes
- dense chords
- two-hand piano on one track and on two tracks
- drum-only file
- a malformed/truncated file
- a very long file (10+ min)
- a fast passage (16ths at 160 BPM)
- **[AUTO]** All fixtures parse within budget: < 200 ms for typical files, < 2 s for the long file, measured on desktop.

### L1.4 Lead detection, phrases and dynamics in TS (M) ✅ *built 2026-10-21 (§7b)*
Port `lead.py` and the phrase/dynamics parts of `timeline.py` so the device can build a lesson-ready timeline offline. Keep the Python versions as the reference for parity.
- **[AUTO]** Parity on the fixtures. The lead part chosen is identical. Phrase boundaries match within one note.

### L1.5 Segmentation v1 (L) ✅ *built 2026-10-18 (§7b; motif matching open)*
Implement the Master Doc §4.3 priority order:
1. phrase boundaries
2. rests ≥ X beats
3. bar lines
4. repeated motifs (simple bar-level pitch-interval matching)
5. fallback by duration and note density

- Target 2–4 bars per segment *(hypothesis)*, adjusted by density. Config: `{targetBars, minBars, maxBars, densityWeight}`.
- Boundaries always snap to a note onset or bar line, never mid-note.
- API for manual editing: split, merge, move a boundary. Edits are stored as `userEdit` overrides on top of the derived segmentation and never mutate the analysis.
- **[AUTO]**
  - Every note belongs to exactly one segment.
  - No segment is empty.
  - Segment count is within the expected range for each fixture.
  - Property test: random edits keep these invariants.

### L1.6 Local project repository (`packages/storage`) (M) ✅ *web built 2026-10-18 (§7b)*
- Interface: `ProjectRepo`, `SourceRepo`, `LessonRepo`, `ProgressRepo`, `PresetRepo`, `ExportRepo`.
- Web adapter: IndexedDB via Dexie, with schema migrations.
- Import flow: file → sha256 → store source bytes → parse → store timeline → derive segments.
- Deduplicate by hash.
- **[AUTO]**
  - Import → reload → identical project.
  - Migration test.
  - Deleting a project removes all its rows.

### L1.7 Timeline inspector (debug view) (M) ✅ *built 2026-10-18 (§7b)*
A `/debug/timeline/:projectId` page showing:
- piano roll with bar/beat grid and tempo-map lane
- segment bands, colour-coded by source (derived or edited)
- note table: tick, bar.beat, seconds, pitch, velocity, part
- "play from here"
- toggle between original tempo and a simplified fixed tempo
- **[AUTO]** Playwright test: inspector renders the fixtures without errors. Clicking a note shows the correct bar.beat.

### Phase L1 gate
- **[AUTO]** Parser, parity, segmentation and storage suites pass. Every fixture parses within budget.
- **[MANUAL]** On 5 fixtures you know musically:
  - bar numbers match the score or your ear
  - segments feel like sensible practice chunks
  - editing a boundary works and survives a reload
  - the tempo-change fixture plays at the right moments
- **Evidence:** inspector screenshots and the fixture report.
- **Known-limitation entries required for:** pickup-bar handling, swing/rubato MIDI, files without a time signature.

---

## 6. Track L, Phase L2: Keyboard input, practice clock and tempo

*Master Doc Phase 2.*

### L2.1 Normalized input events (M) ✅ *built 2026-10-18 (§7b)*
- Define `InputEvent { source: 'midi'|'virtual'|'computerKeys', deviceId, pitch, velocity, kind: 'on'|'off', hostTime }`. `hostTime` is in milliseconds in the `performance.now()` domain.
- Web MIDI adapter: device list, hot-plug, note-on with velocity 0 treated as note-off, sustain passthrough, uses `event.timeStamp`.
- Computer-keyboard adapter: an optional QWERTY two-row mapping for people without a piano, timestamped at `keydown`.
- The adapter interface leaves room for the native adapters from Track X (CoreMIDI, Android MIDI, `midir`).
- **[AUTO]**
  - Adapter unit tests using a MIDI mock.
  - Velocity-0 handling.
  - Hot-plug event emitted.
  - Timestamps are monotonic.

### L2.2 Practice clock (M) ✅ *built 2026-10-21 (§7b)*
- A single `PracticeClock` maps host time ↔ audio time ↔ song ticks under the current `TempoTransform`.
- Calibration offsets: `outputLatency` (from the AudioContext) plus `inputLatencyOffset` (from L2.6).
- The scoring engine only ever sees `(expectedHostTime, eventHostTime)` pairs.
- **[AUTO]**
  - Round-trip tick → host → tick within 0.5 ms.
  - Mapping stays correct across tempo-scale changes at boundaries.
  - Pause/resume continuity.

### L2.3 Virtual piano component (`packages/ui`) (L)
- Responsive 2D keyboard, separate from the WebGL scene so it is cheap and accessible.
- Multi-touch support (pointer events, one pointer per key, sliding between keys), mouse and keyboard input.
- Visible range auto-fits the lesson's pitch range, with octave shift controls.
- Labels (Western and sargam) and highlighting for expected, correct, wrong and hint notes.
- Sound plays immediately on press (local sampler).
- **[AUTO]**
  - Playwright: tapping/clicking emits correct pitches.
  - Multi-touch simulation of a two-note chord.
  - Range fits the lesson.
- **[MANUAL]** Usable on a laptop trackpad, a touchscreen laptop or tablet in a browser, and a phone-width browser.

### L2.4 Tempo control (M) ✅ *mostly built 2026-10-18 (§7b)*
- BPM control UI (slider and ± buttons) that shows both the percentage and the actual BPM.
- `TempoTransform` modes:
  - `original` (tempo map × scale, the default)
  - `simplifiedFixed` (one BPM for beginners, labelled clearly in the UI, §4.5)
- Tempo changes requested during playback apply at the **next bar line** *(safe-boundary rule)*.
- Suggested beginner starting tempo, based on note density *(hypothesis: start at 60% for fewer than 2 notes/s, 50% for 2–4 notes/s, and 40% above that, never below 40 BPM)*.
- **[AUTO]**
  - Pitch is unchanged at every tempo. Check this by rendering the audio offline at 50% and 100% and comparing the fundamental frequency (FFT peak).
  - Changes land exactly on bar lines.
  - Original tempo-map events are preserved.

### L2.5 Metronome and count-in (S) ✅ *built 2026-10-21 (§7b)*
- Audio-clock-scheduled click (accented downbeat), a visual beat indicator and a 1-bar count-in.
- Volume control and mute.
- Follows the tempo map and the simplified mode.
- **[AUTO]** Offline render: click onsets fall within 1 ms of the beat grid across a tempo change.

### L2.6 Latency calibration and measurement (M) ✅ *calibration built; measurement is owner HW (§7b)*
- **Output calibration:** play clicks, the user taps along on the keyboard, and the median offset gives `inputLatencyOffset`. Store it per device.
- **Latency report tool**, using the 240 fps camera method from S2. Measure input-to-visual and input-to-sound for both the MIDI keyboard and the virtual keyboard, and write `evidence/phase-L2/latency.md`.
- **Targets *(hypotheses)*:**
  - scoring decision < 5 ms after the event is received
  - input-to-visual feedback < 50 ms (desktop, MIDI)
  - virtual-key input-to-sound < 60 ms (desktop browser)
- **[HW]** 30-press measurements per path, reporting median and p95.

### L2.7 Device management UI (S) ✅ *built 2026-10-18 (§7b)*
Covers:
- device picker
- "press a key to test" with a last-note readout
- a disconnected banner and auto-reconnect
- permission-denied guidance for Web MIDI
- **[AUTO]** Playwright with a mock: device appears, disconnects and reconnects.
- **[MANUAL]** Unplug the real keyboard mid-session and plug it back in. The app recovers without reload.

### Phase L2 gate
- **[AUTO]** All L2 suites pass, including the pitch-invariance and metronome-accuracy offline tests.
- **[HW]** Latency report for the reference keyboard plus virtual piano on Windows/Chrome, and on macOS/Chrome if available. Hot-plug test passes.
- **[MANUAL]**
  - Play along with the metronome at 40, 60 and 100% tempo. The beat feels right and the count-in is clear.
  - Switching to simplified tempo is clearly labelled.
- **Decision gate:** if latency targets fail, record why (browser, audio buffer, device) and either adjust the targets with justification or block.

---

## 7. Track L, Phase L3: Learning engine and the beginner MVP

*Master Doc Phase 3. This is the core product proof.*

### L3.1 Scoring engine (`packages/learning-engine`) (L)
- **Input:** expected notes for the active segment (`TimedNote`s mapped to host time) and a stream of `InputEvent`s.
- **Matching:** each input press may match **at most one** expected note, and each expected note at most one press. Assignment uses minimum-cost matching within a window: greedy by |Δt| with pitch priority, and Hungarian matching for chord clusters.
- **Classifications:**
  - `correct`
  - `wrongPitch`: right time, wrong key
  - `early` / `late`: right key, outside the "perfect" window but inside the "accept" window
  - `missed`
  - `extra`
  - optional `heldShort` / `heldLong` when duration scoring is enabled
- **Windows *(hypothesis)*:** perfect ±min(80 ms, 12% of a beat); accept ±min(180 ms, 30% of a beat). The windows scale with the tempo transform. Difficulty presets: Relaxed, Normal, Strict.
- **Chords:** an expected chord is a cluster of onsets within 30 ms. Each note needs its own press. Pressing one key never satisfies two chord notes.
- **Outputs:**
  - per-note result events (streamed live for feedback)
  - an attempt summary: pitch accuracy, timing accuracy, counts per class, mean/stdev timing offset (early/late bias)
  - critical-note misses
- **[AUTO]**
  - Unit tests for every classification.
  - Chord tests: one press against a 3-note chord gives 1 correct and 2 missed.
  - Property tests with fast-check:
    - shuffled event order gives the same result
    - no press is matched twice
    - perfect playback (events = expected) gives 100%
    - uniform jitter inside the window gives 100% accept
    - random extra presses never reduce the count of correct matches
  - Performance: score 10,000 events in < 50 ms.

### L3.2 Rhythm-only mode (M) ✅ *built 2026-10-18 (§7b)*
- Target onsets are the expected onset **clusters**: a chord counts as one target. Pitch is ignored and any key counts.
- One press satisfies at most one target. Presses closer together than 30 ms collapse into one press, so a mashed chord counts once.
- Tolerance is 15% of a beat *(hypothesis)*, capped at [40 ms, 150 ms], with Relaxed/Normal/Strict presets.
- Feedback: early, late, missed, extra, plus a running timing-offset meter.
- Optional "tap pad" UI for virtual mode: one big pad, or the space bar.
- **[AUTO]**
  - Chord onset = one target.
  - Double press = one hit + one extra.
  - Window caps applied at 40 BPM and 200 BPM.
  - Property tests mirroring L3.1.

### L3.3 Progressive cumulative schedule generator (M)
- A pure function: `buildSchedule(segments, config) → Step[]`, where `Step = { kind: 'learn'|'join'|'cumulative'|'review', segments: [i..j], targetTempo }`.
- The default pattern matches Master Doc §4.2 exactly:
  `A, B, A+B, C, B+C, A+B+C, D, C+D, A+B+C+D, …`
  - For long songs, the cumulative step is capped at a window of W segments.
  - A full-song review checkpoint is inserted every K new segments.
- Config: `{ cumulativeWindow, reviewEvery, includeJoins }`. Defaults are hypotheses to validate in L3.10.
- **[AUTO]**
  - A golden test reproduces the §4.2 A–D sequence verbatim.
  - Invariants: every segment is learned before any join containing it, and every segment appears in a full review.
  - Schedule length grows ~linearly, not quadratically, with segment count (to avoid excessive repetition).

### L3.4 Mastery model (M) ✅ *built 2026-10-18 (§7b)*
- Defaults *(hypotheses, configurable per lesson)*:
  - pitch ≥ 95%
  - timing ≥ 90%
  - 3 consecutive passing attempts
  - 0 missed **critical notes**
- Critical note *(hypothesis)*: phrase-final notes, notes on beat 1, and notes ≥ 1 beat long. Teachers can override this later.
- Each step has a state: `notStarted | learning | passed | mastered`, with a history of attempts.
- **Never blocking:** the learner can always skip ahead. The UI shows the gap ("timing 84% / 90%") and queues a review.
- Persist via `ProgressRepo`.
- **[AUTO]**
  - Transitions under scripted attempt sequences.
  - A run of 2 passes + 1 fail + 3 passes reaches mastered.
  - Any missed critical note blocks mastery.
  - Skipping never corrupts the state.

### L3.5 Tempo progression (S) ✅ *built 2026-10-18 (§7b)*
- After N passing attempts at the current tempo, suggest +5% *(hypothesis)*, up to 100% or the user's target.
- After repeated failures, suggest −10%.
- Suggestions are never forced: the user accepts or ignores them, and the choice is logged.
- **[AUTO]** Rule tests. Suggestions only change at attempt boundaries.

### L3.6 Practice session state machine (M) ✅ *built 2026-10-21 (§7b)*
- States: `ready → countIn → playing → reviewing → (next | retry)`.
- Options:
  - loop the step
  - choose hands (R, L or both, when parts allow)
  - **wait mode** *(hypothesis to test with beginners)*: the timeline pauses until the expected note is played, with timing scored separately or ignored
- Sound options for the expected part: off, guide, or play the other hand.
- **[AUTO]** State machine tests with XState or an equivalent tested reducer. Pause/resume keeps scoring consistent.

### L3.6a Three learning modes per section: Learn → Practise → Test (L) ✅ *built 2026-10-18*
*Owner requirement (2026-10-18). Missing from the original plan, which only had "loop the step", an optional wait-mode hypothesis, and a "watch a demonstration" coach action.*
- **Sections:** `buildSections` (`packages/learning-engine/src/sections.ts`) uses phrase boundaries, splits long phrases at their widest rest, merges tiny ones, and never produces an empty section. Each section has bar labels and a 2-beat lead-in. Jan Gan Man gives 14 sections of 2–3 bars and 6–14 notes.
- **1 · Learn (watch):** the section plays with the guide strips and auto-lit keys, **once, 3×, 5× or on a continuous loop** (`SectionLooper`). Tempo 25–125%. The learner does not play.
- **2 · Practise (guided, waits):** guide strips stay. Time **stops at each note** until every key of that onset is pressed (`WaitModeSession`). The next key breathes on the 3D keyboard and the on-screen piano. Wrong keys are counted and never advance. It reports notes done, first-try notes and wrong keys, and repeats N times.
- **3 · Test (blind / performance):** guide strips, auto keys, sparks and the title are hidden. The visuals are **reversed**: light beams leave the keys the learner presses (green for right, red for wrong; `PulseLayer`), and wrong keys glow red. A 4-beat count-in (optional metronome) leads into live scoring (`LiveTestSession`: correct, early/late, wrong, missed, within real-time windows). A **live progress timeline** colours every note as it is played, with a running right/wrong/missed count.
- **Guided sheet music** (all modes): `SheetStrip` shows the section on a treble, bass or grand staff, spelled for the key (D♭ major gets flats), in proportional notation with a moving cursor, notes coloured by outcome and ✗ for wrong keys.
- **Results saved on the device** (IndexedDB, `@keysutra/storage` `ResultsStore`): per-section history and best test score badges. They survive a reload.
- **Input:** Web MIDI, on-screen piano, and computer keys (A–K white, W E T Y U black).
- **Robustness:** scoring and mode progress run on a 50 ms timer as well as per frame, and every press brings the session up to date before it is scored, so correctness never depends on rendering or on the audio samples having loaded (Master Doc §10.1).
- **[AUTO]** `modes.test.ts` (16 tests, including fast-check properties). `results-store.test.ts` (5). Playwright `tests/e2e/learn.spec.ts` (5 journeys). Golden overlay frames for practise and test.
- **Open:** a "follow-me" test variant (timeline advances as you play instead of at tempo), hand selection, and hint escalation (show the note name after N seconds).

### L3.6b Bracketed learning, section size, standard notation (M) ✅ *built 2026-10-18*
*Owner requirement (2026-10-18): "Learn, Practise and Test also have that bracketed option, like 1, 2, 1–2, 3, 1–3 …", plus "break down the section into more or fewer notes per section".*
- **One sectioning algorithm** (resolves KI-011): `music-core/planSections`, unit-agnostic (seconds or ticks): phrase ids first (else rests), long phrases split at the widest gap, tiny groups merged, never empty. `segmentNotes` (v2), `migrateV1toV2` (moved from timeline-schema to music-core) and `buildSections` (v1, the Learn page) all call it.
- **Section size:** Small (≈4–8 notes), Medium (≈6–16), Large (≈10–28), Whole phrases. Remembered per device.
- **Bracketed plan** (`learning-engine/buildBracketPlan`): one generator over section ranges. Default (Master Doc §4.2): **1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4**. Options: drop the pairwise join (**1 · 2 · 1–2 · 3 · 1–3 · 4 · 1–4**), and build up from section 1 every time instead of over the last 4 sections. For long songs, a review from the start every 4 new sections and a full-song run at the end. Every step is one practice unit (`joinSections`) and works in Learn, Practise and Test. `buildCumulativeSchedule` (v2 labels A, B, A+B …) now wraps the same generator.
- **Results by range key** (first–last note ids), so badges and history follow the notes when the section size changes.
- **Standard notation** (resolves KI-013): `music-core/notate` quantises to a 16th grid over the beat grid, writes detached playing as full values, ties across barlines, keeps rests undotted and aligned, spells for the key signature (C♯ major → D♭, 5 flats). Engraved with VexFlow 5 (embedded Bravura font; no network), wrapping lines, coloured noteheads, cursor, ✗ for wrong keys, auto-scroll. The time strip stays under Look.
- **Loading indicator** (resolves KI-012): one shared `PianoChain` for playback and live keys; "Loading piano sounds…" until ready, and a note when a key is pressed before then.
- **[AUTO]** `schedule.test.ts` (6, incl. property), `sections.test.ts` (6), `notation.test.ts` (9, incl. property). Playwright: section size, bracketed plan + Test on a joined range, loading indicator, standard sheet (9 journeys total).
- **Not covered:** compound meters (6/8) and tuplets are not notated specially; one clef per section (no grand staff in standard notation).

### 7b. Status of L1–L3 after the 2026-10-18 build (what exists, where, how it is tested)
*Owner request (2026-10-18): "continue with the remaining things based on our implementation plan … conduct as many tests as possible". Everything below runs locally; the manual/hardware/human parts are in [`docs/OWNER_TEST_GUIDE.md`](OWNER_TEST_GUIDE.md).*

| Item | Built | Tests |
|---|---|---|
| L1.2 parser parity | TS parser fixed to the analyzer's rules (`smfToSeconds`: 50 ms minimum, dangling notes keep their pitch/channel — they used to become C4 —, sustain ends, first track name, typed error on truncated files) | `parity.test.ts`: 23 fixtures, every note within 1 ms; time budgets (< 200 ms, 12-min file < 2 s) |
| L1.3 fixture corpus | `fixtures/midi/` (23 files incl. type 0, tempo ramp/change, 4/4→3/4→6/8, pickup, sustain, overlap, chords, two hands ×2, drums, running status, dangling, no tempo, minor key, 12-min, 16ths at 160, S4 dense, 2 malformed, both Jan Gan Man files), generated by `npm run fixtures:midi` with Python expectations | pytest drift check `test_fixtures.py` |
| L1.4 on-device lesson builder | `music-core/performance-timeline.ts`: `analyseParts` (the Python lead scorer: track groups, skyline, monophony, register, density, name prior, confidence) and `buildPerformanceTimeline` (phrases, beats across meter changes, dynamics, camera path, cues, trim, CRC-32 seed). `classifyTracks` (v2) now uses the same scorer. Imports build the lesson in the browser; the analyzer is only a fallback (`SavedSong.builder`) | `timeline-parity.test.ts`: 20 fixtures × lead/all = 40 cases identical to the analyzer (ids, roles, notes, phrases, beats, cues, seed; times ≤ 0.2 ms); pytest drift check on the recorded timelines; e2e import with the analyzer upload blocked |
| L2.2 practice clock | `PracticeClock`: one piecewise-linear host ms ↔ song s ↔ tick mapping with injectable `now`; start / pause / resume / seek / tempo change, including a change scheduled for the next bar line. The Test and Rhythm runner and the metronome use it | unit: tick → host → tick within 0.5 ms (property), pause/resume continuity, bar-line tempo change, across a song tempo change |
| L2.5 metronome | `metronomeClicks` (one click per beat of the grid, accented downbeats, never in the past) used by the count-in and metronome | unit on a 100 → 140 BPM fixture at 3 practice tempos and steady tempo; **offline render** (Tone.Offline, the app's click synth): all 32 click onsets within **0.125 ms** of the grid ([evidence](../evidence/phase-L2/metronome-offline.json)) |
| L3.6 hands | `pianoHands` / `forHand`: right / left / both when the song has two piano parts (lead = right) or one two-hand track (split at middle C, marked estimated); guitar/strings never count as a hand; "Hear the other hand" in Learn | unit on the two-hand fixtures and Jan Gan Man (no picker), e2e |
| L3.6 hints | Practise hint escalation: glowing key → note name after 2.5 s → "black key, 2 keys up from E♭4" after 8 s | e2e |
| L3.6 follow-me | Test option "Follow me": no guide, no fixed tempo; the music waits for you and jumps ahead if you play faster (`WaitModeSession` eager); rhythm judged at your own median tempo (`followMeTiming`, ±25 %); reports your speed; not counted for mastery or tempo suggestions | unit + e2e at 125 % speed |
| L1.5 edits | split / join / move-boundary as overrides (`applySectionEdits`), never mutating the automatic sections; stored per song and size (IndexedDB v3 `overrides`) | property test (random edit sequences keep every note in one non-empty section); e2e incl. reload and reset |
| L1.6 storage | IndexedDB schema v3: results, songs (original bytes + timeline, SHA-256 dedupe), positions, events, overrides; v1→v2 migration test; delete removes all rows of a song | unit (fake-indexeddb) + real-Chrome 10k-row benchmark (S7) |
| L1.7 inspector | `/debug/timeline?song=…`: piano roll, bar/beat grid, tempo lane, section bands (automatic / edited), note table, play-from-note, original/steady tempo | e2e: renders example + 3 fixtures, note click shows bar 9 beat 1 |
| L2.1 / L2.7 | `WebMidiAdapter` device list + hot-plug (`onDevicesChanged`); Learn page names the keyboard, says when none is connected, explains https/permission problems | unit (mock plug/unplug), e2e with a mocked keyboard |
| L2.4 | `simplifyTempo` / tempo mode "Steady tempo (simplified)" with a clear label; suggested start tempo from note density (60/50/40 %, ≥ 40 BPM). Tempo changes apply between attempts (stricter than the bar-line rule; the slider is locked while playing) | unit (ritardando removed, every note keeps its bar position), e2e label |
| L2.6 | in-app calibration (12 clicks, tap the last 8, median + MAD outlier rejection), saved per input kind (MIDI vs. screen/computer keys) and subtracted before scoring | `estimateLatency` unit tests |
| L3.2 | `LiveRhythmSession`: onset clusters, any key, 15 % of a beat clamped 40–150 ms, mashed chords collapse, rushing/dragging meter, tap pad | unit incl. 40/200 BPM caps and properties; e2e 100 % run |
| L3.4 / L3.5 | `stageFor` (notStarted → learning → passed → mastered; 95 % / 90 % / 3 in a row / 0 critical misses; never lost once reached), `criticalNoteIds` (phrase ends, downbeats, ≥ 1 beat), `tempoSuggestion` (+5 % after 2 passes, −10 % after 2 fails, ≥ 40 %), choices logged | unit incl. "2 passes + 1 fail + 3 passes", property; e2e mastery journey |
| L3.7 | live per-note judgement in the engine (`aState` attribute; green / cyan / amber / red hatched ghost), judged notes linger 0.9 s at the key line; in Test/Rhythm only judged notes are drawn (`revealJudged`), never upcoming ones; hit marker "60 ms early" | golden frame (runway, test overlay) |
| L3.8 | Library (`/library`: progress rings, Continue, import, remove, export all), Results (`/results`: mastery table, timing histogram + bias, accuracy chart, attempts, next step, JSON export), lesson = `/learn`, rhythm = mode 4 | e2e journeys, no console errors |
| L3.9 | `recommend()`: watch → practise → test; rhythm mode when keys are right but timing is not; smaller sections / slower when the same notes are missed; speed up or move on when mastered; never blocking; every suggestion carries its reason | unit with synthetic histories + property (always a reason) |
| Robustness found by testing | a press is scored at its own timestamp, and a "missed" note can still be claimed by a press whose timestamp was inside the window — a busy page (GC) can no longer turn on-time MIDI notes into "missed + wrong" | unit + e2e with a 600 ms main-thread stall |

Still open in L1–L3: the example songs are still listed and served by the analyzer (imports no longer need it); L1.5 motif matching; L2.4 bar-line tempo changes *during* playback in the UI (the clock supports it; the slider is still locked while playing) and an offline pitch-invariance FFT test (pitch cannot change: notes are re-scheduled, never time-stretched); L3.10 and every [MANUAL]/[HW]/[HUMAN] item (owner guide).

### L3.7 Learning-mode feedback visuals (M) ✅ *built 2026-10-18 (§7b)*
- Engine support for per-note **dynamic state**: an attribute for upcoming, hit-perfect, hit-early, hit-late, wrong or missed. This is live-only and does not affect deterministic export.
- Note colouring, a key flash in green or red, a hit marker showing the timing offset, and a "missed" ghost.
- A segment highlight band on the highway and the scrubber.
- Default lesson view: `classic` or `topdown` *(choose via L3.10 testing)*.
- **[AUTO]** Engine unit test: state changes update the attribute buffer. Golden frames for each feedback state, with a fixed scripted state.

### L3.8 The four MVP screens (`apps/web`) (L) ✅ *built 2026-10-18 (§7b)*
1. **Song library:** imported songs and examples, progress ring per song, import button, "continue where you left off".
2. **Interactive lesson:**
   - schedule step list
   - current step with segment bands
   - visual highway, virtual piano or MIDI status
   - tempo and metronome controls, a start/retry button
   - live feedback, and step results inline
3. **Rhythm practice:** the same layout with pitch hidden. Onset markers and a tap pad.
4. **Results and progress:**
   - per-attempt breakdown (accuracy, timing histogram, early/late bias)
   - per-segment mastery
   - history chart
   - recommended next step (rules from L3.9 / Phase P5)
- **[AUTO]** Playwright journeys:
  - import → open lesson → complete step A with a scripted perfect performance (MIDI mock) → mastery progression → reload → resume at the right step
  - rhythm mode journey
  - the four screens render with no console errors
  - accessibility check (axe) shows no critical violations

### L3.9 Basic rule-based recommendations (S) ✅ *built 2026-10-18 (§7b)*
The minimal subset of Sutra AI needed for the MVP's "recommend the next practice step". Rules are based on attempt evidence:
- low timing with high pitch → suggest rhythm-only practice
- repeated misses on the same notes → shorten the segment or lower the tempo
- mastered → combine or increase the tempo

Each recommendation shows its reason and can be overridden. The full coach is Phase P5.
- **[AUTO]** Rule tests with synthetic attempt histories.

### L3.10 Beginner acceptance testing (L, human)
- Protocol in `docs/test-protocols/beginner-learning.md`:
  - 6–10 complete beginners (§3)
  - half with the reference MIDI keyboard, half on the virtual piano
  - task: learn the first 4 segments of a simple song in 30 minutes
- **Measure:**
  - time to first passed segment
  - segments mastered
  - number of retries
  - tempo reached
  - SUS score
  - self-rated confidence (before and after)
  - which recommendations they accepted
  - comments
- **A/B within subjects** *(hypotheses under test)*:
  - wait mode on vs. off
  - classic vs. top-down view
  - 2- vs. 4-bar segments
- Write `evidence/phase-L3/beginner-report.md`.

### Phase L3 gate
- **[AUTO]**
  - Scoring property tests and schedule golden tests pass.
  - Playwright journeys pass on Chromium, plus WebKit for the virtual piano.
  - Coverage of `learning-engine` ≥ 90% lines.
- **[MANUAL]** You personally:
  - learn one new song end-to-end with the MIDI keyboard
  - learn one on the virtual piano
  - do one rhythm-only session
  - confirm that resume works after a browser restart
  - deliberately play wrong, early and late, and check that the feedback is correct and specific
- **[HUMAN]** Beginner study complete. Success threshold *(hypothesis)*:
  - ≥ 70% of participants pass segment A within 10 minutes
  - median SUS ≥ 70
  - no participant blocked by a bug
- **Decision:** adjust the thresholds, windows and schedule defaults from the data, and record the changes in the gate report. This gate produces **funding-stage evidence A + B** (§15).

---

## 8. Track P, Phase P4: Visual engine modules and Performance Mode

*Master Doc Phase 4. This can start after L1, in parallel with L2–L3, because it depends on the timeline v2, not on scoring.*

### P4.1 Effect-module architecture (L) ✅ *built 2026-10-21 (§8b)*
- Refactor `packages/engine` into `EffectModule`s, each declaring:
  - documented inputs (timeline, live input, analysis features)
  - settings schema
  - GPU/CPU budget
  - determinism class: `deterministic` (export-safe) or `liveOnly`
- The existing layers (wall/runway, notes, horizon, particles, keyboard, sky, title) become modules.
- A `Scene` composes modules according to `mode: learning|performance` and the view.
- **[AUTO]**
  - Every existing golden frame is unchanged after the refactor.
  - Module contract tests: settings validated, dispose frees GPU resources (renderer.info counts return to baseline).

### P4.2 Performance Mode: outward energy (L) ✅ *built 2026-10-21 (§8b)*
- New default effect set where **energy radiates from the keys**: rising light pillars, ripples on the keybed, arcs between chord notes, a particle aura.
- Velocity sets brightness. Chord width sets spread. Note density sets the particle field.
- No incoming notes by default, so the instrument is the light source (§6.1).
- Sources:
  - **live input** (real-time, from MIDI/virtual events)
  - **timeline** (export), sharing the same module code with time-based evaluation
- **[AUTO]**
  - Golden frames for the performance set.
  - Determinism hash in timeline mode.
  - Live-mode unit test: events → module state.

### P4.3 Suspense and release (M) ✅ *built 2026-10-21 (§8b)*
- From analysis (energy curve, section candidates, downbeats): before a section boundary marked as a climax, gradually darken, gather particles and narrow the light. On the downbeat, release a burst.
- A manual "drop marker" can be placed in the timeline inspector, because automatic section detection is probabilistic (§7.1).
- **[AUTO]** The build-up starts N beats before the marker, and the burst fires exactly on the downbeat frame.
- **[MANUAL]** It feels musical on 3 songs.

### P4.4 Live Performance mode (M) ✅ *built 2026-10-21 (§8b)*
- Full-screen live mode: MIDI in → performance visuals with no timeline needed, plus a local sampler or silent mode for digital pianos.
- Budgets:
  - frame time < 16.7 ms at 1080p on the reference machine
  - adaptive quality: drop bloom resolution and particle density if the frame time stays above budget for 2 s
- **[HW]** A 10-minute live session on the reference keyboard: no frame drops > 3 consecutive frames, and memory stays stable (no growth > 5%).

### P4.5 Performance recording → cinematic export (M) ✅ *built 2026-10-21 (§8b)*
- Record a live performance (MIDI events with host timestamps) into a new `SourceMedia` (generated MIDI, provenance `userPerformance`). Clean it with optional quantisation (off by default).
- Export it through the existing deterministic exporter, in performance or cinematic view, at 9:16, 1:1 or 16:9.
- This is the creator loop: **perform → export → share**.
- **[AUTO]** Record a scripted mock performance → export → frame count = duration × fps, and the audio onsets align with the recorded events within 1 frame.

### P4.6 Visual packs (M) ✅ *built 2026-10-21 (§8b)*
- Map the existing themes:
  - Aurora → **Cosmic Piano**
  - Royal Gold → **Golden Stage**
  - Mono → **Minimal Studio**
- Add **Monsoon** (rain streaks, cool palette) and **Festival** (diyas/marigold palette, celebratory bursts).
- Each pack is a `VisualPreset` (settings JSON), not code.
- **[AUTO]** Golden frame per pack.

### P4.7 Stream overlay (S, later sub-gate) ✅ *built 2026-10-21 (§8b)*
- `/overlay` page for OBS's browser source: transparent background, live input, compact layout.
- Camera feed integration is deferred (§6.3).
- **[MANUAL]** Works in OBS on Windows. Overlay latency is measured.

### P4.8 Stress and determinism suite (S) ✅ *built 2026-10-21 (§8b)*
- The dense-MIDI benchmark from spike S4 (F0.5) runs on every engine change, plus the full-length determinism hash.
- **[AUTO]** Performance thresholds are committed as baselines. A regression of more than 15% fails the local performance run.

### 8b. Status of P4 after the 2026-10-21 build
| Item | Built | Tests / evidence |
|---|---|---|
| P4.1 | `modules.ts`: a descriptor per module (inputs, settings schema, GPU budget, determinism class), `validateSettings`, `composeScene(mode, view)`; `Engine.setMode`, `setModuleSettings`, `modules` | unit contract tests; GPU contract in a real browser (live geometry/texture counts stay level over theme/label/mode/view rebuilds); every pre-existing golden frame unchanged |
| P4.2 | Performance Mode: `energy-model.ts` (pure) + `layers/energy.ts` (one draw call): pillars from held keys, keybed ripples, chord arcs, particle aura; velocity → brightness, chord width → arc spread, density thins the aura; timeline (export) and live sources share the code | unit (live events → instances, chords, velocity, density, determinism); golden frames (classic Jan Gan Man, runway dense chords) |
| P4.3 | `drops.ts`: drop = manual marker (inspector, snapped to a downbeat) or the climax cue's downbeat; 4-beat build-up (darker, narrower light, aura gathers) and a burst + shockwave on the downbeat; markers stored per song and carried as `timeline.drops` | unit: build-up starts exactly 4 beats before, burst on the downbeat frame; golden build-up and burst frames; e2e marker add / reload / clear |
| P4.4 | `/perform`: full-screen live mode from MIDI / on-screen / computer keys, no song needed (`liveStageTimeline`), sampler or silent, `AdaptiveQuality` (drop a level after 2 s over 16.7 ms, recover after 6 s under 60 %) | unit; e2e with a mocked keyboard |
| P4.5 | Record on `/perform` (`PerformanceRecorder` → `writeSmf`, optional quantise), saved as a song (`provenance: userPerformance`), exported in performance mode at 9:16 / 1:1 / 16:9 through the deterministic exporter (export API accepts device-held MIDI) | unit round trip within 1 ms; e2e: scripted take → 9:16 MP4: frames = duration × fps exactly, every audio onset within one frame ([evidence](../evidence/phase-P4/perform-export.json)) |
| P4.6 | `packs.ts`: Cosmic Piano (Aurora), Golden Stage (Royal Gold), Minimal Studio (Mono), **Monsoon** (new palette + rain streaks), **Festival** (new palette + fireworks on loud notes) — presets are data, validated; `--pack` in the exporter, a pack picker in the Studio | unit (JSON round trip, validation); a golden frame per pack |
| P4.7 | `/overlay`: transparent 2D-canvas stream overlay (compact keyboard + rising light), URL options range / palette / labels / height | e2e: transparent page, light follows input |
| P4.8 | `npm run test:perf`: dense-file frame-time baseline in every view and mode (fails on > 15 % slower), full-length determinism (every frame of two songs hashed twice), export-speed table | [render-benchmarks.md](../evidence/phase-P4/render-benchmarks.md), [baseline](../tests/perf/baseline.json) |
| Found by testing | (1) export pulled fonts from Google over the network; a slow load swapped in a fallback font now and then → fonts bundled, text rasterised on the CPU, **KI-001 fixed** (title frames byte-identical); (2) every piano sample started with 8–13 ms of MP3 padding → trimmed (videos' sound ~10 ms closer to the picture, live presses sound sooner) | golden suite strict on every frame; e2e onset check |

Still open in P4: the [HW] 10-minute live soak, OBS in practice, your musical judgement of suspense/release on 3 songs, recording a real performance, and the creator study — all in [`docs/OWNER_TEST_GUIDE.md`](OWNER_TEST_GUIDE.md) Session G.

### Phase P4 gate
- **[AUTO]** Golden frames, determinism and the stress baseline all pass.
- **[HW]** Live 10-minute soak test. Export benchmark: render speed per resolution and view recorded in `evidence/phase-P4/render-benchmarks.md`.
- **[MANUAL]**
  - You record a real performance on your keyboard and export a 9:16 cinematic video.
  - You judge whether the suspense/release reads clearly on 3 songs.
- **[HUMAN]** 3–5 creators watch and use it. Record their reactions and whether they would use it, pay for it, or what they would want instead.
- **Evidence:** the **public demo**, the Performance Mode reveal (§14 demo 1). Label it with its actual maturity, e.g. "beta prototype".

---

## 9. Phase P5: Song analysis and the Sutra AI coach

*Master Doc Phase 5. Depends on L1 for the timeline and on L3 for practice evidence.*

### P5.1 On-device lightweight analysis (TS) (M)
These run locally so they work offline:
- key candidates via Krumhansl–Schmuckler profiles, with a confidence margin
- pitch-class histogram
- meter (from the file) with a confidence flag if it is missing
- note density curve and energy curve (velocity × density)
- **[AUTO]** On a labelled fixture subset, the top-1 key is correct on ≥ 80% *(hypothesis)*. Results are always shown with confidence.

### P5.2 Server/DGX analysis service (Python) (L)
- Chord candidates per beat/bar: template matching first, then an optional model.
- Repeated motifs.
- Section candidates (intro, verse, chorus…) via self-similarity, labelled as **candidates** with confidence.
- Mood tags (heuristic, with confidence).
- Raga: **candidate influences only**, never a definitive label (§7.2).
- Runs asynchronously as a job.
- Results are stored as versioned `Analysis` linked to `sourceHash` + `analyzerVersion`. Re-running never overwrites user corrections.
- **Placement:** runs locally on the desktop through the bundled analyzer where available, otherwise in the cloud. DGX is for research only until the operational controls in ADR-007 exist.
- **[AUTO]**
  - An evaluation set of 20–40 labelled MIDI files (chords per bar, sections), reporting metrics: chord accuracy by bar and section boundary F-measure within ±1 bar.
  - Raga output never returns a single label without a "candidate" flag.

### P5.3 Confidence and correction UX (M)
- In the inspector and studio:
  - show the key, chords and section candidates with confidence (colour/opacity plus a numeric value on hover)
  - one-click accept, edit or reject
- Corrections are saved as `userEdit` overrides.
- **[AUTO]**
  - Overrides persist and survive re-analysis.
  - Reverting restores the analysis.
- **[MANUAL]** Correct the sections of 3 songs. The performance-mode drop and the segmentation follow your edits.

### P5.4 Sutra AI rule-based coach (L)
- **Evidence aggregator:**
  - per segment and per note error statistics
  - timing bias
  - tempo vs. accuracy curve
  - repeat-failure patterns
  - session length
  - streaks
- **Rule engine:** declarative rules (`when evidence matches → recommend action`). Each rule has an explanation, a confidence, and the evidence it used.
- **Actions:**
  - lower or raise the BPM
  - shorten or split a segment
  - try rhythm-only
  - watch a demonstration (auto-play the segment with the visuals)
  - review a previous segment
  - combine segments
  - take a break *(phrased as a suggestion; never claims to know the learner's emotional state, §4.8)*
- Specific encouragement tied to measured progress, e.g. "timing improved from 72% to 88% on segment C".
- Every recommendation can be dismissed. Accepted and dismissed choices are logged to tune the rules.
- **[AUTO]**
  - Rule-by-rule tests with synthetic histories.
  - The coach never outputs unsupported claims. This is checked with a snapshot test of all recommendation templates against a banned-phrase list ("you are frustrated", "bored", "tired").
- **[HUMAN]** In the next beginner round (P5 gate), measure the acceptance rate of recommendations and whether followers improve faster than non-followers.

### P5.5 Known-limitations document (S)
- `docs/analysis-limitations.md`: what each analysis can and cannot infer, with the measured accuracy.

### 9b. Status of P5 after the 2026-10-21 build
| Item | Built | Tests / evidence |
|---|---|---|
| P5.1 | `music-core/analysis.ts` (`device-1`, offline): Krumhansl–Kessler key candidates with a confidence margin, duration × velocity pitch-class histogram, metre from the file flagged when missing, density and energy curves | unit: top-1 key **93.8 %** on the 32 labelled tonal songs (threshold 80 %), Jan Gan Man = D♭ major ([raw](../evidence/phase-P5/key-eval.json)) |
| P5.2 | `services/analyzer/analysis.py` (`analysis-1`): key (with a melody-vs-arrangement conflict flag), bar grid, chord per bar (triad templates, bass-weighted, key prior, top 3), sections (repeated bar blocks on the self-similarity matrix + chord-loop edges, mirrored-edge check, A/B labels), repeated motifs (top voice, transposition-invariant), mood tags with evidence, raga *influences* (scale match, Sa from drone / low / tonic; always `candidate`, ≥ 2, ≤ 0.6); duplicate tracks vote once, drones only vote for Sa; async job API (`POST …/analysis`, `GET /analysis/jobs/{id}`), results cached per `sourceHash` + `analyzerVersion` | labelled set `fixtures/eval` (40 files): chords **100 %** by bar, boundary F **0.965** (±1 bar), labels pairwise F 0.974, motif recall 0.846, raga top-3 8/8, always flagged ([raw](../evidence/phase-P5/analysis-eval.json)); pytest: thresholds, API caching/force/errors, uploads, missing metre, duplicate tracks |
| P5.3 | `music-core/analysis-review.ts`: decisions (accept / edit / reject) stored apart from the analysis (`analysis` store, DB v4), `applyReview`, revert, "changed since review" flag; inspector *Song analysis* panel + gold form lane; Studio summary; drops follow reviewed sections (`dropSchedule(…, sectionStarts)`, markers still win) and travel to the exporter (`--drops`); Learn *Song form* practice sections (`buildSections({ form })`, re-timed by bar for steady tempo) | unit (review, storage incl. v3→v4 upgrade, form sections, section drops); e2e: edit chord + split section → reload → re-analyse → still there → Learn song form → revert all |
| P5.4 | `learning-engine/coach.ts`: evidence aggregator (per unit and per note misses, timing bias, tempo vs accuracy, repeat failures, session length, streaks, previous unit), 8 declarative rules (watch demo, rhythm only, split / shorten, BPM down, BPM up, review previous, combine, take a break — suggestion only) each with explanation, confidence and evidence, practice-flow steps fill the rest; specific encouragement; accept / dismiss logged as `coach` events; Learn coach panel shows *Why?* | unit: rule-by-rule synthetic histories, encouragement, property test over 400 generated histories against `BANNED_PHRASES`, wording snapshot; e2e: suggestion + evidence |
| P5.5 | [`docs/analysis-limitations.md`](analysis-limitations.md): what each analysis can and cannot infer, measured accuracy, why the numbers are an upper bound | — |
| Found by testing | (1) a float edge at exact beat positions made identical bars look different (fixed: epsilon on slot and overlap); (2) the full Jan Gan Man file has 13 copies of an E-minor guitar loop that outvoted the D♭ melody → duplicates vote once and a key conflict is reported; (3) the tanpura's Pa hid Malkauns → drone tracks only vote for Sa; (4) P4's drop markers never reached the Studio or the exported video → fixed with the section drops | as above |

Still open in P5: your review of 5 songs (incl. an Indian song), the raga-wording check, section edits on 3 songs, the coach in practice, and the second beginner round — [`docs/OWNER_TEST_GUIDE.md`](OWNER_TEST_GUIDE.md) Session H and E4.

### Phase P5 gate
- **[AUTO]** Evaluation metrics are reported and the thresholds met, or the gap is documented. Coach rule tests pass.
- **[MANUAL]** You review the analysis on 5 songs, including at least one Indian classical/film song, and check that the raga handling is appropriately hedged.
- **[HUMAN]** A second beginner round (can include the L3 participants returning after a week, giving retention evidence):
  - return rate
  - recommendation acceptance
  - improvement per session

---

## 10. Phase C6: Creation, custom lessons, lyrics, media (separately gated sub-features)

*Master Doc Phase 6. Each sub-feature gets its own mini-gate. Do not bundle them.*

### C6.1 Custom lessons and teacher authoring (L)
- Lesson editor reusing the inspector:
  - pick a source
  - set or adjust segments
  - set instructions per step
  - choose difficulty, mastery criteria and schedule config
  - mark critical notes
- Lesson package format: `lesson.json` + source reference + optional media. Import/export as a file, so it works offline before any cloud exists.
- **[AUTO]**
  - Round-trip a lesson package.
  - A teacher-set mastery threshold overrides the defaults in the engine.
- **[HUMAN]** 2–3 music teachers build a lesson for a real student. Measure how long it takes, where they get stuck, and what they would pay.

**Status of C6.1 after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| Lesson package `timeline-schema/lesson.ts` (zod): source = bundled example or the MIDI file embedded (≤ 5 MB), steps (start note + title + instructions), difficulty, hands, mastery rules, plan, start/target tempo, optional teacher critical notes, `provenance: userEdit`; `parseLesson` / `serializeLesson` with readable errors. `learning-engine/lesson.ts`: steps → practice sections (`buildSections({ steps })`, chords never split), `lessonMastery` overrides the defaults, `lessonCritical`, `checkLesson`, `draftLesson`, `toggleStepAt`, `toggleCritical`. Lessons stored on the device (IndexedDB v5 `lessons`). `/lessons` editor: pick a source, piano roll (click = step start or key note), per-step title + instructions, settings, Save / Export file / Import file / Try it in Learn / Delete. `/learn?lesson=<id>`: the steps are the sections, the instructions show above the stage, the lesson's pass rules drive mastery, the coach and the critical notes; its tempo, plan and hands are applied. | unit: package round trip, invalid files refused, steps → sections, teacher threshold overrides the default, critical notes; storage v5; e2e: create → edit → save → export → delete → import → bad file refused → play in Learn with the teacher's step names, instructions and rule |

Still open in C6.1: the **[HUMAN]** teacher pilot (2–3 teachers build a lesson for a real student) — `docs/OWNER_TEST_GUIDE.md` Session I and E5.

### C6.2 Lyrics (LRC) import and alignment (M)
- Import LRC.
- Line/word timings are stored in **ticks** as a separate lyric track, independent of note timing.
- Manual alignment UI: drag a line onto a bar, or tap-to-sync while playing.
- Display as a karaoke line in the lesson and in exports.
- Rights reminder when importing or exporting lyrics (§7.4, §16).
- **[AUTO]**
  - LRC parser tests, including edge cases (offset tag, multi-timestamp lines).
  - Alignment survives tempo changes.
  - Lyric edits never move notes.

**Status of C6.2 after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| `music-core/lyrics.ts`: LRC parser (several timestamps per line, `[offset:±ms]`, `.x / .xx / .xxx / :xx` fractions, enhanced `<mm:ss.xx>` word timings, metadata, BOM/CRLF, warnings for skipped lines); a lyric track in **ticks** (480 per beat from bar 1), separate from the notes; `tickClock` maps ticks ↔ seconds through the timeline's beat grid, so lines stay on their beats in steady-tempo or slower practice; edits: move a line to a bar, shift all, edit / remove a line, tap-to-sync (never reorders), karaoke state (line, word, progress, next line), LRC export. Stored per song on the device. Inspector: *Lyrics* panel (import LRC or paste text after a rights note, edit, shift ½ beat, tap-sync with the T key, export LRC, remove) and a lyrics lane where lines are dragged onto bars. Learn and the Studio show a karaoke line (Learn: *Lyrics* toggle). Export: *Karaoke lyrics in the video* (rights reminder), validated by the export API, `--lyrics` in the exporter, composited on a CPU canvas with the bundled font (deterministic; videos without lyrics unchanged). | unit: parser edge cases, tick round trip (property), lines stay on their beats at half tempo, lyric edits never change the notes, drag-to-bar keeps word spacing, tap-sync order, karaoke state, LRC round trip; storage; e2e: rights note required → LRC import → drag a line onto a bar → edit → reload → karaoke in Learn → export option with reminder; paste + tap-sync; exporter stills at 16:9 and 9:16 |

Still open in C6.2: your check of the karaoke line and tap-sync on a song you know (`docs/OWNER_TEST_GUIDE.md` Session I3).

### C6.3 Arrangement suggestions and MIDI export (L)
- From chords + sections + tempo: style-based pattern generators for guitar strumming, arpeggio, bass and drums. Styles: ballad, pop, fingerstyle, rock.
- Output: editable `Part`s with provenance `generated`, clearly labelled as suggestions (§7.2).
- Multi-track MIDI export.
- **[AUTO]**
  - Generated parts stay within instrument ranges.
  - Drums follow the meter and are aligned to the beat grid.
  - Exported MIDI re-imports with identical notes.
  - Determinism: same seed gives the same arrangement.
- **[MANUAL/HUMAN]** 3 musicians rate the suggestions on 5 songs (usable / needs edits / unusable).

**Status of C6.3 after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| `music-core/arrange.ts`: from the (reviewed) chords per bar, sections and metre, generators per style — **ballad** (keys arpeggio, fingerpicked guitar, half-note bass, rim-click drums), **pop** (strummed D-D-U-U-D-U guitar, keys arpeggio, eighth-note bass with approach notes, backbeat drums), **fingerstyle** (Travis-picked guitar, bass), **rock** (palm-muted power chords, driving bass, drums with ride in loud sections). Section-aware: later and repeated sections play louder, a crash on each section start, a tom fill before the next section; 3/4 handled. Ticks on the song's bar grid (480 PPQ), seeded (mulberry32) so a seed always gives the same parts; each part is `provenance: generated` and named "Suggestion: …". Edits: octave up/down (refused if it would leave the instrument's range), softer/louder, remove. `smf-writer` `writeMultiTrackSmf` (format 1, conductor track with the song's tempo map) and `exportArrangement` (melody + parts). Inspector *Arrangement suggestions* panel: style, generate / another take, per-part edits, Download MIDI, Keep as a new song (→ library → Learn). | unit: suggestions labelled, every part within its instrument range (4 songs incl. 3/4 × 4 styles), drums on the 16th grid inside the metre with a kick on every downbeat, crash on section starts and louder later sections, same seed = same arrangement, edits stay in range, exported MIDI re-imports with identical notes and the melody within 3 ms of the original; e2e: analyse → generate → edit → download (format 1, 5 tracks) → keep as a song → open in Learn |

Still open in C6.3: **[MANUAL/HUMAN]** 3 musicians rate the suggestions on 5 songs (usable / needs edits / unusable) — `docs/OWNER_TEST_GUIDE.md` Session I4.

### C6.3b Composer: chords, guitar and drums from a played or imported MIDI (L)

Added 2026-10-25 at the owner's request: play the piano, save it as MIDI, and have KeySutra work out the song (tempo, key, metre, sections) and write chords, guitar chords and tabs, and drum beats and fills for each section, so a full instrumental version can be built from one played part.

**Status after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| **Tempo, metre and bar 1 from the playing** (`services/analyzer/tempo.py`): onset envelope → tempo by autocorrelation with a prior around 115 BPM → dynamic-programming beat tracking (follows a player who speeds up or slows down) → 3 vs 4 beats and bar 1 from accents and where the harmony changes. `grid=estimate` on the analysis API (cached apart from the file's grid); the web app uses it by default for takes recorded on /perform, and the composer can switch grids. | `perform_eval.py`: 32 labelled songs re-played at 66–144 BPM with ±4 % drift, 12 ms timing scatter and uneven velocity, written at a placeholder 120 BPM → tempo within 5 %: **100 %**, metre: **100 %**, chords by bar: **100 %** (`evidence/phase-C6/perform-eval.json`); Jan Gan Man: 100 BPM, 4/4, bar 1 at 19.22 s (pytest) |
| **Section names** (`music-core/compose.ts nameSections`): intro, verse, pre-chorus, chorus, bridge, instrumental, outro from the repeat letters, position and how much is played; numbered (Verse 1, Verse 2); a reason and a confidence each; the learner can rename. | unit tests (verse/chorus/bridge, intro/pre-chorus/outro, intro–outro pair, user override) |
| **Chords per section** (`theory.ts`): as played, simple triads, colour (maj7 / m7 / V7, sus4 and add9 at section ends), re-harmonised (diatonic substitutes that keep the melody notes); names spelled for the key, roman numerals. | unit tests |
| **Guitar** (`guitar.ts`): open and barre shapes for any chord (E- and A-shape templates plus the familiar open chords, every shape checked note by note), alternatives to pick from; strum patterns (quarters, pop, folk, ballad, off-beat, waltz) and fingerpicking; a lead line from the melody placed by dynamic programming over hand positions (little hand movement); plain-text tab with chord names and D/U strum marks. | unit tests: a correct shape for 9 chord types in all 12 keys, C/G/Am/Em/F familiar shapes, the C scale stays in one position |
| **Drums** (`drums.ts`): the General MIDI kit map (also for the coming drum view), 15 grooves (4/4, 3/4, shuffle) tagged by section role, 6 fills, a crash into each new section, an editable step grid (normal / accent / ghost). | unit tests |
| **Composer page** `/compose?song=…` (links from Library, Learn and the Perform "saved" message): song facts and grid choice, chord diagrams, per-section role / chords / guitar / strum / drums / fill / bass, drum grid, the chart and tabs as text, playback with synth parts (no downloads) with mute and solo, choices kept on the device; exports: multi-track MIDI (the ticked parts, on the song's own or found tempo grid), chords-and-tabs .txt, print / PDF, keep as a new song. | `tests/e2e/compose.spec.ts` (edit, play, mute, reload, export; a 3/4 take at 104 BPM read as 120 BPM 4/4 from the file and as 104 BPM 3/4 from the playing); axe: 0 violations |

Still open in C6.3b: **[MANUAL/HUMAN]** your own take from the MIDI keyboard through /perform → Compose, and a musician's opinion of the parts (`docs/OWNER_TEST_GUIDE.md` Session L). Known limit: chords are one per bar. (The full `jan gan man.mid` mixes keys — guitar in G / E minor, melody in D♭; since analysis-2 the melody and key signature decide the key and the clash is shown — KI-025, fixed.)

### C6.6 Guitar and drum views for Learn and Performance (L)

Added 2026-10-25 at the owner's request (a MIDI guitar and an electronic drum kit): the learning and performance modes are no longer piano-only.

**Status after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| **Which part is which instrument** (`music-core/instruments.ts`): channel 10 → drums; the General MIDI program family (piano 1–8, guitar 25–32, bass 33–40); a MIDI guitar in mono mode (one channel per string, 4–6 channels whose ranges climb in string order); then track names; then the notes (low = bass). Each guess has a reason and a confidence. The lead / parity rules for the piano are unchanged. | unit tests: a mixed file (piano, GM guitar, e-kit), a per-string MIDI guitar, a melody moved onto the neck only when it does not fit |
| **Drum kit pieces** (`drums.ts GM_KIT`): every GM percussion note an e-kit commonly sends → kick, snare, rim, hi-hat (closed / open / pedal), toms, crash, ride; Roland / Alesis extras (22, 26, 58). Drum timelines and live input use the kit piece, so a snare rim-shot (40) scores as the snare (38). | unit tests; e2e: snare sent as 40 is accepted in Practise |
| **Instrument timelines**: `instrumentTimeline(bytes, name, 'guitar' \| 'drums')` — the guitar parts (or the lead melody, to play the piano tune on guitar), the drum parts; MIDI guitar notes keep their channel. `fingerGuitar`: channels are the strings for a MIDI guitar, otherwise positions with little hand movement. Analyzer: `GET /examples/{name}/file.mid` (all tracks). | unit tests; pytest |
| **Views** (`engine/instrument-views.ts`, Canvas 2D, a pure function of song time like the piano engine): guitar — tab highway (high e on top, fret numbers on the notes) over a fretboard that lights the frets to hold and rings the next ones; drums — a lane per kit piece (kick as a bar across), over a top-down kit whose pads flash when due and when hit. Fit any screen shape; reduced motion respected. | unit tests: layouts fit 5 aspect ratios, frets narrow toward the body, same t → same drawing; screenshots `evidence/instruments/` |
| **Learn**: Piano / Guitar / Drums switch (Drums only when the song has a drum part); guitar and drum sounds (synthesised, no downloads) for playback; on-screen drum pads; hints name the kit piece or the string and fret. **Perform**: instrument choice, live guitar / drum view of what you play, the instrument's sound, and a recorded take saved as a guitar track or a channel-10 kit so it comes back as that instrument. | `tests/e2e/instruments.spec.ts` (Learn drums with a mocked e-kit, Learn guitar, Perform drums → record → Learn) |

Still open in C6.6: **[HW]** your MIDI guitar and e-drum kit (`docs/OWNER_TEST_GUIDE.md` Session M) — which channels your guitar uses for which string, and your kit's note numbers. Known limits (KI-026): pitch bends (bends, slides) are not read; a live note on guitar without per-string channels is shown at the position nearest the nut; the video exporter still renders the piano view only.

### C6.4 Audio/video import with manual alignment (L)
- Import audio/video for playback, a waveform view, manual segmentation, tap-tempo/beat-grid alignment to a MIDI or manual timeline.
- No note-level scoring from audio.
- **[AUTO]** Format support tests (mp3, wav, m4a, mp4). Waveform matches duration. Alignment persists.

**Status of C6.4 after the 2026-10-25 build.**

| Built | Tests / evidence |
|---|---|
| `music-core/media.ts`: waveform peaks, tap tempo (median interval + least-squares line, tolerant of a late or missed tap, confidence), beat grid and grid-from-taps, snap to beat / bar, manual sections, recording ↔ song alignment (`songTime = (mediaTime − offset) × rate`, one-anchor and two-anchor), supported types (MP3, WAV, M4A/AAC, MP4). Stored on the device (IndexedDB v6: `media` metadata + edits, `mediaBytes` the file). `/media` (*Recordings*, also in the Learn header): import (decoded by the browser, nothing uploaded), audio or video player, waveform with playhead, section marks (M), tap tempo (T) → *Bar 1 starts here* → beat grid, metre, snap marks to bars, align to an example or a library song (first note / last note anchors, ±20 ms nudges), the song's notes drawn on the waveform, *Play the song's notes along*. No scoring from audio. | unit: waveform duration and peaks, tap tempo with sloppy taps, grid numbering and snapping, sections, alignment round trip (property) and anchors, type detection; storage v6; e2e: WAV / MP3 / M4A / MP4 fixtures (`fixtures/media/generate.sh`, ffmpeg) decode with a 1200-bucket waveform within 80 ms of 3 s; sections + 120 BPM grid from taps on the clicks + alignment survive a reload; unsupported files refused |

Still open in C6.4: your check with a real recording of a song you also have as MIDI (`docs/OWNER_TEST_GUIDE.md` Session I5).

### C6.5 Transcription research (XL, research gate)

**Status after the 2026-10-26 build (baseline).** `services/analyzer/transcribe.py`: a CPU draft transcriber for one melody line (YIN pitch, attack detection robust to room reverb, note segmentation), `POST /transcribe` (WAV in, draft notes and a MIDI file out), and on **/media** *Draft the notes* (decoded in the browser, mono 16 kHz, saved as a draft song). Always labelled a draft; never scored. `transcribe_eval.py` scores it the usual way (onset F1, note F1, note F1 with offsets) on 12 melodies synthesised in four timbres with room reverb and noise — note F1: piano-like 0.90 (passes the 0.90 gate), sine 0.81, plucked 0.79, flute 0.67; clean audio ≈ 1.0 (`evidence/phase-C6/transcription-eval.json`, pytest). Still the research: polyphonic piano and real recordings (MAESTRO and yours) with open models on the DGX, scored with the same harness.
- On DGX Spark: evaluate open audio-to-MIDI models (monophonic first, then polyphonic piano) on a held-out benchmark, e.g. a MAESTRO subset plus your own recordings.
- **Metrics:** onset F1, note F1 (with and without offsets).
- **Gate:** transcription may feed scoring only if note-F1 ≥ a threshold you agree on, e.g. 0.90 *(hypothesis)* for the content type. Otherwise it stays labelled "draft transcription — edit before use".
- **AMD-local constraint:** do not assume CUDA locally. Run research on DGX. Validate any local inference on ROCm/DirectML separately.

---

## 11. Track X: Platforms, cloud, sync

*Master Doc §9–11. Starts with the F0 proofs. Real shells come after the L3 gate.*

### X1 Desktop app (Tauri), Windows + macOS (L)

*Update 2026-10-26:* video export now runs inside the app (WebCodecs), with a local crash / error log, a first-run welcome, and the library in a SQLite file (same storage contract tests as IndexedDB; a one-time copy from IndexedDB) — see the checklist. Still open: signing, auto-update, macOS (a Mac), and the hardware sessions.
- Shell wrapping the web build.
- Native plugins:
  - MIDI (`midir`), required on macOS, where WKWebView lacks Web MIDI
  - file system
  - SQLite storage adapter
- Auto-update, code signing (Windows Authenticode, Apple Developer ID + notarization), crash reporting.
- Offline by default.
- **[AUTO]** The same Playwright journeys run against the desktop build (WebDriver/tauri-driver where supported). Adapter contract tests are shared with web.
- **[HW]** Mac with the reference keyboard: latency report, 1-hour soak, sleep/wake with the keyboard plugged in.
- **Gate:** Mac is commercially important (§9.1). Mac at Supported+tested for MIDI, audio and visuals is a release prerequisite for any desktop launch.

**Status of X1 after the 2026-10-26 build (Windows).** Decision: **Tauri 2 for desktop and mobile** (one shell around the same web code). The Windows app builds with the MSVC toolchain (`keysutra-desktop.exe`, 9.5 MB) and an unsigned NSIS installer. Inside: the static web build (all 16 pages), the desktop bridge (`apps/web/src/components/desktop/bridge.ts`: analyzer address; `requestMIDIAccess` answered by native MIDI from Rust `midir`, hot-plug every 2 s), WebGL 2 in WebView2. `tests/desktop/desktop.spec.ts` launches the real exe and drives its window over WebView2's DevTools port: pages, native MIDI, the analyzer through the bridge, songs kept across a restart. Checklist: [`docs/release/checklist-desktop.md`](release/checklist-desktop.md). Open: code signing (your certificates), auto-update and crash reporting (a release server), the SQLite adapter, video export in the app (exporter sidecar), the macOS build (a Mac), **[HW]** your keyboard / guitar / e-kit in the app (Session P).

### X2 Mobile app (Tauri 2 mobile, was Expo): iPad first, then iPhone, then Android (XL)

Plan for Android: [`docs/release/android-plan.md`](release/android-plan.md). How to install the tools and build each platform: [`docs/setup/`](setup/README.md).

**Status of X2 after the 2026-10-26 build (code written, not compiled here).** The `keysutra-midi` Tauri plugin (`apps/desktop/plugins/keysutra-midi`): Kotlin on `android.media.midi` (USB devices at start and as they are plugged in, Bluetooth LE MIDI opened from the paired-device list with the *Nearby devices* permission) and Swift on CoreMIDI (every source, hot-plug); both send raw bytes, split into messages by one tested TypeScript framer (`MidiFramer`, learning-engine). The bridge picks the plugin on Android/iOS and `midir` elsewhere. App settings: min Android 8 (SDK 26), iOS 14, iPad orientations, Bluetooth / local-network prompts, plain http to the analyzer on your own Wi-Fi. In the app: the analyzer address and (Android) the Bluetooth MIDI picker on Privacy & data. Signing: Windows `scripts/sign-windows.ps1` (pfx, store thumbprint or any signer), Apple via Tauri's env vars (Developer ID + notarisation), Android `scripts/android-signing.mjs` (keystore.properties). Signed updates: the `updater` feature + `tauri.updater.conf.json` + `make-latest-json.mjs`. Open: compiling the Kotlin/Swift on real toolchains, device tests (owner guide P4), real certificates and an update round-trip (P5).

- iPad is first because a tablet on a piano stand is the realistic learner setup *(hypothesis)*.
- Shared packages. Native adapters for CoreMIDI and Android MIDI (USB/BLE).
- Rendering via the expo-gl/Three path proven in S6, or a WebView fallback.
- Audio via a native-scheduled sampler.
- SQLite storage.
- Virtual piano tuned for touch.
- **[AUTO]** Unit tests run in Jest-on-device or a simulator. A Detox/Maestro journey covers import → lesson → result.
- **[HW]** iPad with a USB-C MIDI keyboard and a BLE MIDI keyboard; a mid-range Android device. FPS and latency recorded per device in the capability matrix.

### X3 Cloud backend (`services/api`) (L)
- FastAPI + PostgreSQL + object storage (S3-compatible).
- Auth via a managed identity provider.
- Entities mirror `timeline-schema`. Large media and rendered videos go to object storage, never as database blobs (§11).
- Export job queue (Redis/SQS-style) with workers running the exporter.
- **[AUTO]**
  - API contract tests generated from the zod schemas (shared OpenAPI).
  - Auth and authorization tests.
  - Rate limits.
  - Object-storage presigned upload/download tests.

### X4 Offline-first sync (L)
- Per-entity `rev` plus a client operation log.
- Push/pull with retry and exponential backoff.
- **Conflict policy (ADR-005):**
  - progress/attempts are append-only and merge as a union
  - settings: last writer wins, per field
  - lessons, arrangements and segment edits: **detect the conflict, keep both versions, and ask the user**, never overwriting silently (§11)
- The UI shows the unsynced count, last sync time and conflict prompts.
- **[AUTO]** Sync simulation tests:
  - two clients editing offline then reconnecting, for every entity type
  - an interrupted sync resumes
  - clock skew between devices
  - no data lost across 1,000 randomised scenarios (property-based)
- **[MANUAL]** Practise offline on a laptop and a tablet, edit the same lesson on both, reconnect, and resolve the conflict.

**Status of X3 / X4 after the 2026-10-25 build (all on this machine).**

| Item | Built | Tests / evidence |
|---|---|---|
| X4 sync engine | `packages/sync`: per-kind policy (append: attempts; immutable: songs; fields: settings and positions, last writer per field by **hybrid logical clock**; versioned: lessons, arrangements, section edits, lyrics, analysis reviews, media edits), client op log, pull → push → pull, idempotent op ids, exponential backoff with jitter, a write made while an earlier one is in flight follows it (`baseOp`) instead of conflicting with itself, conflicts kept with both versions until the user chooses (mine / theirs / keep both as a copy). Reference server in memory; HTTP transport. | simulation: two clients offline for every kind, deletions vs edits, an interrupted sync (lost replies) resumes without loss or duplicates, retry budget, clock skew (a device an hour behind), HLC monotonic; **1,000 randomised scenarios** with flaky networks (lost requests and lost replies, 3 clients, skewed clocks): converge, every attempt everywhere, every client's final edit reached the server; the property test was checked by mutation (it fails if "keep both" or the in-flight rule is broken) |
| X3 API | `services/api` (FastAPI): SQLite with portable SQL (PostgreSQL by swapping the connection), the same sync rules, accounts (dev sign-in on this machine only, `python -m api.dev`, 127.0.0.1; a deployment uses an identity provider), HMAC tokens with expiry, per-user data, signed expiring object URLs (S3-presign shape) over a local object store keyed by SHA-256, export job queue (worker thread runs the exporter; retries, timeouts), token-bucket rate limits, account deletion | pytest: dev sign-in gate, token signing/expiry/tampering, authorization (a user never sees another's data or objects, forged links refused), sync rules = reference server, pagination, bad ops refused, rate limits with Retry-After, signed URLs (content must match key, tampered / expired refused), job queue (options filtered, retry → failed, timeout → requeued), account deletion purges every table and file; **contract**: `packages/sync/contract/*.schema.json` generated from the zod schemas (a stale file fails the TS test) and every API response validated against it; integration: two TS engines against the real API |
| X4 / X7 in the app | `/sync` *Sync & privacy*: what stays where (data inventory), sync **off by default**, consent before anything is sent, sign in, unsynced count, last sync, conflicts to settle (keep mine / keep theirs / keep both for lessons), turn off, **delete my data on the server**; a sync badge in the Learn header (syncs every minute when on). The bridge compares the device's stores with the engine before each sync (results, lessons, section edits / drop markers, lyrics, reviews, positions, Learn settings, imported songs via the object store) and writes remote changes back. Recordings stay on the device. | e2e: two browser profiles on one account — consent required, a lesson made on A appears on B, both edit it → B is asked, keep both → both versions on both devices, the Learn badge, delete server data (the device keeps its own) |

Not built here: a cloud deployment (PostgreSQL, S3, identity provider, Redis queue), which stays a deployment step behind these interfaces; syncing recordings; sync on plain-http LAN pages cannot hash songs (no SubtleCrypto), so songs only sync from `localhost` or HTTPS.

### X5 DGX Spark job runner (M, research → production only behind ADR-007)
- Queue consumer for analysis/transcription jobs.
- Authenticated tunnel, per-job resource limits, timeouts, health checks, and automatic fallback to cloud workers.
- **[AUTO]** Job contract tests. Kill-the-worker test: the job is retried elsewhere.

**Status of X5 after the 2026-10-25 build.** `services/api/src/api/remote.py` + `worker.py`: analysis (and, later, transcription) jobs with a **lease** a worker must renew; worker tokens (`KEYSUTRA_WORKER_TOKENS`, apart from user accounts; the tunnel itself — WireGuard / Tailscale / SSH — is a deployment step); per-job limits (seconds, source size; a renewal never stretches a job past its limit); 3 attempts; a worker that cannot run a kind fails it without retry; the user id never leaves the server. **Fallback:** the API's own worker (the cloud worker) runs a job when no healthy remote worker can take it or it has waited too long (`KEYSUTRA_FALLBACK_AFTER`, 20 s). Endpoints: `POST/GET /analysis-jobs`, `GET /workers`, `/workers/heartbeat`, `/workers/claim`, `/workers/jobs/{id}/heartbeat|complete|fail`. Worker program: `python -m api.worker --api … --name dgx --token …` (runs the analyzer next to it). Tests (`services/api/tests/test_remote.py`): the contract, retries, leases and time limits, the fallback rule, the size limit, and **kill-the-worker** — a real worker process is killed mid-job and the job finishes on the cloud worker (attempt 2). Production use of the DGX stays behind ADR-007; transcription has no model yet (C6.5). Open: **[HW]** run the worker on the DGX Spark through your tunnel (`docs/OWNER_TEST_GUIDE.md` Session N).

### X6 Teacher Studio and publishing (L, after C6.1 human validation)
- Teacher profiles, publishing courses, share links, class/student lists with explicit permissions, student progress dashboards.
- **Marketplace and commissions are deferred** until repeat lesson creation and student use are proven (§8).
- **[AUTO]** The permission matrix is tested: a student cannot see another student's data, and a teacher only sees their own students.

**Status of X6 after the 2026-10-25 build** (built ahead of its gate at the owner's request; the C6.1 teacher pilot, Session E5, is still the check before real classes use it). `services/api/src/api/teach.py` + **/teach**: teacher profile; **courses** made from the teacher's lessons, published with a share link (anyone with the link can add the lessons to their device; unpublishing breaks the link); **classes** with a join code, courses assigned per class; students join with the code and a name, and choose per class whether to **share their progress** (off by default; can be turned off again, which hides it); a student sends a per-lesson summary worked out on their device (attempts, tests passed, best accuracy, minutes, mastered) — never raw recordings; the teacher's **progress dashboard** shows only students who share. Account deletion removes the teacher's courses and classes and the student's memberships and progress. Tests: `services/api/tests/test_teach.py` (the permission matrix: other teachers, students in and out of the class, signed out; consent on / off; deletion) and `tests/e2e/teach.spec.ts` (teacher and student in two browser profiles, share link for a signed-out visitor). Marketplace and commissions stay deferred (§8). Open: **[HUMAN]** the teacher pilot with real students (Session E5, then `docs/OWNER_TEST_GUIDE.md` Session O).

### X7 Privacy, rights and trust (M, continuous)
- A data inventory: what stays local and what gets uploaded.
- Sync is opt-in. Consent screens.
- Deleting an account deletes the data.
- Rights prompts on uploads, lyrics and exports. A takedown process.
- Student data protection (minors).
- **[AUTO]** Account deletion purges every table and the object storage (integration test).

---

**Status of X7 after the 2026-10-25 build.** Data inventory (/privacy, /sync); sync opt-in with consent and an age / parent confirmation (students and minors); account deletion purges every table and file (API test) and *Delete everything on this device* wipes the browser's data; rights notes on MIDI import, lyrics and video export; a takedown process (`docs/privacy/takedown.md`); no third-party requests — the web app's fonts are now bundled like the exporter's (KI-022); the piano samples still come from the Tone.js site on first use, disclosed on /privacy.

## 12. Phase R7: Public release checks

*Master Doc Phase 7, per platform.*

- **Per-platform checklist** (`docs/release/checklist-<platform>.md`):
  - packaging, signing, permissions prompts, update path, crash reporting
  - offline launch
  - first-run onboarding
  - MIDI device matrix
  - minimum-device performance
- **Offline/sync verification:** a scripted run of the X4 manual scenarios on every platform being released.
- **Accessibility:** WCAG 2.1 AA for the web UI (axe in CI, plus a manual keyboard-only and screen-reader pass on the library and results screens), colour-blind-safe feedback (hit/miss is never shown by colour alone), and adjustable motion for Performance Mode (a reduced-motion setting).
- **Usability review:** a final round of 8–10 users across the research groups.
- **Privacy and music-rights review:** policy pages, licence checks for the sample library (Salamander is CC-BY: attribution in-app) and fonts.
- **Performance benchmarks:** published internally per platform.
- **Support:** known-issues page, FAQ, feedback/bug channel in-app.
- **Gate:** every checklist item passes for each platform being released. Platforms that fail stay in beta (§9.1: no parity claims before testing).

---

**Status of R7 (web) after the 2026-10-25 build:** [`docs/release/checklist-web.md`](release/checklist-web.md) — axe-core WCAG 2.0/2.1 A + AA on all 11 pages with 0 violations (`tests/e2e/a11y.spec.ts`; fixed: native selects' contrast, a missing select label, a role-less aria-label, the keyboard-unreachable piano roll), judgements never colour-only (✓ ≈ ○ × on the sheets, shapes on the progress bar), reduced motion (system setting or in-app choice; the engine drops shake, bursts and camera moves), licences and the Salamander CC-BY attribution in the app, a local feedback report, known-issues and limitations docs. Desktop and mobile checklists exist and are ❌ until X1 / X2. Open: keyboard-only and screen-reader passes, the 8–10 user usability round, a person's privacy / rights review, bundling the piano samples.

## 13. Recommended execution order

```
F0 (foundation + proofs)
 └─ L1 (timeline v2, TS core, segmentation, storage)
     ├─ L2 (input, clock, tempo, metronome) ──► L3 (learning MVP + beginner study) ──► P5 (analysis + coach)
     │                                                        │                        └─► C6.x (each gated)
     └─ P4 (effect modules, Performance Mode, live, recording→export)  [parallel with L2/L3]
X1 desktop & X2 mobile shells ── after L3 gate (proofs in F0)
X3/X4 cloud + sync ── after L3 gate; required before X6 teacher studio
R7 release ── per platform, when its matrix row is green
```

**Suggested first slice** (Master Doc §18.5): the smallest end-to-end proof is **F0.1 + L1.2 + L2.1 + L3.1 on one segment.** Import a MIDI file, show the notes, play one segment on the real keyboard, and see per-note correct/early/late/missed feedback locally. Build this before widening anything.

**Funding evidence mapping (§15):**

| Gate | Funding stage | Evidence produced |
|---|---|---|
| F0 | A, technical proof | ADRs, capability matrix, latency method, render benchmarks |
| L2 + P4 | A | latency report, live performance demo, render benchmarks |
| L3 | B, user validation | beginner study report, SUS, time-to-first-pass, signup and retention data |
| P4 human + P4.5 | B | creator feedback, exported demo videos, willingness to pay |
| P5 + C6.1 | C, product proof | full learning loop with coach, teacher pilot outcomes, repeat-practice data |
| X1/X2 + R7 | D, funding readiness | cross-platform builds, test reports, risk register, evidence folder |

---

## 14. Metrics instrumentation

Local-first and privacy-respecting. Added in L3 and synced in X4.

**Events:**
- `lesson_started`, `step_started`, `attempt_completed`, `segment_mastered`, `song_completed`
- `recommendation_shown`, `recommendation_accepted`
- `tempo_changed`
- `export_started`, `export_completed`
- `performance_session`

**Derived metrics** (Master Doc §15):
- time to first successful passage
- segment mastery rate
- full-song completion
- repeat-practice days
- return frequency
- repeat exports
- time to create an export

**Business metrics** (signups, beta conversion, willingness to pay) are collected through the beta site and interviews, not tracked inside the app without consent.

**[AUTO]** Event schema tests. Opting out disables all telemetry, verified by a network-mock test.

**Status after the 2026-10-25 build.** `learning-engine/metrics.ts`: the 11 events as a zod schema (nothing outside it is recorded) and `deriveMetrics` (time to first pass, mastery rate, songs completed, practice days, return frequency, sessions, exports, repeat exports, time to export, coach suggestions shown / taken, practice minutes). Recorded on the device (IndexedDB v8) from Learn, lessons, the coach, tempo changes, exports and live sessions; synced only with sync on. **Insights** page shows the numbers, with a switch to stop recording, *Download my events* and *Delete recorded events*. Tests: schema, derived metrics, no network with the switch on or off (fetch spy), e2e — opt-out stops recording and no request leaves the computer.

---

## 15. Risk register

Kept live in `docs/risks.md` and reviewed at every gate.

| Risk (Master Doc §17) | Early signal / test | Mitigation in this plan |
|---|---|---|
| Cross-platform MIDI/audio differ | F0 spikes S1/S5/S6 | Adapter interface (L2.1); capability matrix tiers |
| WebGL performance varies | P4 stress, X2 device FPS | Adaptive quality (P4.4); 2D virtual piano separate from WebGL |
| Real-time timing degraded by UI | L2.6 latency report | Host timestamps, scoring outside React, audio-clock scheduling |
| Packaging/signing overhead | Spike S5 | Start signing work in F0; per-platform checklists |
| Transcription not accurate enough | C6.5 benchmark | Gate before scoring use; label drafts |
| Probabilistic analysis misleads | P5 eval metrics | Confidence everywhere; correction UX; hedged raga |
| Sync loses edits | X4 property tests | Keep-both conflict policy; append-only progress |
| Video export slow on some devices | P4 render benchmarks | Lower-resolution default; cloud export later |
| DGX not production-grade | ADR-007 | Research only until controls exist; cloud fallback |
| Scope delays the beginner loop | Gate order | Track L first; C6/X6 explicitly after L3 |
| Social reach ≠ retention or payment | L3/P5 retention data | Measure repeat use and willingness to pay, not views |

---

## 16. Immediate next actions

1. **F0.1:** add Vitest, Playwright and GitHub Actions; formalise the golden-frame and determinism tests.
2. **F0.3/F0.4:** write ADR-002 (timeline semantics) and ADR-003 (input/scoring clock) first, since everything in Track L depends on them. Then draft the capability matrix and workload register.
3. **F0.5:** run spikes S1 (Web MIDI) and S2 (latency method) with the chosen reference keyboard, and S4 (dense-passage FPS) on the current engine.
4. **L1.3:** assemble the MIDI fixture corpus with expected outputs.
5. **L1.1–L1.2:** timeline v2 schema and the TS parser with Python parity tests.
6. **First vertical slice:** one segment, real keyboard, local per-note scoring feedback (§13).
7. Recruit the first 6–10 beginners and 3–5 creators so the L3 and P4 human tests are not delayed by recruiting.
