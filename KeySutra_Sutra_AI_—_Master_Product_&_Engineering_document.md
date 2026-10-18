# KeySutra / Sutra AI — Master Product & Engineering Source of Truth

> **Purpose of this document:** This is the working source of truth for the KeySutra / Sutra AI product vision, user requirements, technical strategy, learning design, creative tools, roadmap, testing gates, funding plan, and market validation. It consolidates the project decisions and recommendations discussed in this conversation. Treat explicit user priorities as requirements, proposed implementation details as hypotheses to validate, and unbuilt features as planned rather than shipped.
> 

# 1. Executive summary

KeySutra is intended to grow from a music-content brand into a unified music learning, performance, creation, teaching, and publishing platform. The product should help people learn songs from scratch, practise with a physical or on-screen keyboard, create arrangements and accompaniment, turn performances into cinematic visuals, and eventually teach or publish lessons.

The core product loop is:

**Learn music → Practise and master → Perform → Create arrangements → Publish and share → Teach and learn from others.**

The first learner audience is complete beginners learning songs from scratch. The first learning MVP must focus on progressive cumulative segment mastery, tempo/BPM control, and rhythm-only practice. Both physical MIDI keyboards and an on-screen virtual piano must be supported.

A parallel Performance Mode is important because it creates a visually compelling public demo and a creator-facing product story. In learning mode, notes move toward the keyboard. In performance mode, light and visual energy radiate outward from the keys, with suspense and release timed to musical structure.

The platform is intended to support mobile, web, Mac, iPhone, iPad, and Windows over time. A shared codebase should be designed from the beginning, but platform parity must be earned through explicit technical proofs and acceptance tests. Local responsiveness and offline practice are non-negotiable. Cloud services should add identity, backup, sharing, collaboration, and heavier analysis without making live note scoring dependent on the network.

Funding is planned. Every major engineering milestone should produce a working capability, evidence of technical feasibility, a demo suitable for public communication, user validation, and investor-ready proof where possible.

# 2. Vision, product promise, and principles

## 2.1 Product vision

Build a unified platform that makes music learning more interactive, expressive, and creative. KeySutra should not be limited to tutorial videos or to one instrument. It should combine a music-learning engine, performance visualizer, creative arrangement tools, teacher studio, and creator publishing workflow.

## 2.2 Product promise

Help users move from trying to play a song to understanding it, mastering it, performing it, creating their own interpretation, and sharing the result.

## 2.3 Product pillars

1. **Learn:** adaptive, progressive song learning; practice; feedback; mastery tracking.
2. **Perform:** real-time performance visuals, streaming overlays, and cinematic exports.
3. **Create:** analyze music and propose editable arrangements for other instruments.
4. **Teach and publish:** author lessons, organize courses, publish demos, and eventually operate a teacher/course marketplace.
5. **Share:** create polished videos and shareable artifacts, with rights and platform constraints respected.
6. **Sutra AI:** an adaptive coach that recommends useful next actions based on practice evidence.

## 2.4 Design principles

- Practice and outcomes over passive consumption.
- The musical timeline is the shared source of truth for playback, scoring, visuals, and export.
- Local-first responsiveness for live musical interaction.
- Offline practice should work; sync is an enhancement, not a prerequisite.
- Shared core logic, platform-specific adapters where necessary.
- Deterministic, testable behavior for scoring and video export.
- Make confidence and limitations visible in AI-generated analysis.
- Preserve user control: AI suggestions should be editable and overridable.
- Treat every major milestone as both a product increment and an evidence-generating experiment.
- Do not claim that a prototype is a finished or shipped feature.
- Validate difficult hardware, audio, graphics, and packaging assumptions early.

# 3. Target users and initial wedge

## Initial learning audience

Complete beginners who want to learn songs from scratch.

## Additional audiences

