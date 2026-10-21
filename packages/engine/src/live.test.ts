import { describe, it, expect } from 'vitest';
import { AdaptiveQuality, liveStageTimeline, QUALITY_LEVELS } from './live';
import { TimelineIndex } from './timeline-index';
import { CinematicDirector } from './views';

describe('live performance support (P4.4)', () => {
  it('the stage timeline is empty, never fades, and frames the given range', () => {
    const tl = liveStageTimeline(48, 84);
    const idx = new TimelineIndex(tl);
    expect(tl.notes).toEqual([]);
    expect(idx.camera(12345)).toMatchObject({ center: 66 });
    expect(idx.notesAround(500, 2)).toEqual([]);
    expect(tl.meta.trimStart).toBeLessThan(0); // no fade-in at t = 0
    expect(tl.meta.trimEnd).toBeGreaterThan(6 * 3600); // no fade-out within a session
    expect(new CinematicDirector(tl).sequence.length).toBeGreaterThan(100); // the director can plan it
  });

  it('drops a level only after 2 s over budget, climbs back after 6 s well under it', () => {
    const q = new AdaptiveQuality(16.7);
    let t = 0;
    const run = (sec: number, ms: number) => {
      let changed = 0;
      for (const end = t + sec; t < end; t += 1 / 60) if (q.sample(t, ms)) changed++;
      return changed;
    };
    expect(run(1.5, 25)).toBe(0); // a short spike: no change
    expect(q.current.name).toBe('high');
    expect(run(1.5, 25)).toBe(1); // sustained: medium
    expect(q.current.name).toBe('medium');
    run(3, 25);
    expect(q.current.name).toBe('low');
    run(3, 25);
    expect(q.level).toBe(QUALITY_LEVELS.length - 1); // floor
    expect(run(4, 6)).toBe(0); // fast frames, but not for long enough
    run(3, 6);
    expect(q.current.name).toBe('medium');
    run(13, 12); // inside the budget but not "comfortably": stays
    expect(q.current.name).toBe('medium');
  });
});
