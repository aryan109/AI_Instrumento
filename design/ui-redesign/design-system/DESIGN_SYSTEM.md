# KeySutra Design System (v2.0)

> **Brand Pillars:** LEARN • PERFORM • CREATE • SHARE  
> **Visual Showcase:** Open [index.html](index.html) in any browser to inspect all tokens, components, and redesigned screens interactively.

---

## 1. Design Philosophy

KeySutra blends the tactile warmth of a concert grand piano (obsidian lacquer, brushed metallic gold, warm ivory keys) with modern music technology (electric blue note feedback, electric purple AI assistance). Every screen across Android Play, Desktop Learn, Studio, and Teaching shares one unified design system.

**Core Principles:**
1. **One Product, One Palette:** Replace the split between gold Play screens and neon cyan/violet desktop screens with a single Obsidian + Metallic Gold + Warm Ivory system.
2. **Purposeful Colour Roles:** Every accent colour signals a specific type of interaction so users never guess what is clickable, active, or AI-generated.
3. **Zero Unstyled Native Controls:** Replace raw HTML buttons, white-bordered `<select>` dropdowns, default browser checkboxes, and raw `<video>` overlays with custom KeySutra components.
4. **Calm Focus on Music:** Navigation stays clean and structured around the four pillars (**Learn**, **Perform**, **Create**, **Share**). Owner/developer tools (`Lab`, `Insights`, `Timeline Inspector`) move into an Advanced/Settings drawer.

---

## 2. Colour System & Strict Usage Rules

| Token | Hex | Role | Do Use For | Do Not Use For |
| :--- | :--- | :--- | :--- | :--- |
| **Obsidian** (`--ks-obsidian`) | `#050507` | Primary Canvas | Page backgrounds, stage backdrop, piano black keys | Large flat borders |
| **Warm Ivory** (`--ks-ivory`) | `#F6E7CF` | Primary Ink | Headings, body copy, song titles, piano white keys | Loud neon backgrounds |
| **Metallic Gold** (`--ks-gold`) | `#CD9753` | Primary Brand Accent | Primary CTAs, active tabs, selected sections, mastery rings | Error states or dense paragraphs |
| **Amber** (`--ks-amber`) | `#EB892D` | High-Energy Highlight | CTA gradient endpoint, finger badges, streak/loop accents | Body text |
| **Electric Blue** (`--ks-blue`) | `#1C8FBE` | Live Interactive Signal | Lit piano keys, active falling notes, MIDI/mic detection, scrubber | Generic page buttons |
| **Electric Purple** (`--ks-purple`) | `#7044B4` | AI & Creative Accent | Sutra AI Coach cards, Composer arrangements, Studio visual FX | Primary learning navigation |

### Surface Elevation Ramp
Instead of cold navy (`#05060C`), elevated surfaces step up in warm obsidian tones:
- **Canvas:** `#050507`
- **Surface 1 (Sidebars / Bars):** `#0C0B0E`
- **Surface 2 (Cards / Modals):** `#141217`
- **Surface 3 (Inputs / Chips):** `#1D1A21`
- **Surface 4 (Hover / Pressed):** `#27232C`

---

## 3. Typography System

- **Display / Brand (`Cinzel`):** Used for the `KEYSUTRA` wordmark, hero titles, and featured song titles on stage. Never use for dense UI controls or small labels.
- **UI / Body (`Outfit`):** Used for all navigation, buttons, body text, cards, and mobile screens. Clean geometric legibility at small and large sizes.
- **Technical / Musical Data (`JetBrains Mono`):** Used for BPM, timestamps (`0:12 / 1:12`), note names (`F#4`, `Db Major`), bar numbers, and latency readouts (`0 ms`).

---

## 4. Navigation Architecture (4 Pillars)

Instead of 9 to 12 top-bar pill buttons, desktop navigation maps directly to the KeySutra tagline:

1. **Learn:** Library (Your Songs), Learn / Practise / Test / Rhythm room, Results
2. **Perform:** Live Perform stage, OBS Overlay
3. **Create:** Studio (Video Maker), Composer (Chords/Guitar/Drums), Recordings (Audio/Video to MIDI)
4. **Share:** Lessons Builder, Classes & Courses
5. **Utilities (Right side):** Sync Status pill, Help (`?`), Settings & Advanced menu (Privacy, Insights, Hardware Lab)

---

## 5. Key Screen Upgrades

### Play App (Android Tablet & Phone)
- **Song List:** Adds a "Continue where you left off" hero card, rich song cards with radial mastery rings, duration, and quick-play affordances.
- **Learn & Practise Player:** Replaces raw browser video controls with a sleek Obsidian/Gold transport bar. Elevates the active prompt (`Press F#4 · Finger 2`) into a prominent top-of-keyboard HUD pill.
- **Mobile Header:** Gives the song title full breathing room by moving the `Learn | Practise` switcher directly beneath the compact top bar on narrow phones, preventing `lax...` truncation.

### Desktop Learn Workspace
- Preserves all capabilities: `Sections` / `Bracketed` plan, Section Size selector, Edit Sections, `1. Learn / 2. Practise / 3. Test / 4. Rhythm`, repeats (`1x / 3x / 5x / Loop`), tempo slider + song tempo mode, instrument tabs (`Piano / Guitar / Drums`), view modes, 3D falling-notes stage, engraved sheet music strip, 2D interactive piano, Mastery progress, Sutra AI Coach, Input Delay Calibration, and Look/Notation selectors.
- Visual upgrade: Unified Obsidian/Gold styling, Electric Purple AI Coach card, Electric Blue active key & timeline scrubber, and custom styled dropdowns.

### Studio, Composer & Empty States
- **Studio:** Keeps the 3-pane video-maker layout (Stage + Right Inspector + Bottom Transport) in full KeySutra Obsidian & Gold, with Royal Gold set as the signature default look.
- **Composer:** Fixes the stretched full-width button bug by presenting clean arrangement cards with instrument preview chips (`Chords`, `Guitar Tabs`, `Bass`, `Drums`) and an Electric Purple `Compose` CTA.
- **Recordings, Lessons, Classes:** Replaces blank black screens with centered, inviting empty-state cards and clear primary actions.
