/**
 * Repeated melodic figures on the device (plan L1.5, step 4 of the segmentation order): the same
 * intervals and rhythm, at any pitch — the TypeScript counterpart of the analyzer's find_motifs.
 * Used to tell the learner that a section repeats one they have already practised.
 */

export interface MotifNote {
  start: number;
  pitch: number;
}

/** one token per note: semitones to the next note and the gap to it in quarter-beat steps */
export function melodyTokens(notes: MotifNote[], beatSec: number): [number, number][] {
  // the top voice: at each onset (within 30 ms) the highest note
  const sorted = [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const top: MotifNote[] = [];
  for (const n of sorted) if (!top.length || n.start - top[top.length - 1].start > 0.03) top.push(n);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < top.length; i++) out.push([top[i + 1].pitch - top[i].pitch, Math.round(((top[i + 1].start - top[i].start) / beatSec) * 4)]);
  return out;
}

/** how alike two token runs are (0–1): matching tokens over the longer length, aligned at the start */
export function tokenSimilarity(a: [number, number][], b: [number, number][]): number {
  const n = Math.max(a.length, b.length);
  if (!n) return 0;
  let same = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i][0] === b[i][0] && Math.abs(a[i][1] - b[i][1]) <= 1) same++;
  return same / n;
}

/**
 * For each group (a practice section's notes), the earlier group it repeats — the same melody at
 * any pitch, allowing one note in ten to differ — or null. Groups under four notes never count.
 */
export function repeatsOf(groups: MotifNote[][], beatSec: number, threshold = 0.9): (number | null)[] {
  const toks = groups.map((g) => melodyTokens(g, beatSec));
  return toks.map((t, i) => {
    if (t.length < 3) return null;
    for (let j = 0; j < i; j++) if (tokenSimilarity(toks[j], t) >= threshold) return j;
    return null;
  });
}

export interface Motif {
  /** notes in the figure */
  notes: number;
  /** index of the first note of each occurrence (in the top voice) */
  starts: number[];
  transposed: boolean;
}

/** repeated figures of at least `minNotes` notes, longest-and-most-frequent first, non-overlapping */
export function findMotifs(notes: MotifNote[], beatSec: number, minNotes = 5, limit = 5): Motif[] {
  const toks = melodyTokens(notes, beatSec);
  const sorted = [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const top: MotifNote[] = [];
  for (const n of sorted) if (!top.length || n.start - top[top.length - 1].start > 0.03) top.push(n);
  const w = minNotes - 1;
  const windows = new Map<string, number[]>();
  for (let i = 0; i + w <= toks.length; i++) {
    const key = toks.slice(i, i + w).map((t) => t.join(':')).join(',');
    windows.set(key, [...(windows.get(key) ?? []), i]);
  }
  const found: Motif[] = [];
  const covered = new Set<number>();
  const cands = [...windows.values()].filter((o) => o.length >= 2).sort((a, b) => b.length - a.length || a[0] - b[0]);
  for (const occ of cands) {
    const keep: number[] = [];
    for (const i of occ) if (!keep.length || i >= keep[keep.length - 1] + w + 1) keep.push(i);
    if (keep.length < 2 || keep.some((i) => covered.has(i))) continue;
    // extend while every occurrence continues the same way, without running into the next one
    let len = w;
    while (keep.every((i, k) => i + len < toks.length && (k + 1 >= keep.length || i + len + 1 < keep[k + 1])) && new Set(keep.map((i) => toks[i + len].join(':'))).size === 1) len++;
    for (const i of keep) for (let k = i; k <= i + len; k++) covered.add(k);
    found.push({ notes: len + 1, starts: keep, transposed: new Set(keep.map((i) => top[i].pitch)).size > 1 });
    if (found.length >= limit) break;
  }
  return found;
}
