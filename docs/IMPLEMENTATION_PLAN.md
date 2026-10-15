# AI Instrumento — Cinematic MIDI-to-Piano-Tutorial Engine

## Status (2026-10-15)

**Built and verified:** milestones 1–5. These cover the analyzer and its tests, the engine with every visual layer, the real-time studio and the WebCodecs exporter. The exporter's output is `out/jan_gan_man_aurora_16x9_1080p60.mp4`: H.264 1080p60 at 18 Mbps plus AAC, 71.58 s, with the first audio onset within one frame of the visual impact.

**Deviations from the plan below:**
- **npm workspaces instead of pnpm.** pnpm is not installed on the dev machine.
- **Offline audio uses `Tone.Offline` in the headless page instead of FluidSynth.** The exported audio uses the exact Salamander sampler and reverb chain as the live player, and avoids the native FluidSynth DLL on Windows. FFmpeg's `loudnorm` handles the −14 LUFS normalisation.
- **ACES tone mapping instead of AgX.** AgX desaturated the neon palette to pastel.
- **No supersampling, SMAA or lens dirt.** The composer uses 4× MSAA instead.
- **The exporter bundles its own render page with esbuild and serves it itself.** It does not need the Next.js server running.

**Still open (milestone 6 and beyond):**
- Golden-frame `pixelmatch` regression suite. The `--still` mode already exists.
- A hand-split fallback (pitch split with hysteresis) for single-track two-hand MIDI.
- Planar reflections of the notes on the fallboard.
- A GPU-tier detector for automatic quality.
- ProRes 4444 alpha output.
- A job queue for concurrent exports. Exports currently share `.cache/export`, so run one at a time.

## Context

Today the repo (`E:\Ventures\AI_Instrumento`) is a working prototype: Python (`mido`) parses MIDI and picks the "Main Piano Lead" (`piano_engine.py:136-363`). A plain-JS page draws a Canvas-2D waterfall (`web/piano.js:269-340`) and plays a home-made oscillator synth (`web/piano.js:7-137`). It has no WebGL, no bloom or particles, and no video export. The animation clock is `requestAnimationFrame` deltas, which nothing ties to the audio, so it drifts and can't be reproduced frame by frame.

The goal is a motion-graphics engine that turns any MIDI into a stunning, perfectly synced piano tutorial video. It needs two modes: a real-time web player for previewing and a deterministic offline exporter.

