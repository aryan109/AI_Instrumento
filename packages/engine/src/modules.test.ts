import { describe, it, expect } from 'vitest';
import { MODULES, composeScene, exportSafe, validateSettings, type ModuleId } from './modules';

describe('effect modules (P4.1)', () => {
  it('every module declares inputs, a budget, a determinism class and valid default settings', () => {
    for (const [id, d] of Object.entries(MODULES)) {
      expect(d.id).toBe(id);
      expect(d.inputs.length).toBeGreaterThan(0);
      expect(d.budget.drawCalls).toBeGreaterThan(0);
      expect(['deterministic', 'liveOnly', 'both']).toContain(d.determinism);
      const r = validateSettings(id as ModuleId);
      expect(r.ok).toBe(true);
      expect(Object.keys(r.settings).sort()).toEqual(d.settings.map((s) => s.key).sort());
    }
  });

  it('settings are validated: unknown keys, wrong types and out-of-range values are reported', () => {
    expect(validateSettings('energy', { intensity: 1.5, pillars: false }).ok).toBe(true);
    const r = validateSettings('energy', { intensity: 9, pillars: 'yes' as unknown as boolean, bogus: 1 });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(3);
    expect(r.settings.intensity).toBe(2); // clamped
    expect(r.settings.pillars).toBe(true); // default
    expect(validateSettings('notes', { labels: 'klingon' }).settings.labels).toBe('none');
  });

  it('learning shows incoming notes; performance replaces them with key energy', () => {
    const learn = composeScene('learning', 'runway').modules;
    const perf = composeScene('performance', 'runway').modules;
    expect(learn).toContain('notes');
    expect(learn).not.toContain('energy');
    expect(perf).toContain('energy');
    expect(perf).not.toContain('notes');
    expect(perf).not.toContain('particles');
    expect(composeScene('learning', 'classic').modules).not.toContain('sky');
  });

  it('compositions used for export are export-safe', () => {
    for (const mode of ['learning', 'performance'] as const) for (const view of ['classic', 'runway', 'topdown', 'cinematic'] as const) expect(exportSafe(composeScene(mode, view))).toBe(true);
  });
});
