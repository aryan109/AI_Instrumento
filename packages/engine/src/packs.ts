/**
 * Visual packs (plan P4.6): a pack is a `VisualPreset` — plain settings data (theme, mode, view
 * and module settings), never code. Every setting is validated against the module descriptors.
 */
import type { ThemeId } from './themes';
import type { ViewMode } from './views';
import { validateSettings, type EngineMode, type ModuleId, type ModuleSettings } from './modules';

export interface VisualPreset {
  id: string;
  name: string;
  description: string;
  theme: ThemeId;
  mode: EngineMode;
  /** suggested view; the user's choice wins */
  view?: ViewMode;
  modules: Partial<Record<ModuleId, ModuleSettings>>;
}

export const PACKS: VisualPreset[] = [
  { id: 'cosmic-piano', name: 'Cosmic Piano', description: 'Teal-to-violet light in deep space (Aurora).', theme: 'aurora', mode: 'performance', view: 'runway', modules: { energy: { aura: 0.7, intensity: 1 } } },
  { id: 'golden-stage', name: 'Golden Stage', description: 'Warm stage light and gold sparks (Royal Gold).', theme: 'royal-gold', mode: 'performance', view: 'classic', modules: { energy: { aura: 0.8, intensity: 1.1, arcs: true } } },
  { id: 'minimal-studio', name: 'Minimal Studio', description: 'Clean, high-contrast light; no aura (Mono).', theme: 'mono', mode: 'performance', view: 'classic', modules: { energy: { aura: 0, intensity: 0.85, arcs: false } } },
  { id: 'monsoon', name: 'Monsoon', description: 'Cool rain-light: streaks fall while the keys glow.', theme: 'monsoon', mode: 'performance', view: 'runway', modules: { energy: { rain: 0.85, aura: 0.35, intensity: 0.95 } } },
  { id: 'festival', name: 'Festival', description: 'Marigold and diya colours with fireworks on loud notes.', theme: 'festival', mode: 'performance', view: 'runway', modules: { energy: { sparkle: 1, aura: 0.9, intensity: 1.15 } } },
];

export function packById(id: string): VisualPreset | undefined {
  return PACKS.find((p) => p.id === id);
}

/** every module setting of a preset, validated; errors name the pack and setting */
export function validatePreset(p: VisualPreset): string[] {
  const errors: string[] = [];
  for (const [id, settings] of Object.entries(p.modules)) errors.push(...validateSettings(id as ModuleId, settings).errors.map((e) => `${p.id}: ${e}`));
  return errors;
}