### What the example MIDI tells us (`jan gan man_piano_lead.mid`)
| Fact | Value | Design consequence |
|---|---|---|
| Notes | 131, monophonic (no chords), shortest gap 0.255 s | Each note can get a big, individual "hero" impact |
| Pitch range | **MIDI 60–73 (C4–C#5), only 14 semitones** | A fixed 88-key view would leave ~85% of the screen empty. **We need a dynamic camera that frames the active range.** |
| Tempo / key | 100 BPM (600000 µs), 4/4, key signature C# / D♭ major | Beat grid lines and a key-aware colour palette |
| Velocity | 28–127, mean 96 | Velocity drives brightness, width, particle count and flare |
| Duration | 0.12–2.74 s, median 0.32 s | Long notes need a sustained "ember stream" |
| Timeline | **First note at 19.2 s**, ends ~84 s | Trim the leading silence automatically, or fill it with an intro/title sequence |

### Key improvements over the proposed stack
1. **Render is a pure function of time.** Every frame is `render(t)`, with no state carried over from earlier frames. Particles move along closed-form paths in the vertex shader, computed from `(spawnTime, seed, t)`. That makes the live player and the exporter look identical pixel for pixel, and seeking is free.
2. **Python precomputes a "Performance Timeline"** (`score.json`): notes, beats, phrases, dynamics, a camera path and effect cues. The browser plays it back without making decisions, so all the intelligence lives in testable Python.
3. **Export uses WebCodecs, not screenshots.** Headless Chrome encodes frames in the page with `VideoEncoder` and streams the chunks out. This is about 10× faster than Puppeteer PNG screenshots. The PNG-to-FFmpeg pipe stays as a fallback.
4. **Audio clock is the master** in real time. Notes are scheduled ahead on the `AudioContext`, and visuals read `audioCtx.currentTime`, so there is zero drift. Offline audio is rendered sample-accurately (FluidSynth plus a grand-piano soundfont) and muxed in with FFmpeg.
5. **Adaptive cinematic camera.** A smoothed window that zooms to the playing range, plus a subtle 3D tilt and dolly that follows phrases.
6. **Better lead extraction.** The current classifier only matches keywords. Add a melody/skyline scoring pass and handle overlapping same-pitch notes and the sustain pedal (CC64).

---

## Architecture

```
apps/
  web/                 Next.js 15 (App Router) – studio UI + /player + /render (headless route)
packages/
  engine/              Framework-agnostic TypeScript + Three.js renderer  (render(t) API)
  timeline-schema/     Zod schema + TS types for score.json (shared contract)
services/
  analyzer/            Python 3.11 FastAPI – MIDI parse, lead extraction, timeline build, audio render
  exporter/            Node + Puppeteer + FFmpeg orchestrator (job queue, progress)
legacy/                current app.py / piano_engine.py / web/ moved here, kept runnable
```
Package manager: pnpm workspaces. Python uses `uv`. The existing `piano_engine.py` logic (classifier, export) gets ported into `services/analyzer` rather than rewritten.

### Data contract: `score.json` (versioned)
```ts
{ version: 1, meta: {title, durationSec, bpm, timeSig, key, trimStart, trimEnd},
  notes:  [{id, pitch, start, end, velocity, hand?: 'L'|'R', role, phraseId}],
  beats:  [{t, bar, beat}],            // from tempo map
  phrases:[{id, start, end, peakVelocity}],
  camera: [{t, centerPitch, spanSemitones, tilt, dolly}],   // keyframes, pre-smoothed
  cues:   [{t, kind:'flare'|'shockwave'|'phraseStart'|'climax', intensity}],
  palette:{name, stops[]}, seed }
```

---

## Phase 1: Analyzer service (Python)
Files: `services/analyzer/{main.py, midi_parse.py, lead.py, timeline.py, audio.py}`
- **Parse** (port of `MidiScanner.parse_file`, `piano_engine.py:206`):
  - Precompute the tempo map once and convert ticks with a cumulative O(log n) lookup.
  - Track **same-pitch overlaps with a FIFO stack** per pitch. The current dictionary overwrites them.
  - Apply **sustain pedal CC64** to visual length, keeping the key-up time as well.
  - Take the duration from the last note-off rather than `mid.length`.
- **Lead extraction** (`lead.py`): keep `SmartTrackClassifier` as a prior. Add a score built from:
  - skyline/melody ratio (how often the track holds the top voice)
  - monophony
  - pitch-range centroid
  - rhythmic density
  - name prior
  The highest-scoring track is the lead, and confidence actually ranks the tracks. Hand split: lead and accompaniment by role. A pitch split with hysteresis is the fallback.
- **Timeline builder** (`timeline.py`):
  - beats and bars from the tempo map
  - phrases: a gap of more than 1.5 beats, or a long note followed by a rest
  - dynamics envelope (smoothed velocity)
  - **camera path**: for each 0.25 s step, take the pitch range of notes in the next 2.5 s, pad it by 3 semitones, set the minimum span to 15 white keys, then run a critically-damped smoothing pass. Snap the edges to white keys.
  - cues: velocity ≥110 gives a flare, and a phrase's peak note gives a shockwave
  - silence trim: if the first note is more than 3 s in, start 2 s before it
- **Audio render** (`audio.py`): `pyfluidsynth` plus the Salamander Grand Piano SF2 renders the timeline to a 48 kHz WAV, normalised to −14 LUFS with `pyloudnorm`.
- **API** (FastAPI, replacing `http.server` in `app.py` and fixing its path-traversal and upload bugs):
  - `POST /scores` (upload) → id
  - `GET /scores/{id}/timeline`
  - `GET /scores/{id}/audio.wav`
  - `POST /scores/{id}/lead.mid`
- Tests: `pytest` golden tests on `jan gan man_piano_lead.mid`. Expect 131 notes, range 60–73, first note at 19.22 s and 100 BPM.

## Phase 2: Render engine (`packages/engine`, TypeScript + Three.js r16x)
Public API:
```ts
createEngine(canvas, {width, height, dpr, theme})
engine.load(timeline); engine.render(tSec); engine.resize(); engine.dispose()
```
Same code path for player and exporter; no `Date.now`, no `Math.random` (seeded PCG hash only).

**Scene layers (back → front):**
1. **Backdrop**: a deep-indigo-to-black radial gradient with slow domain-warped FBM nebula (shader, time-driven). Volumetric **god rays** rise from the impact line, and their intensity follows the dynamics envelope.
2. **Beat grid**: faint lines per bar and per beat scrolling with the notes, plus dashed octave guides on every C.
3. **Note blocks**: a single `InstancedMesh`, so drawing costs one draw call.
   - The fragment shader draws an SDF rounded rectangle with:
     - a bright emissive core
     - a soft outer halo
     - an inner flowing "liquid light" noise
     - a top-edge specular highlight
   - Velocity sets HDR brightness (1.5–6.0) and width (88–100% of the key).
   - Colour comes from the theme palette by pitch class or hand.
   - Notes **ignite** as they cross the horizon (brightness ramps to 8+ HDR) and leave a short motion-blurred tail.
4. **Impact horizon**: a thin HDR line with a heat-shimmer refraction band. It brightens locally under every active note. **Shockwave ripples** spread sideways on cue (expanding SDF ring, time-analytic).
5. **Particles**: GPU instanced, stateless. Each burst is `{origin, t0, seed, count ∝ velocity}`, and the vertex shader computes position from gravity, drag, curl-noise drift and an age-based fade. There are three types:
   - sparks: streaked along velocity, short life
   - embers: slow-rising and flickering, continuous while a note sustains
   - bokeh dust: large, soft and low-alpha
   Burst lists are precomputed from the timeline, and only bursts with `t0 ≤ t < t0+life` are drawn.
6. **3D keyboard**: procedural beveled key geometry with a PBR glossy black/ivory material.
   - Pressed keys **rotate about their rear hinge** with eased depression.
   - Pressed keys light up with the note's colour (emissive), and that light bleeds into the bloom.
   - A mirrored reflection of the falling notes appears on the glossy fallboard (planar reflection at half resolution).
   - Optional note-name and sargam (Sa Re Ga) labels on keys for tutorial mode.
7. **Camera**: perspective at roughly a 12° tilt. The x-centre and zoom are sampled from `timeline.camera` (cubic interpolation), with a gentle dolly-in on phrase starts and a micro shake on climax cues (seeded noise).

**Post-processing** (pmndrs `postprocessing`, HalfFloat HDR targets):
- selective **Bloom** (mipmap blur, luminance threshold ~1.0, so only emissive parts glow)
- **AgX tone mapping**
- subtle chromatic aberration at the frame edges
- a lens-dirt texture driven by bloom
- film grain (time-seeded)
- vignette
- **SMAA**
For export quality the frame is rendered at 1.5× and downsampled.

**Themes** (JSON presets):
- *Aurora* (teal → violet, the default)
- *Royal Gold* (continuity with the current look)
- *Tiranga* (saffron, white and green, a tasteful option suited to the Jana Gana Mana demo)
- *Neon Synthwave*
- *Minimal Mono* (high-contrast tutorial)

**Intro and outro**: a title card (song name, key, tempo) assembles from particles during the trimmed lead-in. A final chord bloom then fades out.

## Phase 3: Real-time player (`apps/web`)
- `/studio`: upload a MIDI, pick tracks (the lead is preselected), choose a theme and an aspect ratio (16:9, 9:16 Shorts, 1:1), then preview.
- **Audio**: Tone.js `Sampler` with Salamander Grand samples (16 velocity layers), routed through a convolution reverb. A 100 ms lookahead scheduler queues notes on `Tone.Transport`. The visual time is read from the audio clock in the `rAF` loop: `t = transport.seconds`.
- Scrubbing, loop-a-section, 0.25×–1.5× speed (audio follows), and a hand mute for practice.
- Graceful degradation: if the GPU tier is low (`detect-gpu`), cut particle count and bloom resolution.

## Phase 4: Deterministic offline exporter (`services/exporter`)
- The `/render?job=…` route loads the engine without UI and exposes `window.__engine` with `render(t)`.
- Puppeteer launches headless Chrome with `--use-angle=d3d11` / `--enable-gpu` for a GPU on Windows, or `swiftshader` in CI.
- **Primary path**:
  - In the page, a loop runs: for `f in 0..N`, call `render(f/fps)`, build `new VideoFrame(canvas, {timestamp})`, then `VideoEncoder.encode`. It uses H.264 High / HEVC at 30–60 Mbps, 4K60 capable.
  - The encoded chunks are sent to Node over `exposeFunction` and muxed with `mp4-muxer`.
- **Fallback**: `canvas.toBlob('png')` is sent to an FFmpeg stdin `image2pipe`, encoded with `libx264 -crf 14 -preset slow`.
- **Mux audio**: `ffmpeg -i video.mp4 -i audio.wav -c:v copy -c:a aac -b:a 320k -shortest out.mp4`. The audio comes from Phase 1 and is aligned with the same trim offset.
- Job queue: run in-process first (BullMQ later). Progress streams to the UI over SSE.
- Outputs: 1080p60 and 4K60 MP4. Optional ProRes 4444 with alpha for editors.

## Phase 5: Polish and QA
- Visual regression: render frames at fixed times (e.g. t = 20.4, 45.0, 70.0 s) and compare them to golden PNGs with `pixelmatch`. Determinism is checked by rendering the same frame twice and requiring identical bytes.
- Perf budget: 60 fps at 1440p on a mid-range GPU, under 1.5 ms CPU per frame, and 1 draw call each for notes, particles and keys.
- Sync test: the exporter frame index for each note start is checked against `round(start*fps)` (±0 frames).

---

## Milestones
1. Monorepo plus analyzer port and golden tests, with the legacy app moved to `legacy/`.
2. Engine MVP: instanced notes, horizon, flat keyboard, bloom, `render(t)`.
3. The stunning layer: 3D keys, stateless particles, shockwaves, backdrop, camera path, themes.
4. Real-time player with Tone.js sampler and audio-clock sync.
5. Exporter (WebCodecs plus FFmpeg mux) producing `jan_gan_man_4k.mp4`.
6. QA harness and the intro/outro title sequence.

## Verification
- `uv run pytest services/analyzer`: the timeline for the example MIDI matches the known facts (131 notes, C4–C#5, 100 BPM, trim start ≈17.2 s).
- `pnpm dev`: open `/studio`, load `jan gan man_piano_lead.mid`, and check in the browser pane:
  - the camera frames C4–C#5
  - each note hit fires sparks and lights its key
  - scrubbing stays in sync
- `pnpm export --file "jan gan man_piano_lead.mid" --res 1080p --fps 60`: inspect with `ffprobe` (duration ≈ trimmed length, 60 fps). Spot-check that audio onsets line up with flashes (frame-step in a player).
- Determinism: render frame 1500 twice, then hash-compare.

## Defaults assumed (open to change)
- Keep Python for analysis and audio. Next.js is the UI. The current app moves to `legacy/` rather than being deleted.
- The default theme is *Aurora*. *Tiranga* ships as an option for this demo.
- Salamander Grand Piano (CC-BY) samples and soundfont. No trademarked branding (drop "STEINWAY & SONS" from the UI).
