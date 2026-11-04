# Plan: the seven improvements from the KeySutra feedback (2026-11-04)

The main device is the Galaxy Tab Ultra running the Android app. Its songs are built in and play as
pre-rendered videos (**Play**, `apps/web/src/components/play/`). So every item is planned for Play
first; the live-drawn **Learn** page (`apps/web/src/components/learn/`) follows where it applies.

One rule shapes items 1 and 2: the falling notes are *inside* the video. Anything new on screen is
drawn **as a layer over or beside the video from the song's timeline** (notes, times, sections are
already in `timeline.json`), so it works at once with the songs already in the app and can be
switched on and off. Where it should also be part of the picture (finger numbers on the falling
bars), the hub re-renders the videos and a new app version ships them.

Suggested order (each phase ends with a new APK, version raised, installed over the old one):

| Phase | Items | Why first | Size |
|---|---|---|---|
| A ✓ | 5 logo, 4 progress & resume, 2 letter notation | quick, visible, no new engine | done 2026-11-04, app 1.1.0 |
| B ✓ | 1 finger numbers | needs a fingering algorithm and a re-render | done 2026-11-04, app 1.2.0 |
| C ✓ | 6 modern UI, 7 help & guided tours | the help tours point at the new layout, so they come together | done 2026-11-04, app 1.3.0 |
| D ✓ | 3 microphone note detection | the largest; must be tested on the tablet with a real piano | done 2026-11-04, app 1.4.0 (owner test on the tablet still to do) |

---

## 1. Finger numbers in Learn

**Today:** nothing for piano fingering (only guitar strings/frets, `packages/music-core/src/instruments.ts`).
MIDI files almost never carry fingering, so it has to be worked out.

