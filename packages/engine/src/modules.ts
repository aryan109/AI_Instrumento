/**
 * Effect modules (plan P4.1). Every visual layer of the engine is described by a module descriptor:
 * what it reads, which settings it takes (validated), what it may cost, and whether it is safe for
 * deterministic export. A Scene composition picks the modules for a mode (learning / performance)
 * and view. The engine keeps one render path; the composition decides which modules take part.
 */
import type { ViewMode } from './views';

export type ModuleId = 'sky' | 'wall' | 'horizon' | 'notes' | 'particles' | 'keyboard' | 'title' | 'pulses' | 'energy';
export type EngineMode = 'learning' | 'performance';
export type ModuleInput = 'timeline' | 'live' | 'analysis' | 'theme' | 'camera';

/** `deterministic`: a pure function of song time (export-safe); `liveOnly`: driven by the wall clock */
export type Determinism = 'deterministic' | 'liveOnly' | 'both';

export type SettingSpec =
  | { key: string; type: 'number'; min: number; max: number; default: number; label: string }
  | { key: string; type: 'boolean'; default: boolean; label: string }
  | { key: string; type: 'enum'; options: readonly string[]; default: string; label: string };

export interface ModuleBudget {
  /** draw calls per frame */
  drawCalls: number;
  /** GPU milliseconds at 1080p on the reference machine (RX 6700 XT), measured with --bench */
  gpuMs1080p: number;
}

export interface ModuleDescriptor {
  id: ModuleId;
  title: string;
  inputs: ModuleInput[];
  determinism: Determinism;
  budget: ModuleBudget;
  settings: SettingSpec[];
}

export type ModuleSettings = Record<string, number | boolean | string>;

export const MODULES: Record<ModuleId, ModuleDescriptor> = {
  sky: { id: 'sky', title: 'Sky and horizon glow (floor views)', inputs: ['theme', 'timeline'], determinism: 'deterministic', budget: { drawCalls: 1, gpuMs1080p: 0.2 }, settings: [] },
  wall: {
    id: 'wall',
    title: 'Highway: wall or runway with beat grid',
    inputs: ['theme', 'timeline', 'live'],
    determinism: 'deterministic',
    budget: { drawCalls: 1, gpuMs1080p: 0.4 },
    settings: [{ key: 'beatGrid', type: 'boolean', default: true, label: 'Beat lines' }],
  },
  horizon: { id: 'horizon', title: 'Impact line and shockwaves', inputs: ['theme', 'timeline', 'live'], determinism: 'deterministic', budget: { drawCalls: 1, gpuMs1080p: 0.15 }, settings: [] },
  notes: {
    id: 'notes',
    title: 'Incoming notes',
    inputs: ['timeline', 'theme', 'live'],
    determinism: 'deterministic',
    budget: { drawCalls: 1, gpuMs1080p: 0.3 },
    settings: [{ key: 'labels', type: 'enum', options: ['none', 'western', 'sargam'], default: 'none', label: 'Note names' }],
  },
  particles: {
    id: 'particles',
    title: 'Impact sparks and embers',
    inputs: ['timeline', 'theme'],
    determinism: 'deterministic',
    budget: { drawCalls: 1, gpuMs1080p: 0.4 },
    settings: [{ key: 'density', type: 'number', min: 0, max: 1, default: 1, label: 'Particle density' }],
  },
  keyboard: {
    id: 'keyboard',
    title: '3D keyboard',
    inputs: ['timeline', 'theme', 'live'],
    determinism: 'deterministic',
    budget: { drawCalls: 4, gpuMs1080p: 0.5 },
    settings: [{ key: 'keyLabels', type: 'enum', options: ['none', 'western', 'sargam'], default: 'none', label: 'Key names' }],
  },
  title: { id: 'title', title: 'Intro title card', inputs: ['timeline', 'theme'], determinism: 'deterministic', budget: { drawCalls: 1, gpuMs1080p: 0.1 }, settings: [] },
  pulses: { id: 'pulses', title: 'Light leaving the keys you press', inputs: ['live'], determinism: 'liveOnly', budget: { drawCalls: 1, gpuMs1080p: 0.1 }, settings: [] },
  energy: {
    id: 'energy',
    title: 'Performance energy: light pillars, keybed ripples, chord arcs, aura',
    inputs: ['timeline', 'live', 'analysis', 'theme'],
    determinism: 'both',
    budget: { drawCalls: 1, gpuMs1080p: 0.6 },
    settings: [
      { key: 'pillars', type: 'boolean', default: true, label: 'Light pillars' },
      { key: 'ripples', type: 'boolean', default: true, label: 'Keybed ripples' },
      { key: 'arcs', type: 'boolean', default: true, label: 'Chord arcs' },
      { key: 'aura', type: 'number', min: 0, max: 1, default: 0.7, label: 'Particle aura' },
      { key: 'intensity', type: 'number', min: 0.2, max: 2, default: 1, label: 'Brightness' },
      { key: 'rain', type: 'number', min: 0, max: 1, default: 0, label: 'Rain streaks' },
      { key: 'sparkle', type: 'number', min: 0, max: 1, default: 0, label: 'Festive sparkle' },
    ],
  },
};

