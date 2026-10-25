import { describe, it, expect } from 'vitest';
import { classicRig, fitKeyboard, keyboardExtent, keysBottomFor, runwayRig, topdownRig } from './views';
import { keyX, PITCH_MAX, PITCH_MIN } from './layout';

const FOV = 22;
const VIEWS = { classic: classicRig, runway: runwayRig, topdown: topdownRig };
const ASPECTS = { 'phone portrait 9:19.5': 9 / 19.5, '9:16': 9 / 16, '3:4 tablet': 3 / 4, '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '21:9 ultra-wide': 21 / 9 };
const RANGES = { 'all 88 keys': [PITCH_MIN, PITCH_MAX], 'two octaves': [55, 79] };

describe('the whole keyboard is always in frame', () => {
  for (const [view, fn] of Object.entries(VIEWS))
    for (const [aspectName, aspect] of Object.entries(ASPECTS))
      for (const [rangeName, [lo, hi]] of Object.entries(RANGES))
        it(`${view} · ${aspectName} · ${rangeName}`, () => {
          const xLo = keyX(lo) - 0.5;
          const xHi = keyX(hi) + 0.5;
          const rig = fitKeyboard(fn, xLo, xHi, aspect, FOV);
          const e = keyboardExtent(rig, xLo, xHi, aspect, FOV);
          expect(e.behind).toBe(false);
          // every corner inside the frame…
          expect(e.x).toBeLessThanOrEqual(0.961);
          expect(e.y).toBeLessThanOrEqual(0.961);
          // …and as large as it can be: one dimension touches the margin (no wasted zoom-out)
          expect(Math.max(e.x, e.y)).toBeGreaterThan(0.9);
          // …seated low in the frame (above the captions band in tall frames), notes get the space above
          expect(e.yMin).toBeCloseTo(keysBottomFor(aspect), 1);
        });
});
