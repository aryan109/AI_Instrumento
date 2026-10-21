# Beginner Learning Test Protocol

## 1. Participant Cohort
- **Audience:** 6–10 complete beginner learners who have had less than 3 months of formal piano training.
- **Hardware Split:** 50% physical MIDI keyboard, 50% on-screen 2D virtual piano.
- **Duration:** 30 minutes total session per participant.

## 2. Session Progression
1. **Onboarding (3 min):** Introduce keyboard layout, interactive notes, and starting tempo.
2. **Segment Practice (15 min):** Learn first 4 segments of a simple song using progressive cumulative scheduling (`A`, `B`, `A+B`, `C`, `B+C`, `A+B+C`, `D`, `C+D`, `A+B+C+D`).
3. **Rhythm Practice (5 min):** Switch to rhythm-only mode for complex syncopated segments.
4. **Debrief & Survey (7 min):** Administer System Usability Scale (SUS) questionnaire and confidence self-assessment.

## 2a. Running a session with the app (2026-10-18)
- Use a fresh browser profile per participant, or after each one: Library → **Export all data** (JSON) → clear site data.
- Plan: **Bracketed**, default pattern 1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4. Section size: the A/B arm.
- The export contains every attempt (mode, tempo, accuracy, timing, offsets, missed notes), the position reached and every recommendation/tempo suggestion with accepted = true/false.
- Full owner checklist: `docs/OWNER_TEST_GUIDE.md` Session E.

## 3. Quantitative Success Thresholds
- Time to first passed segment: ≤ 10 minutes for ≥ 70% of participants.
- System Usability Scale (SUS): Median score ≥ 70 / 100.
- Zero blockers caused by UI unresponsiveness, audio lag, or incorrect scoring deductions.
