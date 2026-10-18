# Known Issues

Found during the F0 audit on 2026-10-18. Each entry gives the evidence and the plan task that should fix it. "Audit probe" means a reproduction that was run locally during the audit. KI-002 and KI-003(a) are also **executable**: `tests/known-issues/known-issues.test.ts` asserts the correct behaviour under `it.fails`, so a fix makes that test flag itself for removal.

| ID | Area | Severity | Issue | Evidence | Fix in |
|---|---|---|---|---|---|
| KI-001 | Export determinism | Low | Intro title-card frames are not bit-identical across runs: 2 px of 921,600 differ by 1/255. Every mid-song frame tested is byte-identical. Likely cause: the title text is drawn into a 2D canvas and GPU-rasterised. | `npm run test:golden` (near-identical bound test) | P4.8 |
| KI-002 | Scoring (`learning-engine/scoring.ts`) | **High** | Matching is greedy in expected-note order, so an earlier expected note can steal a press that belongs to a later one. Repro: expected C4 at 1000 ms and C4 at 1200 ms, one press at 1170 ms → result `a:late +170`, `b:missed`; correct is `a:missed`, `b:correct −30`. Breaks the Master Doc §4.4 rule that a press must match the note it was meant for. | `tests/known-issues/known-issues.test.ts` (`it.fails`, runs in `test:unit`) | L3.1: global minimum-cost assignment |
| KI-003 | Segmentation (`music-core/segmentation.ts`) | **High** | (a) Segments always start at bar 1, so a song with a silent lead-in gets empty segments (Jan Gan Man: segments A and B have **0 notes**, visible in the Practice Lab). (b) Bar length comes from the **first** time signature only, so bar lines are wrong after a meter change. (c) Phrase boundaries (§4.3 priority 1) are not used, only rests and bar counts. The existing property test did not catch (a). | Practice Lab screen; `tests/known-issues/known-issues.test.ts` (`it.fails`) for (a); code review for (b)/(c) | L1.5 |
| KI-004 | Lead detection (`music-core/lead-detection.ts`) | Medium | Not a port of the Python scorer: it is keyword- and program-based, has no track grouping (13 "Studio Grand" tracks → 13 parts instead of 1) and a hard-coded `confidence: 0.85`. Any "piano" track, including left-hand accompaniment, becomes `PIANO_LEAD`. On Jan Gan Man the lead **notes** still come out right (131). | audit probe (parts output) | L1.4 + parity tests |
| KI-005 | Persistence | **High** | `@keysutra/storage` has in-memory repositories only (no IndexedDB/SQLite adapter), and the Practice Lab saves nothing. Progress and mastery are lost on reload, which fails Master Doc §4.1 "save progress and resume". | code review | L1.6 / spike S7 |
| KI-006 | Practice Lab layout | Medium | Below ~800 px wide, the centre column (3D stage + virtual piano) collapses to 0 px and the page scrolls horizontally. Unusable on phones and small tablets. | browser check at 490 px | L3.8 |
| KI-007 | Tests and CI | Medium | (a) The former `tests/golden/determinism.test.ts` only compared two identical synthetic buffers. It has been **replaced** by the real render suite (`tests/golden/render.golden.test.ts`). (b) The CI workflow has **never run**, because nothing has been pushed. (c) CI does not run Playwright. (d) There is one e2e test, a smoke check of MIDI-mock injection and the page title. (e) There is no MIDI fixture corpus (`fixtures/midi/`), so there are no TS↔Python parity tests. | repo review | F0.1 / L1.3 |
| KI-008 | Hardware evidence | **High** | The F0 spike report contained latency, jitter and FPS figures with no measurement artifacts. They have been withdrawn (`evidence/phase-0/spikes.md`). No reference MIDI keyboard model has been chosen (`docs/test-protocols/hardware.md` lists examples only). | evidence review | F0.5 (S1–S4) |
| KI-009 | Phase claims | Medium | The development log and commit `a04c6e6` describe L1–L3 as implemented, but there are no L1/L2/L3 gate reports, and several L-track acceptance items are missing: no fixture corpus, no IndexedDB, no metronome or count-in, no bar-boundary tempo changes, no latency-calibration flow (`PracticeClock` has an offset field that nothing sets), and none of the four MVP screens beyond the Practice Lab. Treat L1–L3 as **in progress**, not complete. | plan vs. repo | L1–L3 gates |
| KI-010 | Gate report accuracy | Low | The F0 gate listed the OS as "Windows 11 Enterprise" (the machine runs Windows 11 Pro) and was signed by "Engineering Team" rather than the owner, as Master Doc §19 requires. Corrected in `docs/gates/phase-F0.md`. | `Get-CimInstance Win32_OperatingSystem` | — |

**Verified working during the audit:**
- Type-check across all 8 workspaces.
- 13 Vitest tests, 8 pytest tests, and the Playwright smoke test (local Chrome).
- Golden/determinism suite (4/4, 3 consecutive clean runs). One transient failure was seen once while a baseline was being restored and did not reproduce.
- Exporter stills, plus a 4 s 720p30 video (120 frames + audio).
- MIDI upload: 200 with 131 notes; non-MIDI rejected with 415.
- TS SMF parser parity on the example lead file: 131 notes, pitch 60–73, first onset tick 15378 = 19.22 s, matching Python.
- Scoring: one press against a 3-note chord gives 1 correct + 2 missed.
- Rhythm mode: a double press gives 1 hit + 1 extra.
- Practice Lab: a mouse click on the virtual C4 registers pitch 60.