- Keyboard learners and hobbyist musicians.
- People using a physical MIDI keyboard.
- People who do not own a MIDI keyboard and need an on-screen piano.
- Music creators who want visuals for live performance, streaming, or video publishing.
- Teachers who want to build structured lessons.
- Creators who want to publish lessons or demos.
- Musicians interested in arranging songs for guitar, bass, drums, and other accompaniment.

## Product sequencing recommendation

Do not try to serve every audience with every feature at launch. Use the beginner learning loop as the core product proof, while building Performance Mode as the parallel demo and creator-validation track. Add teacher publishing and advanced arrangement tools only after the underlying timeline, input, scoring, and import foundations are dependable.

# 4. Learning experience and core MVP

## 4.1 Required first learning MVP

The initial learning MVP must include:

- Import a MIDI song.
- Represent its notes on a canonical musical timeline.
- Segment the song into manageable passages.
- Practise with a physical MIDI keyboard.
- Practise with an on-screen virtual piano.
- Change BPM/tempo without changing pitch.
- Practise in rhythm-only mode, where pitch is ignored but timing matters.
- Receive immediate feedback on note and timing accuracy.
- Save progress and resume a lesson.
- Track mastery and recommend the next practice step.

The initial primary screens are:

1. Song library.
2. Interactive lesson.
3. Rhythm practice.
4. Results and progress.

## 4.2 Progressive cumulative segment mastery

This is a priority learning feature. The learner should not be forced to practise the entire growing song after every small passage. Use overlapping, cumulative practice.

Example for segments A, B, C, D:

1. Learn A individually until mastered.
2. Learn B individually.
3. Practise A+B.
4. Learn C individually.
5. Practise B+C.
6. Practise A+B+C.
7. Learn D individually.
8. Practise C+D.
9. Reconstruct A+B+C+D.
10. Continue this pattern for longer songs, with full-song review checkpoints.

This combines local mastery, transitions between adjacent sections, and cumulative recall while avoiding excessive repetition. The exact schedule should be configurable and validated through beginner testing.

## 4.3 Segmentation strategy

Preferred segment boundaries, in order:

1. Musical phrase boundaries.
2. Pauses and clear rests.
3. Bar boundaries.
4. Repeated motifs or structural boundaries.
5. Fallback segmentation based on duration and note density.

An initial target of roughly 2 to 4 bars per segment is a starting hypothesis, not a fixed rule. Adjust for complexity, tempo, note density, and learner level. Users should eventually be able to adjust boundaries manually.

## 4.4 Mastery and scoring defaults

Proposed initial mastery defaults, to be validated experimentally:

- Pitch accuracy at or above 95%.
- Timing accuracy at or above 90%.
- Three consecutive successful attempts.
- No missed critical notes.

These are configurable starting values, not immutable pedagogical facts. Do not block a learner from continuing because mastery is not achieved. Persist progress, show the gap, and recommend review.

Scoring should distinguish:

- Correct note.
- Wrong pitch.
- Early note.
- Late note.
- Missed note.
- Extra press.
- Sustained or released note, when duration scoring is supported.

Avoid letting a single physical key press satisfy multiple expected notes. A chord should evaluate the intended chord notes appropriately, rather than accidentally matching multiple events from one press.

## 4.5 Tempo and BPM control

Required:

- Manual BPM control.
- A suggested beginner starting tempo.
- Gradual tempo increases after successful attempts.
- A metronome or beat indicator.
- Tempo changes applied at safe musical boundaries.
- No pitch shifting when tempo changes.
- Preserve the original tempo map by default.
- Optionally provide a simplified fixed-tempo practice mode for beginners.

Do not silently discard tempo-map information. The learner should know whether the session uses the original tempo map or a simplified tempo.

## 4.6 Rhythm-only mode

In rhythm-only mode:

- Any key can satisfy a target onset.
- Pitch is ignored.
- Timing accuracy still matters.
- Feedback identifies early, late, missed, and extra presses.
- One press cannot satisfy several separate target onsets.
- Duration checking can be added later as an advanced option.

