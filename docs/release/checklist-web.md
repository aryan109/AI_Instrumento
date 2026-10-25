# Release checklist — Web (plan R7)

Status on 2026-10-25. ✅ done and tested · 🧰 tool ready, needs your run · ⏳ needs people or a decision · ❌ not done.
A platform is released only when every line is ✅ (§9.1: no parity claims before testing); until then it is a **beta**.

## Packaging and running
| Item | Status | Evidence |
|---|---|---|
| Production build of the web app (`npm run build -w @keysutra/web`) | 🧰 | run before a release; dev server is what is tested daily |
| Offline launch: learning, practice, lessons, recordings work with no network | ✅ | local-first by design; Playwright suite runs without any external request except the piano samples (`release.spec.ts`) |
| Piano samples available offline | ❌ | fetched from the Tone.js site on first use (disclosed on /privacy); bundle them before a public release |
| First-run onboarding | ✅ | loading banner + "Watch it first" coach step; owner check A12 |
| Update path | ✅ | IndexedDB migrations v1→v8 are additive and tested (`library-store.test.ts`) |
| Crash / error reporting | ✅ (local) | feedback report on /privacy (a file the learner sends themselves); no remote crash reporting by design |

## MIDI, audio, devices
| Item | Status | Evidence |
|---|---|---|
| MIDI device matrix (Web MIDI on Chrome / Edge, Windows) | 🧰 | `docs/test-protocols/hardware.md`, owner Session B |
| Minimum-device performance (60 fps target) | 🧰 | `npm run test:perf` on this PC; low-end devices: owner Session C |
| All 88 keys visible at every aspect ratio | ✅ | `fit.test.ts` (3 views × 7 aspect ratios); owner D5 |

## Offline / sync
| Item | Status | Evidence |
|---|---|---|
| Sync is opt-in, with consent and an age / parent confirmation | ✅ | `sync.spec.ts` |
| Sync scenarios (two devices, offline edits, conflicts) | ✅ automated / 🧰 manual | 1,000 simulated scenarios (`sync.test.ts`), two-browser e2e; owner Session J |

## Accessibility (WCAG 2.1 AA)
| Item | Status | Evidence |
|---|---|---|
| axe-core WCAG 2.0/2.1 A + AA on every page | ✅ | `tests/e2e/a11y.spec.ts` (11 pages, 0 violations) |
| Keyboard-only pass on Library and Results | ⏳ | owner Session K1 |
| Screen-reader pass on Library and Results | ⏳ | owner Session K2 (NVDA / Narrator) |
| Feedback is never colour-only | ✅ | symbols ✓ ≈ ○ × on the sheets, shapes on the progress bar; owner K3 with a colour-blind simulator |
| Reduced motion (system setting + in-app choice) | ✅ | `release.spec.ts`; engine `setReducedMotion` (no shake / bursts / camera moves) |

## Privacy, rights, licences
| Item | Status | Evidence |
|---|---|---|
| Data inventory, consent, deletion (server and device) | ✅ | /privacy, /sync; API account-deletion test |
| No third-party requests (fonts bundled, no analytics) | ✅ (samples aside) | `release.spec.ts` network check; KI-022 |
| Rights prompts on import, lyrics, export | ✅ | /privacy, Library / Studio / Learn import hints, export panel, lyrics rights note |
| Takedown process | ✅ (document) | `docs/privacy/takedown.md` |
| Licences and attribution in the app (Salamander CC-BY) | ✅ | /privacy "Licences and credits" |
| Privacy and music-rights review by a person | ⏳ | your decision / legal review |

## Users and support
| Item | Status | Evidence |
|---|---|---|
| Usability review, 8–10 users | ⏳ | owner Session E (studies) |
| Known-issues page, FAQ, feedback channel | ✅ | `docs/known-issues.md`, /privacy help section, feedback report |
| Performance benchmarks published internally | ✅ | `evidence/phase-P4/render-benchmarks.md`, `tests/perf/baseline.json` |
