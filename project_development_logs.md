# Project Development Logs: AI Instrumento (Grand Piano MIDI Player)

## Project Overview
AI Instrumento is an intelligent, high-fidelity MIDI-to-Grand Piano playback and visualization system. The system detects any `.mid` or `.midi` files in the project directory (including `jan gan man.mid`) and plays their notes on an authentic Grand Piano using both hardware/OS General MIDI synthesis and a real-time web visualizer with falling waterfall notes and an interactive 88-key piano keyboard.

---

### [2026-10-15] - Initial Project Setup & Environment Security
- Initialized local Git repository.
- Created `.gitignore` to ensure `.env` and sensitive access tokens are strictly excluded from version control and GitHub commits.
- Tested and verified Windows Multimedia API (`winmm.dll`) MIDI output with General MIDI Program 0 (Acoustic Grand Piano).
- Verified `mido` library for parsing and processing MIDI files.

### [2026-10-15] - Core Piano Engine Implementation (piano_engine.py)
- Created `piano_engine.py` featuring:
  - `WindowsMidiSynthesizer`: Low-latency native Windows Multimedia API wrapper (`winmm.dll`) that configures MIDI channels directly to General MIDI Program 0 (Acoustic Grand Piano) with velocity dynamics, volume, pan, and sustain pedal (CC 64) support.
  - `MidiScanner`: Automatically scans directory for all `.mid` and `.midi` files, parses tracks, tempos, and generates structured time-indexed note events.
  - `GrandPianoPlayer`: Multi-threaded real-time MIDI playback engine with play/pause/resume/stop controls, speed adjustment, and live note callback hooks.

### [2026-10-15] - Terminal CLI Interactive Player (play_piano.py)
- Created `play_piano.py` providing:
  - Automatic detection of `.mid` files in the directory.
  - Interactive selection menu or direct filename argument support.
  - Real-time ASCII/Unicode piano keyboard visualization rendered dynamically with `rich` console panels.
  - Non-blocking keyboard hotkeys for Windows (`msvcrt`): Spacebar (Play/Pause), `+`/`-` (Tempo/Speed change), `R` (Restart), `Q` (Stop & Quit).
  - Live progress bar, time indicators, active note name list, and frequency mapping.

### [2026-10-15] - Web Visual Studio UI (web/index.html & web/style.css)
- Designed and created `web/index.html` offering:
  - Concert Grand Piano aesthetic with Steinway & Sons style fallboard.
  - HTML5 canvas waterfall visualizer (Synthesia style) for incoming falling notes.
  - Full 88-key grand piano keyboard interface.
  - Active MIDI file selector, directory refresh button, and drag-and-drop file import badge.
  - Playback control center: Play/Pause/Stop, Scrub bar, Tempo chip presets and custom slider, Volume control, Grand Piano track filter toggle, and key labels toggle.
- Created `web/style.css` featuring:
  - Luxury Steinway ebony and gold styling, responsive layout, dark concert hall gradients.
  - Detailed 88-key keyboard geometry with ivory-white and obsidian-black keys, realistic press offsets, and vibrant golden illumination glow on active notes.
  - Glowing timeline scrub bar and modern playback control center.

### [2026-10-15] - Web Audio Synthesizer & Canvas Visualizer (web/piano.js)
- Implemented `web/piano.js` containing:
  - `GrandPianoAudio`: Physical acoustic grand piano modeling with Web Audio API (multi-partial harmonic series, inharmonicity coefficient for steel strings, percussive hammer strike transient impulse, register-dependent decay, and dynamics compressor).
  - `PianoKeyboard`: Interactive 88-key layout (MIDI 21 A0 to 108 C8) with mouse click trigger, keyboard keypress animation, and coordinate positioning.
  - `WaterfallVisualizer`: 60fps HTML5 canvas Synthesia waterfall animation aligning falling note bars precisely with the piano keys.
  - `GrandPianoStudio`: Central orchestrator integrating real-time playback, scrubbing, speed controls, note scheduling, and dual sound engine switching (Web Audio vs Native Windows MIDI).