An initial timing tolerance around 15% of a beat is a starting hypothesis, with sensible caps and user-adjustable difficulty. Test this across different tempos and beginner abilities before locking it in.

## 4.7 Input normalization and event timing

Physical MIDI and virtual keyboard input must feed the same normalized event format. Capture actual MIDI event timestamps where available; do not base scoring solely on React render timing. The same learning engine should process both input modes.

## 4.8 Sutra AI adaptive coach

The first version should use transparent rules before relying on a complex opaque AI model.

Possible behavior:

- Detect recurring pitch errors, timing errors, missed notes, tempo-related failures, and repetition patterns.
- Diagnose a likely difficulty area from observed evidence.
- Recommend lowering BPM, shortening the passage, practising rhythm separately, or reviewing a demonstration.
- When performance improves, recommend increasing BPM or combining segments.
- Balance challenge with confidence and retention.
- Give specific encouragement tied to actual progress.
- Let the user override recommendations.

Do not claim to know that a learner is bored, tired, or frustrated with certainty. Such states can at most be treated as uncertain signals, and should not be presented as facts.

# 5. Canonical music timeline and data model

A canonical music timeline is a foundational technical decision. It should drive:

- Playback.
- Note scoring.
- Segment definitions.
- Visual note rendering.
- Performance effects.
- Tempo transformations.
- Export.
- Arrangement suggestions and alignment metadata.

Each note/event should be able to represent, as appropriate:

- Pitch.
- Velocity.
- Start and end time.
- Bar and beat position.
- Track and instrument.
- Segment membership.
- Expected time after the current tempo transformation.
- Source provenance, such as original MIDI or a user edit.

Keep separate representations for:

- Source MIDI or imported source media.
- Derived analysis.
- User-edited arrangement.
- Lesson/segment definitions.
- Practice history and mastery.
- Visual presets.
- Export jobs and rendered artifacts.

This separation protects original source data and makes derived analysis reproducible. Use stable project IDs and versioning. Record the source version used by an analysis or export.

For deterministic offline video rendering, use a fixed frame clock and seeded randomness. Rendering should not depend on real-time playback jitter or unseeded particle randomness.

# 6. Performance Mode and visual engine

## 6.1 Distinct visual directions

**Learning Mode:** visual notes move toward the keybed so learners can anticipate the keys to play.

**Performance Mode:** keys are the source of visual energy. Light, particles, and visual effects emanate outward from the keyboard. The system can build suspense before a chorus or climax, gather energy, darken or simplify the scene, then release a burst on the downbeat.

These two modes should feel related but should not use the same visual behavior by default.

## 6.2 Musical responsiveness

Potential mappings:

- Velocity controls brightness or intensity.
- Chords create wider or more expansive effects.
- Note density influences particle fields.
- Musical sections influence anticipation and release.
- Strong beats and downbeats can trigger major visual events.
- Tempo and dynamics shape motion.

These are design directions to prototype and evaluate, not a requirement to implement every effect in the first build.

## 6.3 Performance modes

1. **Live Performance:** real-time response, low latency, stable frame rate.
2. **Cinematic Video:** deterministic offline rendering, with 9:16, 1:1, and 16:9 output formats.
3. **Live Stream:** visual overlay for streaming software, with camera feed integration as a later capability.

## 6.4 Modular effects architecture

Use effect modules with documented inputs, settings, and resource limits. Potential visual packs:

- Cosmic Piano: blue and purple.
- Golden Stage.
- Monsoon.
- Festival.
- Minimal Studio.

Visual packs can later become content or monetization, but the initial engine should prove a small number of effects reliably before expanding the library.

## 6.5 Initial public demo recommendation

Prioritize a Performance Mode prototype for the first visually compelling public demo. Show an actual keyboard performance, outward light effects, suspense, and a chorus release. In parallel, test the core learning loop with real beginners. The visually exciting demo must not distract from validating whether the learning experience is useful.

