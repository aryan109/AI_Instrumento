# ADR 007: AI Workload Placement, Local Compute, and DGX Spark Access

## Status
Accepted

## Context
KeySutra / Sutra AI employs both deterministic algorithmic heuristics (tempo maps, key profiles, rule-based coaching) and deep learning models (audio transcription, chord extraction, structural segment discovery). Clear boundaries must govern what runs locally versus on cloud GPUs or enterprise DGX clusters.

## Decision
1. **Tier 1: Local On-Device (Real-Time):**
   - SMF parsing, canonical timeline creation.
   - Lead melody identification and phrase detection.
   - Live note and rhythm scoring (< 5ms).
   - Basic Krumhansl-Schmuckler key profile estimation.
   - Sutra AI rule-based practice recommendations.
2. **Tier 2: Asynchronous Cloud / Desktop Analyzer Service (`services/analyzer`):**
   - Chord candidate estimation per bar/beat.
   - Repeated motif identification and structural section discovery.
   - Mood and energy contour generation.
3. **Tier 3: DGX Spark / Cloud GPU Research Cluster:**
   - Audio-to-MIDI transcription research and multi-track demixing.
   - Raga influence candidate discovery.
   - Controlled queue access with strict cost caps, authentication tokens, and automatic fallback to CPU/cloud heuristics.

## Consequences
- The learner experience remains instant and functional without internet connectivity.
- Advanced AI inference runs asynchronously without blocking core lesson progress.
