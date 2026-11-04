/**
 * Piano fingering: which finger (1 = thumb … 5 = little finger) plays each note, per hand.
 *
 * A shortest-path search (Viterbi) over each hand's notes in time order. The cost of going from one
 * note to the next follows the rules piano teachers use (after Parncutt et al. 1997, "An ergonomic
 * model of keyboard fingering"):
 *   - every pair of fingers has a relaxed, a comfortable and a practical span; going past them costs;
 *   - the thumb may pass under the other fingers (and they over it), other fingers may not cross;
 *   - the thumb (and, less, the little finger) avoids black keys between white ones;
 *   - one finger should not slide to a different key; a repeated key may keep its finger;
 *   - after a rest or a leap the hand can move freely, so only the comfort of the new place counts.
 * Notes starting together form a chord: right hand low to high with rising fingers, left hand mirrored.
 * Pure and deterministic: the same notes always get the same fingers.
 */
import type { TimelineNote } from '@keysutra/timeline-schema';

export type Finger = 1 | 2 | 3 | 4 | 5;

/** notes starting this close together are one chord (same as the Practise steps) */
const CHORD_SEC = 0.03;
/** a silence this long lets the hand move to a new place for free */
const REST_SEC = 0.6;
/** a leap wider than this is a hand shift whatever the fingers */
const LEAP = 12;

// spans in semitones from the lower finger's key to the higher finger's key (right hand):
// [minPrac, minComf, minRel, maxRel, maxComf, maxPrac]
const SPAN: Record<string, readonly number[]> = {
  '12': [-5, -3, 1, 5, 8, 10],
  '13': [-4, -2, 3, 7, 10, 12],
  '14': [-3, -1, 5, 9, 12, 14],
  '15': [-1, 1, 7, 10, 13, 15],
  '23': [1, 1, 1, 2, 3, 5],
  '24': [1, 1, 3, 4, 5, 7],
  '25': [2, 2, 5, 6, 8, 10],
  '34': [1, 1, 1, 2, 2, 4],
  '35': [1, 1, 3, 4, 5, 7],
  '45': [1, 1, 1, 2, 3, 5],
};

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (pitch: number) => BLACK.has(((pitch % 12) + 12) % 12);

/**
 * Cost of finger `fa` on key a followed by (or together with) finger `fb` on key b.
 * Pitches are already mirrored for the left hand. `together` = notes of one chord.
 */
export function pairCost(a: number, fa: Finger, b: number, fb: Finger, together = false): number {
  const d = b - a;
  if (fa === fb) {
    if (together) return 50;
    return d === 0 ? 0 : 6 + 2 * Math.abs(d);
  }
  if (d === 0) return together ? 50 : 1; // a repeated key with a new finger: allowed, a little slower
  const lo = Math.min(fa, fb);
  const hi = Math.max(fa, fb);
  const span = fa < fb ? d : -d; // from the lower finger's key to the higher finger's key
  const [minPrac, minComf, minRel, maxRel, maxComf, maxPrac] = SPAN[`${lo}${hi}`];
  const thumb = lo === 1;
  let cost = 0;
  // stretch: past the comfortable span, 2 per semitone; past the practical span it is a jump
  if (span < minComf) cost += 2 * (minComf - span);
  if (span > maxComf) cost += 2 * (span - maxComf);
  if (span < minPrac) cost += 10 * (minPrac - span);
  if (span > maxPrac) cost += 10 * (span - maxPrac);
  // small and large span against the relaxed hand (the thumb counts double between notes)
  const w = thumb && !together ? 2 : 1;
  if (span < minRel) cost += w * (minRel - span);
  if (span > maxRel) cost += w * (span - maxRel);
  // crossings between two fingers that are not the thumb are not played
  if (!thumb && span < 0) cost += 20;
  return cost;
}

/** cost of one finger on one key, whatever the neighbours */
function keyCost(pitch: number, f: Finger, prev: number | null, next: number | null): number {
  if (!isBlack(pitch)) return 0;
  const whiteNear = (prev !== null && !isBlack(prev) ? 1 : 0) + (next !== null && !isBlack(next) ? 1 : 0);
  if (f === 1) return 1 + 2 * whiteNear;
  if (f === 5) return whiteNear;
  return 0;
}

