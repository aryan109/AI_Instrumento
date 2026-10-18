# ADR 003: Input Clock, Audio Master Clock, and Scoring Alignment

## Status
Accepted

## Context
Interactive instrument learning requires sub-10ms timing precision. Web browsers execute JavaScript on an event loop that suffers from garbage collection pauses, UI reflow jitter, and React render delays. Comparing note events against React state timestamps introduces false "late" or "missed" penalties.

## Decision
1. **Host Clock Domain (`performance.now()`):** All incoming input events (`InputEvent`), whether originating from Web MIDI (`event.timeStamp`), physical hardware native hooks, or the on-screen virtual piano, carry a monotonic timestamp in the `performance.now()` domain.
2. **Audio Master Clock:** The Web Audio API `AudioContext.currentTime` serves as the master clock for sound output and metronome click scheduling.
3. **PracticeClock Synchronizer:** A dedicated `PracticeClock` synchronizes the audio context clock with host performance time:
   `expectedHostTime = songTimeToHostTime(expectedSongTime)`
   accounting for calibrated audio output latency (`ctx.outputLatency + ctx.baseLatency`) and user input calibration offset.
4. **Scoring Isolation:** The scoring engine in `@keysutra/learning-engine` is decoupled from React and receives clean streams of `(expectedHostTime, eventHostTime)`. Scoring decisions run synchronously in < 5ms.

## Consequences
- UI re-renders or frame drops cannot degrade or distort learner scores.
- Input latency can be calibrated and compensated per device.
