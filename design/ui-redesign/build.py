"""Writes the README in each section folder, the top README.md and index.html (the overview).
Run from the repo root:  python design/ui-redesign/build.py
The screenshots come from capture.mjs (see README.md, "Updating the pictures")."""
import html
import os

ROOT = os.path.dirname(os.path.abspath(__file__))

# (folder, title, group, what it is, what is on it, notes for the redesign)
S = [
    ("00-brand", "Brand: design system v2", "Brand",
     "The logo, colours and type the app uses since 6 Dec 2026 (design system v2, in design-system/: tokens.css, DESIGN_SYSTEM.md and the index.html showcase). Logo files are in this folder: logo-full-source.png (the original artwork), logo-mark.png (the small mark in the app) and app-icon.png (home-screen and browser icon).",
     ["Logo: a copper-gold infinity loop made of piano keys, named KeySutra.",
      "Colours: obsidian (#050507) with warm surfaces, warm ivory text (#f6e7cf), metallic gold (#cd9753) for actions and selection, amber (#eb892d) for finger badges, electric blue (#1c8fbe) for live signals (lit keys, MIDI, mic, scrubbers), electric purple (#7044b4) for the AI coach and the Composer.",
      "Type: Outfit for interface text, Cinzel for brand and titles, JetBrains Mono for musical data (BPM, times, note counts).",
      "Video themes: Royal Gold is now the default in Learn and Studio; Aurora, Tiranga, Neon Synthwave, Mono, Monsoon and Festival stay available."],
     ["Done: one palette for the whole product (the gold Play app and the cyan/violet desktop are now one look).",
      "Done: the KEYSUTRA wordmark in Cinzel on Play and every desktop page.",
      "The logo is detailed artwork; at small sizes (the 36 px mark in the top bar, the app icon) the keys inside it are hard to read.",
      "The video themes set their own colours, so the videos and the interface around them do not always match."]),

    ("01-play-song-list", "Play: song list", "Play app (Android tablet and phone)",
     "The first screen of the Android app. It lists the songs built into the app; tapping one opens the player.",
     ["Top bar: logo and name, a Help link.",
      "One card per song with its length and \"in this app\".",
      "A note on which app version the songs came with.",
      "The round ? help button in the corner (it opens the help panel)."],
     ["Very empty on a tablet: three small cards in the top-left of a large dark screen.",
      "No pictures, progress or \"continue\" on the cards; the percent learned only shows inside a song.",
      "Phone: fits."]),

    ("02-play-learn", "Play: Learn mode", "Play app (Android tablet and phone)",
     "Watching a section: the video plays the falling notes, with a finger number on each note, and the learner listens and watches before practising.",
     ["Top bar: back, song title, Learn | Practise switch, ⚙ settings.",
      "The video (falling notes onto a 3D keyboard), with the browser's own video controls.",
      "Controls: Play section N, Loop, speed 50% / 75% / 100%.",
      "A one-line hint, the % learned bar, the section chips (1, 2, 3… with the note count) and an on-screen keyboard."],
     ["Phone portrait: fixed on 5 Dec 2026 (it used to be 469 px wide on a 390 px phone and scrolled sideways). Everything now fits; the top bar is tight, so the song title is cut to \"lax…\".",
      "Two keyboards on screen at once (the one in the video and the on-screen one) can confuse a beginner.",
      "Many small controls of equal weight; the main action (Play) does not stand out much on the tablet.",
      "The section chips run off the right edge on a phone with no hint that they scroll."]),

    ("03-play-practise", "Play: Practise mode", "Play app (Android tablet and phone)",
     "Playing along: the video stops at each note until the learner presses the right key (on screen, on a MIDI keyboard or, from 1.4.0, on a real piano through the microphone).",
     ["The key to press is lit on the on-screen keyboard, with its finger number.",
      "Controls: Start section N (or Again / Next section), 🎤 Mic, speed.",
      "The status line says what to press (\"Press F♯4\") and shows the score at the end.",
      "A right note flashes green, a wrong one red."],
     ["Phone: fits the screen since the 5 Dec 2026 fix (it used to scroll sideways).",
      "The instruction \"Press F♯4\" is small grey text; it is the most important thing on the screen.",
      "No visible score or streak while playing; the result only appears as one line at the end."]),

    ("04-play-letters", "Play: Letters view", "Play app (Android tablet and phone)",
     "The section as a line of note letters (with finger numbers) in place of the video, for learners who read letters better than falling bars. Chosen under ⚙ → Show.",
     ["Big note letters (F♯, G♯…) with the finger number under each; the current one lit gold.",
      "The same controls, sections and keyboard as Learn."],
     ["The letters wrap into a dense block; there is no sense of rhythm (long and short notes look the same).",
      "Western letters only; sargam (Sa Re Ga) is planned but not built.",
      "Phone: fits the screen since the 5 Dec 2026 fix (it used to scroll sideways)."]),

    ("05-play-settings", "Play: Settings sheet", "Play app (Android tablet and phone)",
     "The ⚙ sheet inside a song.",
     ["Show: Video / Letters / Both.",
      "Finger numbers on the keys and letters (on/off).",
      "Microphone: set it up for this room and piano (1.4.0).",
      "Keep on this device / Remove (songs from the hub), and Reset progress."],
     ["Phone portrait: fixed on 5 Dec 2026. The sheet used to open below the bottom of the screen (a side effect of the page being too wide); it now rises from the bottom with every row visible.",
      "On the tablet it is a small dialog low on the screen, over a dimmed page."]),

    ("06-play-microphone", "Play: Practise with the microphone", "Play app (Android tablet and phone)",
     "Practise with the 🎤 Mic button on: the app listens to a real piano or a keyboard's speaker and moves on when it hears the right note. The video is muted while it listens.",
     ["The Mic button turns gold and shows a small level meter.",
      "If the microphone is refused or fails, a line under the video says so."],
     ["The meter is tiny; learners will want a clearer \"I hear you\" signal.",
      "The microphone setup lives in ⚙, far from the Mic button."]),

    ("07-play-help-panel", "Play: Help panel", "Play app (Android tablet and phone)",
     "The ? button opens a search: \"What do you want to do?\". Typing a word lists the matching help topics.",
     ["Search box, matching topics with their group, a link to all help topics."],
     ["On the tablet the panel is a small box in the bottom middle; the page behind it is darkened.",
      "Phone: fits."]),

    ("08-play-guided-steps", "Play: Guided steps", "Play app (Android tablet and phone)",
     "After choosing a topic, a bubble points at the real control to tap next (\"Tap a song to open it\") and moves on when the learner taps it.",
     ["A spotlight on the control, a bubble with the step (\"Loop a section · 1 of 5\"), Close and Next."],
     ["The bubble is a light card on a dark app; it is clear but looks like it belongs to a different product."]),

    ("09-help-page", "Help page", "Play app (Android tablet and phone)",
     "All help topics on one page, grouped (Getting started, Learn, Practise, Your progress, Settings), each with numbered steps and a Show me button that starts the guided steps.",
     ["Search, group headings, topic cards with steps, gold Show me buttons."],
     ["A long, text-heavy page; there are no pictures of the controls.",
      "On a tablet it uses only the left half of the screen."]),

    ("10-studio-home", "Studio (video maker)", "Studio and creation tools (desktop)",
     "The desktop home: make a falling-note tutorial video from a MIDI file. Preview on the left, settings down the right.",
     ["Top bar: KeySutra Studio and \"Learn this song\".",
      "Big preview of the video with the song title card, a timeline with play, time and speed.",
      "Right column: Score (song, upload MIDI), Parts, View (Classic, Runway, Top down, Cinematic), Keyboard, Mode, Look (theme swatches)."],
     ["A dense tool screen with very small labels in the right column.",
      "Phone: the right column stacks under the video; usable but long.",
      "Cyan button styling differs from the gold of the Play app."]),

    ("11-compose", "Composer", "Studio and creation tools (desktop)",
     "Suggests chords, guitar and drum parts for a song from what you played or imported.",
     ["One row per song with a wide Compose button."],
     ["Very wide gradient buttons for a simple list; lots of empty space."]),

    ("12-perform", "Perform", "Studio and creation tools (desktop)",
     "Play live on a MIDI or on-screen keyboard and record it, with the falling notes as a stage.",
     ["Top bar with instrument, view and theme choices, Record, and a full-width keyboard along the bottom."],
     ["Without a MIDI keyboard the screen is mostly empty black.",
      "Tiny controls packed into the top bar."]),

    ("13-media", "Recordings", "Studio and creation tools (desktop)",
     "Import audio or video of a song; shows the waveform, sections and a tempo grid, and can turn it into a MIDI song.",
     ["Import button, an empty list (\"No recordings yet\") and an empty work area."],
     ["The empty state gives no picture of what the tool does."]),

    ("14-overlay", "Overlay", "Studio and creation tools (desktop)",
     "A see-through keyboard for streaming or screen recording (put over a camera or game capture).",
     ["Only a keyboard along the bottom; the rest is transparent."],
     ["Looks blank on its own; that is by design."]),

    ("20-learn", "Learn (desktop practice)", "Learn (desktop)",
     "The full practice room on a computer: sections on the left, the falling notes and sheet music in the middle, coaching and settings on the right. Four steps per section: Learn, Practise, Test, Rhythm.",
     ["Top nav (since 6 Dec 2026): KEYSUTRA, the four pillars Learn · Perform · Create · Share (each opens its pages), the song's own links (Compose, Results), Sync, Help and ⚙ Tools (Privacy, Insights, Hardware lab, Timeline inspector).",
      "Left: sections with bars and note counts. Middle: step tabs, tempo, the notes, keyboard. Traditional sheet music is hidden by default since 5 Dec 2026; the 𝄞 Show sheet music button (or Look → Sheet music) brings back standard notation or the time strip. Right: progress, tips, input delay, look settings."],
     ["The densest screen in the product: three columns of small controls.",
      "Phone portrait: fits the screen since the 5 Dec 2026 fix (it used to be 685 px wide); the sections become a sideways strip.",
      "Done: owner tools moved into ⚙ Tools; the AI coach is a purple card; selects and buttons are styled; the song title shrinks so the bar stays one row."]),

    ("27-learn-guitar", "Learn on guitar", "Learn (desktop)",
     "The guitar view of a song in the learning room: string lanes in tab order (high e on top) sliding to the now line, over a fretboard.",
     ["A gold ball bounces along the now line onto each note or chord as it is due.",
      "Each fretted note shows its fret, and its left-hand finger in an amber badge (one finger per fret; the hand moves only when it must).",
      "Chords (3+ strings) get a gold bracket, their name when it changes (Em, D/A, C/E) and a strum arrow: down on the beat, up between beats.",
      "A chord box on the right shows the shape to hold now or next, with fingers, × for strings not played and o for open strings.",
      "Rosewood fretboard with pearl inlays, ivory nut, metal frets, bronze and steel strings; the frets to hold light up with the finger badge. Notes turn green when played right."],
     ["A busy accompaniment (this one strums every half beat) fills the lanes; a slower tempo or a smaller section helps.",
      "Fingers are a suggestion from a simple rule; open chords sometimes get an unusual fingering."]),

    ("28-learn-drums", "Learn on drums", "Learn (desktop)",
     "The drum view of a song: a lane per kit piece (the kick has its own), a one-bar beat grid, and the kit.",
     ["Falling gems per kit piece with beat lines (bars in gold) and the count at the side.",
      "The beat grid: a row per piece, a column per 16th, counted 1 e & a 2 e & a…; a playhead, accents (>) and hits that flash; the count and bar shown big.",
      "The kit seen from above lights each pad when it is due and when you hit it; on-screen pads below for playing without an e-kit."],
     ["This example song has a sparse drum part; a full groove fills the grid (see evidence/instruments/learn-drums.png)."]),

    ("21-library", "Your songs (library)", "Learn (desktop)",
     "The song list for desktop Learn: a welcome with the four steps, \"continue where you left off\", and each song with Start / Continue, Results and Compose.",
     ["Welcome card, continue card, song rows with three actions each."],
     ["Phone portrait: fits the screen since the 5 Dec 2026 fix (its menu used to be 623 px wide; it now wraps onto two lines).",
      "Different from the Play song list (cards vs rows), though both list the same songs."]),

    ("22-results", "Results", "Learn (desktop)",
     "Practice results for one song: mastery by section, timing, accuracy over time, all attempts.",
     ["Shown here with no song chosen: a red note and empty tables."],
     ["Mostly empty tables and small grey text; no chart until two tests are done."]),

    ("23-lessons", "Lessons", "Teaching (desktop)",
     "A teacher builds a lesson for a student from a song: steps, instructions, rules; shared as a file.",
     ["Your lessons, New lesson from a song, Import a lesson file."], ["Empty state with no example."]),

    ("24-teach", "Classes and courses", "Teaching (desktop)",
     "Teachers share courses and see the progress students choose to share. Needs a sign-in to the KeySutra server.",
     ["Sign-in form (email, age check) and a wide Sign in button."], ["Only a sign-in form until set up."]),

    ("25-insights", "Insights", "Owner tools",
     "Usage numbers worked out on this device (time to first passed test, sections mastered, days practised…). Nothing is sent anywhere.",
     ["A switch to record usage events, download / delete, and a table of numbers."], ["A plain table; an owner tool more than a learner screen."]),

    ("26-lab", "Hardware test bench", "Owner tools",
     "Tests for MIDI input, latency and the click generator, used in the owner tests.",
     ["Three tabs (S1 MIDI monitor, S2 Latency flash, S3 Click generator), logs in monospace."], ["A developer screen; probably hidden from learners."]),

    ("30-sync", "Sync & privacy", "Account and privacy",
     "What stays on the device and what an optional sync server keeps, and the form to turn sync on.",
     ["A table of what stays where, then server address, email and consent boxes."], ["Long text table; the important switch is at the bottom."]),

    ("31-privacy", "Privacy, rights & help", "Account and privacy",
     "What is stored where, music rights, takedown requests, and the rules for students and children.",
     ["Long sections of text in cards."], ["Readable but plain; no headings that stand out."]),

    ("32-unlock", "Access code", "Account and privacy",
     "The hub's lock screen: enter the access code to open it.",
     ["Logo, one code field, a gold Open button."], ["Simple and clear; the one screen that already matches the Play app's gold."]),
]


