# Project Risk Register

| ID | Risk Description | Likelihood | Impact | Early Signal / Test | Mitigation Strategy | Owner | Status |
|---|---|---|---|---|---|---|---|
| R1 | Cross-platform MIDI latency and API variance | High | High | Spikes S1, S5, S6 | Universal InputEvent adapter with host timestamps (`performance.now()`). | Audio Lead | Active |
| R2 | Three.js frame drops during dense visual passages | Med | High | Spike S4 stress benchmark | Modular architecture with adaptive quality downscaling. | Graphics Lead | Active |
| R3 | React rendering cycle interfering with scoring accuracy | High | High | Clock jitter tests | Scoring runs in pure TypeScript engine outside React render loop. | Engine Lead | Mitigated |
| R4 | Operating system code signing & packaging barriers | Med | Med | Spike S5 Tauri test | Early automated certificate injection in GitHub Actions. | Infra Lead | Active |
| R5 | Offline synchronization overwriting user customizations | Med | High | Sync simulation tests | Keep-both conflict policy with explicit user review prompts. | Storage Lead | Mitigated |
| R6 | AI/transcription hallucination confusing beginner learners | Med | Med | Eval set metrics (P5.2) | Always display confidence indicators and user override controls. | AI Lead | Active |
