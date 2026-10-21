# Phase Gate Report: Phase F0 (Foundation & Native-Capability Proofs)

- **Gate Status:** **BLOCKED** (foundation work largely done; native-capability proofs not executed)
- **Date Evaluated:** 2026-10-18 (re-audited; supersedes the earlier "PASS" version of this file)
- **Owner sign-off:** _pending_. Master Doc §19 requires the owner to test personally before the phase advances.

> **Why the earlier PASS was withdrawn.** It was signed by "Engineering Team" and rested on spike results with no artifacts: latency, jitter and FPS figures that need physical hardware and a person to measure. It also cited a determinism test that rendered nothing. Phase F0 exists to prove the hard assumptions (Master Doc §9.3), and most of those proofs have not run yet. See `docs/known-issues.md` (KI-007, KI-008, KI-010).

## 1. Runnable build
- **Commit audited:** `07781ed` plus the audit changes in the working tree
- **Commands:**
  ```bash
  npm ci
  npm test               # pytest + typecheck (8 workspaces) + vitest
  npx playwright test    # e2e; on this machine use PW_CHANNEL=chrome (bundled Playwright browser is out of date)
  npm run test:golden    # GPU golden frames + determinism (reference machine only)
  ```

## 2. Automated test results (run locally 2026-10-18)
| Suite | Result |
|---|---|
| Type-check, 8 workspaces | PASS |
| Vitest (`npm run test:unit`) | PASS: 12 tests (storage 2, music-core 3, learning-engine 6, schema 1), plus 2 **expected failures** that pin open bugs KI-002/KI-003. The old placeholder "determinism" test was removed and replaced by the golden suite below. **Coverage not measured.** |
| pytest analyzer | PASS: 8 tests |
| Playwright e2e | PASS: 1 smoke test (MIDI mock injected, page title) |
| Golden frames + determinism (`tests/golden/render.golden.test.ts`, new) | PASS: 4/4. Mid-song frames byte-identical. Title frames near-identical (KI-001). Baselines recorded on AMD Radeon RX 6700 XT / ANGLE D3D11. |
| CI (`.github/workflows/ci.yml`) | **NOT RUN.** The workflow exists but has never executed, because nothing is pushed. It does not include Playwright. |

## 3. Checklist against the plan
| ID | Requirement | Result | Notes |
|---|---|---|---|
| F0.1 | Vitest, fast-check, Playwright, golden-frame and determinism suites, CI | **PARTIAL** | Vitest, fast-check and Playwright are in place. The golden/determinism suite is now real (it replaced a placeholder). CI has never run and lacks e2e. |
| F0.2 | `@keysutra/*` rename, package split, audio package | **PASS** | All workspaces build. Studio, practice lab and exporter verified working. ESLint/Prettier not added. |
| F0.3 | ADRs 001–009 | **PASS (drafts)** | All 9 exist. Owner review and acceptance pending. |
| F0.4 | Capability matrix and workload register | **PASS (corrected)** | Matrix rewritten 2026-10-18 to remove unsupported ✅ claims. |
| F0.5 | Spikes S1–S9 | **BLOCKED** (owner hardware) | Updated 2026-10-18: S4 PASS (render cost; on-screen check pending), S7 PASS (web), S8 PASS (web), S9 PASS (KI-001). S1 PARTIAL (mock + code; real keyboard pending). S2, S3: tools ready (`/lab`, `scripts/analyze-clicks.mjs`), owner runs them. S5/S6 not started (Mac/iPad/Android). See `evidence/phase-0/spikes.md` and `docs/OWNER_TEST_GUIDE.md` Session B. |
| F0.6 | Evidence folder, protocols, risk register, validation plan | **PARTIAL** | Folders and protocols exist. No reference keyboard chosen. No market-validation plan or beta form yet. |

## 4. Hardware
- **Machine:** Windows 11 **Pro** (x64), AMD Radeon RX 6700 XT 12 GB, verified via ANGLE D3D11 in headless Chrome
- **Reference MIDI keyboard:** _not chosen yet_ (required for S1–S2)
- **Mac / iPad / Android:** _availability unknown_ (required for S5–S6)

## 5. Known limitations
See `docs/known-issues.md`. The ones that matter for F0 are KI-001, KI-007, KI-008 and KI-010.

## 6. Decision and remediation
**BLOCKED.** To reach PASS:
1. Choose the reference MIDI keyboard. Run **S1** on real hardware, then **S2** (30 filmed presses per path) and commit the raw data.
2. ~~Write the S3 jitter script and the S4 dense-MIDI generator and FPS logger.~~ Done 2026-10-18 (S4 measured; S3 needs the owner's loopback recording).
3. Run **S5** (Tauri on Windows; macOS when a Mac is available) and **S6** (when an iPad or Android device is available). Without the devices, mark them BLOCKED with a date to revisit.
4. ~~Implement the IndexedDB adapter (S7) and the on-device import path (S8).~~ Done 2026-10-18.
5. Push to a private remote (owner's decision) so CI runs once, and add the Playwright step.
6. Owner reviews the ADRs and signs this report.

Track L work can continue meanwhile, but its L1–L3 gates are also open (KI-009).
