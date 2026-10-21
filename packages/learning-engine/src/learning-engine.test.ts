import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  scoreAttempt,
  scoreRhythmAttempt,
  buildCumulativeSchedule,
  updateMasteryState,
  coach,
  type InputEvent,
} from './index';
import type { TimedNote, Segment, PracticeAttempt, MasteryState } from '@keysutra/timeline-schema';

describe('Learning Engine Suite', () => {
  it('correctly scores perfect, early, late, wrong pitch, and missed notes', () => {
    const dummyNote: TimedNote = {
      noteId: 'n1',
      pitch: 60, // C4
      velocity: 80,
      startTick: 0,
      endTick: 480,
      keyUpTick: 480,
      bar: 1,
      beat: 1,
      beatFraction: 0,
      trackId: 0,
      channel: 0,
      program: 0,
      partId: 'lead',
      hand: 'R',
      provenance: 'source',
      startSec: 0,
      endSec: 0.5,
      keyUpSec: 0.5,
    };

    const expected = [{ note: dummyNote, expectedHostTime: 1000, isCritical: false }];

    // Perfect hit (offset 0ms)
    const perfectInput: InputEvent[] = [
      { source: 'midi', deviceId: 'dev1', pitch: 60, velocity: 80, kind: 'on', hostTime: 1000 },
    ];
    const score1 = scoreAttempt(expected, perfectInput);
    expect(score1.passed).toBe(true);
    expect(score1.correctCount).toBe(1);
    expect(score1.pitchAccuracy).toBe(1.0);

    // Early hit (-120ms: outside 80ms perfect window, inside 180ms accept window)
    const earlyInput: InputEvent[] = [
      { source: 'midi', deviceId: 'dev1', pitch: 60, velocity: 80, kind: 'on', hostTime: 880 },
    ];
    const score2 = scoreAttempt(expected, earlyInput);
    expect(score2.earlyCount).toBe(1);
    expect(score2.correctCount).toBe(0);

    // Wrong pitch (pitch 62 instead of 60 at expected time)
    const wrongPitchInput: InputEvent[] = [
      { source: 'midi', deviceId: 'dev1', pitch: 62, velocity: 80, kind: 'on', hostTime: 1000 },
    ];
    const score3 = scoreAttempt(expected, wrongPitchInput);
    expect(score3.wrongPitchCount).toBe(1);
    expect(score3.correctCount).toBe(0);
    expect(score3.passed).toBe(false);

    // Missed (no input events)
    const score4 = scoreAttempt(expected, []);
    expect(score4.missedCount).toBe(1);
    expect(score4.passed).toBe(false);
  });

  it('property test: perfect simulated play always yields 100% accuracy', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            pitch: fc.integer({ min: 21, max: 108 }),
            timeOffset: fc.integer({ min: 100, max: 50000 }),
          }),
          { minLength: 1, maxLength: 50 },
        ),
        (specs) => {
          const sorted = [...specs].sort((a, b) => a.timeOffset - b.timeOffset);
          const expected = sorted.map((s, idx) => ({
            note: {
              noteId: `n-${idx}`,
              pitch: s.pitch,
              velocity: 80,
              startTick: idx * 480,
              endTick: idx * 480 + 240,
              keyUpTick: idx * 480 + 240,
              bar: 1,
              beat: 1,
              beatFraction: 0,
              trackId: 0,
              channel: 0,
              program: 0,
              partId: 'lead',
              hand: 'R' as const,
              provenance: 'source' as const,
              startSec: 0,
              endSec: 1,
              keyUpSec: 1,
            },
            expectedHostTime: s.timeOffset,
            isCritical: false,
          }));

          const inputs: InputEvent[] = sorted.map((s) => ({
            source: 'midi' as const,
            deviceId: 'dev',
            pitch: s.pitch,
            velocity: 80,
            kind: 'on' as const,
            hostTime: s.timeOffset, // exact hit
          }));

          const result = scoreAttempt(expected, inputs);
          expect(result.pitchAccuracy).toBe(1.0);
          expect(result.correctCount).toBe(expected.length);
          expect(result.missedCount).toBe(0);
          expect(result.passed).toBe(true);
        },
      ),
    );
  });

  it('verifies rhythm-only mode chord clustering and timing', () => {
    const targets = [{ id: 't1', expectedHostTime: 1000 }, { id: 't2', expectedHostTime: 2000 }];

    // Two rapid note-ons within 10ms (mashed chord) against single target
    const inputs: InputEvent[] = [
      { source: 'midi', deviceId: 'dev', pitch: 60, velocity: 80, kind: 'on', hostTime: 1000 },
      { source: 'midi', deviceId: 'dev', pitch: 64, velocity: 80, kind: 'on', hostTime: 1010 },
      { source: 'midi', deviceId: 'dev', pitch: 67, velocity: 80, kind: 'on', hostTime: 2005 },
    ];

    const result = scoreRhythmAttempt(targets, inputs);
    expect(result.hitCount).toBe(2);
    expect(result.missedCount).toBe(0);
    expect(result.extraCount).toBe(0); // clustered chord did not count as extra press
    expect(result.passed).toBe(true);
  });

  it('generates the exact A-D cumulative schedule sequence from Master Doc §4.2', () => {
    const segments: Segment[] = [
      { id: 's0', index: 0, name: 'A', startTick: 0, endTick: 1920, startBar: 1, endBar: 2, noteCount: 10, isCritical: false, provenance: 'generated' },
      { id: 's1', index: 1, name: 'B', startTick: 1920, endTick: 3840, startBar: 3, endBar: 4, noteCount: 10, isCritical: false, provenance: 'generated' },
      { id: 's2', index: 2, name: 'C', startTick: 3840, endTick: 5760, startBar: 5, endBar: 6, noteCount: 10, isCritical: false, provenance: 'generated' },
      { id: 's3', index: 3, name: 'D', startTick: 5760, endTick: 7680, startBar: 7, endBar: 8, noteCount: 10, isCritical: false, provenance: 'generated' },
    ];

    const steps = buildCumulativeSchedule(segments);
    const stepLabels = steps.map((s) => s.label);

    // Sequence must include Learn A, Learn B, Join A+B, Learn C, Join B+C, Combine A+B+C, Learn D, Join C+D, Combine A+B+C+D
    expect(stepLabels).toContain('Learn A');
    expect(stepLabels).toContain('Learn B');
    expect(stepLabels).toContain('Join A+B');
    expect(stepLabels).toContain('Learn C');
    expect(stepLabels).toContain('Join B+C');
    expect(stepLabels).toContain('Combine A+B+C');
    expect(stepLabels).toContain('Learn D');
    expect(stepLabels).toContain('Join C+D');
    expect(stepLabels).toContain('Combine A+B+C+D');
  });

  it('evaluates mastery state machine (2 passes + 1 fail + 3 passes reaches mastered)', () => {
    let state: MasteryState | null = null;
    const baseAttempt: PracticeAttempt = {
      id: 'a',
      projectId: 'p1',
      segmentIndex: 0,
      timestamp: Date.now(),
      tempoScale: 1.0,
      pitchAccuracy: 0.98,
      timingAccuracy: 0.95,
      correctCount: 10,
      wrongPitchCount: 0,
      earlyCount: 0,
      lateCount: 0,
      missedCount: 0,
      extraCount: 0,
      missedCriticalNotes: 0,
      passed: true,
      mode: 'full',
      inputSource: 'midi',
    };

    // 2 passes
    state = updateMasteryState(state, { ...baseAttempt, id: 'a1' });
    expect(state.status).toBe('passed');
    expect(state.consecutivePasses).toBe(1);

    state = updateMasteryState(state, { ...baseAttempt, id: 'a2' });
    expect(state.consecutivePasses).toBe(2);

    // 1 fail (resets consecutivePasses)
    state = updateMasteryState(state, { ...baseAttempt, id: 'a3', pitchAccuracy: 0.7, passed: false });
    expect(state.consecutivePasses).toBe(0);
    expect(state.status).toBe('learning');

    // 3 passes -> mastered
    state = updateMasteryState(state, { ...baseAttempt, id: 'a4' });
    state = updateMasteryState(state, { ...baseAttempt, id: 'a5' });
    state = updateMasteryState(state, { ...baseAttempt, id: 'a6' });

    expect(state.consecutivePasses).toBe(3);
    expect(state.status).toBe('mastered');
  });

  it('triggers Sutra AI coach recommendations based on attempt patterns', () => {
    const attempts: PracticeAttempt[] = [
      {
        id: 'att-1',
        projectId: 'p1',
        segmentIndex: 0,
        timestamp: Date.now(),
        tempoScale: 1.0,
        pitchAccuracy: 0.95,
        timingAccuracy: 0.65, // timing lag!
        correctCount: 8,
        wrongPitchCount: 0,
        earlyCount: 1,
        lateCount: 3,
        missedCount: 0,
        extraCount: 0,
        missedCriticalNotes: 0,
        passed: false,
        mode: 'full',
        inputSource: 'midi',
      },
    ];

    // the Sutra coach (P5.4) reads the app's saved attempts; same evidence, same advice
    const a = attempts[attempts.length - 1];
    const out = coach({
      unit: { key: 'seg-0', name: 'Section 1' },
      attempts: [{ unit: 'seg-0', mode: 'test', tempo: a.tempoScale, at: a.timestamp, accuracy: a.pitchAccuracy, timing: a.timingAccuracy, criticalMissed: a.missedCriticalNotes }],
      tempo: 1,
      now: a.timestamp + 1000,
      hasNext: true,
      canShrink: true,
      canSplit: true,
    });
    expect(out.suggestions.some((r) => r.action.kind === 'mode' && r.action.mode === 'rhythm')).toBe(true);
  });
});