def section_md(folder, title, group, what, elements, notes):
    lines = [f"# {title}", "", f"**Group:** {group}", "", what, "", "## Pictures", "",
             "| Landscape (tablet or desktop, 1480 × 924) | Portrait (phone, 390 × 844) |", "| --- | --- |",
             f"| ![landscape](landscape.png) | ![portrait](portrait.png) |", "", "## What is on it", ""]
    lines += [f"- {e}" for e in elements]
    lines += ["", "## Notes for the redesign", ""] + [f"- {n}" for n in notes]
    return "\n".join(lines) + "\n"


groups = []
for s in S:
    if s[2] not in groups:
        groups.append(s[2])

for s in S:
    with open(os.path.join(ROOT, s[0], "README.md"), "w", encoding="utf-8") as f:
        f.write(section_md(*s))

# top README
top = ["# KeySutra: UI and brand", "",
       "A picture of every screen, in tablet/desktop landscape and phone portrait, with what each one is for and what to look at in a redesign. "
       "Open **index.html** in a browser to see them all side by side.", "",
       "Design system v2 (design-system/) applied on 2026-12-06. Captured from app 1.4.0 (the pages the Android app ships), with the three built-in songs, no hub and no MIDI keyboard. "
       "Landscape is 1480 × 924 (Galaxy Tab landscape, also a laptop window); portrait is a 390 × 844 phone. Long pages are captured whole.", "",
       "## The big picture", "",
       "- **One product, one palette (done 6 Dec 2026).** Design system v2 is applied everywhere: obsidian and warm surfaces, gold for actions and selection, ivory text, blue for live signals, purple for the AI coach and the Composer. The tokens live in `apps/web/src/app/tokens.css` (a copy of `design-system/tokens.css`).",
       "- **Navigation by the four pillars (done).** Learn · Perform · Create · Share on every desktop page; owner and developer pages are under ⚙ Tools.",
       "- **Play app (done).** Song cards with a mastery ring and a Play / Resume pill; our own transport bar instead of the browser's video controls; the \"Press F♯4 · Finger 2\" prompt is a big pill over the keys; on phones Learn | Practise moves under the title so it is not cut short.",
       "- **Guitar and drums (done).** The guitar view has a bouncing ball, finger numbers, chord names with strum arrows, a chord box and a wooden fretboard; the drum view has a kick lane, beat lines and a one-bar grid counted 1 e & a.",
       "- **Traditional notation is hidden by default** in Learn; one button shows it.",
       "- **Still open.** Tablet screens could use their width better (song list, help page); Studio's inspector and the Composer's song page keep their older layout inside the new colours; phone layouts of the desktop pages are still the desktop ones squeezed down.", "",
       "## Sections", ""]