/** all ways to give a chord of k notes k rising fingers */
function choices(k: number): Finger[][] {
  const out: Finger[][] = [];
  const pick = (from: number, acc: Finger[]) => {
    if (acc.length === k) return void out.push(acc);
    for (let f = from; f <= 5; f++) pick(f + 1, [...acc, f as Finger]);
  };
  pick(1, []);
  return out;
}
const CHOICES = [[], ...[1, 2, 3, 4, 5].map(choices)] as Finger[][][];

interface Event {
  /** mirrored pitches, low to high */
  keys: number[];
  /** real pitches in the same order */
  real: number[];
  /** the note ids on each key */
  ids: number[][];
  start: number;
  end: number;
}

function events(notes: TimelineNote[], mirror: boolean): Event[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const groups: TimelineNote[][] = [];
  for (const n of sorted) {
    const g = groups[groups.length - 1];
    if (g && n.start - g[0].start < CHORD_SEC) g.push(n);
    else groups.push([n]);
  }
  return groups.map((g) => {
    // one key per pitch (a doubled note is played once), at most five keys a hand
    const byPitch = new Map<number, number[]>();
    for (const n of g) byPitch.set(n.pitch, [...(byPitch.get(n.pitch) ?? []), n.id]);
    let pitches = [...byPitch.keys()].map((p) => (mirror ? -p : p)).sort((a, b) => a - b);
    if (pitches.length > 5) pitches = [...pitches.slice(0, 2), ...pitches.slice(-3)];
    return {
      keys: pitches,
      real: pitches.map((p) => (mirror ? -p : p)),
      ids: pitches.map((p) => byPitch.get(mirror ? -p : p)!),
      start: g[0].start,
      end: Math.max(...g.map((n) => n.end)),
    };
  });
}

function fingerHand(notes: TimelineNote[], mirror: boolean, out: Map<number, Finger>) {
  const evs = events(notes, mirror);
  if (!evs.length) return;
  // the cost of each event's own fingers (chord shape, black keys)
  const own = evs.map((e, i) =>
    CHOICES[e.keys.length].map((fs) => {
      let c = 0;
      for (let k = 0; k + 1 < fs.length; k++) c += pairCost(e.keys[k], fs[k], e.keys[k + 1], fs[k + 1], true);
      const prev = evs[i - 1]?.real[0] ?? null;
      const next = evs[i + 1]?.real[0] ?? null;
      e.real.forEach((p, k) => (c += keyCost(p, fs[k], prev, next)));
      // the 4th finger is the weakest, then the 5th
      for (const f of fs) c += f === 4 ? 0.3 : f === 5 ? 0.15 : 0;
      return c;
    }),
  );
  let best = own[0].slice();
  const back: number[][] = [best.map(() => -1)];
  for (let i = 1; i < evs.length; i++) {
    const a = evs[i - 1];
    const b = evs[i];
    const free = b.start - a.end >= REST_SEC;
    const cur: number[] = [];
    const from: number[] = [];
    CHOICES[b.keys.length].forEach((fb, j) => {
      let min = Infinity;
      let arg = 0;
      CHOICES[a.keys.length].forEach((fa, k) => {
        let t = 0;
        if (!free) {
          // the top and bottom keys carry the hand's position
          const leap = Math.abs(b.keys[0] - a.keys[0]) > LEAP;
          t = leap
            ? 4
            : (pairCost(a.keys[a.keys.length - 1], fa[fa.length - 1], b.keys[b.keys.length - 1], fb[fb.length - 1]) +
                pairCost(a.keys[0], fa[0], b.keys[0], fb[0])) /
              2;
        }
        const c = best[k] + t;
        if (c < min - 1e-9) {
          min = c;
          arg = k;
        }
      });
      cur.push(min + own[i][j]);
      from.push(arg);
    });
    best = cur;
    back.push(from);
  }
  // walk back from the cheapest end
  let j = best.indexOf(Math.min(...best));
  for (let i = evs.length - 1; i >= 0; i--) {
    const e = evs[i];
    const fs = CHOICES[e.keys.length][j];
    e.ids.forEach((ids, k) => ids.forEach((id) => out.set(id, fs[k])));
    j = back[i][j];
  }
}

/** a finger (1–5) for each note id; notes of a chord with more than five keys may have none */
export function pianoFingering(notes: TimelineNote[]): Map<number, Finger> {
  const out = new Map<number, Finger>();
  fingerHand(
    notes.filter((n) => n.hand !== 'L'),
    false,
    out,
  );
  fingerHand(
    notes.filter((n) => n.hand === 'L'),
    true,
    out,
  );
  return out;
}
