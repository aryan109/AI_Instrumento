# Release checklist — Desktop (Tauri; plan X1 + R7)

Not started on this machine: the Tauri shell needs the Rust toolchain (not installed) and macOS needs
a Mac. Every line below is ❌ until X1 is built.

Packaging (installer, code signing: Windows Authenticode, Apple Developer ID + notarisation) · auto-update ·
crash reporting · offline launch · first-run onboarding · native MIDI (`midir`, required on macOS) · SQLite storage
adapter (same contract tests as IndexedDB) · Playwright journeys against the desktop build · Mac latency report,
1-hour soak, sleep/wake with the keyboard plugged in · the web checklist's accessibility and privacy lines.