# 7. Music analysis and arrangement creation

## 7.1 Intended workflow

Imported MIDI or supported media can be analysed to estimate:

- Tempo and beat grid.
- Meter.
- Key candidates and pitch-class distribution.
- Chord candidates.
- Note density.
- Repeated motifs.
- Candidate song sections such as intro, verse, chorus, bridge, and outro.
- Energy, dynamics, and possible mood tags.

Analysis should show confidence and allow manual correction. Section boundaries inferred from unlabeled MIDI are probabilistic.

## 7.2 Accompaniment suggestions

The system may propose editable parts for:

- Guitar lead.
- Guitar strumming.
- Arpeggios.
- Chords.
- Bass.
- Drums.
- Other accompaniment parts.

### Guitar

Suggestions may include chord voicings, strumming patterns, arpeggios, and lead phrases based on melody, chord tones, scales, and selected styles such as acoustic ballad, pop, fingerstyle, or rock. Exportable MIDI is a useful target. Generated suggestions are not guaranteed to be an authentic or original transcription of an existing arrangement.

### Drums

Suggest plausible grooves based on meter, tempo, section, and selected style. A piano-only MIDI file does not contain enough information to infer the original drum performance with certainty.

### Mood

Infer possible mood tags from tempo, energy, dynamics, note density, and harmony. Present as suggestions with confidence, not objective truth.

### Raga

Do not claim definitive raga identification from key or scale alone. A meaningful raga analysis may need characteristic melodic movements, emphasized notes, ornamentation, phrase behavior, and context. Where evidence is insufficient, return candidate influences and confidence rather than a definitive label.

## 7.3 Importing non-MIDI media

MIDI is the most reliable initial format for note-level analysis.

For audio or video:

- Begin with playback, waveform, manual segmentation, and alignment tools.
- Add transcription as a separate, measurable capability.
- Benchmark transcription accuracy before using it for scoring.
- Start with monophonic pitch detection if appropriate, then evaluate polyphonic note estimation.
- Do not assume that video or audio import immediately provides reliable note-level ground truth.

## 7.4 Lyrics and karaoke alignment

Potential capability:

- Import timestamped lyrics such as LRC.
- Align lines or syllables to the MIDI/audio timeline.
- Provide manual correction.
- Allow lyric timing and note timing to be edited separately.

Lyrics alone do not determine melody. MIDI does not necessarily map one-to-one to lyric syllables. Users must have appropriate rights to distribute lyrics, recordings, arrangements, and exports. Do not promise to extract or redistribute commercial vocal recordings without the necessary rights.

## 7.5 MIDI and arrangement editing

Longer-term capabilities may include:

- Editable arrangement suggestions.
- MIDI export.
- Manual correction of section boundaries and chord candidates.
- Custom lessons from user-owned MIDI.
- Audio-to-MIDI experiments, gated by measured quality.

# 8. Teacher Studio, publishing, and marketplace

Longer-term direction:

- Teachers create lessons using the same timeline and segment editor.
- Teachers set instructions, difficulty, practice targets, and mastery criteria.
- Teacher profiles and lesson/course publishing.
- Student progress and teacher analytics.
- A course or lesson marketplace with a possible commission model.
- Creator profiles and performance demos.
- Sharing permissions and student privacy controls.

The teacher product should reuse the same underlying lesson engine rather than creating a separate learning system. Do not prioritize a large marketplace before proving lesson creation, practice, and repeat learner use.

# 9. Cross-platform architecture

## 9.1 Platform ambition

The intended platform set includes:

- Android.
- Mac.
- iPhone.
- iPad.
- Windows.
- Web.

The architecture should plan for these from day one, but do not launch all platforms simultaneously or claim full parity before testing. Mac is commercially important because serious musicians may use Mac and be willing to pay for music software. Validate Mac-native MIDI, audio, graphics, and performance early rather than postponing it until the end.