**Plan**
1. `packages/music-core/src/piano-fingering.ts`: `pianoFingering(notes) → Map<noteId, 1–5>` per
   hand (the timeline's `hand: 'L' | 'R'`). A shortest-path (Viterbi) search over fingers 1–5 for
   each note, with costs taken from the standard piano-fingering rules:
   - comfortable and maximum stretch for each finger pair (e.g. 1–2 up to a 5th, 3–4 small);
   - thumb-under / finger-over crossings allowed only with the thumb, and only stepwise;
   - thumb and 5th finger on black keys cost extra;
   - repeated notes may change finger (cheap), large leaps reset the hand position;
   - chords: fingers assigned low to high in the right hand, high to low in the left.
   Fast enough for a whole song in milliseconds (5 states × notes).
2. Timeline: an optional `finger` on each note (`packages/timeline-schema`, v2), filled by the hub
   when it renders; a teacher's correction in the lesson editor overrides it.
3. Play: the next lit key shows its finger number (a small circle on the key) and, during the
   video, the falling note's finger appears above the key it lands on — an overlay positioned from
   the keyboard range already known for the song. On/off with a **Fingers** toggle.
4. The video itself: a `finger` label mode in `packages/engine/src/labels.ts` writes the number on
   each falling bar; the hub re-renders (`npm run hub -- --res 1080p`), and the next app version
   carries the new videos.
5. Learn page: the same toggle uses the engine label mode live.

**Done when:** unit tests on scales (C major: 1-2-3-1-2-3-4-5 right hand), arpeggios and the three
built-in songs give playable fingerings (no impossible stretches, no 4-over-5); a pianist checks
the three songs once (owner test).

**Done (phase B, app 1.2.0):**
- `packages/music-core/src/piano-fingering.ts` with `pianoFingering`, plus tests in
  `tests/piano-fingering.test.ts`. They cover scales in both hands, a five-finger position,
  arpeggios, chords and repeated keys. They also check every note of the built-in songs: none is
  unfingered, no finger slides to another key, and no fingers other than the thumb cross.
- The engine has a `finger` label mode on the falling notes. Short notes get a smaller number, so
  every note still shows one.
- The hub now renders with `labels: finger` and `framing: song`. The video zooms to the song's
  keys, so the numbers are readable. Both settings are part of the preset key, so changing them
  renders every song again.
- Play: a **Fingers** checkbox (remembered). It shows the finger on each key to press in Practise
  and under each letter in the Letters view.
- Learn: "Note names → Fingers".
- Change from the plan: there is no `finger` field in the timeline. Play and the engine both
  compute the fingering from the same notes, so they always match. The video's numbers are part of
  the picture, so the Fingers checkbox does not hide them.
- Still to do: a teacher's corrections in the lesson editor.

## 2. Letter notation instead of the falling bars

**Done (phase A):** `play/letters.ts`, the **Video · Letters · Both** switch in Play. Finger numbers under the
letters: done in phase B. Sargam is still to do (with item 6).

**Plan**
1. A view switch in the player: **Video · Letters · Both** (remembered).
2. `NoteStrip` component: one flat line of letters for the current section, e.g.
   `C C C   G E F   D D E`. Rules from the timeline:
   - letter only, no octave number (`C♯` keeps its sharp; a **Sargam** option gives Sa Re Ga,
     already in `labels.ts`);
   - a space between notes; a wider gap for a rest (gap longer than about half a beat) and a line
     break at phrase/section ends;
   - the note being played is highlighted and the line scrolls like a karaoke caption
     (`components/lyrics/Karaoke.tsx` has the scrolling logic to reuse);
   - with finger numbers on (item 1), a small number under each letter.
3. **Letters** hides the video picture but keeps it playing (it carries the sound and the clock),
   so loop, slow-down, sections and Practise all keep working unchanged.
4. Practise in Letters view: the wanted letter is highlighted; right/wrong flashes on the letter.

**Done when:** a unit test turns a known phrase into exactly the expected text; the tablet
screenshot shows the strip readable from a metre away.

## 3. Practise with the microphone (no MIDI keyboard needed)

**Approach — check the expected note instead of guessing every note.** Practise always knows
which note it is waiting for, so the engine only has to answer "is that note (or chord) sounding
now?". That is much faster and more reliable than open transcription, especially with a real
piano's strong overtones (which fool plain pitch detectors by an octave).

1. `packages/learning-engine/src/mic/` running in an **AudioWorklet** (off the main thread):
   - microphone at 48 kHz with echo cancellation, noise suppression and auto-gain **off**;
   - onset detector (energy / spectral flux rise) so a repeated same note counts again;
   - for each onset: a harmonic-sum check at the expected pitch(es) (fundamental + first harmonics,
     a few Goertzel filters, about 40 ms window) compared with the neighbouring semitones and the
     octave below/above; plus a general pitch estimate (McLeod / YIN) to report "you played E,
     wanted F";
   - target: under 80 ms from key strike to "correct", at least 95% of right notes accepted and
     very few wrong notes accepted.
2. It produces the same `InputEvent` as MIDI (`source: 'mic'`), so Practise (`wait.ts`) needs no
   other change. The input chip in the player becomes **Screen keys · MIDI · Microphone**.
3. A short mic setup: allow microphone → play C, then G → it sets the level, the noise floor and
   the piano's tuning (old acoustic pianos are often 10–40 cents flat).
4. While the mic listens, the app's own sounds (the press tone, the video) are muted or ignored for
   a moment, so it does not hear itself.
5. Android: `RECORD_AUDIO` in the manifest and the WebView permission prompt passed through to
   Android's runtime permission; checked on the tablet.
6. Later, if open listening is wanted (no expected note, e.g. free play), a small on-device model
   (Spotify's Basic Pitch, about 1 MB) can be added; not in this plan.

**Done when:** tests with recorded piano notes (the Salamander samples in the repo) at different
volumes and with background noise meet the targets; on the tablet with a real piano and with a
keyboard's speaker, one song is practised start to end (owner test).

**Done in phase D (app 1.4.0):**
- `packages/learning-engine/src/mic/detector.ts`, the `ExpectedNoteDetector`:
  - Onsets are found from a rise in high-passed energy, or in plain energy when hiss hides the attack.
  - Each onset gets a Hann-windowed Goertzel check of 8 harmonics at the expected pitch(es):
    - the window is 43 ms from G♯3 up, 64 ms for C3–B3 and 85 ms below C3;
    - the check allows for piano inharmonicity;
    - the expected note must be sharper than its neighbours and must have grown since before the onset;
    - it must not be the octave above, or a lower note (octave, fifth, twelfth) whose overtones explain it.
  - Every note of a chord is checked. A same-key repeat counts again, but string beating on a long high note does not.
  - A clear wrong note within an octave is named, so Practise counts it as wrong.
  - `estimateTuning` (−50…+50 cents, from middle C) and `measureNoise` back the setup.
- `tests/mic/` runs these checks on the Salamander recordings, decoded with FFmpeg:
  - C2–C7, loud and soft, with and without noise: **100% of right notes accepted, 0% of neighbours, fifths or octaves accepted**;
  - median delay 49 ms; 95% of notes from C3 up are decided within 80 ms;
  - chords, repeated notes, a legato melody at 4 notes a second, a flat or sharp piano, a noisy room, and noise alone (nothing heard).
- `apps/web/src/components/play/mic.ts` (microphone, AudioWorklet tap, the listening hook) and `MicSetup.tsx`:
  - a **🎤 Mic** toggle in Practise, with a level meter;
  - while it listens the video is muted and the press tone is off;
  - ⚙ → Microphone → Set up: quiet, then middle C (tuning), then G4 (check), saved on the device;
  - a help topic "Practise with the microphone".
- Android: `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` in the manifest. The Tauri WebView already passes the WebView's request on to Android's permission prompt.
- **Changed from the plan:**
  - The worklet only forwards 512-sample blocks. The detector runs on the main thread, because it costs well under 1 ms per block. Move it into the worklet if the tablet shows stutter.
  - No separate YIN or McLeod estimate: the wrong-note name comes from the same harmonic check.
  - The input chip is not built yet.
- **Known limits:**
  - Below C3, a decision takes up to about 100 ms.
  - Very soft playing in a loud room (noise rms 0.02) is heard about 70% of the time.
  - A much softer restrike under a loud ringing note can be missed.
  - A wrong note is sometimes given the wrong name, but it still counts as wrong.
- Checked in Chrome with a fake microphone playing the F♯4 recording:
  - the first F♯4 counted as right;
  - the F♯4s played after that counted as wrong while G♯4 was wanted;
  - the video was muted only while the mic was on.

## 4. Progress that is remembered: resume and percent learned

**Done (phase A) for Play:** `play/progress.ts` (kept in the app's local storage, asked to be
persistent). The Learn page's resume line (step 4 below) is still to do.

**Today:** the Learn page keeps attempt results (`@keysutra/storage`, `progress.ts` gives stages);
Play keeps nothing.

**Plan**
1. `play/progress.ts`, stored on the device (IndexedDB, with `navigator.storage.persist()` so
   Android does not clear it); it survives closing the app, restarting the tablet and installing a
   new app version over the old one. For each song:
   - where you were: section, mode (Learn/Practise), speed, time in the video;
   - each section: watched, practised, best accuracy, last date.
2. **Percent learned** = the notes in sections finished in Practise at 80% accuracy or better,
   out of all notes of the song (so long sections count more). Shown as a ring on each song in
   the list and a bar above the sections; each section chip gets a tick when learned.
3. Opening a song shows **Continue at section 4 · 62% learned** (and **Start over**).
4. The Learn page gets the same resume line from the results it already saves.
5. Clearing it: a **Reset progress** button on the song (with a confirmation).

**Done when:** unit tests for the percent; on the tablet, practise two sections, force-close the
app and restart the tablet: it offers to continue at the right section with the right percent.

## 5. The new logo

**Done (phase A):** every app icon (Android adaptive icon on near-black), the favicon, and the
header mark in Play, Studio and the access-code page. The simplified small-size tracing (step 3)
is still to do.

The chosen logo (gold infinity of strings and piano keys) is kept in
`docs/brand/keysutra-logo.png` (transparent background, stray specks from the cut-out removed).

1. App icons: a square version (logo centred with margin on a deep-black or ivory background,
   decided by looking at both) → `npx tauri icon` makes every size, including Android's adaptive
   icon (logo inside the safe 66% centre) and Windows/Mac icons.
2. In the app: the header mark (`.logo` bars in `Studio.tsx` and the Play header) becomes the
   image; favicon and the page title card.
3. Small sizes (16–32 px) lose the detail of the strings: a simplified tracing (SVG) for those,
   reviewed side by side.
4. The logo's copper/gold and ivory become the app's accent colours (item 6).

**Done when:** the icon looks right on the tablet's home screen (light and dark wallpaper) and in
the app header.

## 6. A more modern, minimal layout

Focus on the tablet in landscape and portrait; the rest of the app follows the same rules.

1. Design tokens in `globals.css`: one accent from the logo (copper/gold), ivory text on near-black,
   a spacing scale (4/8/12/16/24), one corner radius, one type scale; touch targets 44 px or more.
2. Song list: cards with title, length, progress ring (item 4), and **Continue** on the last song.
3. Player, from top to bottom:
   - top bar: back · song title · **Learn | Practise** switch · ⚙ settings;
   - the video (or Letters, item 2), as large as fits;
   - one control bar: play/pause · loop · speed · input (**Screen keys / MIDI / Mic**);
   - sections as a single scrolling row of chips with learned ticks;
   - the keys.
   Settings that are not used every minute (Fingers, view, sargam, mic setup, reset progress) move
   into the ⚙ sheet instead of sitting on the page.
4. Same treatment for the Library, Learn and the menu, in a second pass.
5. Checked with screenshots at the tablet size (1480×924 and 924×1480), and no sideways scrolling.

**Done in phase C (app 1.3.0)** for Play: tokens scoped to `.play`/`.help-page` in `globals.css`,
song cards with a progress ring and a **Continue** card, the top bar, one control bar (Play/Pause ·
Loop · speed), section chips, keys, and the ⚙ sheet (view, Fingers, keep on device, reset). Every
Play control is 36 px or more (most 44 px); no sideways scroll at either tablet size.
Still to do: the **input** picker in the control bar (with the microphone, phase D), sargam, and
the second pass for Library, Learn and the menu (point 4).

## 7. Help: a help page and a floating help button with guided steps

1. `help/topics.ts`: one list of tasks, each with a title, search words and steps, e.g. *Practise
   with the microphone*, *Connect a MIDI keyboard*, *Loop a section*, *Slow a song down*, *Show
   finger numbers*, *Switch to letters*, *See my progress*. Used by both the page and the button,
   and built into the app, so it works offline.
2. **Help page** (`/help`, in the menu): search box, topics grouped, each topic's steps with small
   pictures; a **Show me** button starts the guided steps.
3. **Floating help button:** a small translucent **?** in the bottom-right corner (above the keys,
   clear of the tablet's gesture area; it fades while a song is playing). Tap → a search sheet;
   choose a task → the **on-screen guide**: the screen dims, the control to use is spotlighted with
   a short bubble ("Tap Loop to repeat this section"), **Next / Back / Close**; it opens the right
   page or tab first when needed.
4. Our own small guide component (no extra library): controls carry a `data-help="loop"` mark, and
   each step names the mark it points at.
5. A test opens every topic and checks each step finds its control, so the help never points at a
   button that has moved (the UI changes in item 6 make this important).

**Done in phase C (app 1.3.0):** `components/help/topics.ts` (12 topics, search that also finds
plurals), `/help` with search, groups and **Show me** (`/play?guide=<topic>`), the floating **?**
(fades to 22% while a song plays) with its search sheet, and the guide (dim, spotlight, bubble,
Next / Back / Close; tapping the spotlighted control also moves on, and steps already done, such as
opening a song, are skipped). `tests/help-topics.test.ts` checks every step's `data-help` mark is
in the Play page's code. Still to do: small pictures on the help page, and the *Practise with the
microphone* topic (phase D).

---

## Each new app version

Render on the hub (1080p) → raise `"version"` in `apps/desktop/src-tauri/tauri.android.conf.json`
→ `npx tauri android build --apk --target aarch64` → `node scripts/android-package.mjs aarch64` →
install over the old app (same signing key; see `docs/setup/ANDROID.md`). Progress saved by
item 4 is kept across these updates.

## Owner tests to add (docs/OWNER_TEST_GUIDE.md)

- Fingers: a pianist checks the suggested fingering of the three songs.
- Microphone: one song practised with a real piano, and once with a keyboard's speaker, in a quiet
  and in a normal room.
- Progress: restart the tablet mid-song; it continues where it stopped with the same percent.
- Help: three people who have not used the app find "loop a section" and "practise with the
  microphone" through the help button alone.

## Assumptions (say if any is wrong)

- Fingering is suggested by the app; a teacher can correct it, but none is entered by hand first.
- Letters drop the octave as asked; very high or low notes are not marked.
- "Learned" means finished in Practise at 80% accuracy or better.
- Microphone listening is for Practise (checking the expected note), not free transcription.
- The work runs in the order A → D, one app version per phase.
