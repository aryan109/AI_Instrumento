# KeySutra — Owner Testing Guide

This is the list of tests only **you** can do: tests that need your hands, ears, eyes, real hardware, other devices or other people. Everything a machine can check has already been automated and runs on this computer (summary in §0). Work through the sessions in order when you have time; each one says how long it takes and what you need.

**How to record results.** Copy [`evidence/owner-tests/RESULTS_TEMPLATE.md`](../evidence/owner-tests/RESULTS_TEMPLATE.md) to `evidence/owner-tests/<YYYY-MM-DD>-results.md` and fill in each test ID as you go (PASS / FAIL / NOTES). Screenshots, videos and recordings go in `evidence/owner-tests/<YYYY-MM-DD>/`. When you're done, tell me the file name; I'll turn failures into fixes and update the gate reports.

**Status words used below**

| Word | Meaning |
|---|---|
| ✅ Ready | Built and auto-tested; needs your confirmation |
| 🧰 Tool ready | A tool to run the measurement exists; you run it and record numbers |
| ⏳ Not built yet | Do **not** test; listed so you know it is planned |

---

## 0. What has already been tested automatically

Run any of these yourself at any time; all must pass before a gate.

| Suite | Command | Result on 2026-10-18 |
|---|---|---|
| Python analyzer (incl. fixture and timeline drift checks, song analysis accuracy on the labelled set, async analysis jobs) | `npm test` (first part) | 19 / 19 pass (2026-10-21) |
| Type-check, 8 workspaces | `npm run typecheck` | clean |
| Unit + property tests (scoring, modes, sections, bracketed plan, mastery, tempo, recommendations, rhythm, calibration, notation, storage, MIDI adapter, S3 analysis, on-device lesson builder parity, key estimation, analysis review, Sutra coach rules and tone) | `npm run test:unit` | 234 / 234 pass (2026-10-21) |
| TS ↔ Python parser parity on the 23-file MIDI fixture corpus, with time budgets | part of `test:unit` (`packages/music-core/src/parity.test.ts`) | all match within 1 ms |
| Browser journeys (Learn/Practise/Test/Rhythm, bracketed plan, section size and editing, mastery, recommendations, resume, import, library, results, inspector, lab, export, loading banner, stalled-page scoring, mocked MIDI keyboard, analysis review, song form, coach evidence) | `$env:PW_CHANNEL="chrome"; npx playwright test` (PowerShell) | 37 / 37 pass, 2 runs in a row (2026-10-21) |
| Golden frames + determinism on your RX 6700 XT (every frame byte-identical between runs) | `npm run test:golden` | 3 / 3 pass (18 frames, 5 consecutive runs) |
| Stress + full-length determinism + export speed (P4.8) | `npm run test:perf` | all views ≈ 455 fps at 1080p on the dense file; 2 full songs hash-identical; [table](../evidence/phase-P4/render-benchmarks.md) |
| S4 dense-passage render cost | `npm run export -- --file fixtures/midi/dense_bench_2000.mid --selection all --key-labels western --labels western --bench 10` | ≈ 450 fps at 1080p in all 4 views, 1 % low ≥ 345 fps; 4K 144 fps ([raw](../evidence/phase-0/s4-bench.jsonl)) |
| Song analysis on the 40-file labelled set (P5) | `uv run --project services/analyzer python -m analyzer.evaluate` | key 93.8 %, chords 100 %, section boundaries F1 0.965, raga top-3 8/8 (always flagged) — synthetic set, see [limitations](analysis-limitations.md) ([raw](../evidence/phase-P5/analysis-eval.json)) |
| S7 storage, 10 000 rows in real Chrome | part of the Playwright run (`tests/e2e/evidence.spec.ts`) | p95 write 0.2 ms, read-back after reload 187 ms ([raw](../evidence/phase-0/s7-storage.json)) |

> Playwright runs at most 4 browsers at once on this machine (`playwright.config.ts`): the journeys play music in real time, and more parallel browsers made timing-sensitive journeys miss their windows.
>
> Close other tabs that animate (the Studio, /perform) while Playwright runs: S7 times storage writes and fails if the machine is busy rendering elsewhere.
>
> Start `npm run dev` before the Playwright run. If Playwright has to start the web server itself, the first run compiles every page while 9 browsers wait, and a few timing-sensitive journeys can fail; a second run (warm server) passes.
>
> Note for PowerShell: set the browser channel with `$env:PW_CHANNEL="chrome"` before `npx playwright test` (the bundled Playwright browser on this machine is out of date).

---

## 1. One-time setup (10 min)

1. **Pick the reference MIDI keyboard.** USB class-compliant, 61+ keys, velocity-sensitive. Write the exact make and model in [`docs/test-protocols/hardware.md`](test-protocols/hardware.md) §1. Every hardware result below is tied to it.
2. **Start the app:** `npm run dev` in the repo folder. Wait for both `analyzer` (port 8000) and `web` (port 3000) to say they are ready.
3. Open **http://localhost:3000/learn** in **Chrome or Edge** (Firefox and Safari have no Web MIDI).
4. Pages you will use:

| Page | URL | What it is |
|---|---|---|
| Learn | `/learn` | The lesson page: sections, bracketed plan, 4 modes, coach, calibration |
| Library | `/library` | Your songs, progress rings, Continue, import, export |
| Results | `/results?song=…` (link on Learn) | Mastery per section, timing histogram, history, export |
| Inspector | `/debug/timeline?song=…` (link "Inspect" on Learn) | Piano roll, bar/beat grid, tempo lane, sections, note table |
| Lab | `/lab` | Hardware test bench for S1 / S2 / S3 |
| Studio | `/` | Visual player and video export |

---

## Session A — The learning loop, no keyboard needed (≈ 45 min)

Use the on-screen piano or the computer keys (**A–K** = white keys, **W E T Y U** = black keys, **Space** = start/stop).

