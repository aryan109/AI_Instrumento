/**
 * Input-latency calibration (plan L2.6): the app plays clicks, the learner taps along, and the
 * median offset becomes the device's `inputLatencyOffset`, subtracted from press times before scoring.
 */

export interface CalibrationResult {
  /** median tap − click, ms (positive = taps arrive late) */
  offsetMs: number;
  /** median absolute deviation of the used offsets, ms */
  spreadMs: number;
  used: number;
  /** too few consistent taps to trust */
  reliable: boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Pair each tap with its nearest click (within half the click interval), drop outliers more than
 * 3 MADs (at least 25 ms) from the median, and report the median of the rest.
 */
export function estimateLatency(clicksMs: number[], tapsMs: number[], minTaps = 5): CalibrationResult {
  if (clicksMs.length < 2 || !tapsMs.length) return { offsetMs: 0, spreadMs: 0, used: 0, reliable: false };
  const clicks = [...clicksMs].sort((a, b) => a - b);
  const interval = median(clicks.slice(1).map((c, i) => c - clicks[i]));
  const usedClicks = new Set<number>();
  const raw: number[] = [];
  for (const t of [...tapsMs].sort((a, b) => a - b)) {
    let best = -1;
    let bestD = Infinity;
    clicks.forEach((c, i) => {
      const d = Math.abs(t - c);
      if (d < bestD && !usedClicks.has(i)) {
        best = i;
        bestD = d;
      }
    });
    if (best >= 0 && bestD <= interval / 2) {
      usedClicks.add(best);
      raw.push(t - clicks[best]);
    }
  }
  if (!raw.length) return { offsetMs: 0, spreadMs: 0, used: 0, reliable: false };
  const m0 = median(raw);
  const mad0 = median(raw.map((x) => Math.abs(x - m0)));
  const keep = raw.filter((x) => Math.abs(x - m0) <= Math.max(25, 3 * mad0));
  const offsetMs = Math.round(median(keep));
  const spreadMs = Math.round(median(keep.map((x) => Math.abs(x - offsetMs))));
  return { offsetMs, spreadMs, used: keep.length, reliable: keep.length >= minTaps && spreadMs <= 40 };
}
