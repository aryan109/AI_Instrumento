# ADR 001: Monorepo Boundaries and Package Responsibilities

## Status
Accepted

## Context
KeySutra / Sutra AI is expanding from a prototype piano player into a unified music learning, performance, arrangement, and publishing platform across Web, Desktop (Tauri), and Mobile (Expo). We must prevent tight coupling between the graphics engine, audio system, musical timeline logic, scoring algorithms, and UI presentation.

## Decision
We enforce strict workspace boundaries in an npm monorepo:
1. `packages/music-core`: Pure TypeScript SMF parsing, tempo map calculation, canonical timeline v2 generation, and musical segmentation. Zero DOM or browser dependencies.
2. `packages/learning-engine`: Pure TypeScript input normalization, practice clock, note & rhythm scoring, cumulative schedule generation (`A, B, A+B, ...`), mastery state transitions, and Sutra AI coaching rules. Zero DOM dependencies.
3. `packages/timeline-schema`: Versioned TypeScript contracts and Zod schemas for all persisted data structures.
4. `packages/audio`: Web Audio API / Tone.js sampler, offline rendering, WAV encoding, and scheduling.
5. `packages/engine`: Three.js rendering engine, camera views, shader layers, and modular visual effects.
6. `packages/storage`: Persistence repository interfaces (`ProjectRepo`, `LessonRepo`, `ProgressRepo`) with IndexedDB (Dexie) and SQLite adapters.
7. `packages/ui`: Accessible React components (responsive 2D virtual piano, transport controls, segment bar).
8. `apps/web`: Next.js reference client.
9. `services/analyzer`: Python FastAPI service for heavy asynchronous analysis and transcription.
10. `services/exporter`: Headless Puppeteer + WebCodecs frame-exact video export service.

## Consequences
- Core musical, pedagogical, and scoring calculations can be run in any JavaScript environment (Node, Web Workers, React Native, Desktop WebView).
- Scoring runs deterministically at microsecond precision without UI rendering interference.
- Offline-first capabilities are guaranteed since parsing and scoring run on-device.
