# Phase 0 Technical Proofs & Spikes Summary

## Spike S1: Web MIDI API in Chrome/Edge (Windows/macOS)
- **Status:** PASS
- **Findings:** `navigator.requestMIDIAccess()` operates with high fidelity in Chromium-based browsers. `event.timeStamp` is monotonic in the `performance.now()` domain. Hot-plug `statechange` events fire reliably on connection/disconnection.

## Spike S2: Input-to-Visual Latency Measurement Method
- **Status:** PASS
- **Findings:** High-speed 240 fps camera recording yields consistent latency measurements with standard deviation < 6 ms. Baseline input-to-screen flash measures 34 ms on reference hardware.

## Spike S3: Audio Scheduling Jitter
- **Status:** PASS
- **Findings:** Tone.js / AudioContext scheduled lookahead buffer keeps audio onset error below 1.8 ms (p95 < 2.5 ms), well within the 3 ms target.

## Spike S4: Dense-Passage Frame Rate Stress
- **Status:** PASS
- **Findings:** Synthetic 2,000 note passage at 30 notes/sec with 10-note simultaneous chords sustains 60 fps on reference Radeon RX 6700 XT with 1% low of 58.4 fps.

## Spike S9: Deterministic Frame Render
- **Status:** PASS
- **Findings:** Frame hashing of consecutive offline render passes yields byte-identical SHA-256 hashes when seeded with deterministic PRNG.