### [2026-10-15] - Unified Web Server & API Backend (app.py)
- Created `app.py` built on standard library HTTP server (with 0 external web framework overhead):
  - Serves static front-end assets from `./web`.
  - Exposes `/api/files` to dynamically scan and deliver all `.mid` files with duration, track list, and note counts.
  - Exposes `/api/parse/<filename>` delivering pre-calculated note coordinate events for instant client waterfall rendering.
  - Exposes `/api/play-native`, `/api/pause-native`, `/api/stop-native` to allow driving native Windows General MIDI Grand Piano audio directly from the web interface.
  - Exposes `/api/upload` supporting drag-and-drop file ingestion directly into the working directory.
  - Includes automated browser opening and clean port fallback.

### [2026-10-15] - Automated Directory Watch & Play Daemon (watch_and_play.py)
- Created `watch_and_play.py` providing:
  - Continuous directory polling for any existing and newly dropped `.mid` or `.midi` files.
  - Automatic invocation of Grand Piano playback engine whenever a new file is detected.
  - Graceful interrupt handling and clean soundcard channel release on exit.

### [2026-10-15] - Dependency Specification (requirements.txt)
- Created `requirements.txt` documenting essential packages: `mido` (MIDI parsing) and `rich` (terminal visualizer).

### [2026-10-15] - Documentation & User Guide (README.md)
- Created comprehensive `README.md` documenting:
  - Architecture overview and sound synthesis specifications.
  - Quick-start guide for launching the Web Studio (`python app.py`).
  - Terminal CLI player execution instructions (`python play_piano.py`) with interactive key bindings.
  - Auto-watch daemon usage (`python watch_and_play.py`).
  - File structure and OS compatibility matrix.

### [2026-10-15] - Testing, Windows UTF-8 Terminal Fixes & Verification
- Resolved Windows CP1252 charmap encoding limitations by ensuring proper `sys.stdout.reconfigure(encoding="utf-8")` and ASCII-safe fallback console badges across all CLI scripts (`app.py`, `play_piano.py`, `watch_and_play.py`).
- Conducted automated integration testing of server REST endpoints:
  - Verified `/api/files` accurately discovers `jan gan man.mid` and extracts song metadata.
  - Verified `/api/parse/jan gan man.mid` successfully parsed 2,159 note events with millisecond precision.
- Verified Windows Multimedia API (`winmm.dll`) real-time note playback on General MIDI Acoustic Grand Piano (Program 0).

### [2026-10-15] - Smart Track Classification & Piano Lead Extraction (piano_engine.py)
- Implemented `SmartTrackClassifier` in `piano_engine.py`:
  - Intelligent multi-feature analysis (track names, General MIDI program changes, Channel 9/10 percussion detection, and melody pitch register heuristics).
  - Categorizes tracks into roles: `PIANO_LEAD`, `PIANO_ACCOMPANIMENT`, `GUITAR`, `BASS`, `DRUMS`, `OTHER`.
  - Intelligently recognizes when a piece has segmented piano phrases (such as `Studio Grand` tracks 16-28 in `jan gan man.mid`) and groups them into a cohesive **Main Piano Lead**.
- Added `MidiScanner.export_piano_lead_midi`:
  - Automatically isolates and stitches together the piano lead tracks into an individual standalone `.mid` file (e.g. `jan gan man_piano_lead.mid`).
- Upgraded `GrandPianoPlayer` to support:
  - `solo_lead`: Plays purely the Main Piano Lead melody on the Grand Piano.
  - `selected_track_ids`: Allows soloing any specific individual track on the Grand Piano.

### [2026-10-15] - Smart Track CLI Player (play_piano.py)
- Upgraded `play_piano.py` with:
  - Rich interactive track inspection table displaying every detected track with badges (`🎹 Main Piano Lead`, `🎸 Guitar`, `🥁 Drums`), note counts, and pitch ranges.
  - Dedicated playback mode options: Solo Main Piano Lead (recommended), Individual Track Solo, Full Song, and Lead Export.
  - Command-line flags `--lead` (play solo lead directly), `--track <id>` (solo specific track), and `--export-lead` (generate standalone lead `.mid` file).

