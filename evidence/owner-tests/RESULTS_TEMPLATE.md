# Owner test results — YYYY-MM-DD

Copy this file to `evidence/owner-tests/<date>-results.md`. Steps for every ID are in [`docs/OWNER_TEST_GUIDE.md`](../../docs/OWNER_TEST_GUIDE.md).
Result: **PASS** / **FAIL** / **SKIP**. For a FAIL, write what you did, what you expected and what happened (bar numbers, screenshots in `evidence/owner-tests/<date>/`).

**Machine:** Windows 11 Pro · Chrome ___ / Edge ___ · GPU RX 6700 XT · Monitor ___ Hz
**Reference keyboard:** ________________________
**App commit:** `git log -1 --oneline` → ________

## Session A — learning loop (no keyboard)

| ID | Test | Result | Notes |
|---|---|---|---|
| A1 | Learn mode, 3 repeats | | Is 50 % a comfortable start? |
| A2 | Practise waits; wrong keys never skip | | |
| A3 | Test feedback: wrong / early / late / missed shown correctly and specifically | | |
| A4 | Rhythm mode: rushing / dragging feedback | | |
| A5 | Mastery after 3 passes; slow-down suggestion after 2 fails; "Not now" | | Thresholds too strict / too easy? |
| A6 | Bracketed plan (with and without joins); section sizes | | Best default size: ___ plan: ___ |
| A7 | Split / join / move; survives reload; reset | | |
| A8 | Sheet music vs. a real score | | Wrong bars: |
| A9 | Steady tempo clearly labelled; tempo-change fixture | | |
| A10 | Resume after closing the browser; results; export | | |
| A11 | 5 of your own songs: bars / sections / tempo | | Song 1: · Song 2: · Song 3: · Song 4: · Song 5: |
| A12 | Loading banner on a cold cache | | |
| A13 | Hands picker · hint timings · follow-me (slower and faster) | | Hint timings OK? |

## Session B — MIDI keyboard

| ID | Test | Result | Numbers / notes |
|---|---|---|---|
| B1 | S1 Chrome: detect · monotonic · hot-plug · notes scored | | |
| B1 | S1 Edge: same | | |
| B2 | Calibration: MIDI ___ ms ±___ · screen keys ___ ms ±___ | | Test fairer afterwards? |
| B3 | S2 input-to-visual (MIDI), 30 presses | | median ___ ms · p95 ___ ms · CSV: |
| B3 | S2 input-to-sound (MIDI) | | median ___ · p95 ___ |
| B3 | S2 virtual key (touch) | | median ___ · p95 ___ |
| B4 | S3 jitter (1 000 clicks, loopback) | | p50 ___ · p95 ___ · max ___ · drift ___ ppm |
| B5 | S4 on screen, dense file, all views | | FPS: classic ___ runway ___ topdown ___ |
| B6 | Whole song on the MIDI keyboard | | Time: ___ · hard steps: |
| B7 | Whole song on the on-screen piano | | |
| B8 | Unplug / re-plug mid-session | | |
| B9 | Metronome at 40 / 60 / 100 % | | |

## Session C — other devices

| ID | Device + browser | Result | Notes |
|---|---|---|---|
| C1 | Touch piano, chords | | |
| C2 | Phone-width layout | | |
| C3 | Separate progress per device | | |
| C4 | HTTPS + MIDI on Android | | |

## Session D — visuals and video

| ID | Test | Result | Notes |
|---|---|---|---|
| D1 | Studio 1080p60 export vs. earlier | | |
| D2 | 4K60 CLI export, bitrate | | ffprobe: |
| D3 | 9:16 cinematic sargam clip | | |
| D4 | Judged-note colours readable; preferred lesson view | | View: |

## Session G — Performance Mode

| ID | Test | Result | Notes |
|---|---|---|---|
| G1 | 10-min live soak: fps range · quality drops · memory start/end | | |
| G2 | Recorded take → 9:16 cinematic video | | |
| G3 | Suspense/release on 3 songs (auto drop OK? markers?) | | Song 1: · Song 2: · Song 3: |
| G4 | Packs: keep / fix | | |
| G5 | OBS overlay works? latency median / p95 | | |

## Session H — Song analysis and the Sutra coach

| ID | Test | Result | Notes |
|---|---|---|---|
| H1 | Analysis of 5 songs (incl. one Indian): key / chords / sections / motifs / mood right, close or wrong; corrections kept after Re-analyse; Revert all works | | Song 1: · Song 2: · Song 3: · Song 4: · Song 5 (Indian): |
| H2 | Raga influences hedged (≥ 2 candidates, "not an identification"); candidates sensible; wording OK | | |
| H3 | Section edits on 3 songs: drop follows sections in Studio; Learn "Song form" sections useful | | Song 1: · Song 2: · Song 3: |
| H4 | Coach suggestions + "Why?" evidence make sense; no feelings-talk; any wrong or annoying suggestion | | |

## Decisions (Session F)

| ID | Decision |
|---|---|
| F1 | Reference keyboard: |
| F2 | ADRs accepted / amended: |
| F3 | Desktop shell / mobile strategy: |
| F4 | Thresholds / defaults to change: |
| F5 | Default lesson view: |
| F6 | F0 gate signed: yes / no |
