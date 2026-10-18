import { describe, it, expect } from 'vitest';
import { MemoryProgressRepo, MemoryProjectRepo, MemorySourceRepo } from './index';
import type { CanonicalTimeline, MasteryState, PracticeAttempt, SourceMedia } from '@keysutra/timeline-schema';

describe('Local Storage Repositories', () => {
  it('saves, retrieves, and deletes project timelines', async () => {
    const repo = new MemoryProjectRepo();
    const dummy: CanonicalTimeline = {
      id: 'proj-1',
      schemaVersion: 2,
      source: {
        id: 'src-1',
        sha256: 'abc',
        originalFileName: 'song.mid',
        format: 'smf1',
        sizeBytes: 100,
        importedAt: Date.now(),
        schemaVersion: 2,
        rev: 1,
      },
      tempoMap: { ticksPerBeat: 480, tempos: [], timeSignatures: [], keySignatures: [] },
      parts: [],
      notes: [],
      segments: [],
      meta: {
        title: 'Song',
        totalTicks: 480,
        durationSec: 1,
        key: 'C',
        bpm: 120,
        pitchMin: 60,
        pitchMax: 60,
        totalNotes: 0,
      },
      rev: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await repo.saveTimeline(dummy);
    const retrieved = await repo.getTimeline('proj-1');
    expect(retrieved).not.toBeNull();
    expect(retrieved?.meta.title).toBe('Song');

    const list = await repo.listProjects();
    expect(list.length).toBe(1);

    await repo.deleteProject('proj-1');
    const afterDelete = await repo.getTimeline('proj-1');
    expect(afterDelete).toBeNull();
  });

  it('stores practice attempts and tracks mastery progression', async () => {
    const repo = new MemoryProgressRepo();
    const attempt: PracticeAttempt = {
      id: 'att-1',
      projectId: 'proj-1',
      segmentIndex: 0,
      timestamp: Date.now(),
      tempoScale: 1.0,
      pitchAccuracy: 0.98,
      timingAccuracy: 0.92,
      correctCount: 10,
      wrongPitchCount: 0,
      earlyCount: 1,
      lateCount: 0,
      missedCount: 0,
      extraCount: 0,
      missedCriticalNotes: 0,
      passed: true,
      mode: 'full',
      inputSource: 'midi',
    };

    await repo.saveAttempt(attempt);
    const attempts = await repo.getAttempts('proj-1');
    expect(attempts.length).toBe(1);
    expect(attempts[0].pitchAccuracy).toBe(0.98);

    const mastery: MasteryState = {
      segmentIndex: 0,
      status: 'mastered',
      consecutivePasses: 3,
      bestPitchAccuracy: 0.98,
      bestTimingAccuracy: 0.95,
      highestTempoMastered: 1.0,
    };

    await repo.saveMasteryState('proj-1', mastery);
    const state = await repo.getMasteryState('proj-1', 0);
    expect(state?.status).toBe('mastered');
    expect(state?.consecutivePasses).toBe(3);
  });
});