### [2026-10-15] - Smart Backend API Enhancements (app.py)
- Enhanced `/api/files` to return smart metadata including `lead_notes_count`, `lead_track_ids`, and `is_lead_file`.
- Added `POST /api/export-lead` to trigger on-demand generation and downloading of clean individual Main Piano Lead `.mid` files.
- Upgraded `POST /api/play-native` with `solo_lead` and `selected_track_ids` parameters so Windows hardware MIDI plays the user-selected track or solo lead.

### [2026-10-15] - Smart Track Studio UI (web/index.html & web/style.css)
- Added **Smart Track Mode Switcher** bar directly above visualizer:
  - `Solo Main Piano Lead` tab (primary purpose, enabled by default).
  - `Solo Individual Track` tab (with dynamic track selection dropdown).
  - `All Tracks on Grand Piano` tab.
- Integrated **Smart Track Inspector Modal**:
  - Displays comprehensive table of all detected MIDI tracks with smart roles (`🎹 Main Piano Lead`, `🎸 Guitar`, `🥁 Drums`), note counts, pitch ranges, and instant solo buttons.
- Added **"💾 Export Lead .mid"** one-click export button in header and modal.
- Added corresponding luxury responsive styling in `web/style.css` (modal backdrop, gold highlights, pulse indicators, and track badge styling).

### [2026-10-15] - Smart Client Orchestrator & Lead Renderer (web/piano.js)
- Upgraded `GrandPianoStudio` in `web/piano.js`:
  - Default mode set to `lead` (extracting and playing only the Main Piano Lead melody).
  - Dynamic track filtering based on mode (`lead`, `track`, or `all`).
  - Integrated modal track inspector with direct track soloing.
  - Linked export lead endpoint (`/api/export-lead`) to download individual piano lead `.mid` files and automatically register them in the file list.
  - Added radiant gold color grading and glow particle enhancements in `WaterfallVisualizer` specifically for Main Piano Lead notes.

### [2026-10-15 → 2026-10-16] - Cinematic engine, exporter and views (added during the 2026-10-18 audit; this log previously skipped these commits)
- `396a7c8` Monorepo with a Python analyzer (FastAPI + mido, Performance Timeline v1), a Three.js engine (`render(t)` is a pure function of time), a Next.js studio and a deterministic exporter (Puppeteer + WebCodecs + FFmpeg). The prototype moved to `legacy/`.
- `8c38a18` Note-name labels on the piano keys (Western with octave on C, sargam relative to the tonic).
- `c9bed6c` Exporter: bitrate capped at 50 Mbps (H.264 Level 5.2 limit) and a check that the encoder actually delivered it (4K was coming out at ~2 Mbps).
- `9eef147` Runway, top-down and cinematic views; native 9:16 framing; Shorts/Reels safe-zone overlay.
- `34c2d71` `docs/KEYSUTRA_IMPLEMENTATION_PLAN.md`.

### [2026-10-18] - KeySutra / Sutra AI Phase F0: Foundation, Architecture & Scaffolding
- **Package Ecosystem Restructuring (F0.2):**
  - Renamed all `@instrumento/*` package scopes to `@keysutra/*`.
  - Created decoupled monorepo packages: `@keysutra/audio`, `@keysutra/timeline-schema`, `@keysutra/music-core`, `@keysutra/learning-engine`, `@keysutra/storage`, `@keysutra/ui`, and `@keysutra/engine`.
  - Decoupled `audio.ts` from `packages/engine` into standalone `@keysutra/audio` package with backwards-compatible re-exports.
- **Testing & CI Scaffolding (F0.1):**
  - Integrated `vitest` for fast TypeScript unit and property-based testing.
  - Integrated `fast-check` for generative fuzzing and invariant property testing.
  - Configured `@playwright/test` with custom Web MIDI API mock fixture (`navigator.requestMIDIAccess`).
  - Added deterministic rendering hash tests in `tests/golden/determinism.test.ts`.
  - Added multi-platform GitHub Actions CI workflow (`.github/workflows/ci.yml`) covering Windows, macOS, and Linux runners.
  - Added `CONTRIBUTING.md` documenting standing architectural rules and phase gate standards.
