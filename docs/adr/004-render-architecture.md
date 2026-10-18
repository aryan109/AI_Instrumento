# ADR 004: Render Architecture: Live vs. Offline and Effect Modules

## Status
Accepted

## Context
KeySutra serves two distinct visual experiences:
1. **Learning Mode:** High-clarity falling notes traveling toward the keys, distinct key press feedback, hit accuracy indicators, and pitch/rhythm alignment.
2. **Performance Mode:** Outward explosive energy radiating from keys into the scene (pillars of light, floor ripples, particle sparks, suspense/release drops).
Additionally, the platform must guarantee identical deterministic output between real-time 60fps playback and frame-exact headless 4K60 video export.

## Decision
1. **Effect Module Pipeline:** Visual effects in `packages/engine` are decomposed into modular `EffectModule` components with explicit resource lifecycles (`init`, `update(time, inputs)`, `resize`, `dispose`).
2. **Determinism Classes:**
   - `deterministic`: Pure functions of time `t` and timeline data, seeded via deterministic PRNG (`hash01`). Export-safe.
   - `liveOnly`: Real-time reactive effects responding to dynamic microphone, MIDI velocity bursts, and live gestures.
3. **Pure Function Render Loop:** `render(t)` renders state at time `t`. Offline export advances time in exact step intervals `dt = 1 / fps` and awaits WebCodecs encoding before advancing.
4. **Adaptive Quality:** If real-time frame time exceeds 16.7ms for >2 consecutive seconds on lower-spec hardware, post-processing bloom resolution and particle densities are gracefully throttled.

## Consequences
- No visual drift or frame skipping during offline video export.
- Clean separation between learning-oriented and creator-oriented rendering modes.
