# Song analysis: what it can and cannot tell you

*Plan P5.5. Applies to `analysis-1` (services/analyzer/src/analyzer/analysis.py) and the on-device analysis `device-1` (packages/music-core/src/analysis.ts). Measured on 2026-10-21.*

Everything the analysis says is a **candidate with a confidence**. The app shows that confidence and lets you accept, edit, reject or revert each value. Your corrections are stored separately from the analysis, so re-running it never overwrites them.

## How it was measured

- **Evaluation set:** `fixtures/eval/`, 40 MIDI files generated from a fixed seed by `fixtures/eval/generate_eval.py`. Each file has a label for every bar.
  - 32 tonal songs: all 12 tonics, 16 major and 16 minor, 6 in 3/4, and 4 forms (AABA, ABAB, IABAO, ABBA). Each song has a melody plus left-hand triads, and repeated sections really repeat.
  - 8 raga melodies with a tanpura drone, Sa = C♯: Yaman, Bhairav, Kafi, Bhupali, Malkauns, Bhairavi, Khamaj and Todi.
- **Run it:** `uv run --project services/analyzer python -m analyzer.evaluate`. This writes [`evidence/phase-P5/analysis-eval.json`](../evidence/phase-P5/analysis-eval.json). The pytest suite fails if a metric drops below its threshold.
- **Important:** the set is **synthetic and clean**. It has quantised rhythm, block triads in the left hand and exact repeats. Real recordings and hand-played MIDI will score lower. Treat these numbers as an upper bound and a regression guard, not a promise. The manual review of 5 real songs (`OWNER_TEST_GUIDE.md`, Session H) is the real-world check.

## Results

| Analysis | Metric | Measured | Threshold |
|---|---|---|---|
| Key (device + service) | top-1 correct (tonic and mode) | **93.8 %** (30/32) | ≥ 80 % |
| Key | right key among the top 2 | 100 % | — |
| Metre | matches the file's time signature | 100 % | = 100 % |
| Chords | right chord (root + quality) per bar | **100 %** (992 bars) | ≥ 85 % |
| Sections | boundary F-measure, within ±1 bar | **0.965** (precision 0.943, recall 1.0) | ≥ 0.8 |
| Sections | label agreement (pairwise F over bars) | **0.974** | ≥ 0.8 |
| Motifs | repeated sections start a found repeated figure, within ±1 bar | **84.6 %** | ≥ 80 % |
| Raga influences | true raga + Sa ranked first / in the top 3 | **8/8 / 8/8** | top 3 ≥ 75 % |
| Raga influences | never a single unflagged label | always flagged, ≥ 2 candidates, confidence ≤ 0.6 | always |

Both key errors were relative major/minor confusions: C major was read as A minor, and E♭ minor as F♯ major. Both had low confidence (0.11 and 0.18), and the right key was second.

## What each part can and cannot infer

### Key (Krumhansl–Kessler profile correlation)
- **Can:** find the tonal centre of tonal music from the notes, and say how clearly it wins over the runner-up.
- **Cannot:**
  - reliably tell relative major from relative minor when the music sits on shared chords
  - detect a key change (one key per song for now)
  - name modal or raga-based music correctly: a "key" there is only the nearest Western fit
- **Mixed sources:** if the melody and the whole arrangement disagree, the result says so and caps its confidence at 0.35. The full Jan Gan Man file is an example: an E-minor guitar loop sits under a D♭ piano melody.

### Metre
- Read from the file's time signature, never inferred from the notes.
- A file without one is flagged ("assumed 4/4", confidence 0.4).
- Pickup bars, metre changes inside a bar, and files whose barlines don't match the music are taken at face value.

### Chords (per-bar chroma, triad templates, bass-weighted, slight preference for chords in the key)
- **Can:** major, minor and diminished triads, one per bar, with the top 3 candidates.
- **Cannot:**
  - 7ths, sus, add9, inversions as named chords, or slash chords
  - two chords in one bar (the stronger one wins)
  - chords implied by a melody alone. A single melody line gives weak, low-confidence guesses: the Jan Gan Man melody-only file shows this.

### Sections (repeated bar blocks on a self-similarity matrix, plus chord-progression loops)
- **Can:** find where material repeats, label the repeats (A, B, A …), and find boundaries between different chord loops.
- **Cannot:**
  - know what a section is called (verse, chorus): letters only, which you can rename
  - find a boundary inside music that never repeats or changes progression
  - tell a variation from new material
- **Silent stretches:** a section with no notes, such as an intro of silence, becomes no practice section in Learn.
- **What your section edits drive:**
  - Learn's "Song form" practice sections
  - the Performance Mode drop: it lands where the section containing the climax starts

### Repeated figures (motifs)
- **Can:** find the same intervals and rhythm in the top voice, at any pitch, and say when they repeat.
- **Cannot:**
  - match ornamented or rhythmically varied repeats
  - see figures in inner voices or the bass

### Mood tags (heuristic)
- A guess from tempo, average velocity, note density, register and mode. At most three tags, each with the evidence it used and a confidence capped at 0.85.
- It knows nothing about lyrics, orchestration, culture or performance context. "Majestic" and "tender" in particular are weak.

### Raga influences (scale similarity)
- **Can:** say which raga *scales* the notes fit, and with what Sa. Sa comes from:
  - a drone track, if there is one
  - low notes and the first and last notes
  - the detected tonic
- **Cannot:** identify a raga. Ragas are defined by phrasing (pakad, chalan), ornaments (meend, gamak), emphasis (vadi/samvadi) and time of performance, which a scale match cannot see. Several ragas share a scale:
  - Bilawal, Yaman, Khamaj, Kafi, Asavari and Bhairavi are all rotations of the major scale
  - Malkauns is a subset of Bhairavi
  
  The output is therefore always flagged `candidate: true`, lists at least two influences, caps confidence at 0.6, and carries a note saying so. In the app it reads "Possible raga influences".
- Indian film songs often mix scales or borrow notes, so expect several plausible influences rather than one.
- **Example:** the Jan Gan Man melody gives Bilawal with Sa = C♯/D♭ first. That fits the anthem's usual description (Alhaiya Bilawal), but it is still a scale match, not an identification.

## The Sutra coach (P5.4): what it does with this

- The coach reads **practice attempts**, not the song analysis.
- Every suggestion carries the rule that fired, a confidence and the evidence it used (shown under "Why?"). Every suggestion can be dismissed. Accepts and dismissals are logged on the device to tune the rules.
- It describes the playing ("your last three tests averaged 80 % right notes against 95 % for your first three") and never the learner's state. A banned-phrase list is enforced by a property test over 400 generated histories plus a wording snapshot.
- The rules are hand-written and untested with real learners. Whether learners who follow suggestions improve faster is the open human question for the P5 gate (Session H, E4).