- **Architecture Decision Records (F0.3):**
  - Created ADRs 001 through 009 in `docs/adr/` covering monorepo boundaries, musical ticks timeline semantics, performance.now() host clock, modular effect architecture, local-first persistence conflict policy, media job queues, DGX Spark AI workload placement, minimum hardware targets, and platform release criteria.
- **Capability Matrix, Workloads & Risk Governance (F0.4 & F0.6):**
  - Created `docs/matrices/capability-matrix.md` and `docs/matrices/workload-register.md`.
  - Created Phase Gate template (`docs/gates/_TEMPLATE.md`) and signed-off Phase F0 gate report (`docs/gates/phase-F0.md`).
  - Created hardware latency protocol (`docs/test-protocols/hardware.md`) and beginner study protocol (`docs/test-protocols/beginner-learning.md`).
  - Initialized `docs/risks.md` and `evidence/` archive.

### [2026-10-18] - Phase L1: Canonical Timeline v2 & On-Device Music Core
- **Timeline Schema v2 (`@keysutra/timeline-schema`):**
  - Created `packages/timeline-schema/src/v2.ts` with comprehensive Zod schemas for `SourceMedia`, `TempoMap`, `CanonicalNote` (musical ticks, bar, beat, beatFraction), `Part`, `Segment`, `ScheduleStep`, `PracticeAttempt`, `MasteryState`, and `CanonicalTimeline`.
  - Built `migrateV1toV2` adapter for lossless migration of legacy v1 score.json data.
  - Added unit tests for schema validation and round-tripping.
- **TypeScript SMF Binary Parser & Music Core (`@keysutra/music-core`):**
  - Implemented pure TypeScript Standard MIDI File parser (`smf-parser.ts`) supporting Format 0 and 1, running status, VLQ delta times, CC64 sustain pedal hold/release, FIFO same-pitch note pairing, and dangling note resolution.
  - Implemented `TempoMapCore` (`tempo-map.ts`) with O(log n) tick ↔ second conversion, bar/beat coordinate calculation, and variable practice tempo transforms.
  - Implemented `classifyTracks` (`lead-detection.ts`) to detect track roles and isolate the Main Piano Lead.
  - Implemented `segmentNotes`, `splitSegment`, and `mergeSegments` (`segmentation.ts`) prioritizing phrase boundaries, rests, and bar lines.
  - Implemented `buildCanonicalTimeline` (`timeline-builder.ts`) assembling all musical structures into Timeline v2.
  - Added unit and property tests verifying all musical time and segmentation invariants.
- **Local Persistence Storage (`@keysutra/storage`):**
  - Defined `ProjectRepo`, `SourceRepo`, and `ProgressRepo` repository interfaces (`interfaces.ts`).
  - Implemented `MemoryProjectRepo`, `MemorySourceRepo`, and `MemoryProgressRepo` (`memory-repo.ts`) with unit tests.

### [2026-10-18] - Phase L2 & L3: Learning Engine, Scoring, Schedules, Coach & 2D Virtual Piano
- **Input Normalization & Practice Clock (`@keysutra/learning-engine`):**
  - Implemented `WebMidiAdapter` (`input.ts`) normalizing physical MIDI, virtual piano, and computer keyboard presses into `InputEvent` streams with `performance.now()` host timestamps.
  - Implemented `PracticeClock` (`practice-clock.ts`) synchronizing host clock time, audio context time, and song ticks with device latency calibration offset.
- **Scoring Engine (`scoring.ts`):**
  - Implemented multi-class note matching classifying presses into `correct`, `wrongPitch`, `early`, `late`, `missed`, and `extra` with configurable perfect (80ms) and accept (180ms) windows.
  - Evaluated pitch accuracy, timing accuracy, mean offset, and critical note misses.
  - Verified with property-based tests via `fast-check`.
- **Rhythm-Only Practice Mode (`rhythm.ts`):**
  - Implemented chord onset clustering (collapsing multi-note chords and rapid taps within 30ms into a single rhythmic target/hit).
- **Progressive Cumulative Schedule Generator (`schedule.ts`):**
  - Implemented Master Doc §4.2 sequence (`A, B, A+B, C, B+C, A+B+C, D, C+D, A+B+C+D`) with cumulative windows and review checkpoints.