### A1 Learn mode ✅
1. On `/learn`, Section 1, mode **1 · Learn**, repeats **3×**, tempo as suggested.
2. Press ▶. **Expect:** the section plays 3 times with guide strips and keys lighting by themselves; "Pass 1 of 3 … 3 of 3", then "Done". The sheet music cursor follows the notes.
3. Record: does it feel like a clear demonstration? Is the suggested start tempo (50 % for Jan Gan Man) comfortable?

### A2 Practise mode ✅
1. Mode **2 · Practise**, 1×. Press ▶.
2. **Expect:** the music stops at every note until you press the glowing key. A wrong key flashes red, is counted, and never skips the note. The callout says "Play F4" etc.
3. Deliberately press wrong keys a few times. **Expect:** "Wrong keys" count goes up; "First try" goes down.

### A3 Test mode — deliberately right, wrong, early, late, missed ✅ (L3 gate item)
1. Mode **3 · Test**, metronome on, tempo 75 %. Press ▶; count-in 4-3-2-1.
2. Play most notes on time, then deliberately: one **wrong** key, one note **early** (≈ ¼ beat), one **late**, and **skip** one.
3. **Expect, live:** light rises from the keys you press (green right / red wrong); a marker says "On time" / "60 ms early" / "80 ms late"; once judged, each note appears on the stage in green (on time), cyan/amber (early/late) or as a dim red striped ghost (missed); the score line counts right / wrong / missed; the sheet colours each note and puts ✗ where you pressed a wrong key.
4. **Expect, after:** the result card; the coach panel shows the stage (Learning / Passed n of 3) and, if not passed, *exactly* what is missing ("on time 84 % of 90 %", "1 key note missed").
5. Record: is the feedback **correct** (matches what you did) and **specific** enough to know what to fix?

### A4 Rhythm mode ✅ (L3 gate item: one rhythm-only session)
1. Mode **4 · Rhythm**. Any key or the big **Tap** pad counts; pitch is ignored; chords count once.
2. Tap along, rushing on purpose for a few notes, then dragging.
3. **Expect:** "on beat / early-late / missed / extra" counts; the pad shows "Rushing by … ms" / "Dragging by … ms".

### A5 Mastery and the coach ✅
1. On one section, pass **Test** three times in a row (≥ 95 % right, ≥ 90 % on time, no missed key notes). Lower the tempo if needed.
2. **Expect:** stage goes Learning → Passed (1 of 3) → Passed (2 of 3) → **Mastered** ★ in the section list; the coach then suggests "Speed up to …%" (if below 100 %) or "Move on to the next step".
3. Fail two tests in a row at the same tempo. **Expect:** a suggestion to slow down by 10 %, with the reason.
4. Press **Not now** on a suggestion. **Expect:** it disappears (the choice is logged).
5. Record: are the thresholds (95 / 90 / 3 in a row) right for a beginner? Too strict? Too easy?

### A6 Bracketed plan and section size ✅
1. Switch the left panel to **Bracketed**. **Expect:** steps 1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4 …
2. Untick "Join each new section to the one before". **Expect:** 1 · 2 · 1–2 · 3 · 1–3 …
3. Pick a joined step (e.g. "Build up · Sections 1–3") and run Learn, Practise and Test on it. **Expect:** all three work on the whole range; the sheet wraps onto more lines; "Next step: …" appears after a run.
4. Change **Section size** (Small / Medium / Large / Whole phrases). **Expect:** more or fewer, shorter or longer sections; earlier scores still show on the same notes.
5. Record: which default size and plan feel best?

