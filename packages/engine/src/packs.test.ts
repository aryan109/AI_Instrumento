import { describe, it, expect } from 'vitest';
import { PACKS, packById, validatePreset } from './packs';
import { THEMES } from './themes';

describe('visual packs (P4.6)', () => {
  it('the plan\'s five packs exist and map to the right themes', () => {
    expect(PACKS.map((p) => p.id)).toEqual(['cosmic-piano', 'golden-stage', 'minimal-studio', 'monsoon', 'festival']);
    expect(packById('cosmic-piano')?.theme).toBe('aurora');
    expect(packById('golden-stage')?.theme).toBe('royal-gold');
    expect(packById('minimal-studio')?.theme).toBe('mono');
  });

  it('packs are pure data: JSON round-trip, known themes, every setting validated', () => {
    for (const p of PACKS) {
      expect(JSON.parse(JSON.stringify(p))).toEqual(p);
      expect(THEMES[p.theme]).toBeDefined();
      expect(validatePreset(p)).toEqual([]);
    }
    expect(packById('monsoon')!.modules.energy!.rain).toBeGreaterThan(0);
    expect(packById('festival')!.modules.energy!.sparkle).toBeGreaterThan(0);
    expect(validatePreset({ ...PACKS[0], modules: { energy: { rain: 5 } } })).toHaveLength(1);
  });
});
