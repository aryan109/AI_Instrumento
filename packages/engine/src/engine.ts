import {
  AmbientLight,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  NoToneMapping,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { PITCH_MAX, PITCH_MIN, keyX, noteWidth, pitchToX } from './layout';
import { THEMES, samplePalette, type Theme, type ThemeId } from './themes';
import { TimelineIndex } from './timeline-index';
import { WallLayer, MAX_ACTIVE, MAX_BEATS } from './layers/wall';
import { NotesLayer, type LabelMode , type NoteStateName } from './layers/notes';
import { HorizonLayer, MAX_SHOCKS } from './layers/horizon';
import { ParticleLayer } from './layers/particles';
import { KeyboardLayer, type KeyState } from './layers/keyboard';
import { TitleLayer } from './layers/title';
import { SkyLayer } from './layers/sky';
import { PulseLayer, type LivePulse } from './layers/pulses';
import { EnergyLayer } from './layers/energy';
import type { EnergyEvent, EnergyStage } from './energy-model';
import { dropSchedule, dropState, type Drop } from './drops';
import { composeScene, validateSettings, type EngineMode, type ModuleId, type ModuleSettings, type SceneComposition, type SettingsResult } from './modules';
import type { VisualPreset } from './packs';
import { PostChain } from './post';
import { CinematicDirector, VIEWS, classicRig, fitKeyboard, runwayRig, topdownRig, type Rig, type ViewMode } from './views';

export type Quality = 'high' | 'medium' | 'low';

/** What the timeline itself is allowed to show (learning modes switch guidance off). */
/** how much keyboard the camera shows (Learn lets the learner choose) */
export type KeyboardFraming = 'follow' | 'song' | 'full';

export interface GuideOptions {
  /** falling/incoming note strips and their sparks */
  notesVisible: boolean;
  /** keys light up and press down by themselves as the timeline plays (demo); off when the learner plays */
  autoKeys: boolean;
  /** intro title card (studio/export); learning pages hide it */
  title: boolean;
  /** with notes hidden, still show notes once judged (test feedback); never reveals upcoming notes */
  revealJudged?: boolean;
}

/** Live learner input drawn on top of the timeline (live-only, never part of deterministic export). */
export interface LiveOverlay {
  /** wall-clock seconds (performance.now() / 1000); drives pulse and hint animation */
  now: number;
  /** keys currently held by the learner: pitch -> was it a right note */
  pressed: Map<number, boolean>;
  /** keys to press next (practise mode) */
  hints: number[];
  /** light beams leaving pressed keys */
  pulses: LivePulse[];
  /** live judgement per note id (pass a new Map when it changes) */
  noteStates?: ReadonlyMap<number, NoteStateName>;
  /**
   * performance mode, live play: the presses to radiate from (wall-clock seconds, same clock as
   * `now`; t1 = Infinity while the key is held). When given, they replace the timeline as the source.
   */
  energy?: LiveEnergyEvent[];
}

export interface LiveEnergyEvent {
  id: number;
  pitch: number;
  velocity: number;
  t0: number;
  t1: number;
}

export type { LivePulse };

export interface EngineOptions {
  width: number;
  height: number;
  pixelRatio?: number;
  theme?: ThemeId;
  /** note names on the falling notes */
  labels?: LabelMode;
  /** note names printed on the piano keys */
  keyLabels?: LabelMode;
  /** presentation view (camera + highway orientation) */
  view?: ViewMode;
  quality?: Quality;
  /** needed when frames are read back (offline export) */
  preserveDrawingBuffer?: boolean;
  /** learning (incoming notes) or performance (energy from the keys) */
  mode?: EngineMode;
  /** how much keyboard is shown; default: all 88 keys, fitted to any aspect ratio */
  framing?: KeyboardFraming;
  /** calmer visuals for people sensitive to motion (R7): no shake, no bursts, no camera moves */
  reducedMotion?: boolean;
}

const FOV = 22;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The render engine. `render(t)` is a pure function of song time t (seconds): no state is carried
 * between frames, so the real-time player and the frame-by-frame exporter produce identical images.
 */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 16 / 9, 0.1, 600);
  private readonly post: PostChain;
  private readonly envMap: Texture;
  private readonly keyLight = new DirectionalLight(0xdfe6ff, 0.75);
  private readonly hemi = new HemisphereLight(0x5068ff, 0x000000, 0.18);

  private theme: Theme;
  private labels: LabelMode;
  private keyLabels: LabelMode;
  private view: ViewMode;
  private quality: Quality;
  private width: number;
  private height: number;
  private basePixelRatio = 1;
  private renderScale = 1;

  private timeline: Timeline | null = null;
  private index: TimelineIndex | null = null;
  private director: CinematicDirector | null = null;
  private noteColor = new Map<number, Color>();
  private noteById = new Map<number, TimelineNote>();

  /** highway-plane space: upright wall (classic) or a floor runway (other views) */
  private readonly highway = new Group();
  private wall: WallLayer;
  private horizon: HorizonLayer;
  private sky: SkyLayer;
  private keyboard: KeyboardLayer;
  private notes: NotesLayer | null = null;
  private particles: ParticleLayer | null = null;
  private title: TitleLayer | null = null;

  private readonly keyStates = new Map<number, KeyState>();
  private readonly pulses = new PulseLayer();
  private readonly energy = new EnergyLayer();
  private mode: EngineMode = 'learning';
  private composition: SceneComposition;
  private energyEvents: EnergyEvent[] = [];
  private drops: Drop[] = [];
  private guides: GuideOptions = { notesVisible: true, autoKeys: true, title: true };
  private framing: KeyboardFraming = 'full';
  private fitted: { key: string; rig: Rig } | null = null;
  private reduced = false;
  private live: LiveOverlay | null = null;
  private readonly wrongColor = new Color('#ff3b5c');
  private readonly hintColor = new Color('#ffffff');
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: EngineOptions) {
    this.theme = THEMES[opts.theme ?? 'aurora'];
    this.labels = opts.labels ?? 'none';
    this.keyLabels = opts.keyLabels ?? 'none';
    this.view = opts.view ?? 'classic';
    this.framing = opts.framing ?? 'full';
    this.reduced = !!opts.reducedMotion;
    this.mode = opts.mode ?? 'learning';
    this.composition = composeScene(this.mode, this.view);
    this.quality = opts.quality ?? 'high';
    this.width = opts.width;
    this.height = opts.height;

    this.renderer = new WebGLRenderer({
      canvas: canvas as HTMLCanvasElement,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false,
      stencil: false,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setPixelRatio(opts.pixelRatio ?? 1);
    this.renderer.setSize(opts.width, opts.height, false);

    const pmrem = new PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 0.22;

    this.keyLight.position.set(0, 14, 10);
    this.scene.add(this.keyLight, this.keyLight.target, this.hemi, new AmbientLight(0xffffff, 0.06));

    this.wall = new WallLayer(this.theme);
    this.horizon = new HorizonLayer(this.theme);
    this.sky = new SkyLayer(this.theme);
    this.keyboard = new KeyboardLayer(this.theme);
    this.keyboard.setLabels(this.keyLabels, 0);
    this.highway.add(this.wall.mesh, this.horizon.mesh, this.pulses.mesh);
    this.scene.add(this.highway, this.sky.mesh, this.keyboard.group, this.energy.mesh);
    this.energy.mesh.visible = false;

    this.post = new PostChain(this.renderer, this.scene, this.camera, {
      multisampling: this.quality === 'high' ? 4 : 0,
      bloomIntensity: this.theme.bloom,
      grain: this.theme.grain,
    });
    this.applyView();
    this.resize(opts.width, opts.height, opts.pixelRatio ?? 1);
  }

  load(timeline: Timeline) {
    this.timeline = timeline;
    this.index = new TimelineIndex(timeline);
    this.director = new CinematicDirector(timeline);
    this.noteById = new Map(timeline.notes.map((n) => [n.id, n]));
    this.drops = dropSchedule(timeline, timeline.drops);
    this.rebuild();
  }

  setTheme(id: ThemeId) {
    this.theme = THEMES[id];
    this.wall.applyTheme(this.theme);
    this.horizon.applyTheme(this.theme);
    this.sky.applyTheme(this.theme);
    this.keyboard.applyTheme(this.theme);
    this.post.setBloom(this.theme.bloom);
    this.post.setGrain(this.theme.grain);
    this.rebuild();
  }

  setLabels(mode: LabelMode) {
    this.labels = mode;
    this.rebuild();
  }

  setKeyLabels(mode: LabelMode) {
    this.keyLabels = mode;
    this.keyboard.setLabels(mode, this.timeline?.meta.keyTonicPc ?? 0);
  }

  /** turn timeline guidance on/off (learn = all on; practise = notes on, auto keys off; test = all off) */
  setGuides(guides: Partial<GuideOptions>) {
    this.guides = { ...this.guides, ...guides };
  }

  /** live learner input for the next frames; pass null to clear */
  setLiveOverlay(live: LiveOverlay | null) {
    this.live = live;
  }

  /**
   * How much keyboard the camera shows: all 88 keys (default) or the whole song's range, both still
   * and fitted so every key is in frame at any aspect ratio; or follow the music (zooms to the notes
   * being played). The cinematic view always directs its own shots.
   */
  setFraming(framing: KeyboardFraming) {
    this.framing = framing;
  }

  /**
   * Reduced motion (R7, prefers-reduced-motion): no camera shake, pulse or drift, softer
   * shockwaves, no sparks and no burst at the drop (the build-up only dims gently), and the
   * cinematic view holds a steady shot instead of moving the camera.
   */
  setReducedMotion(on: boolean) {
    this.reduced = on;
  }
  get reducedMotion() {
    return this.reduced;
  }

  /** fixed x range for 'song' / 'full' framing, or null when following the music */
  private framedRange(): { lo: number; hi: number } | null {
    if (this.framing === 'full') return { lo: PITCH_MIN, hi: PITCH_MAX };
    if (this.framing === 'song' && this.timeline) {
      let lo = Math.max(PITCH_MIN, this.timeline.meta.pitchMin - 2);
      let hi = Math.min(PITCH_MAX, this.timeline.meta.pitchMax + 2);
      // at least two octaves, so a narrow tune still shows where it sits on the keyboard
      while (hi - lo < 24) {
        if (lo > PITCH_MIN) lo--;
        if (hi < PITCH_MAX) hi++;
        if (lo === PITCH_MIN && hi === PITCH_MAX) break;
      }
      return { lo, hi };
    }
    return null;
  }

  setView(view: ViewMode) {
    this.view = view;
    this.applyView();
  }

  /** learning: incoming notes guide the player; performance: the keys are the light source (P4.2) */
  setMode(mode: EngineMode) {
    this.mode = mode;
    this.composition = composeScene(mode, this.view);
  }

  /** the suspense/release drops of the loaded song (P4.3) */
  get dropPoints(): Drop[] {
    return this.drops;
  }

  /** live adaptive quality (P4.4): render at a fraction of the resolution; 1 = full */
  setRenderScale(scale: number) {
    this.renderScale = Math.min(1, Math.max(0.25, scale));
    this.resize(this.width, this.height, this.basePixelRatio);
  }

  /** GPU objects alive right now (for module contract tests: dispose must bring these back) */
  gpuMemory(): { geometries: number; textures: number; programs: number } {
    const m = this.renderer.info.memory;
    return { geometries: m.geometries, textures: m.textures, programs: this.renderer.info.programs?.length ?? 0 };
  }

  /** apply a visual pack (P4.6): theme, mode and module settings; the view stays the caller's choice */
  applyPreset(p: VisualPreset): string[] {
    this.setTheme(p.theme);
    this.setMode(p.mode);
    const errors: string[] = [];
    for (const [id, settings] of Object.entries(p.modules)) errors.push(...this.setModuleSettings(id as ModuleId, settings ?? {}).errors);
    return errors;
  }

  /** the modules taking part in the current mode and view (P4.1) */
  get modules(): SceneComposition {
    return this.composition;
  }

  /** validated settings for a module; invalid values are reported and replaced */
  setModuleSettings(id: ModuleId, settings: ModuleSettings): SettingsResult {
    const result = validateSettings(id, settings);
    if (id === 'energy') this.energy.settings = { ...(result.settings as unknown as typeof this.energy.settings) };
    return result;
  }

  /** shot list of the cinematic view (for UI) */
  get shots() {
    return this.director?.sequence ?? [];
  }

  resize(width: number, height: number, pixelRatio = this.basePixelRatio) {
    this.width = width;
    this.height = height;
    this.basePixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio * this.renderScale);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  get duration(): { start: number; end: number } {
    const m = this.timeline?.meta;
    return { start: m?.trimStart ?? 0, end: m?.trimEnd ?? 0 };
  }

  private pitchColor(pitch: number): Color {
    const m = this.timeline?.meta;
    const lo = (m?.pitchMin ?? 48) - 1;
    const hi = (m?.pitchMax ?? 84) + 1;
    return samplePalette(this.theme.stops, (pitch - lo) / Math.max(1, hi - lo));
  }

  private applyView() {
    const floor = VIEWS[this.view].floor;
    // plane (x, distance, normal) -> world: identity for the wall, rotated flat for the runway,
    // so notes travel toward the keys along -z -> 0 instead of falling down +y -> 0
    this.highway.rotation.set(floor ? -Math.PI / 2 : 0, 0, 0);
    this.highway.updateMatrixWorld(true);
    this.wall.material.uniforms.uFloor.value = floor ? 1 : 0;
    this.sky.mesh.visible = floor;
    this.keyboard.setFloor(floor);
    this.energy.setFloor(floor);
    this.composition = composeScene(this.mode, this.view);
    if (this.particles) {
      this.particles.material.uniforms.uHighway.value.copy(this.highway.matrixWorld);
      this.particles.material.uniforms.uFloor.value = floor ? 1 : 0;
    }
  }

  private rebuild() {
    const tl = this.timeline;
    if (!tl) return;
    if (this.notes) {
      this.highway.remove(this.notes.mesh);
      this.notes.dispose();
    }
    for (const layer of [this.particles, this.title]) {
      if (layer) {
        this.scene.remove(layer.mesh);
        layer.dispose();
      }
    }
    const { pitchMin, pitchMax } = tl.meta;
    const lo = pitchMin - 1;
    const hi = pitchMax + 1;
    this.noteColor = new Map(
      tl.notes.map((n) => {
        const stops = n.hand === 'L' && this.theme.leftStops ? this.theme.leftStops : this.theme.stops;
        return [n.id, samplePalette(stops, (n.pitch - lo) / Math.max(1, hi - lo))];
      }),
    );
    const colorOf = (n: TimelineNote) => this.noteColor.get(n.id)!;
    const tonic = tl.meta.keyTonicPc ?? 0;
    this.keyboard.setLabels(this.keyLabels, tonic);

    this.notes = new NotesLayer(tl.notes, colorOf, this.labels, tonic, tl.seed);
    this.highway.add(this.notes.mesh);
    const density = this.quality === 'low' ? 0.45 : this.quality === 'medium' ? 0.75 : 1;
    this.particles = new ParticleLayer(tl, tl.notes, colorOf, this.theme, density);
    this.scene.add(this.particles.mesh);

    if (tl.meta.firstNote - tl.meta.trimStart >= 2) {
      const subtitle = [
        tl.meta.key ? prettyKey(tl.meta.key) : null,
        `${Math.round(tl.meta.bpm)} BPM`,
        `${tl.meta.timeSig[0]}/${tl.meta.timeSig[1]}`,
      ]
        .filter(Boolean)
        .join('   ·   ');
      this.title = new TitleLayer(
        tl.meta.title,
        subtitle,
        samplePalette(this.theme.stops, 0.15),
        samplePalette(this.theme.stops, 0.85),
      );
      this.scene.add(this.title.mesh);
    } else {
      this.title = null;
    }
    this.applyView();
  }

  /** Render the frame for song time t (seconds, same clock as the timeline). */
  render(t: number) {
    const tl = this.timeline;
    const idx = this.index;
    if (!tl || !idx || !this.notes || !this.particles) {
      this.post.render(t, 1);
      return;
    }
    const dyn = idx.dynamics(t);
    const spec = VIEWS[this.view];
    const speed = spec.speed;

    // ---------- camera ----------
    const { center, span } = idx.camera(t);
    let pulse = 0;
    for (const c of this.reduced ? [] : idx.recentCues(t, 1.6, ['phraseStart'])) {
      const a = (t - c.t) / 0.55;
      pulse += c.intensity * a * Math.exp(1 - a);
    }
    let shake = 0;
    for (const c of this.reduced ? [] : idx.recentCues(t, 1.5, ['climax'])) shake += Math.exp(-(t - c.t) * 2.8) * c.intensity;

    const aspect = this.width / this.height;
    const tanHalf = Math.tan(((FOV / 2) * Math.PI) / 180);
    const framed = this.framedRange();
    const input = framed
      ? {
          t,
          cx: (keyX(framed.lo) + keyX(framed.hi)) / 2,
          width: (keyX(framed.hi) - keyX(framed.lo) + 1) * 1.12, // margin: the near edge of the keys is wider than the target plane
          aspect,
          tanHalf,
        }
      : {
          t,
          cx: pitchToX(center) + (this.reduced ? 0 : Math.sin(t * 0.21) * 0.12),
          width: ((span * 7) / 12) * 1.5 * (1 - 0.03 * Math.min(1.2, pulse)),
          aspect,
          tanHalf,
        };
    let rig: Rig;
    let classic: ReturnType<typeof classicRig> | null = null;
    if (framed && this.view !== 'cinematic') {
      // the whole range in frame, whatever the aspect ratio (cached: it only changes with the size)
      const xLo = keyX(framed.lo) - 0.5;
      const xHi = keyX(framed.hi) + 0.5;
      const key = `${this.view}|${aspect.toFixed(4)}|${xLo}|${xHi}`;
      if (this.fitted?.key !== key) {
        const fn = this.view === 'classic' ? classicRig : this.view === 'runway' ? runwayRig : topdownRig;
        this.fitted = { key, rig: fitKeyboard(fn, xLo, xHi, aspect, FOV) };
      }
      rig = this.fitted.rig;
      if (this.view === 'classic') classic = rig as ReturnType<typeof classicRig>;
    } else if (this.view === 'classic') rig = classic = classicRig(input);
    else if (this.view === 'runway') rig = runwayRig(input);
    else if (this.view === 'topdown') rig = topdownRig(input);
    else if (this.reduced) rig = classic = classicRig(input); // no flying camera
    else rig = this.director!.rig(input);
    const jx = Math.sin(t * 37.1) * shake * 0.05;
    const jy = Math.cos(t * 41.3) * shake * 0.04;
    this.camera.position.set(rig.pos.x + jx, rig.pos.y + jy, rig.pos.z);
    this.camera.lookAt(rig.target.x + jx, rig.target.y + jy, rig.target.z);
    this.camera.updateMatrixWorld();
    this.keyLight.position.set(input.cx - 4, 14, 10);
    this.keyLight.target.position.set(input.cx, 0, 2);
    this.sky.mesh.position.x = input.cx;

    // ---------- sounding notes ----------
    const around = idx.notesAround(t, 0.6);
    const active: { x: number; w: number; i: number; color: Color }[] = [];
    this.keyStates.clear();
    for (const n of this.guides.autoKeys ? around : []) {
      const v = n.velocity / 127;
      const color = this.noteColor.get(n.id)!;
      const sounding = t >= n.start && t < n.end;
      const since = t - n.start;
      if (since < 0) continue;
      const intensity = (0.45 + 0.75 * v) * (sounding ? 1 : Math.exp(-(t - n.end) * 7)) + Math.exp(-since * 6) * v * 0.8;
      active.push({ x: keyX(n.pitch), w: noteWidth(n.pitch), i: intensity, color });

      const press = smoothstep(n.start - 0.005, n.start + 0.03, t) * (1 - smoothstep(n.keyUp, n.keyUp + 0.08, t));
      const glowAmt =
        press * (0.25 + 0.45 * v) * (1 + 1.2 * Math.exp(-since * 5)) + Math.exp(-Math.max(0, t - n.keyUp) * 6) * 0.15 * (t > n.keyUp ? 1 : 0);
      const prev = this.keyStates.get(n.pitch);
      if (!prev || glowAmt > prev.glow.r + prev.glow.g + prev.glow.b) {
        this.keyStates.set(n.pitch, { press: Math.max(press, prev?.press ?? 0), glow: color.clone().multiplyScalar(glowAmt) });
      }
    }
    const live = this.live;
    if (live) {
      // learner's own keys: pressed down and lit (red when wrong), plus the matching horizon/shaft light
      for (const [pitch, ok] of live.pressed) {
        const color = ok ? this.pitchColor(pitch) : this.wrongColor;
        this.keyStates.set(pitch, { press: 1, glow: color.clone().multiplyScalar(ok ? 0.9 : 1.4) });
        active.push({ x: keyX(pitch), w: noteWidth(pitch), i: ok ? 1.1 : 1.3, color });
      }
      // practise hints: the keys to press next breathe softly (not pressed)
      const breathe = 0.75 + 0.45 * Math.sin(live.now * 6.5);
      for (const pitch of live.hints) {
        if (live.pressed.has(pitch)) continue;
        this.keyStates.set(pitch, { press: 0.12, glow: this.pitchColor(pitch).clone().lerp(this.hintColor, 0.2).multiplyScalar(breathe) });
        active.push({ x: keyX(pitch), w: noteWidth(pitch), i: 0.5 * breathe, color: this.pitchColor(pitch) });
      }
      this.pulses.update(live.now, live.pulses);
    } else {
      this.pulses.update(0, []);
    }
    active.sort((a, b) => b.i - a.i);
    const lit = active.slice(0, 4).map((a) => ({ x: a.x, color: a.color, intensity: 2.2 * a.i }));
    this.keyboard.update(this.keyStates, lit);

    for (const mat of [this.wall.material, this.horizon.material]) {
      const ua = mat.uniforms.uActive.value as { set: (...v: number[]) => void }[];
      const uc = mat.uniforms.uActiveColor.value as Color[];
      for (let i = 0; i < MAX_ACTIVE; i++) {
        const a = active[i];
        ua[i].set(a?.x ?? 0, a?.w ?? 1, a?.i ?? 0, 0);
        if (a) uc[i].copy(a.color);
      }
    }

    // ---------- shockwaves ----------
    const shocks = this.guides.autoKeys ? idx.recentCues(t, 2.2, ['shockwave', 'flare', 'climax']) : [];
    const us = this.horizon.material.uniforms.uShock.value as { set: (...v: number[]) => void }[];
    const usc = this.horizon.material.uniforms.uShockColor.value as Color[];
    for (let i = 0; i < MAX_SHOCKS; i++) {
      const c = shocks[i];
      const note = c?.noteId !== undefined ? this.noteById.get(c.noteId) : undefined;
      if (!c || !note) {
        us[i].set(0, 0, 0, 0);
        continue;
      }
      const boost = (c.kind === 'climax' ? 1.6 : c.kind === 'flare' ? 0.7 : 1) * (this.reduced ? 0.3 : 1);
      us[i].set(keyX(note.pitch), t - c.t, c.intensity * boost, 0);
      usc[i].copy(this.noteColor.get(note.id)!);
    }

    // ---------- beat grid ----------
    const beats = idx.beatsAround(t, 0.3, rig.fade / speed);
    const by = this.wall.material.uniforms.uBeatY.value as Float32Array;
    const bw = this.wall.material.uniforms.uBeatW.value as Float32Array;
    for (let i = 0; i < MAX_BEATS; i++) {
      const b = beats[i];
      by[i] = b ? (b.t - t) * speed : 0;
      bw[i] = b ? (b.beat === 1 ? 1 : 0.32) : 0;
    }

    // ---------- time uniforms ----------
    const wu = this.wall.material.uniforms;
    wu.uTime.value = t;
    wu.uDyn.value = dyn;
    wu.uFogStart.value = rig.fade - rig.fadeLen - 6;
    wu.uFogEnd.value = rig.fade + 4;
    this.horizon.material.uniforms.uTime.value = t;
    this.horizon.material.uniforms.uDyn.value = dyn;
    this.sky.material.uniforms.uTime.value = t;
    this.sky.material.uniforms.uDyn.value = dyn;
    this.sky.material.uniforms.uHorizonY.value = this.camera.position.y;
    const nu = this.notes.material.uniforms;
    nu.uTime.value = t;
    nu.uSpeed.value = speed;
    nu.uFadeTop.value = rig.fade;
    nu.uFadeLen.value = rig.fadeLen;
    this.particles.material.uniforms.uTime.value = t;
    this.notes.mesh.visible = this.guides.notesVisible || !!this.guides.revealJudged;
    nu.uOnlyJudged.value = this.guides.notesVisible ? 0 : 1;
    this.notes.setStates(this.live?.noteStates ?? null);
    // timeline sparks would give the answer away when guidance is off
    this.particles.mesh.visible = this.guides.notesVisible && this.guides.autoKeys && !this.reduced;

    // ---------- performance energy (P4.2): no incoming notes, light radiates from the keys ----------
    const perf = this.mode === 'performance';
    let dropNow: ReturnType<typeof dropState> | null = null;
    this.energy.mesh.visible = perf;
    if (perf) {
      this.notes.mesh.visible = false;
      this.particles.mesh.visible = false;
      if (live?.energy) {
        this.energyEvents = live.energy.map((e) => this.energyEvent(e.id, e.pitch, e.velocity, e.t0, e.t1, this.pitchColor(e.pitch)));
        this.energy.update(live.now, this.energyEvents, undefined, this.energyStage(input.cx, input.width));
      } else {
        this.energyEvents = idx.notesAround(t, 2.0).map((n) => this.energyEvent(n.id, n.pitch, n.velocity, n.start, n.keyUp, this.noteColor.get(n.id)!));
        // suspense and release (P4.3): build up toward the drop, burst on its downbeat
        dropNow = dropState(t, this.drops);
        const c = samplePalette(this.theme.stops, 0.65);
        this.energy.update(
          t,
          this.energyEvents,
          { build: dropNow.build * (this.reduced ? 0.5 : 1), center: input.cx, burst: !this.reduced && dropNow.drop && dropNow.burstAge >= 0 ? { t: dropNow.drop.t, x: input.cx, color: [c.r, c.g, c.b] } : undefined },
          this.energyStage(input.cx, input.width),
        );
        if (dropNow.burstAge >= 0 && !this.reduced) us[MAX_SHOCKS - 1].set(input.cx, dropNow.burstAge, 2.2 * dropNow.burst + 0.6, 0);
      }
    }

    // ---------- title card ----------
    nu.uMaskAmount.value = 0;
    if (this.title) {
      const { trimStart, firstNote } = tl.meta;
      const reveal = smoothstep(trimStart + 0.25, trimStart + 1.9, t);
      const burn = smoothstep(firstNote - 1.1, firstNote - 0.05, t);
      const u = this.title.material.uniforms;
      u.uReveal.value = reveal;
      u.uBurn.value = burn;
      u.uTime.value = t;
      this.title.mesh.visible = this.guides.title && t < firstNote + 0.1;
      if (classic) {
        // on the wall, above the keys; notes behind it are dimmed so it stays legible
        const w = Math.min(input.width * (aspect < 0.9 ? 0.72 : 1) * 0.78, 16);
        const ty0 = classic.ty + classic.halfH * 0.32 + burn * 0.6;
        this.title.mesh.quaternion.identity();
        this.title.mesh.scale.set(w, w, 1);
        this.title.mesh.position.set(input.cx, ty0, 0.6);
        const h = (w * 640) / 2048;
        (nu.uMaskRect.value as { set: (...v: number[]) => void }).set(input.cx - w * 0.45, ty0 - h * 0.5, input.cx + w * 0.45, ty0 + h * 0.5);
        nu.uMaskAmount.value = this.title.mesh.visible ? reveal * (1 - burn) : 0;
      } else {
        // floor views: a billboard floating in front of the camera, in the upper part of the frame
        const d = 14;
        const viewW = 2 * d * tanHalf * aspect;
        const viewH = 2 * d * tanHalf;
        const w = Math.min(viewW * 0.8, viewH * 1.6);
        this.camera.getWorldDirection(this.fwd);
        this.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
        this.title.mesh.quaternion.copy(this.camera.quaternion);
        this.title.mesh.scale.set(w, w, 1);
        this.title.mesh.position
          .copy(this.camera.position)
          .addScaledVector(this.fwd, d)
          .addScaledVector(this.up, viewH * (0.16 + burn * 0.04));
      }
    }

    const { trimStart, trimEnd } = tl.meta;
    // the build-up before a drop darkens the frame a little (fade = amount of black)
    const fade = Math.max(1 - smoothstep(trimStart, trimStart + 0.7, t), smoothstep(trimEnd - 1.8, trimEnd, t), (this.reduced ? 0.2 : 0.42) * (dropNow?.build ?? 0));
    this.post.render(t, fade);
  }

  /** visible x range and rain colour for the energy module */
  private energyStage(cx: number, width: number): EnergyStage {
    const c = samplePalette(this.theme.stops, 0.3).lerp(new Color('#ffffff'), 0.4);
    return { xLo: cx - width * 0.7, xHi: cx + width * 0.7, rainColor: [c.r, c.g, c.b] };
  }

  private energyEvent(id: number, pitch: number, velocity: number, t0: number, t1: number, c: Color): EnergyEvent {
    return { id, pitch, velocity, t0, t1, x: keyX(pitch), w: noteWidth(pitch), color: [c.r, c.g, c.b] };
  }

  dispose() {
    for (const layer of [this.notes, this.particles, this.title, this.wall, this.horizon, this.sky, this.keyboard, this.pulses, this.energy]) layer?.dispose();
    this.envMap.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}

function prettyKey(key: string): string {
  const enharmonic: Record<string, string> = { 'C#': 'D♭', 'G#': 'A♭', 'D#': 'E♭', 'A#': 'B♭' };
  const minor = key.endsWith('m');
  const tonic = minor ? key.slice(0, -1) : key;
  return (enharmonic[tonic] ?? tonic.replace('#', '♯').replace('b', '♭')) + (minor ? ' minor' : ' major');
}

export function createEngine(canvas: HTMLCanvasElement | OffscreenCanvas, opts: EngineOptions): Engine {
  return new Engine(canvas, opts);
}