## 9.2 Proposed stack to validate

The proposed shared-code approach discussed:

- Shared TypeScript monorepo.
- Expo / React Native for mobile.
- React Native Web for web where suitable.
- Tauri to evaluate for Mac and Windows desktop packaging.
- Shared TypeScript music and learning engine.
- Three.js / WebGL for visual rendering where platform capabilities permit.
- Native adapters for audio, MIDI, permissions, local storage, and platform-specific behavior.
- Python FastAPI services for heavier analysis where useful.
- PostgreSQL for structured cloud data.
- Object storage for large media and rendered videos.

This is a proposal, not a validated architecture. Expo does not automatically make all audio, MIDI, and graphics capabilities work everywhere. Tauri does not automatically make every web feature native. Native adapters and separate packaging/testing work may be necessary.

## 9.3 Phase 0 must prove difficult assumptions

Build small technical proofs for:

- Physical MIDI input on each priority platform.
- Audio playback and timing.
- Three.js/WebGL rendering.
- Frame-rate stability during dense passages.
- Local file import and permissions.
- Offline storage.
- Desktop packaging, signing, and updating.
- Mac-specific MIDI/audio workflows.
- Hardware and device compatibility.
- Deterministic video rendering.

The goal is to discover architectural blockers before investing in the full application.

## 9.4 Capability tiers

Create a platform capability matrix rather than promising all features everywhere. For each platform, record whether a capability is:

- Fully supported and tested.
- Supported with limitations.
- Not yet supported.
- Blocked pending a technical proof.

The matrix should include MIDI, audio, virtual keyboard, live visuals, offline storage, sync, video export, streaming overlay, import formats, and packaging.

# 10. Local, cloud, and dedicated compute placement

The project needs a workload-placement register with latency target, memory/compute needs, offline behavior, privacy/data transfer, fallback, platform support, and cost.

## 10.1 Local-first responsibilities

Run locally wherever practical:

- Live MIDI capture.
- Playback timing.
- Immediate note scoring.
- Segment practice.
- Virtual keyboard input.
- Live performance visuals where the device can support them.
- Cached lessons and local progress.
- Offline practice and queued changes.

**Never make live piano correctness depend on network availability.** Immediate feedback should be local. Cloud can analyse a session afterward.

## 10.2 Cloud responsibilities

Cloud is appropriate for:

- Accounts and identity.
- Optional cloud save and backup.
- Cross-device sync.
- Teacher portal and course sharing.
- Shared lesson metadata and permissions.
- Asynchronous analysis jobs.
- Export job management.
- Collaborative features where added later.
- Large media and rendered-video object storage.

## 10.3 DGX Spark role

The user has a DGX Spark available. It may be useful for:

- Music-analysis model experiments.
- Audio-to-MIDI experiments.
- Arrangement-generation experiments.
- Batch analysis and evaluation.
- Research prototypes that need dedicated compute.

Do not assume the DGX Spark is automatically a production cloud service. Production use requires secure access, uptime, concurrency control, job queues, resource limits, monitoring, recovery, and a fallback plan. Design workloads so they can move to managed cloud infrastructure later.

## 10.4 User's AMD GPU

The user has an AMD GPU with 12 GB VRAM and does not have an Nvidia GPU. Local tooling and model recommendations should account for that. Do not assume CUDA-only software will run locally. Validate compatibility and memory use on the actual hardware.

## 10.5 Video export placement

High-quality video export can be local, cloud-based, or a user-selectable combination depending on resolution, duration, device capability, and cost. Start by measuring real rendering performance. Use deterministic frame-by-frame export. Do not make 4K export a launch blocker if a reliable lower-resolution export proves the product loop.

# 11. Offline behavior, sync, and project storage

Offline practice should work without a cloud connection. Local changes should be queued and synchronized when online.

