# Workload Placement Register

This register documents where each major workload executes, its latency target, offline behavior, compute requirements, fallback mechanisms, and cost implications.

| Workload | Latency Target | Compute Profile | Execution Tier | Offline Behavior | Privacy & Data Handling | Fallback Mechanism | Supported Platforms |
|---|---|---|---|---|---|---|---|
| **Live Note Scoring** | < 5 ms | Minimal CPU (pure TS) | Local On-Device | Fully functional offline | Stored purely locally | N/A | All |
| **Real-Time Audio Playback** | < 20 ms buffer | AudioContext Web Audio | Local On-Device | Fully functional offline | Sound synthesized locally | Silent / Visual-only mode | All |
| **Live Visual Engine** | < 16.7 ms (60 fps) | WebGL2 / Three.js GPU | Local On-Device | Fully functional offline | No graphics transmitted | Adaptive quality downgrade | Desktop & Web |
| **SMF MIDI Parsing** | < 200 ms per file | Pure TS / Python | Local On-Device | Fully functional offline | Files never leave device | Python analyzer service | All |
| **Segmentation & Schedules** | < 50 ms | Pure TS | Local On-Device | Fully functional offline | Progress stored locally | Uniform bar split | All |
| **Rule-Based Coach (Sutra AI)** | < 10 ms | Rule engine | Local On-Device | Fully functional offline | Practice metrics local | Generic practice suggestions | All |
| **Heavy Song Analysis (Chords/Motifs)** | Asynchronous (1-5s) | Python FastAPI | Local / Cloud | Queued when offline | Anonymous MIDI features | Basic heuristic key candidates | Desktop & Cloud |
| **Video Export (4K60/1080p)** | Deterministic offline | Puppeteer + WebCodecs | Local CLI / Cloud | Local only on desktop | Video rendered locally | Cloud render worker (Phase X) | Desktop & Cloud |
| **Deep Audio Transcription** | Asynchronous batch | DGX / GPU PyTorch | DGX Spark Research | Disabled offline | Uploaded with consent | Human MIDI import | Cloud / Research |
| **Cross-Device Sync** | Asynchronous | HTTP / WebSockets | Cloud API | Queued in local op-log | End-to-end encrypted | Local-first autonomy | All |
