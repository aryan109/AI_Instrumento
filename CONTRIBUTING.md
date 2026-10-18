# Contributing to KeySutra / Sutra AI

Welcome! KeySutra is a unified platform combining music learning, performance visuals, creative arrangement tools, teacher studio, and creator publishing workflow.

## Source of Truth
- Master Document: `KeySutra_Sutra_AI_—_Master_Product_&_Engineering_document.md`
- Implementation Plan: `docs/KEYSUTRA_IMPLEMENTATION_PLAN.md`

## Standing Rules & Principles
1. **Local-first responsiveness:** Live musical interaction, playback, scoring, and on-device parsing must not depend on the network.
2. **Musical Time (Ticks) as Master:** The canonical timeline is stored in ticks; seconds are derived.
3. **One Input Clock:** Every input event carries a host timestamp in the `performance.now()` domain.
4. **Phase Gates:** A phase is complete only when its gate passes. Automated tests, manual checks, and evidence files must be signed off in `docs/gates/`.
5. **Clean Commits:** Run `npm run typecheck` and `npm test` before committing.
6. **Project Development Logs:** Document all updates and newly created files in `project_development_logs.md`.

## Scripts
- `npm run dev`: Launch analyzer and web studio concurrently.
- `npm run typecheck`: Typecheck all TypeScript packages and applications.
- `npm run test:unit`: Run Vitest unit & property tests.
- `npm run test:e2e`: Run Playwright end-to-end tests.
- `npm run test:golden`: Run determinism and golden-frame validation.
- `npm test`: Run complete test suite (unit + pytest + typecheck).
