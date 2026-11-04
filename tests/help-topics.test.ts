import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GROUPS, TOPICS, searchTopics, topicById } from '../apps/web/src/components/help/topics';

// every data-help mark written in the screens the guide walks through
const SOURCES = ['apps/web/src/components/play/PlayApp.tsx', 'apps/web/src/components/play/MicSetup.tsx', 'apps/web/src/components/help/HelpButton.tsx'];
const marks = new Set<string>();
for (const file of SOURCES) {
  const src = readFileSync(join(__dirname, '..', file), 'utf8');
  for (const m of src.matchAll(/data-help="([^"]+)"/g)) marks.add(m[1]);
  // data-help={...}: the quoted names inside the expression
  for (const m of src.matchAll(/data-help=\{([^}]*)\}/g)) for (const q of m[1].matchAll(/'([^']+)'/g)) marks.add(q[1]);
}

describe('help topics', () => {
  it('finds the marks in the Play page', () => {
    for (const m of ['song', 'mode-learn', 'loop', 'speed', 'settings', 'fingers', 'help-button']) expect(marks.has(m), m).toBe(true);
  });

  it('every step points at a control that exists', () => {
    for (const t of TOPICS) for (const s of t.steps) if (s.target) expect(marks.has(s.target), `${t.id}: ${s.target}`).toBe(true);
  });

  it('has unique ids, known groups and something to say', () => {
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
    for (const t of TOPICS) {
      expect(GROUPS).toContain(t.group);
      expect(t.steps.length).toBeGreaterThan(0);
      for (const s of t.steps) expect(s.text.length).toBeGreaterThan(5);
    }
  });

  it('search finds the task by the words people use', () => {
    expect(searchTopics('loop')[0].id).toBe('loop');
    expect(searchTopics('slow')[0].id).toBe('slow');
    expect(searchTopics('fingers')[0].id).toBe('fingers');
    expect(searchTopics('microphone')[0].id).toBe('mic');
    expect(searchTopics('my piano')[0].id).toBe('mic');
    expect(searchTopics('').length).toBe(TOPICS.length);
    expect(searchTopics('zzqx')).toEqual([]);
    expect(topicById('loop')?.title).toBeTruthy();
    expect(topicById('nope')).toBeNull();
  });
});
