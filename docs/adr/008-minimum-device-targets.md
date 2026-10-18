# ADR 008: Minimum Device Targets and Performance Budgets

## Status
Accepted

## Context
Musical practice is latency-sensitive and graphics-intensive. Minimum hardware baselines and performance budgets must be established across platforms.

## Decision
1. **Desktop Reference Baseline:**
   - OS: Windows 10/11, macOS 13+ (Apple Silicon or Intel).
   - Display: 60Hz minimum refresh rate.
   - Graphics: Integrated Intel Iris Xe, AMD Radeon, or dedicated GPU with WebGL 2.0.
   - Performance Budget: Stable 60fps at 1080p, frame rendering time < 16.7ms.
2. **Mobile / Tablet Baseline:**
   - iPad (9th gen or newer), iPad Air/Pro (M1 or newer), mid-range Android tablets/phones (Snapdragon 778G or equivalent).
   - Multi-touch virtual piano: Minimum 5 concurrent pointer touches without latency spikes.
3. **Audio & Input Latency Budgets:**
   - Web MIDI note-on to sound: < 50ms on desktop reference hardware.
   - Virtual on-screen key to sound: < 60ms.
   - Scoring decision: < 5ms after event reception.

## Consequences
- Testing protocols must run against these reference specifications before advancing phase gates.