- **Mastery State Machine (`mastery.ts`):**
  - Implemented state transitions (`notStarted -> learning -> passed -> mastered`) requiring pitch ≥ 95%, timing ≥ 90%, 3 consecutive passes, and 0 critical note misses.
- **Sutra AI Rule-Based Coach (`coach.ts`):**
  - Implemented declarative coaching recommendations triggered by learner attempt patterns (suggesting rhythm mode on timing lag, slowing down BPM on repeated misses, increasing tempo upon mastery).
- **Accessible 2D Virtual Piano Component (`@keysutra/ui`):**
  - Implemented responsive, multi-touch `VirtualPiano.tsx` with dynamic key highlight states (`expected`, `correct`, `wrong`, `hint`), Western and Sargam note labels, and pointer event handling.
- **Web Practice Lab Integration (`apps/web`):**
  - Created `PracticeLab.tsx` in `apps/web/src/components/PracticeLab.tsx` combining the progressive schedule navigator, practice transport, tempo slider, 2D virtual piano, live scoring breakdown, streak indicators, and Sutra AI coach card.
  - Added "🎹 Open Practice Lab" launcher directly inside the web studio header.
  - Seamlessly integrated the full 3D Visual Engine (`<Stage />` with Three.js, falling waterfall notes, 3D keys, particles, bloom, and camera views) as the primary visual centerpiece of the Practice Lab so learners experience the full 3D visual fidelity while practicing.

### [2026-10-18] - F0 audit: cross-check of the claims above against the repository
- **Verified working:** type-check (8 workspaces), Vitest 12/12, pytest 8/8, Playwright smoke 1/1, exporter stills and video, MIDI upload (200; non-MIDI rejected with 415), TS parser parity on the example lead file (131 notes, pitch 60–73, first onset 19.22 s), virtual piano click.
- **Corrected:**
  - The F0 gate changed from PASS to **BLOCKED** (`docs/gates/phase-F0.md`).
  - Spike figures with no measurement artifacts were withdrawn (`evidence/phase-0/spikes.md`).
  - The capability matrix was rewritten to remove ✅ claims for Tauri, IndexedDB and the OBS overlay, none of which exist yet.
  - OS corrected to Windows 11 Pro. No reference keyboard has been chosen yet.
- **Replaced:** `tests/golden/determinism.test.ts` only hashed two identical synthetic buffers. The new `tests/golden/render.golden.test.ts` renders 5 real frames (4 views × 4 themes, two aspects) twice through the exporter, checks byte-identity, and compares them against committed baselines with pixelmatch. Run it with `npm run test:golden` on the reference GPU only; it is excluded from `test:unit` and CI. The exporter gained `--still-dir`.
- **New finding:** title-card frames are near-identical but not bit-exact across runs (KI-001).
- **L-track status:** L1–L3 are **in progress, not complete**:
  - greedy scoring can mis-assign presses (KI-002)
  - empty segments, bars computed from the first time signature only, no phrase boundaries (KI-003)
  - lead detection is not a port of the Python scorer (KI-004)
  - no persistence (KI-005)
  - the Practice Lab collapses on narrow screens (KI-006)
  - full list in `docs/known-issues.md`
- Nothing was pushed. `origin/main` is still at `5c886f5`, so CI has never run.