/** which modules a mode uses (P4.2: performance has no incoming notes; the keys are the light source) */
const MODE_MODULES: Record<EngineMode, ModuleId[]> = {
  learning: ['sky', 'wall', 'horizon', 'notes', 'particles', 'keyboard', 'title', 'pulses'],
  performance: ['sky', 'wall', 'horizon', 'keyboard', 'title', 'pulses', 'energy'],
};

export interface SceneComposition {
  mode: EngineMode;
  view: ViewMode;
  modules: ModuleId[];
}

/** the modules for a mode and view; sky only exists in the floor views */
export function composeScene(mode: EngineMode, view: ViewMode): SceneComposition {
  const modules = MODE_MODULES[mode].filter((m) => m !== 'sky' || view !== 'classic');
  return { mode, view, modules };
}

/** a composition that may be used for deterministic export (no live-only module required) */
export function exportSafe(c: SceneComposition): boolean {
  return c.modules.every((m) => MODULES[m].determinism !== 'liveOnly' || m === 'pulses');
}

export interface SettingsResult {
  ok: boolean;
  settings: ModuleSettings;
  errors: string[];
}

/** defaults filled in, unknown keys and out-of-range values rejected (clamped values reported) */
export function validateSettings(id: ModuleId, input: ModuleSettings = {}): SettingsResult {
  const desc = MODULES[id];
  const errors: string[] = [];
  const settings: ModuleSettings = {};
  const known = new Set(desc.settings.map((s) => s.key));
  for (const k of Object.keys(input)) if (!known.has(k)) errors.push(`${id}: unknown setting "${k}"`);
  for (const spec of desc.settings) {
    const v = input[spec.key];
    if (v === undefined) {
      settings[spec.key] = spec.default;
      continue;
    }
    if (spec.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        errors.push(`${id}.${spec.key}: expected a number`);
        settings[spec.key] = spec.default;
      } else if (v < spec.min || v > spec.max) {
        errors.push(`${id}.${spec.key}: ${v} outside ${spec.min}–${spec.max}`);
        settings[spec.key] = Math.min(spec.max, Math.max(spec.min, v));
      } else settings[spec.key] = v;
    } else if (spec.type === 'boolean') {
      if (typeof v !== 'boolean') {
        errors.push(`${id}.${spec.key}: expected true/false`);
        settings[spec.key] = spec.default;
      } else settings[spec.key] = v;
    } else if (typeof v !== 'string' || !spec.options.includes(v)) {
      errors.push(`${id}.${spec.key}: expected one of ${spec.options.join(', ')}`);
      settings[spec.key] = spec.default;
    } else settings[spec.key] = v;
  }
  return { ok: errors.length === 0, settings, errors };
}
