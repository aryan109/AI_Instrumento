/** the microphone setup's steps on real piano recordings: find the strike, learn the tuning, check G4 */
import { describe, it, expect } from 'vitest';
import { estimateTuning, measureNoise } from '../../packages/learning-engine/src/mic/detector';
import { attackAt, hears } from '../../apps/web/src/components/play/mic';
import { SR, hasFfmpeg, pianoNote, roomNoise, scene } from './piano-samples';

describe.skipIf(!hasFfmpeg)('microphone setup', () => {
  it('learns a flat piano from middle C played late in the window, then hears G4', () => {
    for (const cents of [-30, 0, 15]) {
      const noiseFloor = measureNoise(roomNoise(SR * 1.5, 0.003, 5));
      const c = scene(4, [{ at: 1.7, x: pianoNote(60, 2, 0.4, cents) }], 0.003);
      const tuningCents = estimateTuning(c.subarray(attackAt(c, SR)), SR, 60);
      expect(Math.abs(tuningCents - cents), `${cents}c`).toBeLessThanOrEqual(5);
      expect(hears(c, SR, 60, { tuningCents, noiseFloor })).toBe(true);
      const g = scene(4, [{ at: 0.9, x: pianoNote(67, 2, 0.3, cents) }], 0.003);
      expect(hears(g, SR, 67, { tuningCents, noiseFloor })).toBe(true);
      // the wrong note for the check is not taken for G4
      expect(hears(scene(4, [{ at: 0.9, x: pianoNote(65, 2, 0.3, cents) }], 0.003), SR, 67, { tuningCents, noiseFloor })).toBe(false);
    }
  });
});
