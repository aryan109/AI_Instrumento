# ADR 005: Local Persistence and Conflict Policy

## Status
Accepted

## Context
Learning must be fully functional offline. A user practicing on a train, airplane, or in an area with poor connectivity must be able to load songs, record practice attempts, earn mastery, and edit segments without network access. When the device reconnects, changes must synchronize without destroying offline progress.

## Decision
1. **Local-First Repository Pattern:** `packages/storage` exposes repository interfaces (`ProjectRepo`, `SourceRepo`, `LessonRepo`, `ProgressRepo`).
2. **Storage Engines:**
   - Web: IndexedDB (via Dexie / raw IndexedDB) with automatic schema version migrations.
   - Desktop & Mobile: Embedded SQLite database.
3. **Conflict Resolution Policy:**
   - **Practice Attempts & Mastery Logs:** Append-only event stream; merged as an additive union without conflicts.
   - **User Settings:** Last-writer-wins per individual key.
   - **Lessons, Arrangements & Segment Overrides:** In the event of conflicting edits across offline devices, both versions are preserved (`v1` and `v2_remote`), and the user is prompted to choose or merge. Silently overwriting user creative edits is strictly forbidden.
4. **Offline Integrity:** Source MIDI bytes are deduplicated by SHA-256 hash. Re-parsing creates immutable canonical versions.

## Consequences
- Data integrity is preserved across offline periods and multi-device sessions.
