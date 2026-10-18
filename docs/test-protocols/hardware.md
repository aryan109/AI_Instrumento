# Hardware Test Protocol & Latency Measurement

## 1. Reference MIDI Hardware Specification
- **Reference Model:** _NOT CHOSEN YET._ Record the exact make and model here before running spikes S1/S2 (plan F0.5). Requirements: USB class-compliant, 61+ keys, velocity-sensitive (e.g. Yamaha P-125, Roland FP-30X, M-Audio Keystation).
- **Connection Interface:** Standard USB Type-B to USB-A/C, or 5-pin DIN through USB-MIDI interface.
- **Driver Model:** Class-compliant OS standard driver (Windows MIDI / Apple CoreMIDI).

## 2. Latency Measurement Protocol (Spike S2)
- **Camera Rig:** 240 fps high-speed mobile camera recording simultaneously:
  1. The physical key landing on the keybed.
  2. The on-screen visual highlight / audio monitor oscilloscope spike.
- **Calculation:**
  - `latencyMs = (frameHitScreen - frameKeyBottom) * (1000 / 240)`
- **Sample Size:** 30 sequential key strikes across soft (velocity ~40), medium (velocity ~80), and hard (velocity ~120) dynamics.
- **Reporting:** Median latency and 95th percentile (p95) jitter. Target: < 50ms total loop.
