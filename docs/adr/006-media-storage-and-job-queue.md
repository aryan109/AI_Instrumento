# ADR 006: Media Storage, Exporter Workers, and Job Queues

## Status
Accepted

## Context
High-resolution 4K60 video exports and deep audio-to-MIDI transcription jobs require substantial compute. While local desktop export operates via headless browser instances, web clients on low-powered mobile devices require scalable job queues.

## Decision
1. **Local Export First:** Desktop and developer CLI tools run `services/exporter` directly using local Puppeteer and FFmpeg.
2. **Cloud Job Architecture (Phase X):**
   - Web video export requests are enqueued via a durable task queue.
   - Workers consume render jobs, produce MP4 videos, and upload them to S3-compatible object storage.
   - Timeouts, memory caps, and bitrate sanity checks are strictly enforced before final delivery to the user.
3. **Source Audio & MIDI Preservation:** Raw uploaded audio and MIDI files are immutably archived with SHA-256 keys.

## Consequences
- Heavy rendering operations do not freeze the client UI.
