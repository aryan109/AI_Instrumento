# ADR 002: Timeline Semantics and Musical Time (Ticks)

## Status
Accepted

## Context
Timeline v1 stored note timestamps in absolute seconds. While sufficient for fixed-speed playback, seconds fail when:
- The user changes tempo or slows down for practice.
- Playback switches between original dynamic tempo maps and simplified fixed BPM for beginners.
- Segment boundaries and bar/beat alignments must be snapped musically.
- Offline frame-exact video export must remain deterministic across variable frame rates.

## Decision
1. **Musical Time (Ticks) is Master:** The canonical musical timeline (`CanonicalNote`, `TempoMap`, `Segment`) stores all onsets and durations in ticks (`startTick`, `endTick`, `keyUpTick`).
2. **Seconds are Derived:** Absolute seconds are strictly derived at runtime or render time via:
   `seconds = tempoMap.ticksToSeconds(ticks) * (1 / practiceTempoScale)`
3. **Safe Boundary Rule:** Tempo adjustments made during practice apply at the **next bar line**, preserving musical phrasing and count stability.
4. **Simplified Fixed Tempo:** For beginners struggling with variable rubato MIDI, a simplified constant BPM mode maps ticks directly using a single uniform tempo.
5. **Segmentation Invariants:** Segment boundaries are defined in ticks and snapped to note onsets or bar lines, never cutting through an active note duration.

## Consequences
- Dynamic tempo scaling never modifies the source timeline.
- Bar, beat, and beat-fraction positions are mathematically exact.
- Migration adapters are required to convert legacy Timeline v1 (`score.json`) into Timeline v2.
