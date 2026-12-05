# KeySutra: UI and brand

A picture of every screen, in tablet/desktop landscape and phone portrait, with what each one is for and what to look at in a redesign. Open **index.html** in a browser to see them all side by side.

Design system v2 (design-system/) applied on 2026-12-06. Captured from app 1.4.0 (the pages the Android app ships), with the three built-in songs, no hub and no MIDI keyboard. Landscape is 1480 × 924 (Galaxy Tab landscape, also a laptop window); portrait is a 390 × 844 phone. Long pages are captured whole.

## The big picture

- **One product, one palette (done 6 Dec 2026).** Design system v2 is applied everywhere: obsidian and warm surfaces, gold for actions and selection, ivory text, blue for live signals, purple for the AI coach and the Composer. The tokens live in `apps/web/src/app/tokens.css` (a copy of `design-system/tokens.css`).
- **Navigation by the four pillars (done).** Learn · Perform · Create · Share on every desktop page; owner and developer pages are under ⚙ Tools.
- **Play app (done).** Song cards with a mastery ring and a Play / Resume pill; our own transport bar instead of the browser's video controls; the "Press F♯4 · Finger 2" prompt is a big pill over the keys; on phones Learn | Practise moves under the title so it is not cut short.
- **Guitar and drums (done).** The guitar view has a bouncing ball, finger numbers, chord names with strum arrows, a chord box and a wooden fretboard; the drum view has a kick lane, beat lines and a one-bar grid counted 1 e & a.
- **Traditional notation is hidden by default** in Learn; one button shows it.
- **Still open.** Tablet screens could use their width better (song list, help page); Studio's inspector and the Composer's song page keep their older layout inside the new colours; phone layouts of the desktop pages are still the desktop ones squeezed down.

## Sections

### Brand

- [Brand: design system v2](00-brand/README.md): The logo, colours and type the app uses since 6 Dec 2026 (design system v2, in design-system/: tokens.css, DESIGN_SYSTEM.md and the index.html showcase).

### Play app (Android tablet and phone)

- [Play: song list](01-play-song-list/README.md): The first screen of the Android app.
- [Play: Learn mode](02-play-learn/README.md): Watching a section: the video plays the falling notes, with a finger number on each note, and the learner listens and watches before practising.
- [Play: Practise mode](03-play-practise/README.md): Playing along: the video stops at each note until the learner presses the right key (on screen, on a MIDI keyboard or, from 1.4.0, on a real piano through the microphone).
- [Play: Letters view](04-play-letters/README.md): The section as a line of note letters (with finger numbers) in place of the video, for learners who read letters better than falling bars.
- [Play: Settings sheet](05-play-settings/README.md): The ⚙ sheet inside a song.
- [Play: Practise with the microphone](06-play-microphone/README.md): Practise with the 🎤 Mic button on: the app listens to a real piano or a keyboard's speaker and moves on when it hears the right note.
- [Play: Help panel](07-play-help-panel/README.md): The ? button opens a search: "What do you want to do?".
- [Play: Guided steps](08-play-guided-steps/README.md): After choosing a topic, a bubble points at the real control to tap next ("Tap a song to open it") and moves on when the learner taps it.
- [Help page](09-help-page/README.md): All help topics on one page, grouped (Getting started, Learn, Practise, Your progress, Settings), each with numbered steps and a Show me button that starts the guided steps.

### Studio and creation tools (desktop)

- [Studio (video maker)](10-studio-home/README.md): The desktop home: make a falling-note tutorial video from a MIDI file.
- [Composer](11-compose/README.md): Suggests chords, guitar and drum parts for a song from what you played or imported.
- [Perform](12-perform/README.md): Play live on a MIDI or on-screen keyboard and record it, with the falling notes as a stage.
- [Recordings](13-media/README.md): Import audio or video of a song; shows the waveform, sections and a tempo grid, and can turn it into a MIDI song.
- [Overlay](14-overlay/README.md): A see-through keyboard for streaming or screen recording (put over a camera or game capture).

### Learn (desktop)

- [Learn (desktop practice)](20-learn/README.md): The full practice room on a computer: sections on the left, the falling notes and sheet music in the middle, coaching and settings on the right.
- [Learn on guitar](27-learn-guitar/README.md): The guitar view of a song in the learning room: string lanes in tab order (high e on top) sliding to the now line, over a fretboard.
- [Learn on drums](28-learn-drums/README.md): The drum view of a song: a lane per kit piece (the kick has its own), a one-bar beat grid, and the kit.
- [Your songs (library)](21-library/README.md): The song list for desktop Learn: a welcome with the four steps, "continue where you left off", and each song with Start / Continue, Results and Compose.
- [Results](22-results/README.md): Practice results for one song: mastery by section, timing, accuracy over time, all attempts.

### Teaching (desktop)

- [Lessons](23-lessons/README.md): A teacher builds a lesson for a student from a song: steps, instructions, rules; shared as a file.
- [Classes and courses](24-teach/README.md): Teachers share courses and see the progress students choose to share.

### Owner tools

- [Insights](25-insights/README.md): Usage numbers worked out on this device (time to first passed test, sections mastered, days practised…).
- [Hardware test bench](26-lab/README.md): Tests for MIDI input, latency and the click generator, used in the owner tests.

### Account and privacy

- [Sync & privacy](30-sync/README.md): What stays on the device and what an optional sync server keeps, and the form to turn sync on.
- [Privacy, rights & help](31-privacy/README.md): What is stored where, music rights, takedown requests, and the rules for students and children.
- [Access code](32-unlock/README.md): The hub's lock screen: enter the access code to open it.

## Updating the pictures

1. Build the app pages: `cd apps/desktop && npm run build:static -w @keysutra/web && node scripts/android-songs.mjs`.
2. Take the screenshots: `node design/ui-redesign/capture.mjs design/ui-redesign` (needs Chrome).
3. Rewrite the pages: `python design/ui-redesign/build.py`.

The brand board (00-brand/landscape.png and portrait.png) is drawn by `brand_board.py`.
