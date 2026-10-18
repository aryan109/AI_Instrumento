# ADR 009: Platform Capability Tiers and Release Criteria

## Status
Accepted

## Context
Deploying across Web, Windows, macOS, iOS, and Android presents varied capability constraints (e.g. WKWebView lacks Web MIDI on macOS/iOS, WebCodecs is unsupported in certain browsers, mobile touch differs from mouse). No platform may claim parity or be released without verifiable proof.

## Decision
1. **Tier 1 (Reference Platform):** Web (Google Chrome / Edge on Windows and macOS). Supported: Web MIDI, Web Audio, WebGL2, WebCodecs, full 60fps rendering, local offline IndexedDB.
2. **Tier 2 (Desktop Shells - Tauri):** Windows (WebView2) and macOS (Tauri with native Rust `midir` plugin to bypass WKWebView Web MIDI absence).
3. **Tier 3 (Mobile Shells - Expo):** iPad, iPhone, Android tablets with native USB/BLE MIDI bridge and multi-touch virtual keyboard.
4. **Release Criteria:**
   - Every cell in `docs/matrices/capability-matrix.md` must be empirically verified.
   - All automated unit, parity, and E2E tests must pass.
   - Phase gate checklist must be explicitly signed off. Unvalidated platforms remain labeled "Beta Prototype".

## Consequences
- Development prioritizes the Web reference client first, earning platform parity via structured technical proofs.