for g in groups:
    top += [f"### {g}", ""]
    for s in S:
        if s[2] == g:
            top.append(f"- [{s[1]}]({s[0]}/README.md): {s[3].split('. ')[0].rstrip('.')}.")
    top.append("")
top += ["## Updating the pictures", "",
        "1. Build the app pages: `cd apps/desktop && npm run build:static -w @keysutra/web && node scripts/android-songs.mjs`.",
        "2. Take the screenshots: `node design/ui-redesign/capture.mjs design/ui-redesign` (needs Chrome).",
        "3. Rewrite the pages: `python design/ui-redesign/build.py`.", "",
        "The brand board (00-brand/landscape.png and portrait.png) is drawn by `brand_board.py`."]
with open(os.path.join(ROOT, "README.md"), "w", encoding="utf-8") as f:
    f.write("\n".join(top) + "\n")

# index.html: everything on one page
e = html.escape
cards = []
for g in groups:
    cards.append(f'<h2>{e(g)}</h2>')
    for s in S:
        if s[2] != g:
            continue
        ul = "".join(f"<li>{e(x)}</li>" for x in s[4])
        nl = "".join(f"<li>{e(x)}</li>" for x in s[5])
        cards.append(f'''<section id="{s[0]}">
  <h3>{e(s[1])}</h3>
  <p class="what">{e(s[3])}</p>
  <div class="shots">
    <figure class="land"><a href="{s[0]}/landscape.png"><img src="{s[0]}/landscape.png" alt="{e(s[1])}, landscape" loading="lazy"></a><figcaption>Landscape · tablet / desktop</figcaption></figure>
    <figure class="port"><a href="{s[0]}/portrait.png"><img src="{s[0]}/portrait.png" alt="{e(s[1])}, portrait" loading="lazy"></a><figcaption>Portrait · phone</figcaption></figure>
  </div>
  <div class="cols"><div><h4>What is on it</h4><ul>{ul}</ul></div><div><h4>Notes for the redesign</h4><ul>{nl}</ul></div></div>
</section>''')
toc = "".join(f'<a href="#{s[0]}">{e(s[1])}</a>' for s in S)
page = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>KeySutra UI · design system v2</title>
<style>
:root {{ --bg:#0b0d14; --card:#141826; --line:#262c40; --text:#e8ecff; --muted:#8a93b8; --gold:#e3a04a; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--bg); color:var(--text); font:15px/1.5 system-ui, 'Segoe UI', sans-serif; }}
header {{ padding:32px 24px 8px; max-width:1400px; margin:auto; }}
h1 {{ margin:0 0 6px; font-size:28px; }} header p {{ color:var(--muted); margin:4px 0; max-width:900px; }}
nav {{ position:sticky; top:0; z-index:2; background:rgba(11,13,20,.94); border-bottom:1px solid var(--line); padding:10px 24px; display:flex; gap:8px; overflow-x:auto; }}
nav a {{ flex:0 0 auto; color:var(--muted); text-decoration:none; font-size:13px; padding:4px 10px; border:1px solid var(--line); border-radius:999px; }}
nav a:hover {{ color:var(--text); border-color:var(--gold); }}
main {{ max-width:1400px; margin:auto; padding:0 24px 64px; }}
h2 {{ margin:40px 0 12px; color:var(--gold); font-size:20px; }}
section {{ background:var(--card); border:1px solid var(--line); border-radius:14px; padding:20px; margin:0 0 20px; scroll-margin-top:60px; }}
h3 {{ margin:0 0 6px; font-size:20px; }} .what {{ color:var(--muted); margin:0 0 14px; max-width:900px; }}
.shots {{ display:grid; grid-template-columns: minmax(0,3.2fr) minmax(0,1fr); gap:16px; align-items:start; }}
figure {{ margin:0; }} figure img {{ width:100%; display:block; border-radius:8px; border:1px solid var(--line); background:#000; }}
.port img {{ max-height:720px; object-fit:cover; object-position:top; }}
figcaption {{ color:var(--muted); font-size:12px; margin-top:6px; }}
.cols {{ display:grid; grid-template-columns:1fr 1fr; gap:24px; margin-top:14px; }}
h4 {{ margin:0 0 6px; font-size:13px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }}
ul {{ margin:0; padding-left:18px; }} li {{ margin:3px 0; }}
@media (max-width:760px) {{ .shots, .cols {{ grid-template-columns:1fr; }} header, main {{ padding-left:16px; padding-right:16px; }} }}
</style></head><body>
<header><h1>KeySutra: UI and brand, as it is today</h1>
<p>Every screen in tablet/desktop landscape (1480 × 924) and phone portrait (390 × 844), captured from app 1.4.0 on 2026-12-05. Click a picture to open it full size.</p>
<p>Design system v2 applied on 6 Dec 2026: one palette, the four pillars, the new Play cards and prompt, and the guitar and drum views. Still open: tablet layouts and the older inner layouts of Studio and the Composer.</p></header>
<nav>{toc}</nav>
<main>{"".join(cards)}</main></body></html>'''
with open(os.path.join(ROOT, "index.html"), "w", encoding="utf-8") as f:
    f.write(page)
print("wrote", len(S), "sections")