### A7 Section editing ✅ (L1 gate item)
1. Plan **Sections** → **Edit sections**. Use **Split**, **Join next**, **◀ / ▶** (move a section's start one note).
2. **Expect:** sections change immediately; the title says "(edited)"; every note stays in exactly one section.
3. Reload the page. **Expect:** your edits are still there. **Reset to automatic** restores the original.
4. Open **Inspect**. **Expect:** edited sections are amber bands, automatic ones blue.

### A8 Sheet music ✅
1. Compare the standard notation for sections 1–3 with a real score of Jan Gan Man, if you have one.
2. **Expect:** key signature 5 flats (D♭ major, written instead of 7-sharp C♯), 4/4, correct bar numbers, beams by beat, ties across bar lines, readable rhythm.
3. Look → Sheet music → **Time strip** shows the older proportional view.
4. Record: any wrong rhythm or pitch spelling (bar number + what you expected).

### A9 Steady tempo ✅ (L2 gate item: "simplified tempo is clearly labelled")
1. Tempo mode → **Steady tempo (simplified)**. **Expect:** an amber label "Simplified: steady … BPM" and "(steady)" in the title.
2. Import `fixtures/midi/tempo_change_mid_song.mid` (Library → Import MIDI) and compare the two tempo modes on it: original speeds up at bar 5; steady does not.

### A10 Resume, library, results, export ✅ (L3 gate item: resume after a browser restart)
1. Practise somewhere in the middle (e.g. bracketed step 6, Practise, 65 %). **Close the browser completely**, reopen `/library`.
2. **Expect:** "Continue where you left off" shows that step, mode and tempo; **Continue →** takes you back there.
3. Open **Results**. **Expect:** mastery table, timing histogram with early/late bias, accuracy chart, attempts list, recommended next step.
4. **Export data (JSON)** downloads a file with your attempts (used for the beginner study).

### A11 Import your own songs ✅ (L1 gate item: 5 songs you know)
1. Import 5 MIDI files you know well (Library → Import MIDI). Include at least one with a tempo change and one not in 4/4 if you have them.
2. For each, open **Inspect** and check: **bar numbers** match the score/your ear; **sections** are sensible practice chunks; the **tempo lane** changes where the music does.
3. Import the same file twice. **Expect:** only one copy.
4. Stop the analyzer (close its terminal) and import a new file. **Expect:** it still imports — lessons are built on the device; only the example list needs the analyzer.
4. Record per song: title, bars OK?, sections OK?, tempo OK?, notes.

### A13 Hands, hints, follow-me ✅ (L3.6)
1. **Hands:** import `fixtures/midi/two_hands_two_tracks.mid`. **Expect:** a *Hands* picker (Right / Left / Both). Practise each; in Learn mode tick/untick *Hear the other hand*. Jan Gan Man shows no picker (its second part is a guitar). If you have a real two-hand piano MIDI file, try it: are the hands right?
2. **Hints:** Practise; wait without playing. **Expect:** at first only the glowing key; after about 2.5 s "Play F4"; after about 8 s "white key, 2 keys up from E♭4". Record: are 2.5 s / 8 s good timings for a beginner?
3. **Follow me:** Test → tick *Follow me*. Play at your own speed, slower and then faster than the tempo slider. **Expect:** the music waits for you and also jumps ahead when you are quicker; the result says how steady your rhythm was and at what speed you played; it does not change the mastery stage.

### A12 First-visit loading banner ✅
1. In Chrome: DevTools → Application → Clear site data, then reload `/learn`.
2. **Expect:** "Loading piano sounds…" until the samples arrive; pressing a key meanwhile says it is being scored.

---

## Session B — Your MIDI keyboard (≈ 60–90 min; keyboard + phone that films 240 fps)

### B1 = Spike S1: Web MIDI on Windows ✅ / 🧰
1. Plug in the reference keyboard **before** opening Chrome. Open `/lab` → **S1 · MIDI monitor**. Allow MIDI if asked.
2. **Expect:** your keyboard's name; note-on/off events with velocities and timestamps; "Timestamps monotonic: yes".
3. **Hot-plug:** unplug the cable → the log says "devices: none"; plug it back → the name returns, **without reloading**.
4. Repeat 1–3 in **Edge**.
5. On `/learn`: the input line shows "MIDI ready: <name>"; play a Practise run with the real keyboard.
6. Record: browser + version, keyboard model, PASS/FAIL for detect / monotonic / hot-plug / notes scored. Screenshot the lab page.

### B2 Latency calibration on the Learn page ✅ (L2.6)
1. `/learn` → right panel **Input delay** → **Calibrate**. Listen to 4 clicks, then tap any key on the next 8 clicks **on the MIDI keyboard**.
2. **Expect:** "Your MIDI keyboard taps land N ms after the click (spread ±M ms)". Press **Save**.
3. Repeat with the computer keys (they are calibrated separately).
4. Then do a Test run. Record: N and M for both, and whether Test-mode "early/late" now feels fair.

### B3 = Spike S2: input-to-visual and input-to-sound latency 🧰 (L2 gate)
Method from [`hardware.md`](test-protocols/hardware.md) §2:
1. `/lab` → **S2 · Latency flash**. The panel flashes white on every key-down.
2. Put the phone (240 fps slow-motion) so it sees **the key and the panel** at the same time.
3. Film **30 presses** (10 soft, 10 medium, 10 hard). For each press count frames from *key reaching the bottom* to *panel turning white*: `latency ms = frames × 4.17`.
4. Tick "also click on each press" and repeat with a microphone/oscilloscope app for **input-to-sound** (or film the waveform of a phone recording app).
5. Repeat for the **on-screen piano** (tap the screen key; film finger + panel) — needs a touchscreen; otherwise skip.
6. Record the 30 numbers per path in `evidence/phase-0/latency/<path>.csv` (one number per line). Targets *(hypotheses)*: input-to-visual < 50 ms, virtual-key input-to-sound < 60 ms. Report median and p95 (I can compute them from the CSV).

### B4 = Spike S3: audio scheduling jitter 🧰
1. Set Windows to record the computer's own output: a loopback cable (headphone out → line in), or Sound settings → Recording → enable **Stereo Mix**.
2. Start recording in Audacity (or Windows Voice Recorder), 48 kHz.
3. `/lab` → **S3 · Click generator** → **Start clicks** (1 000 clicks, about 4 min 10 s). Stop the recording at the end and export **WAV**.
4. Run `node scripts/analyze-clicks.mjs your.wav --out evidence/phase-0/s3-jitter.json`.
5. **Pass:** p95 < 3 ms. Record the printed p50 / p95 / max and the drift.

### B5 = Spike S4 on screen ✅ / 🧰
1. Import `fixtures/midi/dense_bench_2000.mid` (2 000 notes, 30 notes/s, 10-note chords).
2. In Chrome DevTools → ⋮ → More tools → **Rendering** → tick **Frame Rendering Stats**.
3. Play it in Learn mode in each view (Look → View: Classic, Runway, Top-down) with key and note names on.
4. **Expect:** smooth at your monitor's refresh rate; record the FPS meter and any visible stutter.

### B6 Learn a whole song with the MIDI keyboard ✅ (L3 gate item)
1. Pick a song you **don't** know. Use the bracketed plan from step 1 to the full song, any tempo.
2. Record: total time, steps that were hard, any wrong feedback, anything confusing, whether the coach suggestions were useful.

### B7 Learn one song on the on-screen piano ✅ (L3 gate item)
Same as B6 with the on-screen piano / computer keys. Record the same things.

### B8 Unplug mid-session ✅ (L2.7)
During a Practise run, unplug the keyboard and plug it back in. **Expect:** the input line shows "(no keyboard connected)", then the name again; you can keep playing without reloading.

### B9 Metronome at 40 / 60 / 100 % 🧰 (L2 gate)
Test mode with the metronome at 40 %, 60 % and 100 % tempo. **Expect:** the beat feels steady, the count-in is clear, the accented downbeat is audible.

---

## Session C — Other devices on your network (≈ 30 min; phone and/or tablet)

1. Keep `npm run dev` running on the desktop. On the phone/tablet (same Wi-Fi) open **http://192.168.50.110:3000/learn** (your desktop's address today; check with `ipconfig` if it changes). If it does not load, allow **Node.js** on *Private* networks in Windows Firewall.
2. **C1 Touch piano** ✅: play Practise on the on-screen piano with your fingers, including a two-note chord. **Expect:** no stuck notes, keys large enough, sound after the first tap (phones need one tap before audio).
3. **C2 Phone width layout** ✅: the page stacks into one column; nothing is cut off.
4. **C3 Storage per device** ✅: progress on the phone is separate from the desktop (no sync yet — planned in Track X).
5. **C4 MIDI on another device** 🧰: Web MIDI only works on `https://` or `localhost`. Stop the dev server and run **`npm run dev:https`** once. The first run downloads **mkcert** and asks to install a local certificate on this PC. On the tablet open **https://192.168.50.110:3000/learn** and accept the certificate warning. Then connect a USB-MIDI keyboard to an **Android** tablet with Chrome. iPad/iPhone Safari has **no Web MIDI** — that needs the native app (spike S6).
6. **C5 Away from home (optional):** if `100.86.129.91` is your Tailscale address, the same URLs work from your Tailscale devices.

---

## Session D — Visual and video checks (≈ 30 min)

1. **D1 Studio export** ✅ (F0.2 manual): `/` → load Jan Gan Man → export 1080p60. Compare with an earlier export: same look, in sync, no glitches.
2. **D2 Command-line 4K** ✅: `npm run export -- --file "examples/jan gan man_piano_lead.mid" --res 4k --fps 60`. Check the bitrate with `ffprobe` (≈ 50 Mbps) and play it fully.
3. **D3 Views and labels** ✅: export a short 9:16 cinematic clip with sargam labels (`--view cinematic --aspect 9:16 --labels sargam --seconds 20`). Record: anything ugly or hard to read.
4. **D5 Every key, every screen** ✅ (2026-10-22): on your desktop, a phone and a tablet, open Learn and switch *Player · falling / Player · runway / Top-down* (the buttons above the stage). With *Keyboard → All 88 keys* (the default) every key from the lowest A to the top C must be fully visible, sitting at the bottom of the stage, whatever the window shape; rotate the phone too. In the Studio check 16:9, 9:16 (keys stay above the captions band) and 1:1. *Whole song range* shows just the song's keys (at least two octaves); *Follow the notes* is the old zooming camera. The Cinematic view directs its own shots and is the one exception.
5. **D6 Note names match the sheet** ✅ (2026-10-22): in Learn with Jan Gan Man (D♭ major) the keys, the falling notes, the hints and the sheet all say D♭, E♭, G♭ … (never C♯ or F♯). Try a song in a sharp key too.
6. **D4 Learning visuals** ✅: during Test mode, are the judged-note colours (green / cyan / amber / red ghost) readable in Classic, Runway and Top-down? Which view would you make the default lesson view (plan L3.7)?

---

## Session G — Performance Mode, packs, live play, overlay (≈ 60 min; your keyboard)

New in Phase P4 (2026-10-21). Pages: **/perform** (live), **/** (Studio, now with *Mode* and *Visual pack*), **/overlay** (stream), **Inspect** (drop markers).

### G1 Live performance soak ✅ / 🧰 (P4.4 [HW])
1. Plug in the keyboard, open `/perform`, press **Full screen**. Untick *Piano sound* if your digital piano makes its own sound.
2. Play for **10 minutes** — slow passages and your densest, loudest playing.
3. Watch the top bar: fps and quality (high / medium / low). Open Chrome's Task manager (Shift+Esc) and note the tab's **Memory footprint** at minute 1 and minute 10.
4. **Pass:** no visible stutter longer than a blink (≤ 3 frames), memory grows < 5 %. Record fps range, any quality drops, memory start/end.

### G2 Record your playing and export a 9:16 video ✅ (P4 gate)
1. On `/perform` press **● Record**, play 30–60 s, press **■ Stop**. **Expect:** "Saved … to your library".
2. Choose *Video shape* 9:16, view **Cinematic** in the top bar, then *Render vertical MP4* (1080p, 60 fps). Download it.
3. Watch it on your phone. **Expect:** the light follows your notes, sound in sync, no glitches. Try *Clean up timing → To 16th notes* on a second take and compare.
4. *Practise it* opens your take as a lesson (it is a song like any other).

### G3 Suspense and release on 3 songs ✅ (P4.3 [MANUAL])
1. In the Studio pick a song, set **Mode → Performance**, play it. Before the automatic drop the light narrows and the frame darkens; on the downbeat a burst goes out.
2. Open **Inspect** for the same song: the *drops* lane shows the automatic drop (grey diamond). Click another bar's downbeat to place your own marker (gold); the build-up is shaded. **Clear drop markers** goes back to automatic.
3. Export a short Performance video of each (Studio → Export). Do this for **3 songs**, at least one you know well.
4. Record per song: does the drop land where the music arrives? Does the build-up feel musical, too long, too short? (The build-up is 4 beats — tell me if it should change.)

### G4 Visual packs ✅ (P4.6)
In the Studio pick each *Visual pack*: Cosmic Piano, Golden Stage, Minimal Studio, **Monsoon** (rain streaks), **Festival** (fireworks on loud notes). Record which you would use, which needs work, and any colour you dislike.

### G5 OBS stream overlay 🧰 (P4.7 [MANUAL])
1. In OBS: *Sources → + → Browser*, URL `http://localhost:3000/overlay?range=48-84&palette=aurora&labels=1&height=180`, width 1920, height 180, tick *Shutdown source when not visible* off.
2. **Expect:** a transparent strip with a keyboard; light rises from the keys you play.
3. OBS's built-in browser may not have Web MIDI. If keys don't react, try Edge/Chrome *Window Capture* of the same URL instead and note which works.
4. Measure overlay latency with the S2 camera method (film keys + OBS preview at 240 fps). Record median / p95.

## Session H — Song analysis and the Sutra coach (≈ 60 min; no keyboard needed for H1–H3)

New in Phase P5 (2026-10-21). Where: **Inspect** (the timeline inspector, from the Learn footer) → *Song analysis* panel; the Studio's *Song analysis* box; Learn's *Section size → Song form*; Learn's coach panel. What the analysis can and cannot do, with measured accuracy: [`docs/analysis-limitations.md`](analysis-limitations.md).

### H1 Review the analysis of 5 songs ✅ (P5 gate [MANUAL])
1. Import 5 songs you know (Library → Import), including **at least one Indian classical or film song**. For each, open Learn → *Inspect* → **Analyse this song**.
2. Check the key, metre, chords per bar (fainter = less sure), sections (A, B, …), repeated figures and mood tags. For each value note: right / close / wrong.
3. Correct what is wrong: pick the right key; click a chord chip and type the chord (e.g. `Bbm`, `F#`, `Cdim`); rename, split or merge sections; *Reject* moods that do not fit.
4. Press **Re-analyse**. **Expect:** your corrections stay ("N corrections"). **Revert all** brings back the analysis.
5. Record per song: what was right, what was wrong, how long correcting took.

### H2 Raga handling is hedged ✅ (P5 gate [MANUAL])
On the Indian song from H1, read *Possible raga influences*. **Expect:** at least two candidates with Sa and scale match, the note that this is scale similarity, not an identification, and no single confident raga name anywhere in the app. Record: are the candidates musically sensible? Is the wording respectful and accurate? Anything you would never want it to say?

### H3 Section edits drive the drop and the practice sections ✅ (P5.3 [MANUAL])
For **3 songs**: in *Inspect*, accept or edit the sections (e.g. split the intro off). Then:
1. The header says the drop comes from *your song sections*; the gold *form* lane shows your sections. Open the Studio with that song in **Performance** mode: the drop lands where the climactic section starts. (Your own drop markers still win.)
2. In Learn choose *Section size → Song form (A B …)*: the practice sections follow your song sections (silent stretches get no section).
3. Record: does the drop land where the music arrives? Are the song-form sections useful practice chunks?

### H4 The Sutra coach ✅ (P5.4)
1. Practise a section the way a beginner would: a couple of failed tests, then passes; once deliberately right keys but late.
2. Read each suggestion and press **Why?** — the evidence it used. **Expect:** suggestions such as *Slow down*, *Rhythm only*, *Split this part in two*, *Review Section N*, *Join with Section N*, and after a long session with dropping scores *Maybe take a short break* (only a suggestion). Green lines name concrete improvements ("Timing improved from 72 % to 88 % on Section 3").
3. **Expect:** it never says how you feel (frustrated, bored, tired …). Record any suggestion that was wrong, unclear, or annoying, and what you expected instead.

## Session I — Custom lessons (≈ 30 min; then the teacher pilot E5)

New in C6.1 (2026-10-25). Where: **/lessons** (also *Lessons* in the Learn header).

### I1 Build a lesson yourself ✅
1. *New lesson from* → pick a song (an example, or one you imported). The steps start as the automatic sections.
2. On the piano roll, click a note to start a new step there (click a step's first note again to remove it). Switch to *key note* and click notes the student must not miss.
3. Give steps titles and instructions (fingering, counting, hand position). Set difficulty, the pass rule (right notes / on time / passes in a row), plan and start/target tempo.
4. **Save**, then **Try it in Learn →**. **Expect:** the sections are your steps with your titles, your instructions show above the stage, and the coach panel quotes your pass rule.
5. **Export file**, delete the lesson, **Import a lesson file**: it comes back identical (the MIDI file travels inside the lesson file). Open it on another device's browser too (Session C).
6. Record: what was slow or confusing, what a teacher would miss.

### I3 Lyrics ✅ (C6.2)
1. In **Inspect** for a song you know, open *Lyrics*. Read the rights note and tick it.
2. Import an `.lrc` file (many players and sites export them), or paste the words one line per line.
3. Pasted lines start one per bar: press **Tap-sync from the start** and tap **T** as each line begins. Or drag a line along the purple *lyrics* lane onto its bar. *← ½ beat / ½ beat →* nudge everything.
4. In Learn the karaoke line runs over the stage (the *Lyrics* tick box hides it). Try *Steady tempo* and a slow practice tempo: the words must stay with the music.
5. In the Studio, tick *Karaoke lyrics in the video* and export a short clip (16:9 and 9:16).
6. Record: is the timing right? readable? Anything wrong with the rights wording?

### I4 Arrangement suggestions ✅ (C6.3 [MANUAL/HUMAN])
1. In **Inspect**, analyse a song and fix the chords that are wrong (the parts follow the chords and your sections).
2. *Arrangement suggestions* → pick a style (Ballad, Pop, Fingerstyle, Rock) → **Generate parts**; *Another take* varies the feel. Remove parts, move them an octave, make them softer or louder.
3. **Download MIDI** and open it in a DAW or player you like (GarageBand, Reaper, MuseScore…): the melody and the parts should play in time. **Keep as a new song** puts it in your library to learn or render.
4. Do this for **5 songs** and, if you can, ask **3 musicians** to rate each style per song: usable / needs edits / unusable, and why. Notes in `evidence/phase-C6/arrangements.md`.

### I5b Draft notes from a recording ✅
On **/media**, import a recording of one melody line (you humming or singing, a flute, one hand on the piano) and press **Draft the notes**. Open the draft song: how many notes are right? (It is a draft by design; record what it gets wrong — fast runs, soft starts, held notes.)

### I5 Recordings ✅ (C6.4)
1. Open **/media** (*Recordings* in the Learn header) and import a real recording (MP3, WAV, M4A, or an MP4 video) of a song you also have as MIDI.
2. Play it; press **M** at each new part to mark sections, rename them.
3. Tap **T** along with the beat for a few bars, then **Bar 1 starts here** on a downbeat. Check the white grid lines sit on the beats; *Snap marks to bars*.
4. *Align to a song* → pick the MIDI song → stop at the first note and press *The song's first note is here*; at the last note press *…and its last note is here*; nudge ±20 ms. The gold ticks should sit on the notes you hear. Tick *Play the song's notes along*.
5. Reload: everything comes back. Record what was fiddly and how close you could get the alignment.

### I2 Teacher pilot = E5 ✅ (C6.1 [HUMAN])
Give 2–3 music teachers the steps in I1. Each builds a lesson for a real student and the student plays it. Measure the time to build it, where they got stuck, and what they would pay. Notes go in `evidence/phase-C6/teacher-pilot.md`.

## Session J — Sync between two devices (≈ 30 min; laptop + tablet or phone on your Wi-Fi)

New in X3/X4 (2026-10-25). Sync is **off by default**; nothing leaves this computer until you turn it on, and then only to the sync server running on this computer.

### J1 One computer, two browsers ✅
1. `npm run dev` now also starts the sync server (port 8100). Open **/sync** in Chrome and in Edge (or a second Chrome profile): read *What stays where*, tick the consent box, enter the same e-mail in both, **Turn sync on**.
2. In Chrome make a lesson (Lessons page) and practise a section. **Sync now**. In Edge **Sync now**: the lesson, the results and your Learn settings arrive.
3. Edit the same lesson's title in both, sync Chrome, then sync Edge: Edge lists a conflict with both titles. Try *keep mine*, *keep theirs* and (on a second conflict) *keep both*.
4. **Delete my data on the server** in one browser: the server forgets the account; each browser keeps its own copy.

### J2 Laptop + tablet, offline in between ✅ (X4 [MANUAL])
1. Start the sync server for your network: in PowerShell `$env:KEYSUTRA_API_HOST="0.0.0.0"; $env:KEYSUTRA_API_ORIGINS="http://<this computer's IP>:3000"; npm run dev:api`, and the app as in Session C.
2. On the tablet open `http://<IP>:3000/sync`, set *Sync server* to `http://<IP>:8100`, sign in with the same e-mail. (Plain-http pages cannot hash files, so imported songs only sync from the laptop's `localhost` page.)
3. Turn the tablet's Wi-Fi off, practise and edit a lesson on both; turn Wi-Fi back on; sync both; settle the conflict.
4. Record: anything lost? anything duplicated? was the conflict prompt clear?

## Session K — Accessibility and release checks (≈ 45 min)

New in R7 (2026-10-25). The automated part (axe on every page, reduced motion, colour-free cues, no outside requests) passes; these need a person. Checklist: [`docs/release/checklist-web.md`](release/checklist-web.md).

### K1 Keyboard only ✅
Unplug the mouse. On **/library** and **/results** (and Learn): Tab through every control — is the focus always visible? Can you open a song, start and stop (Space), change mode and tempo, and read the results, without the mouse? Record anything you could not reach.

### K2 Screen reader ✅
Turn on Narrator (Win+Ctrl+Enter) or NVDA. On /library and /results: does it read the song names, the progress, the results table and the buttons sensibly? Record anything read as "button" or "graphic" with no name.

### K3 Colour-blind check ✅
In Chrome DevTools → Rendering → *Emulate vision deficiencies* → Deuteranopia / Protanopia. Run a Test with a mistake: can you still tell right (✓), early/late (≈), missed (○, hollow) and wrong key (×) on the sheet and the progress bar?

### K4 Reduced motion ✅
Windows Settings → Accessibility → Visual effects → *Animation effects* off (or **/privacy** → Motion → Reduce). In Performance mode and the Cinematic view: no shaking, no bursts, no flying camera. Is it still pleasant?

### K5 Nothing leaves the computer ✅
With sync off, open DevTools → Network, use the app for a few minutes: there should be no outside requests at all (the piano samples and example songs ship with the app).

## Session L — Composer: chords, guitar and drums from your playing (≈ 45 min; your keyboard)

New in C6.3b (2026-10-25). Automated checks pass on synthetic played songs; these need your playing and your ear.

### L1 Your own take ✅
On **/perform**, record about a minute of a song you know (not to a click, as you would play it). Save, then click **Compose chords, guitar and drums**. Record: the BPM, key and metre it shows, and whether they are right. Are the chords on the right bars (bar 1 where your song starts)? If not, try **Bars from → the file's tempo map** and note which was better.

### L2 Section names ✅
Are intro / verse / chorus / bridge / outro sensible for your song? Rename any that are wrong and say how many you changed.

### L3 Guitar ✅
Look at the chord boxes and the tab. If you play guitar (or know someone who does): are the shapes the usual ones, and can the lead tab be played without jumping around the neck? With your MIDI guitar, play a few bars from the tab and say what felt wrong.

### L4 Drums and the whole song ✅
Press **Play the song**; try a different groove and fill per section, and edit one drum beat in the grid. Does the song sound like a usable demo? Rate it: usable / needs edits / unusable. Download the MIDI and open it in your DAW: does it line up with your playing?

## Session M — Your MIDI guitar and e-drum kit (≈ 45 min)

New in C6.6 (2026-10-25). Automated checks use a mocked kit and a synthetic MIDI guitar; these need your instruments. Connect them by USB (or a MIDI interface) before opening the page.

### M1 E-drums in Perform ✅
**/perform** → Instrument **Drums (e-drum kit)**. Hit every pad, the hi-hat open / closed / pedal, rims and cymbal edges. Does the right pad light on the kit drawing each time? Note any pad that lights the wrong drum (and, if you know it, the note number your kit sends — the kit's menu usually shows it). Turn **Drums sound** off if your module makes its own sound. Is there a delay you can feel?

### M2 E-drums in Learn ✅
Record a short beat on **/perform** (drums), click **Practise it**, choose **Drums** (top of the stage). In **Practise**, play along with your kit: are hits accepted? In **Test**, are timing judgements fair?

### M3 MIDI guitar ✅
**/perform** → **Guitar (MIDI guitar)**. Play single notes on each string: does the fretboard show the string and fret you played? Set your guitar's MIDI mode to **mono (one channel per string)** if it has one, record a short riff, then open it in Learn → **Guitar**: are the strings right now? Record which channels your guitar uses (often 1–6 for low E → high e).

### M4 A song with several instruments ✅
Import a multi-track MIDI file (piano + guitar + drums). In Learn, switch Piano / Guitar / Drums: does each show the right part? Write down any track it put on the wrong instrument.

## Session N — The DGX Spark as a job worker (≈ 30 min; DGX + your tunnel)

New in X5 (2026-10-25). Kill-the-worker and fallback are tested automatically on this computer; this checks the real machine.

### N1 Connect the DGX ✅
On this computer: pick a long random secret and start the API with `KEYSUTRA_WORKER_TOKENS=dgx:<secret>` (`python -m api.dev`). Make the API reachable from the DGX only through your tunnel (Tailscale / WireGuard / SSH `-R 8100:127.0.0.1:8100`). On the DGX: start the analyzer (port 8000), then `uv run --project services/api python -m api.worker --api http://<this computer through the tunnel>:8100 --name dgx --token <secret>`. Sign in on /sync and open `http://127.0.0.1:8100/workers` with your token (or check the API log): is **dgx** listed as healthy?

### N2 A job on the DGX, then pull the plug ✅
Start an analysis job (or let the test page do it). Is it run by **dgx**? Start another and, while it runs, stop the worker (Ctrl+C or unplug the network): does the job finish on **cloud** within about a minute? Record the times.

## Session O — A class (≈ 30 min; two devices, or two browser profiles)

New in X6 (2026-10-25). Start the API (`npm run dev:api`).

### O1 As the teacher ✅
On **/lessons** make (or import) two lessons. On **/teach** → *I teach*: set your name, make a course from the lessons, **Publish** it and open the share link in a private window: can a visitor see it and add the lessons? Create a class, note the code, add the course.

### O2 As a student ✅
On the other device: **/teach** → sign in with another e-mail → join with the code, tick *Share my progress*, **Add the lessons to this device**, practise a lesson in Learn (one Test), then **Send my progress**. Back as the teacher: **Progress** — do the numbers match what the student did? Untick sharing as the student: does the teacher now see "not shared"?

### O3 Would a teacher use it? ✅
With a real teacher (Session E5): is this enough to run a small class? What is missing first (assignments with dates, messages, automatic progress sending)?

## Session P — The Windows desktop app (≈ 45 min; your keyboard, guitar, e-kit)

New in X1 (2026-10-26). Install with `apps/desktop/src-tauri/target/release/bundle/nsis/KeySutra_0.1.0_x64-setup.exe` (unsigned: Windows SmartScreen asks — *More info → Run anyway*). Start the analyzer (`npm run dev:analyzer`) for the examples and analysis.

### P1 Install and start ✅
Does it install, start from the Start menu, and open on your songs? Close it and start it again with the network off: does it still open and play a song you imported?

### P2 Your instruments ✅
Plug in the keyboard *after* the app is open: is it listed within a few seconds (Learn → the input line at the bottom)? Play Practise and Test: do presses register? Repeat with the MIDI guitar and the e-kit (Guitar / Drums views). Unplug and plug back in while it is open.

### P3a Video and logs in the app ✅
In the app, open a song in the Studio (← Studio), choose 720p and press **Render MP4**: does it finish and play in your video player? Open **Privacy**: the error log folder is shown there; is it empty after normal use?

### P3 Latency and a long session ✅
Run Calibration (Learn → Input delay) in the app and in Chrome; record both. Leave a song looping in Learn for an hour: any stutter, growing memory (Task Manager), or audio drift? Sleep the PC with the keyboard plugged in, wake it: does MIDI still work?

### P4 Phone and tablet app (when you have set it up)
Follow [`docs/setup/ANDROID.md`](setup/ANDROID.md) or [`docs/setup/APPLE.md`](setup/APPLE.md) (install the tools, build to your device). Then its "What to check first" list: the app opens and plays, the on-screen piano, a USB keyboard, a Bluetooth keyboard, the analyzer over Wi-Fi (**Privacy & data → Song analyzer address**), calibration, both orientations. Any build error: copy the text into `evidence/owner-tests/P4-build.txt`.

### P5 Signed installer and an update (when you have certificates)
[`docs/setup/SIGNING_AND_UPDATES.md`](setup/SIGNING_AND_UPDATES.md): build signed, check *Digital Signatures*, then publish 0.1.1 and update an installed 0.1.0 from the app.

### P6 The piano transcription model on the DGX
[`docs/setup/TRANSCRIPTION_MODELS.md`](setup/TRANSCRIPTION_MODELS.md): run `transcribe_eval poly` with the model; send `evidence/phase-C6/transcription-poly-eval.json`. Then *Draft the notes → Piano with chords* on a recording of yours.

## Session H — The hub and the Play page on your other devices (≈ 20 min; a phone and a laptop)

New 2026-10-30. On this computer run `npm run hub`; note the access code it prints. Guide: [`docs/setup/HUB.md`](setup/HUB.md).

### H1 The fixed name
With Tailscale **off** on the phone, open `http://keysutra.local/play`. Does it open? Repeat on the laptop, and on any Android device you have. If one says the site cannot be found, note the device and its system version in `evidence/owner-tests/H1-name.txt`, then try the plain address the hub printed.

### H2 The access code
The first visit asks for the code: does a wrong one get refused, and the right one open the song list? Close the browser and come back: is it remembered?

### H3 Learn and Practise on the phone
Open a song: does the video play, loop a section, and slow to 50%? In Practise, does it stop at each note and go on when you press the lit key? Is the on-screen piano easy enough to hit?

### H4 Keep on this device
Press **Keep on this device**, wait for it, then stop the hub (Ctrl+C) with the page still open: does the song still play? Start the hub again afterwards.

### H5 The Android app on the tablet (songs built in)
Install `apps/desktop/src-tauri/gen/android/app/build/outputs/apk/arm64/release/app-arm64-release.apk` (about 345 MB) on the Galaxy Tab Ultra ([`docs/setup/ANDROID.md`](setup/ANDROID.md), "Install an APK"). Turn Wi-Fi off before opening it. Does **Play** list all three songs with "built into this app (version 1.4.0)", and is the home-screen icon the new gold logo? Does each one open within a second or two, play with sound, and seek instantly? In landscape, do the video, controls and keys fit on one screen? Does Practise work with the on-screen piano and with a MIDI keyboard (USB-OTG or Bluetooth)? **Letters** (⚙ → Show): does the section show as a line of note letters (e.g. "C C C   G E F") with the current one lit while the sound plays? Practise a section to the end: does "% learned" go up and the section get a ✓? Then close the app fully and restart the tablet: does the song continue at the same section with the same percent? **Fingers (1.2.0):** do the falling notes in the video carry a finger number (1 = thumb … 5 = little finger)? With **Finger numbers** ticked (⚙), does the key to press in Practise show its finger, and does each letter in Letters have its finger under it? **Layout and help (1.3.0):** in a song, is there one bar at the top (← · title · Learn | Practise · ⚙), one row of controls under the video, and are all buttons easy to hit with a finger in both orientations? Does the small **?** in the corner fade while a song plays? Give the tablet to three people who have not used the app and ask each to "loop one section" using only the **?** button (type a word, choose the topic, follow the bubbles). Write down where each one got stuck. **Microphone (1.4.0):**
1. With no MIDI keyboard, open a song and go to ⚙ → Microphone → **Set up**, and allow the microphone. Stay quiet, then play middle C, then G4 when asked. Does it say "Ready" and tell you how the piano is tuned?
2. In Practise, tap **🎤 Mic**. Does the meter move when you play, and is the video silent? Start a section and play it on the piano. Does each right note move the video on? Does a wrong note flash red?
3. Practise one whole song this way, four times:
   - on a real (acoustic) piano in a quiet room;
   - on a real piano with normal room noise (talking, a fan);
   - on a keyboard through its own speaker, quiet room;
   - on a keyboard through its own speaker, normal room noise.
   For each, write down any right notes it missed, any wrong notes it counted as right, and whether it ever felt late.
4. Ask one of the three people to "practise with the microphone" using only the **?** button.

Ask a pianist to play each song's first two sections with these fingers. Are they comfortable? Write down any note they would finger differently (song, section, letter). Note anything that stutters, plus the tablet model, in `evidence/owner-tests/H5-android.txt`.

## Session E — Studies with other people (plan the dates; each needs recruiting)

| ID | Study | Who | What | Protocol | App support |
|---|---|---|---|---|---|
| E1 | **Beginner study** (L3.10 → L3 gate) | 6–10 complete beginners; half on a MIDI keyboard, half on the virtual piano | Learn the first 4 sections of a simple song in 30 minutes | [`docs/test-protocols/beginner-learning.md`](test-protocols/beginner-learning.md) | ✅ Bracketed plan, rhythm mode, mastery, recommendations, per-device results with **Export data (JSON)** after each participant (then *Remove* the song or clear site data before the next person) |
| E2 | A/B inside E1 | same | wait mode (Practise) vs. no wait (Test); Classic vs. Top-down view; small vs. medium sections | same | ✅ all switchable in the UI |
| E3 | **Creator feedback** (P4 gate) | 3–5 creators / YouTubers | Watch and use the video export; would they use it, pay, or what instead? | write-up in `evidence/phase-P4/` | ✅ Studio + export, Performance Mode, packs, live /perform + recording |
| E4 | Second beginner round (P5 gate, retention) | E1 people after a week | Return visit; measure return rate, coach-suggestion acceptance (`events` with kind `coach` in the JSON export) and improvement per session; compare followers vs. non-followers | [`docs/test-protocols/beginner-learning.md`](test-protocols/beginner-learning.md) + a week later | ✅ coach with evidence, accept/dismiss logged |
| E5 | Teacher pilot (C6.1) | 2–3 teachers | Build a lesson for a real student | Session I | ✅ /lessons editor, lesson files, lessons in Learn |

Success thresholds for E1 *(hypotheses to adjust from the data)*: ≥ 70 % pass section 1 within 10 minutes; median SUS ≥ 70; no participant blocked by a bug. Measure per participant: time to first pass, sections mastered, retries, tempo reached, SUS, confidence before/after, which recommendations they accepted (in the JSON export: `events`), comments.

---

## Session F — Decisions only you can make

| ID | Decision | Where to write it |
|---|---|---|
| F1 | Reference MIDI keyboard model | `docs/test-protocols/hardware.md` §1 |
| F2 | Read every ADR (`docs/adr/001…009`) and accept or amend | in each ADR's "Status" line |
| F3 | Desktop shell (Tauri or fallback) and mobile strategy, after S5/S6 | `docs/gates/phase-F0.md` "Decision" |
| F4 | Mastery thresholds, timing windows, default section size and plan (after A5, A6, E1) | tell me; I update the defaults and the gate report |
| F5 | Default lesson view (Classic vs. Top-down), after D4 and E2 | tell me |
| F6 | Sign the F0 gate (Master Doc §19 requires your own test) | `docs/gates/phase-F0.md` "Owner sign-off" |

---

## Not built yet — please don't test these

| Plan item | What | Why not yet |
|---|---|---|
| X1 (macOS) | The Mac build | needs a Mac — code ready, see `docs/setup/APPLE.md` |
| X2 | iPad / iPhone / Android app | Android APK with the songs built in builds here (2026-11-01, 345 MB), not yet run on the tablet (H5); iPad/iPhone not compiled — see `docs/setup/` (P4) |
| — | A cloud deployment of the sync server | later |

---

## Gate checklist (what your results unlock)

- **F0 gate:** S1 (B1), S2 (B3), S3 (B4), S4 on screen (B5) recorded; F1, F2, F3 decided; F6 signed. CI on GitHub never runs while nothing is pushed — your call whether to push later.
- **L1 gate:** A7 + A11 on 5 songs you know; known limitations noted (pickup bars, swing/rubato MIDI, files without a time signature).
- **L2 gate:** B1, B2, B3 (latency report), B8 (hot-plug), B9 (metronome), A9 (steady tempo label).
- **P4 gate:** G1 (soak), G2 (your 9:16 video), G3 (3 songs), G5 (OBS), E3 (creators).
- **P5 gate:** H1 (5 songs incl. one Indian), H2 (raga hedging), H3 (3 songs), H4, E4 (second beginner round).
- **L3 gate:** A3 (feedback correctness), A4 (rhythm), A10 (resume after restart), B6 + B7 (whole songs), E1 (beginner study).