Cloud-sync candidates:

- Settings.
- Project metadata.
- Segment definitions.
- Practice history and mastery.
- Arrangements.
- Visual presets.
- Export jobs and statuses.
- Teacher content and sharing settings.

Large media and rendered videos should be stored separately in object storage rather than embedded as database blobs.

Requirements:

- Stable project IDs.
- Version history.
- Conflict detection and a clear resolution policy.
- Separation between original source, derived analysis, edited arrangement, and learner progress.
- Retry behavior for failed sync.
- Clear indication of unsynced changes.
- No silent overwriting of meaningful user edits.

# 12. Roadmap and phase gates

The roadmap is dependency-ordered, not a calendar estimate. Do not advance simply because time has passed.

## Phase 0: Cross-platform foundation and native capability proof

Deliver:

- A small runnable shell or proof-of-concept app.
- Architecture decision record.
- Platform capability matrix.
- MIDI/audio/graphics tests on priority devices.
- Workload-placement register.
- Initial market-validation plan.
- Known limitations and explicit pass/fail/blocked decision.

## Phase 1: Canonical timeline and MIDI parser

Deliver:

- MIDI import and parser.
- Canonical note/event representation.
- Tempo-map handling.
- Segment data model.
- Unit and integration tests using known MIDI fixtures.
- Visual or textual debug view that verifies timing and note data.

## Phase 2: Keyboard input and tempo

Deliver:

- Physical MIDI input.
- On-screen virtual keyboard.
- Shared normalized event format.
- Actual timestamp handling.
- BPM transformation and metronome.
- Device/hardware tests and latency measurements.

## Phase 3: Learning engine

Deliver:

- Segment practice.
- Progressive cumulative mastery.
- Rhythm-only mode.
- Pitch/timing scoring and feedback.
- Progress persistence and resume.
- Beginner acceptance tests.

## Phase 4: Visual engine and basic Performance Mode

Deliver:

- Learning-mode falling-note visualizer.
- Basic performance-mode outward light effects.
- Stable rendering under test loads.
- Deterministic offline rendering proof.
- A demo suitable for honest public presentation.

## Phase 5: Song analysis and adaptive coaching

Deliver:

- Tempo, meter, key/chord candidates, note density, motif/section hypotheses.
- Confidence and correction UX.
- Transparent rule-based coaching.
- Evaluation data and known limitations.

## Phase 6: Media import, custom lessons, lyrics, and arrangements

Deliver in separately gated subfeatures:

- Additional media import and manual alignment.
- Teacher/custom lesson creation.
- Lyrics/LRC alignment and manual correction.
- Arrangement suggestions and MIDI export.
- Audio transcription only when benchmark quality is acceptable.

## Phase 7: Public release checks

Deliver:

- Platform-by-platform release checklist.
- Packaging, signing, permissions, updates, crash handling.
- Offline/sync verification.
- Accessibility and usability review.
- Data privacy and music-rights review.
- Performance benchmarks.
- Support and known-issues documentation.

## Required deliverables at every phase

Every phase must produce:

1. A runnable build or reproducible technical proof.
2. Automated test results.
3. A manual test checklist and results.
4. Known limitations and bugs.
5. A pass/fail/blocked decision with evidence.

Critical failures block progression. A blocked phase should produce a remediation plan, not be quietly marked complete.

# 13. Testing and acceptance framework

Use four levels:

1. Unit tests.
2. Integration tests.
3. Device and hardware tests.
4. Human acceptance tests.

Measure:

- Musical correctness.
- MIDI timing and scoring accuracy.
- Input-to-feedback latency.
- Audio timing and stability.
- Frame rate under dense passages.
- Reliability and crash behavior.
- Cross-platform capability differences.
- File-import correctness.
- Offline behavior and sync recovery.
- Export quality and determinism.
- Learner outcomes and usability.

