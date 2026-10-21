import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Timeline } from '@keysutra/timeline-schema';
import { buildSections } from './sections';

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Timeline;
const downs = tl.beats.filter((b) => b.beat === 1).map((b) => b.t);

describe('practice sections follow the song form (P5.3)', () => {
  it('one practice section per song section, labelled, every note exactly once', () => {
    const first = tl.notes.reduce((m, n) => Math.min(m, n.start), Infinity);
    const startBar = downs.findIndex((d) => d > first) - 1;
    const form = [
      { start: downs[Math.max(0, startBar)], label: 'A' },
      { start: downs[startBar + 8], label: 'B' },
      { start: downs[startBar + 16], label: 'A' },
    ];
    const secs = buildSections(tl, { form });
    expect(secs.map((s) => s.label)).toEqual(['A', 'B', 'A']);
    expect(secs[1].name).toBe('Section 2 · B');
    const ids = secs.flatMap((s) => s.noteIds).sort((a, b) => a - b);
    expect(ids).toEqual(tl.notes.map((n) => n.id).sort((a, b) => a - b));
    // each section's notes start at/after its song section (a pickup up to half a beat early is allowed)
    const beat = 60 / tl.meta.bpm;
    expect(secs[1].firstNote).toBeGreaterThanOrEqual(form[1].start - 0.5 * beat - 1e-6);
    expect(secs[2].firstNote).toBeGreaterThanOrEqual(form[2].start - 0.5 * beat - 1e-6);
  });

  it('moving a section boundary moves the practice section; manual note edits still apply on top', () => {
    const a = buildSections(tl, { form: [{ start: 0, label: 'A' }, { start: downs[12], label: 'B' }] });
    const b = buildSections(tl, { form: [{ start: 0, label: 'A' }, { start: downs[14], label: 'B' }] });
    expect(b[0].noteCount).toBeGreaterThan(a[0].noteCount);
    const extra = a[0].noteIds[Math.floor(a[0].noteIds.length / 2)];
    const edited = buildSections(tl, { form: [{ start: 0, label: 'A' }, { start: downs[12], label: 'B' }], edits: { add: [extra], remove: [] } });
    expect(edited).toHaveLength(3);
  });

  it('form with an empty stretch never makes an empty section', () => {
    const secs = buildSections(tl, { form: [{ start: 0, label: 'Intro' }, { start: 0.5, label: 'Silence' }, { start: downs[12], label: 'B' }] });
    expect(secs.every((s) => s.noteCount > 0)).toBe(true);
  });
});
