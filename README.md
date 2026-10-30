# AI Instrumento — Cinematic MIDI → Piano Tutorial Engine

Turns any MIDI file into a stunning, frame-exact piano tutorial video: glowing falling notes,
an HDR impact horizon, GPU particle bursts, a 3D grand keyboard and a cinematic camera that frames
the music, rendered live in the browser **or** offline, frame by frame, to MP4.

```
MIDI ─▶ analyzer (Python) ─▶ Performance Timeline (score.json)
                                   │
              ┌────────────────────┴────────────────────┐
              ▼                                         ▼
   Studio (Next.js, real time)                Exporter (Puppeteer, offline)
   engine.render(audioClock)                  engine.render(frame / fps)
   Tone.js Salamander piano                   WebCodecs H.264 + Tone.Offline audio
                                              ─▶ FFmpeg mux ─▶ out/*.mp4
```

The renderer is a **pure function of song time** (`engine.render(t)`): no per-frame state, no
`Math.random`, no wall clock. The live player and the exporter therefore produce identical images,
and seeking is free.

## Quick start

Requirements: Node 20+, Python 3.11 with [`uv`](https://docs.astral.sh/uv/), FFmpeg on `PATH`,
and Chrome or Edge (used headless for export).

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. The studio loads the bundled example, `examples/jan gan man_piano_lead.mid`.
Press **Space** to play. Drop any `.mid` file onto the page to analyse it.

### Learn a song: http://localhost:3000/learn

Pick a song, pick a **section** (built from the music's phrases), then work through three modes. **Section size** sets how many notes a section holds (Small ≈4–8, Medium ≈6–16, Large ≈10–28, or whole phrases). Switch to **Bracketed** to follow a build-up plan, 1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4 …, where each step (one section or a joined range) works in all three modes; untick "Join each new section to the one before" for 1 · 2 · 1–2 · 3 · 1–3 …

| Mode | What happens |
|---|---|
| **1 · Learn** | Watch and listen. The section plays with guide strips and lit keys, once, 3×, 5× or on a continuous loop, at any tempo from 25% to 125%. |
| **2 · Practise** | The music waits for you. Each note stops at the keys until you press the right key (it breathes on the keyboard). Wrong keys are counted; the music never skips ahead. |
| **3 · Test** | No guide lights. After a 4-beat count-in you play from the sheet music in time. Light rises out of the keys you press (green for right, red for wrong), and a live timeline counts right, wrong and missed notes. |

Play with a MIDI keyboard (Chrome/Edge), the on-screen piano, or your computer keys: A–K are white keys, W E T Y U are black keys, and Space starts or stops. Results are saved on this device (IndexedDB) and show up as history and best-score badges per section or step. The sheet music is standard notation (Look → Sheet music switches to the time strip). On the first visit a banner shows while the piano sounds download.

### Library, results, inspector and lab
- **http://localhost:3000/library**: your songs (examples and imports kept on this device), progress per song, *Continue where you left off*, export of all learning data (JSON).
- **Results** (link on the Learn page): mastery per section, timing histogram with early/late bias, accuracy over time, attempts, the recommended next step.
- **Arrangement suggestions** (in *Inspect*, after analysing): guitar / keys / bass / drum parts in a ballad, pop, fingerstyle or rock style from the song's chords and sections; edit them, download a multi-track MIDI file, or keep the result as a new song.
- **Hub and Play** (`npm run hub`): this computer renders every song's video once; phones and laptops on the same network open `http://keysutra.local/play` (with an access code) to watch, loop, slow down and practise (the video waits for each key), and can keep songs on the device. See [docs/setup/HUB.md](docs/setup/HUB.md).
- **Lyrics** (in *Inspect*): import an LRC file or paste the words, drag lines onto bars or tap-sync them while the song plays; Learn and the Studio show a karaoke line, and the video export can include it. Lyrics are kept on beats, so they follow any practice tempo.
- **Inspect** (link on the Learn page): piano roll with bar/beat grid, tempo lane, sections (automatic vs. edited) and a note table, plus the **Song analysis** panel: key, metre, chords per bar, sections, repeated figures, mood and possible raga influences, each with how sure it is; accept, edit, reject or revert anything (kept across re-analysis). What it can and cannot infer: [`docs/analysis-limitations.md`](docs/analysis-limitations.md).
- **http://localhost:3000/lessons**: build a lesson for a student (steps on the piano roll, instructions per step, pass rules, tempo, key notes), keep it on this device, share it as one file; *Try it in Learn* plays it.
- **Guitar / drum videos**: `npm run export -- --file song.mid --instrument guitar|drums` (or *Video of* in the export panel): the tab + fretboard or the acoustic drum kit view, with that instrument's sound.
- **Tests when port 3000 is busy**: `WEB_PORT=3456 npx playwright test` runs the web app on another port.
- **Windows desktop app**: `npm run build -w @keysutra/desktop` → `apps/desktop/src-tauri/target/release/bundle/nsis/KeySutra_0.1.0_x64-setup.exe` (unsigned); see `apps/desktop/README.md`. **Android, iPhone/iPad, Mac, signing, updates and the transcription model:** install-and-run guides in [`docs/setup/`](docs/setup/README.md).
- **http://localhost:3000/teach**: classes — teachers share courses (share links) and make classes with a join code; students join and choose to share their progress; the teacher's progress dashboard (needs `npm run dev:api`).
- **Remote worker (DGX)**: `uv run --project services/api python -m api.worker --api http://127.0.0.1:8100 --name dgx --token <secret>` with `KEYSUTRA_WORKER_TOKENS=dgx:<secret>` set on the API; jobs fall back to the API's own worker when no remote worker is up.
- **Guitar and drums**: in Learn, switch the stage to **Guitar** (tab highway + fretboard) or **Drums** (kit lanes + drum kit) — works with a MIDI guitar and an e-drum kit; on /perform choose the instrument you play.
- **http://localhost:3000/compose**: from a song you played (or any MIDI): tempo, key, metre and named sections, then chords per section, guitar chord boxes and tabs, bass, drum beats and fills; play it with mute / solo, edit the drum grid, download MIDI or the chords and tabs.
- **http://localhost:3000/media**: import a recording (MP3, WAV, M4A, MP4) of a song: waveform, section marks, tap-tempo beat grid, align it to a MIDI song and play the notes along. Decoded in the browser; nothing is uploaded.
- **http://localhost:3000/sync**: optional sync between your devices through the local sync server (`npm run dev:api`, port 8100): what stays where, consent, conflicts you settle yourself, delete your server data. Off by default.
- **http://localhost:3000/insights**: your own practice and export numbers, worked out on this device (switch off and delete any time).
- **http://localhost:3000/privacy**: what stays where, music rights, licences, accessibility (motion), feedback report, delete everything on this device.
- **http://localhost:3000/lab**: hardware test bench (MIDI monitor, latency flash, click generator) for the owner tests in [`docs/OWNER_TEST_GUIDE.md`](docs/OWNER_TEST_GUIDE.md).

Above the Learn stage you can switch the view (*Player · falling*, *Player · runway*, *Top-down*) and how much keyboard is shown (*All 88 keys* by default, fitted to any screen shape). The Learn page also has **4 · Rhythm** (timing only, any key), mastery stages with the **Sutra coach** (each suggestion with its reason, how sure it is and the evidence under *Why?*; specific progress notes such as "timing improved from 72 % to 88 %"), tempo suggestions, a steady-tempo option, section editing (split / join / move), **Section size → Song form** (practice sections follow your reviewed song sections) and input-delay calibration.

### Perform, packs and the stream overlay
- **http://localhost:3000/perform**: play live (MIDI keyboard, on-screen piano or computer keys) and the light comes from what you play — no song needed. **● Record** a take, keep it as a song, export it as a 9:16 / 1:1 / 16:9 video.
- **Studio → Mode → Performance**: the same light show driven by any song, with a build-up and burst at the song's drop (place your own drop markers in *Inspect*, or review the song sections there and the drop lands where the big section starts; both reach the exported video). **Visual pack**: Cosmic Piano, Golden Stage, Minimal Studio, Monsoon (rain), Festival (fireworks).
- **http://localhost:3000/overlay?range=48-84&palette=aurora**: transparent keyboard strip for an OBS browser source.
- `npm run test:perf`: frame-time baseline, full-length determinism hashes and export speed on this machine.

### Export a video from the command line

```bash
npm run export -- --file "examples/jan gan man_piano_lead.mid" --res 1080p --fps 60
```

| Option | Values |
|---|---|
| `--view` | `classic` (default, notes fall onto the keys), `runway` (player's seat, notes glide toward the keys from the far front), `topdown` (bird's-eye over the keyboard), `cinematic` (automatic crane / orbit / side / macro / overhead shots, cut on phrase boundaries) |
| `--theme` | `aurora` (default), `royal-gold`, `tiranga`, `synthwave`, `mono`, `monsoon`, `festival` |
| `--mode` | `learning` (default, incoming notes) or `performance` (light from the keys, build-up and burst at the drop) |
| `--pack` | `cosmic-piano`, `golden-stage`, `minimal-studio`, `monsoon`, `festival` (theme + Performance Mode settings) |
| `--lyrics` | a lyric track JSON (as stored by the app) drawn as a karaoke line on every frame |
| `--framing` | `full` (default: all 88 keys, fitted to any aspect ratio), `song` (the song's range), `follow` (zoom with the notes); the `cinematic` view directs its own shots |
| `--drops` | comma-separated drop points in song seconds, e.g. `26.4,40` (snapped to downbeats; default: automatic) |
| `--labels` | names on the falling notes: `none` (default), `western` (C D E…), `sargam` (Sa Re Ga…, relative to the key) |
| `--key-labels` | names printed on the piano keys: `western` (default, every C tagged with its octave, e.g. C4 = middle C), `sargam`, `none` |
| `--aspect` | `16:9`, `9:16` (native vertical for Shorts/Reels: framed for tall screens, keyboard kept above the caption/button zone), `1:1` |
| `--res` / `--fps` | `720p`, `1080p`, `4k` / `30`, `60` |
| `--bitrate N` | video bitrate in Mbps (default scales with resolution, capped at 50) |
| `--selection` | `lead` (Main Piano Lead only) or `all` parts |
| `--seconds N` | render only the first N seconds |
| `--still 0,4.5,30` | write PNG stills at those video-relative times to `out/stills/` (visual QA) |

On a Radeon RX 6700 XT, 1080p60 renders at about 230 fps, roughly 4× real time.

The studio's **Export video** panel runs the same exporter and streams its progress.

## What's in the box

| Path | What it does |
|---|---|
| `services/analyzer/` | Python (FastAPI + mido). Parses MIDI with an O(log n) tempo map, pairs same-pitch notes first-in-first-out, and applies the sustain pedal (CC64). Scores **track groups** to find the Main Piano Lead: top-voice ratio, monophony, register, density, and name. Builds the timeline: beats, phrases, dynamics, a smoothed **camera path** and effect cues. Also exports `lead.mid`. |
| `packages/timeline-schema/` | The shared `score.json` TypeScript contract. |
| `packages/engine/` | Three.js renderer. Layers: nebula wall with beat grid and light shafts; instanced SDF glass notes; HDR horizon with shockwaves; stateless GPU particles (sparks, embers, bokeh); hinged PBR keys that glow and light the keybed, with note names printed on the key tops; dissolve-in title card. Post-processing: bloom, ACES, chromatic aberration, grain and vignette. Also `audio.ts`: an audio-clock scheduler plus offline rendering. |
| `apps/web/` | Next.js studio: transport, scrubber with phrase markers, themes, labels, aspect ratio, part inspector, export panel. |
| `services/exporter/` | Puppeteer + WebCodecs + FFmpeg offline renderer (`--still` for golden frames). |
| `legacy/` | The original prototype (Canvas 2D player, winmm synth, terminal player). It still runs: `python legacy/app.py`. |
| `docs/IMPLEMENTATION_PLAN.md` | Architecture, design decisions, and what is done or still open. |

## Tests

```bash
npm test
```

This runs the analyzer's pytest suite (golden facts for the example: 131 notes, C4–C♯5, 100 BPM;
lead grouping on the full arrangement; first-in-first-out pairing and sustain pedal; lead-export
round trip; API path-traversal checks) and type-checks the engine and the web app.

## Credits

The piano audio uses the Salamander Grand Piano V3 by Alexander Holm (CC-BY 3.0), served from the
Tone.js sample CDN.