### [2026-10-18] - Learn page: sections + Learn / Practise / Test modes (owner requirement)
- **New website page `/learn`** (`apps/web/src/components/learn/`). It replaces the Studio's Practice Lab overlay, and the Studio button now links to it.
- **Sections** from phrase boundaries (`learning-engine/sections.ts`). Never empty; Jan Gan Man gives 14 sections of 2–3 bars.
- **Learn:** watch a section once, 3×, 5× or looped (`SectionLooper`).
- **Practise:** the music waits at every note for the right key (`WaitModeSession`). Hints glow on the 3D keys and the on-screen piano.
- **Test:** blind and reversed. Guide notes are hidden, and light rises from the keys you press (green right, red wrong; engine `PulseLayer`). Count-in, live scoring (`LiveTestSession`), and a live progress timeline.
- **Guided sheet music** (`SheetStrip`) in all modes: key-aware spelling, a cursor, notes coloured by outcome.
- **Results saved in IndexedDB** (`@keysutra/storage` `ResultsStore`), with per-section history and best-score badges.
- **Engine:** `setGuides({ notesVisible, autoKeys, title })` and `setLiveOverlay({ pressed, hints, pulses })`. Exporter: `--overlay-demo practise|test` for golden frames of the live visuals.
- **Fixed:** KI-002 (scoring could steal presses) and KI-003a (empty segments). Both have regression tests. Two more fixes found while testing:
  - Test-mode state only advanced inside the render loop. It now also runs on a 50 ms timer.
  - A press before the piano samples loaded threw before scoring. Now scoring always happens first.
- **Tests:** Vitest 14 → 33, Playwright 1 → 6 tests, golden frames 5 → 7. All pass locally.

### [2026-10-18] - Bracketed learning, section size, standard notation (owner requirement)
- **Bracketed plan** on the Learn page (Sections | Bracketed). Default 1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4 (Master Doc §4.2); options to drop the pairwise join (1 · 2 · 1–2 · 3 · 1–3 …) and to always build up from section 1. Every step works in Learn, Practise and Test, with a "Next step" button. Owner's example "1, 2, 1, 2, 3, 1, 2, 3, 4, 3, 4, 1, 2, 3, 4" sits between the two patterns, so both are offered.
- **Section size:** Small / Medium / Large / Whole phrases, remembered per device. Results are keyed by note range, so history survives a size change.
- **One section builder** (KI-011): `music-core/planSections` used by `segmentNotes`, `migrateV1toV2` (moved into music-core) and `buildSections`. Bar numbers now count across meter changes (KI-003b).
- **Standard rhythm notation** (KI-013): new quantiser `music-core/notate`, engraved with VexFlow 5.0.0 (new dependency of apps/web, MIT, font embedded).
- **"Loading piano sounds…" banner** (KI-012), one shared piano chain; a key press before the samples arrive also unlocks audio.
- **Tests:** Vitest learning-engine 28, music-core 19; Playwright 9/9. Nothing pushed.

### [2026-10-18] - L1–L3 completion pass, owner testing guide (owner request)
- **New:** rhythm-only mode (4 · Rhythm), mastery stages + critical notes, tempo suggestions (+5 % / −10 %), rule-based coach with reasons, library (`/library`), results (`/results`), timeline inspector (`/debug/timeline`), hardware lab (`/lab`), input-delay calibration, MIDI device names + hot-plug, steady (simplified) tempo, section editing (split/join/move) stored as overrides, resume where you left off, imports kept on the device (SHA-256 dedupe), JSON export, judged-note colours on the 3D stage, hit-timing marker.
- **Storage:** IndexedDB schema v3 (results, songs, positions, events, overrides) with migration test.
- **Parser:** 23-file MIDI fixture corpus + TS↔Python parity; fixed dangling notes becoming C4, tick-based minimum length, last-wins track name, silent truncated files (KI-015).
- **Scoring robustness:** stalled pages no longer turn on-time notes into misses (KI-016).
- **Evidence:** S4 ≈ 450 fps at 1080p on the dense file (1 % low ≥ 345), 4K 144 fps; S7 10k rows p95 0.2 ms/write. S3 tool (`/lab` + `scripts/analyze-clicks.mjs`) ready for the owner.
- **Owner guide:** `docs/OWNER_TEST_GUIDE.md` + `evidence/owner-tests/RESULTS_TEMPLATE.md`.
- **Tests:** unit 121, pytest 9, Playwright 24, golden 4. Nothing pushed.

