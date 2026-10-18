/**
 * Canonical Tempo Map: converts between musical ticks and wall-clock seconds.
 * Supports arbitrary tempo changes, time signatures, and variable practice tempo scaling.
 */

export const DEFAULT_TEMPO_US_PER_BEAT = 500_000; // 120 BPM
export const DEFAULT_TICKS_PER_BEAT = 480;

export interface TempoEntry {
  tick: number;
  usPerBeat: number;
  bpm: number;
}

export interface TimeSigEntry {
  tick: number;
  numerator: number;
  denominator: number;
}

export class TempoMapCore {
  readonly tpb: number;
  readonly ticks: number[];
  readonly tempos: number[]; // µs per beat
  readonly secs: number[];
  readonly timeSignatures: TimeSigEntry[];

  constructor(tpb: number, tempoEvents: Map<number, number>, timeSignatures: TimeSigEntry[] = []) {
    this.tpb = tpb || DEFAULT_TICKS_PER_BEAT;

    const events = new Map(tempoEvents);
    if (!events.has(0)) {
      events.set(0, DEFAULT_TEMPO_US_PER_BEAT);
    }

    const sortedTicks = Array.from(events.keys()).sort((a, b) => a - b);
    this.ticks = sortedTicks;
    this.tempos = sortedTicks.map((t) => events.get(t)!);

    const secs: number[] = [0];
    for (let i = 1; i < sortedTicks.length; i++) {
      const prevTick = sortedTicks[i - 1];
      const curTick = sortedTicks[i];
      const prevTempo = this.tempos[i - 1];
      const deltaSec = ((curTick - prevTick) * prevTempo) / 1e6 / this.tpb;
      secs.push(secs[secs.length - 1] + deltaSec);
    }
    this.secs = secs;

    this.timeSignatures = timeSignatures.length > 0 ? [...timeSignatures].sort((a, b) => a.tick - b.tick) : [{ tick: 0, numerator: 4, denominator: 4 }];
  }

  /** Convert song ticks to seconds at original 1.0x tempo */
  tickToSec(tick: number): number {
    const idx = bisectRight(this.ticks, tick) - 1;
    const i = Math.max(0, idx);
    const tickOffset = tick - this.ticks[i];
    return this.secs[i] + (tickOffset * this.tempos[i]) / 1e6 / this.tpb;
  }

  /** Convert seconds to song ticks */
  secToTick(sec: number): number {
    const idx = bisectRight(this.secs, sec) - 1;
    const i = Math.max(0, idx);
    const secOffset = sec - this.secs[i];
    return this.ticks[i] + (secOffset * 1e6 * this.tpb) / this.tempos[i];
  }

  /** Compute bar, beat, and fractional beat position for any given tick */
  tickToBarBeat(tick: number): { bar: number; beat: number; beatFraction: number } {
    // bars are counted cumulatively across time-signature changes (a 3/4 section after 4/4 keeps counting)
    let bar = 1;
    let i = 0;
    for (; i < this.timeSignatures.length - 1 && this.timeSignatures[i + 1].tick <= tick; i++) {
      const s = this.timeSignatures[i];
      const len = this.tpb * s.numerator * (4 / s.denominator);
      bar += Math.ceil((this.timeSignatures[i + 1].tick - s.tick) / len);
    }
    const sig = this.timeSignatures[i] ?? { tick: 0, numerator: 4, denominator: 4 };
    const ticksPerMeasure = this.tpb * sig.numerator * (4 / sig.denominator);
    const measureOffset = tick - sig.tick;
    bar += Math.floor(measureOffset / ticksPerMeasure);
    const remainderTick = measureOffset % ticksPerMeasure;
    const ticksPerBeatUnit = this.tpb * (4 / sig.denominator);
    const beat = Math.floor(remainderTick / ticksPerBeatUnit) + 1;
    const beatFraction = (remainderTick % ticksPerBeatUnit) / ticksPerBeatUnit;
    return { bar, beat, beatFraction };
  }
}

function bisectRight(arr: number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