Test actual MIDI devices, audio paths, permissions, local files, offline mode, sync conflicts, packaging, and exports. Synthetic tests alone are not enough for hardware- and timing-dependent features.

# 14. Product demos, public validation, and social strategy

Funding is planned, so product development should generate evidence that can be shown to users and investors.

## Suggested demo concepts

1. **Performance Mode reveal:** actual keyboard, outward lights, suspense before the climax, and a burst on the chorus/downbeat.
2. **Learn a song segment by segment:** show one passage, then overlapping practice, then a larger reconstruction.
3. **One MIDI file to arrangement ideas:** show analysis and suggested guitar/drum accompaniment, explicitly labelled as generated suggestions.
4. **Cross-device workspace:** only demonstrate real sync after it is implemented and tested.

## Honest prototype communication

Label concepts, prototypes, beta features, and shipped features accurately. Do not present mockups as working software. Use a clear call to action:

- Join the beta.
- Request a creator preview.
- Join a teacher pilot.
- Submit a song or MIDI file for testing.
- Participate in a beginner learning test.

Views alone are not product-market fit. Track signups, repeat use, completed sessions, repeat exports, retention, and willingness to pay.

## Research groups

Recruit:

- Complete beginners.
- Keyboard players with physical MIDI keyboards.
- Musicians and creators interested in visuals.
- Music teachers.
- Mac musicians and other priority-platform users.

Ask people to complete real tasks rather than only asking whether they like the idea.

# 15. Market validation and funding strategy

## Funding stages

### A. Technical proof

Prove MIDI import, input, a basic learning interaction, and initial Performance Mode effects. Produce a demo, latency report, and platform compatibility report.

### B. User validation

Interview and test with beginners, musicians, teachers, and creators. Record beta signups, repeat use, feedback, and willingness-to-pay evidence.

### C. Product proof

Demonstrate the full learning loop and a usable performance export. Collect pilot outcomes, repeat practice data, and benchmarks.

### D. Funding readiness

Prepare:

- Investor deck.
- Working demo.
- User-validation report.
- Technical benchmarks and test reports.
- Financial model and budget assumptions.
- Milestone-based use-of-funds plan.
- Product roadmap with risks and dependencies.
- Evidence folder with demo videos, feedback, and milestone results.

Investor conversations can begin while the product is being built. The strength of the evidence should improve with each phase.

## Metrics

### Learning

- Lesson starts and completions.
- Segment mastery rate.
- Full-song completion.
- Repeat practice.
- Time to first successful passage.
- Retention and return frequency.
- Beginner-reported confidence and usability.

### Performance and creator use

- Demo-to-signup conversion.
- Repeat exports.
- Creator retention.
- Time to create an export.
- Willingness to pay for effects/export capabilities.
- Quality and reliability of generated videos.

### Business

- Acquisition source.
- Beta conversion.
- Paid-pilot interest.
- Cost to serve.
- Retention by audience segment.
- Subscription, pack, course, or marketplace willingness to pay.

## Monetization hypotheses

Potential revenue streams:

- Premium learning subscription.
- Visual/effect packs.
- Creator/pro export plans.
- Teacher and course marketplace commission.
- Premium lesson tools.
- Sponsorships and affiliate partnerships where appropriate.

Do not assume that generated content automatically earns money on social platforms. Platform monetization depends on eligibility, audience performance, and music rights. Validate willingness to pay before overbuilding monetization infrastructure.

# 16. Privacy, rights, and trust

- Users should understand what data stays local and what is uploaded.
- Cloud sync should be optional where feasible.
- Be clear about which media is processed locally or remotely.
- Use appropriate permissions for imported audio, video, MIDI, and lyrics.
- Do not encourage unauthorized redistribution of commercial recordings, lyrics, or arrangements.
- Keep teacher/student sharing permissions explicit.
- Protect student information.
- Do not claim definitive AI identification when the evidence is uncertain.
- Preserve user originals and make edits reversible where possible.