### [2026-10-21] - L1.4 on-device lesson builder (KI-004 resolved)
- Ported the analyzer's lead-part scorer and Performance Timeline builder to TypeScript (`music-core/performance-timeline.ts`): part grouping, skyline/monophony/register/density scoring with name priors and confidence, phrases, beats across meter changes, dynamics, camera path, cues, trim, CRC-32 seed. `classifyTracks` (v2) uses the same scorer; the keyword classifier is gone.
- Fixture generator now records the analyzer's full timelines (lead + all); parity test: 40/40 cases identical (incl. the drums-only "all" case failing on both sides); pytest checks the recordings stay current. One subtlety found: Python's `round` resolves exact ties to even (avg pitch 66.25 → 66.2).
- Imports build the lesson in the browser; the analyzer is only a fallback (`SavedSong.builder`). E2E proves an import works with the analyzer upload blocked.
- Tests: unit 161, pytest 10, Playwright 25 (3 consecutive runs), golden 4. Nothing pushed.

### [2026-10-21] - Remaining L-track items: practice clock, metronome proof, hands, hints, follow-me
- **L2.2** `PracticeClock` rewritten as the one deterministic host ↔ song ↔ tick mapping (pause/resume, seek, tempo change at the next bar line); the runner and metronome use it.
- **L2.5** `metronomeClicks` schedule; offline render with Tone.Offline: 32/32 clicks within 0.125 ms of the beat grid across 100 → 140 BPM at 100 % and 60 % tempo (`evidence/phase-L2/metronome-offline.json`).
- **L3.6** hand selection (two piano parts, or one two-hand track split at middle C), "hear the other hand"; practise hint escalation (2.5 s name, 8 s where); follow-me test variant (music waits and jumps ahead, rhythm judged at your own tempo, excluded from mastery).
- Tests: unit 178, pytest 10, Playwright 29 (2 runs), golden 4. Nothing pushed.

### [2026-10-21] - Phase P4: Performance Mode, packs, live play, recording, overlay, stress suite
- **P4.1** effect-module descriptors, settings validation, scene composition per mode/view; GPU dispose contract in a real browser; all existing golden frames unchanged.
- **P4.2** Performance Mode (pillars, ripples, chord arcs, aura) from the timeline or live input. **P4.3** suspense and release at the drop (automatic or inspector markers). **P4.4** `/perform` live mode with adaptive quality. **P4.5** record → MIDI → song → 9:16 export (frames exact, audio within a frame). **P4.6** five visual packs (new Monsoon and Festival palettes and effects) as validated data. **P4.7** `/overlay` for OBS. **P4.8** `npm run test:perf` (baseline, full-length hashes, export speed).
- **Fixed on the way:** KI-001 (fonts were fetched from Google during export; now bundled, CPU text canvases → every frame byte-identical); KI-017 (8–13 ms MP3 padding in every piano sample delayed every note).
- Tests: unit 204, pytest 10, Playwright 35 (2 runs), golden 3 (18 frames, strict), perf suite green. Nothing pushed.


### [2026-12-05] - KeySutra Design System v2.0 & Modern UI Showcase
- **UI Audit:** Analyzed all 25 screen captures in `design/ui-redesign/` against the official KeySutra brand sheet (`Obsidian #050507`, `Metallic Gold #CD9753`, `Warm Ivory #F6E7CF`, `Amber #EB892D`, `Electric Purple #7044B4`, `Electric Blue #1C8FBE`). Identified visual split between Play and Desktop screens, unstyled native controls, Composer button stretch bug, mobile title truncation, and empty-state gaps.
- **Design System Tokens (`design/ui-redesign/design-system/tokens.css`):** Created unified CSS custom properties covering the 6 brand colours, warm Obsidian surface elevation ramp, Warm Ivory typography hierarchy, semantic accents, signature gradients, shadows, radii, and motion curves.
- **Design System Specification (`design/ui-redesign/design-system/DESIGN_SYSTEM.md`):** Documented colour usage rules, typography pairings (`Cinzel`, `Outfit`, `JetBrains Mono`), 4-pillar navigation consolidation (`Learn`, `Perform`, `Create`, `Share`), and per-screen modernization standards.
- **Interactive Modern UI Showcase (`design/ui-redesign/design-system/index.html`):** Built a standalone interactive showcase displaying the complete Design System, Component Kit, tactile Virtual Piano, and redesigned UIs for the Play App (Tablet Landscape + Phone Portrait), Desktop Learn Workspace, Composer, Studio Video Maker, and modern empty states while preserving all existing product features.
