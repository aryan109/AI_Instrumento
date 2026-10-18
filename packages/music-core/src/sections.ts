/**
 * The one sectioning algorithm (Master Doc §4.3). Every section/segment builder in the codebase
 * delegates here: learning-engine `buildSections` (seconds), music-core `segmentNotes` (ticks) and
 * the v1→v2 migration. It is unit-agnostic: times can be seconds or ticks, as long as all inputs
 * and options use the same unit.
 *
 *  1. phrase boundaries: analyzer phrase ids when available, otherwise rests longer than `restGap`
 *  2. long phrases are split at their widest internal gap (a rest), keeping both halves >= minNotes
 *  3. tiny groups are merged into the neighbour across the smaller gap
 * A section is never empty, and every note belongs to exactly one section.
 */

export interface SectionItem<Id = number | string> {
  id: Id;
  start: number;
  end: number;
  /** analyzer phrase id; omit to derive phrases from rests */
  phrase?: number;
}

export interface SectionPlanOptions {
  /** groups with fewer notes are merged into a neighbour */
  minNotes: number;
  /** longer groups are split at their widest rest */
  maxNotes: number;
  /** groups spanning longer than this are split even with few notes (same unit as times) */
  maxSpan: number;
  /** a gap (onset after the previous release) longer than this starts a new phrase when no phrase ids are given */
  restGap: number;
}

/** User-facing section sizes: roughly how many notes go in one practice section. */
export type SectionSize = 'small' | 'medium' | 'large' | 'phrase';

export const SECTION_SIZES: Record<SectionSize, { label: string; minNotes: number; maxNotes: number; spanBeats: number }> = {
  small: { label: 'Small (≈4–8 notes)', minNotes: 3, maxNotes: 8, spanBeats: 8 },
  medium: { label: 'Medium (≈6–16 notes)', minNotes: 6, maxNotes: 16, spanBeats: 16 },
  large: { label: 'Large (≈12–28 notes)', minNotes: 10, maxNotes: 28, spanBeats: 32 },
  phrase: { label: 'Whole phrases', minNotes: 12, maxNotes: 64, spanBeats: 64 },
};

/** plan options for a size preset, given the length of one beat in the caller's time unit */
export function sizeOptions(size: SectionSize, beat: number): SectionPlanOptions {
  const s = SECTION_SIZES[size];
  return { minNotes: s.minNotes, maxNotes: s.maxNotes, maxSpan: s.spanBeats * beat, restGap: 0.9 * beat };
}

function splitLong<T extends SectionItem>(items: T[], o: SectionPlanOptions): T[][] {
  const span = items.length ? Math.max(...items.map((n) => n.end)) - items[0].start : 0;
  if (items.length <= o.maxNotes && span <= o.maxSpan) return [items];
  const min = Math.max(1, Math.min(o.minNotes, Math.floor(items.length / 2)));
  let best = -1;
  let bestScore = -Infinity;
  for (let i = min; i <= items.length - min; i++) {
    const gap = items[i].start - items[i - 1].start;
    const balance = 1 - Math.abs(i / items.length - 0.5) * 0.2; // prefer the middle on ties
    if (gap * balance > bestScore) {
      bestScore = gap * balance;
      best = i;
    }
  }
  if (best <= 0 || best >= items.length) return [items];
  return [...splitLong(items.slice(0, best), o), ...splitLong(items.slice(best), o)];
}

/** Returns sections as arrays of items, in time order. */
export function planSections<T extends SectionItem>(input: T[], options: SectionPlanOptions): T[][] {
  const items = [...input].sort((a, b) => a.start - b.start);
  if (!items.length) return [];

  // 1. phrases
  let groups: T[][] = [];
  const havePhrases = items.every((n) => Number.isFinite(n.phrase));
  if (havePhrases) {
    const byPhrase = new Map<number, T[]>();
    for (const n of items) {
      const k = n.phrase as number;
      if (!byPhrase.has(k)) byPhrase.set(k, []);
      byPhrase.get(k)!.push(n);
    }
    groups = [...byPhrase.values()].sort((a, b) => a[0].start - b[0].start);
  } else {
    let current: T[] = [];
    let lastEnd = -Infinity;
    for (const n of items) {
      if (current.length && n.start - lastEnd > options.restGap) {
        groups.push(current);
        current = [];
      }
      current.push(n);
      lastEnd = Math.max(lastEnd, n.end);
    }
    if (current.length) groups.push(current);
  }

  // 2. split long phrases at rests
  groups = groups.flatMap((g) => splitLong(g, options));

  // 3. merge tiny groups across the smaller gap
  let changed = true;
  while (changed && groups.length > 1) {
    changed = false;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].length >= options.minNotes) continue;
      const prevGap = i > 0 ? groups[i][0].start - Math.max(...groups[i - 1].map((n) => n.end)) : Infinity;
      const nextGap = i < groups.length - 1 ? groups[i + 1][0].start - Math.max(...groups[i].map((n) => n.end)) : Infinity;
      const a = prevGap <= nextGap ? i - 1 : i;
      groups.splice(a, 2, [...groups[a], ...groups[a + 1]]);
      changed = true;
      break;
    }
  }
  return groups;
}
