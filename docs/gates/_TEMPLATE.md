# Phase Gate Report: [Phase ID & Name]

- **Gate Status:** [PASS | LIMITED | BLOCKED]
- **Date Evaluated:** YYYY-MM-DD
- **Sign-Off Lead:** [Lead Name]

## 1. Runnable Build
- **Git Commit SHA:** `[hash]`
- **Build Commands:**
  ```bash
  npm ci
  npm run typecheck
  npm test
  ```

## 2. Automated Test Results
- **TypeScript Unit Tests (Vitest):** [X passed, Y failed]
- **Analyzer Tests (pytest):** [X passed, Y failed]
- **Determinism & Golden Frame Checks:** [Pass / Fail]
- **Code Coverage:** [X% lines]
- **CI Run Status:** [Green / Red / Run URL]

## 3. Manual Checklist
| Item | Verification Procedure | Result | Notes |
|---|---|---|---|
| [M1] | ... | PASS / FAIL | ... |

## 4. Hardware and Human Test Results
- **Reference Hardware Used:** [Keyboard Model, OS, GPU]
- **Observed Metrics:** [Latency, Frame Times, Memory]
- **Human Participant Summary:** [N participants, time to first pass, SUS score]

## 5. Known Limitations & Deviations
1. ...

## 6. Phase Decision & Next Actions
- **Decision:** [PASS | LIMITED | BLOCKED]
- **Remediation Plan (if blocked):** ...