# 17. Known risks and architectural questions

The following are open risks to validate, not settled facts:

- Cross-platform MIDI and audio capabilities may differ substantially.
- WebGL/Three.js performance may vary by device and browser.
- Native desktop packaging, signing, and updating add work.
- Real-time timing can be degraded by event handling, audio scheduling, or UI rendering if not carefully separated.
- Audio-to-MIDI and polyphonic transcription may not be accurate enough for learning feedback without substantial evaluation.
- Song-section, chord, mood, and raga analysis are probabilistic and need confidence indicators.
- Sync conflicts can lose user edits unless versioning and conflict handling are explicit.
- High-quality video rendering can be expensive or slow on some devices.
- AI inference on DGX Spark requires production operational controls if exposed to real users.
- A broad platform and feature set risks delaying the core beginner learning loop.
- Social engagement may not translate into retention or payment.

## Key early architecture decisions to document

- Exact monorepo structure and shared-package boundaries.
- Native MIDI/audio integration strategy per platform.
- Music timeline schema and tempo-map semantics.
- Input timestamping and scoring clock.
- Rendering architecture for live versus offline export.
- Local persistence and sync/conflict model.
- Media storage and job queue design.
- AI workload placement and DGX Spark access model.
- Minimum supported device/performance targets.
- Platform capability tiers and release criteria.

# 18. Immediate next actions

1. Write the Phase 0 proof-of-concept brief and acceptance criteria.
2. Create the platform capability matrix for Android, Mac, iPhone, iPad, Windows, and web.
3. Create the workload-placement register covering local, cloud, and DGX Spark workloads.
4. Choose one physical MIDI keyboard and a small set of known MIDI fixtures for repeatable tests.
5. Build the smallest end-to-end proof: import a MIDI file, render notes against a timeline, accept keyboard input, and evaluate a note locally.
6. Separately prototype one outward-light Performance Mode effect and measure frame rate.
7. Define manual and automated test gates before expanding the implementation.
8. Recruit a small group of beginners and creators for real task-based validation.
9. Create the evidence folder for demos, benchmarks, feedback, risks, and funding materials.
10. Reassess the stack only after the Phase 0 proof produces real evidence.

# 19. Decision register: requirements versus hypotheses

## Explicit user priorities and requirements

- Build KeySutra as a broad music learning, performance, creation, and publishing platform.
- Initial learner audience: complete beginners learning songs from scratch.
- Support both physical MIDI keyboards and an on-screen piano.
- First learning MVP priorities: progressive cumulative segment mastery, BPM control, and rhythm-only mode.
- Build systematically, step by step, with test gates at every stage.
- The user personally tests features before advancing.
- Funding is planned.
- Major milestones should yield working capability, demo material, user validation, and investor-ready proof where possible.
- Plan shared cross-platform code from the start.
- Validate Mac early, along with mobile and web requirements.
- Live note correctness must be local and must not depend on the network.
- Offline practice and optional cloud sync are required architectural principles.
- Consider local, cloud, and DGX Spark compute placement explicitly.
- Performance Mode is a priority for a compelling initial public demo, alongside learning-loop validation.

## Proposed choices to validate

- Expo/React Native, React Native Web, Tauri, Three.js/WebGL, TypeScript monorepo, FastAPI, PostgreSQL, and object storage.
- Initial mastery thresholds of 95% pitch, 90% timing, and three consecutive successes.
- Initial rhythm timing tolerance around 15% of a beat.
- Initial segment length around 2 to 4 bars.
- Visual pack names and effects mappings.
- Monetization mix and price points.
- Exact local/cloud/DGX Spark placement of each model and workload.
- Exact platform launch order.

## Non-negotiable process rule

No phase is complete because the code exists. A phase is complete only when the runnable build, automated tests, manual acceptance tests, known limitations, and evidence-based pass/fail/blocked decision are documented.