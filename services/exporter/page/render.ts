/**
 * Headless render page (bundled by esbuild, driven by Puppeteer). Renders every frame with the
 * same engine as the live player, encodes in-page with WebCodecs and streams chunks to Node.
 */
import { karaokeAt, type LyricTrack } from '@keysutra/music-core';
import { createEngine, packById, renderDrums, renderGuitar, type DrumLane, type DrumViewNote, type GuitarViewNote, type KeyboardFraming, type LabelMode, type ThemeId, type ViewMode } from '@keysutra/engine';
import { fingerGuitar, laneOf } from '@keysutra/music-core';
import { encodeWav, renderOfflineAudio } from '@keysutra/audio';
import { assertTimeline, type Timeline } from '@keysutra/timeline-schema';

interface ExportConfig {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  theme: ThemeId;
  labels: LabelMode;
  keyLabels: LabelMode;
  view: ViewMode;
  title?: string;
  /** render only this many seconds (smoke tests) */
  limitSeconds?: number;
  /** QA only: render the live-learning overlay with a fixed set of presses (stills) */
  overlayDemo?: 'practise' | 'test';
  /** learning (incoming notes, default) or performance (energy from the keys, P4.2) */
  mode?: 'learning' | 'performance';
  /** all 88 keys (default), the song's range, or follow the notes */
  framing?: KeyboardFraming;
  /** karaoke lyric track (C6.2), drawn over each frame */
  lyrics?: LyricTrack;
  /** visual pack id (P4.6): theme + mode + module settings */
  pack?: string;
}

interface ProgressMsg {
  stage: string;
  frame?: number;
  frames?: number;
  fps?: number;
  message?: string;
}

declare global {
  interface Window {
    __chunk(b64: string): Promise<void>;
    __audioChunk(b64: string): Promise<void>;
    __progress(p: ProgressMsg): Promise<void>;
    __export(cfg: ExportConfig): Promise<{ mode: string; codec: string; frames: number; gpu: string }>;
    __renderAudio(): Promise<{ seconds: number }>;
    __stills(cfg: ExportConfig, times: number[]): Promise<{ images: string[]; gpu: string }>;
    __bench(cfg: ExportConfig, seconds: number): Promise<{ frameMs: number[]; gpu: string; notes: number }>;
    __hash(cfg: ExportConfig): Promise<{ frames: number; digest: string; gpu: string }>;
  }
}

let timeline: Timeline | null = null;

async function loadTimeline(title?: string): Promise<Timeline> {
  if (!timeline) {
    timeline = assertTimeline(await (await fetch('/timeline.json')).json());
    if (title) timeline.meta.title = title;
  }
  return timeline;
}

function toBase64(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes]));
  });
}

async function pickCodec(cfg: ExportConfig): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const big = cfg.width * cfg.height > 2_100_000;
  const codecs = big ? ['avc1.640034', 'avc1.640033', 'avc1.4d0034'] : ['avc1.64002a', 'avc1.640028', 'avc1.4d002a'];
  for (const codec of codecs) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      const config: VideoEncoderConfig = {
        codec,
        width: cfg.width,
        height: cfg.height,
        bitrate: cfg.bitrate,
        framerate: cfg.fps,
        bitrateMode: 'variable',
        latencyMode: 'quality',
        hardwareAcceleration,
        avc: { format: 'annexb' },
      };
      const support = await VideoEncoder.isConfigSupported(config).catch(() => null);
      if (support?.supported) return config;
    }
  }
  return null;
}

function applyPack(engine: ReturnType<typeof createEngine>, id?: string) {
  if (!id) return;
  const pack = packById(id);
  if (!pack) throw new Error(`unknown pack "${id}"`);
  const errors = engine.applyPreset(pack);
  if (errors.length) throw new Error(errors.join('; '));
}

/** the title and key-label textures need these exact faces; never render with a fallback */
async function ensureFonts() {
  const faces = ['600 100px Cinzel', '300 60px Outfit', '700 60px Outfit'];
  await document.fonts.ready;
  await Promise.all(faces.map((f) => document.fonts.load(f)));
  const missing = faces.filter((f) => !document.fonts.check(f));
  if (missing.length) throw new Error(`fonts not loaded: ${missing.join(', ')}`);
}

/**
 * Karaoke compositing (C6.2): the engine's frame plus the lyric line on a CPU canvas with the
 * bundled font, so frames stay deterministic. The line sits near the top (in 9:16 below the
 * platform's top band), clear of the keyboard and of the captions band.
 */
function karaokeCompositor(src: HTMLCanvasElement, track: LyricTrack, tl: Timeline) {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const portrait = src.height > src.width * 1.1;
  const size = Math.round(Math.min(src.width, src.height) * (portrait ? 0.05 : 0.045));
  const y = Math.round(src.height * (portrait ? 0.15 : 0.1));
  return (t: number) => {
    ctx.drawImage(src, 0, 0);
    const k = karaokeAt(track, tl, t);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (k.line) {
      ctx.font = `700 ${size}px Outfit, sans-serif`;
      const words = k.line.words?.length ? k.line.words.map((w) => w.text) : [k.line.text];
      const widths = words.map((w) => ctx.measureText(w + ' ').width);
      let scale = 1;
      const total = widths.reduce((a, b) => a + b, 0);
      if (total > src.width * 0.9) scale = (src.width * 0.9) / total;
      ctx.font = `700 ${Math.round(size * scale)}px Outfit, sans-serif`;
      let x = (src.width - total * scale) / 2;
      const cut = k.line.words?.length ? -1 : Math.round(k.line.text.length * Math.min(1, k.progress * 1.6));
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = Math.round(size * 0.35);
      words.forEach((w, i) => {
        if (cut >= 0) {
          ctx.fillStyle = '#ffe08a';
          ctx.fillText(w.slice(0, cut), x, y);
          ctx.fillStyle = 'rgba(255,255,255,0.6)';
          ctx.fillText(w.slice(cut), x + ctx.measureText(w.slice(0, cut)).width, y);
        } else {
          ctx.fillStyle = i <= k.word ? '#ffe08a' : 'rgba(255,255,255,0.6)';
          ctx.fillText(w, x, y);
        }
        x += widths[i] * scale;
      });
      ctx.shadowBlur = 0;
    }
    if (k.next) {
      ctx.font = `300 ${Math.round(size * 0.62)}px Outfit, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.textAlign = 'center';
      ctx.fillText(k.next.text, src.width / 2, y + size * 1.15, src.width * 0.9);
    }
    return out;
  };
}

function gpuName(canvas: HTMLCanvasElement): string {
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
  if (!gl) return 'unknown';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
}

/** a guitar or drum timeline (meta.instrument): the 2D views, a pure function of t like the engine */
function instrumentFrames(tl: Timeline, width: number, height: number): (t: number) => HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  if (tl.meta.instrument === 'guitar') {
    const pos = fingerGuitar(tl.notes);
    const notes: GuitarViewNote[] = tl.notes
      .map((n) => ({ id: n.id, start: n.start, end: n.end, pitch: n.pitch, velocity: n.velocity, string: pos.get(n.id)?.string ?? 5, fret: pos.get(n.id)?.fret ?? 0, ...(n.bends ? { bends: n.bends } : {}) }))
      .sort((a, b) => a.start - b.start);
    return (t) => (renderGuitar(ctx, width, height, notes, t, null, { title: tl.meta.title, beats: tl.beats }), canvas);
  }
  const notes: DrumViewNote[] = tl.notes.flatMap((n) => {
    const lane = laneOf(n.pitch);
    return lane ? [{ id: n.id, start: n.start, pitch: n.pitch, velocity: n.velocity, lane: lane as DrumLane }] : [];
  });
  return (t) => (renderDrums(ctx, width, height, notes, t, null, { title: tl.meta.title, beats: tl.beats }), canvas);
}

window.__export = async (cfg) => {
  const tl = await loadTimeline(cfg.title);
  await document.fonts.ready;
  await ensureFonts();
  if (tl.meta.instrument === 'guitar' || tl.meta.instrument === 'drums') return exportInstrument(cfg, tl);

  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  canvas.width = cfg.width;
  canvas.height = cfg.height;
  const engine = createEngine(canvas, {
    width: cfg.width,
    height: cfg.height,
    pixelRatio: 1,
    theme: cfg.theme,
    labels: cfg.labels,
    keyLabels: cfg.keyLabels,
    view: cfg.view,
    framing: cfg.framing,
    mode: cfg.mode,
    quality: 'high',
    preserveDrawingBuffer: true,
  });
  engine.load(tl);
  applyPack(engine, cfg.pack);
  const gpu = gpuName(canvas);

  const { trimStart, trimEnd } = tl.meta;
  const seconds = Math.min(trimEnd - trimStart, cfg.limitSeconds ?? Infinity);
  const frames = Math.ceil(seconds * cfg.fps);
  engine.render(trimStart); // warm up shaders
  const composite = cfg.lyrics ? karaokeCompositor(canvas, cfg.lyrics, tl) : null;
  /** the frame to encode: the engine's canvas, or it with the karaoke line on top */
  const frameAt = (t: number): HTMLCanvasElement => {
    engine.render(t);
    return composite ? composite(t) : canvas;
  };

  const config = await pickCodec(cfg);
  const started = performance.now();
  const report = (frame: number, stage = 'video') =>
    window.__progress({ stage, frame, frames, fps: frame / ((performance.now() - started) / 1000) });

  if (config) {
    let failure: Error | null = null;
    let inflight: Promise<void>[] = [];
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        inflight.push(toBase64(bytes).then((b64) => window.__chunk(b64)));
      },
      error: (e) => (failure = e instanceof Error ? e : new Error(String(e))),
    });
    encoder.configure(config);
    const frameUs = 1e6 / cfg.fps;
    for (let f = 0; f < frames; f++) {
      if (failure) throw failure;
      const src = frameAt(trimStart + f / cfg.fps);
      const frame = new VideoFrame(src, { timestamp: Math.round(f * frameUs), duration: Math.round(frameUs) });
      encoder.encode(frame, { keyFrame: f % (cfg.fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 0));
      if (inflight.length > 24) {
        const batch = inflight;
        inflight = [];
        await Promise.all(batch);
      }
      if (f % 20 === 0) await report(f);
    }
    await encoder.flush();
    await Promise.all(inflight);
    encoder.close();
    await report(frames);
    engine.dispose();
    return { mode: 'webcodecs', codec: config.codec, frames, gpu };
  }

  // Fallback: JPEG frames piped into FFmpeg (slower, still frame-exact)
  for (let f = 0; f < frames; f++) {
    const src = frameAt(trimStart + f / cfg.fps);
    const blob = await new Promise<Blob>((res) => src.toBlob((b) => res(b!), 'image/jpeg', 0.96));
    await window.__chunk(await toBase64(new Uint8Array(await blob.arrayBuffer())));
    if (f % 20 === 0) await report(f);
  }
  await report(frames);
  engine.dispose();
  return { mode: 'jpeg', codec: 'mjpeg', frames, gpu };
};

/**
 * Deterministic stand-in for live input, so the learning-mode visuals can be golden-tested:
 * practise = guide notes + breathing hint on the next key + a right-note beam;
 * test = no guide, a right note beam, a wrong (red) key and its beam.
 */
async function exportInstrument(cfg: ExportConfig, tl: Timeline) {
  const draw = instrumentFrames(tl, cfg.width, cfg.height);
  const { trimStart, trimEnd } = tl.meta;
  const seconds = Math.min(trimEnd - trimStart, cfg.limitSeconds ?? Infinity);
  const frames = Math.ceil(seconds * cfg.fps);
  const config = await pickCodec(cfg);
  const started = performance.now();
  const report = (frame: number) => window.__progress({ stage: 'video', frame, frames, fps: frame / ((performance.now() - started) / 1000) });
  if (config) {
    let failure: Error | null = null;
    let inflight: Promise<void>[] = [];
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        inflight.push(toBase64(bytes).then((b64) => window.__chunk(b64)));
      },
      error: (e) => (failure = e instanceof Error ? e : new Error(String(e))),
    });
    encoder.configure(config);
    const frameUs = 1e6 / cfg.fps;
    for (let f = 0; f < frames; f++) {
      if (failure) throw failure;
      const frame = new VideoFrame(draw(trimStart + f / cfg.fps), { timestamp: Math.round(f * frameUs), duration: Math.round(frameUs) });
      encoder.encode(frame, { keyFrame: f % (cfg.fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 0));
      if (inflight.length > 24) {
        const batch = inflight;
        inflight = [];
        await Promise.all(batch);
      }
      if (f % 20 === 0) await report(f);
    }
    await encoder.flush();
    await Promise.all(inflight);
    encoder.close();
    await report(frames);
    return { mode: 'webcodecs', codec: config.codec, frames, gpu: 'canvas-2d' };
  }
  for (let f = 0; f < frames; f++) {
    const src = draw(trimStart + f / cfg.fps);
    const blob = await new Promise<Blob>((res) => src.toBlob((b) => res(b!), 'image/jpeg', 0.96));
    await window.__chunk(await toBase64(new Uint8Array(await blob.arrayBuffer())));
    if (f % 20 === 0) await report(f);
  }
  await report(frames);
  return { mode: 'jpeg', codec: 'mjpeg', frames, gpu: 'canvas-2d' };
}

function applyOverlayDemo(engine: ReturnType<typeof createEngine>, mode: 'practise' | 'test', tl: Timeline, t: number) {
  const now = 100;
  const upcoming = tl.notes.filter((n) => n.start >= t).sort((a, b) => a.start - b.start);
  const played = tl.notes.filter((n) => n.start < t).sort((a, b) => b.start - a.start);
  const next = upcoming[0]?.pitch ?? 60;
  const last = played[0]?.pitch ?? 62;
  if (mode === 'practise') {
    engine.setGuides({ notesVisible: true, autoKeys: false, title: false });
    engine.setLiveOverlay({ now, pressed: new Map([[last, true]]), hints: [next], pulses: [{ pitch: last, t0: now - 0.18, ok: true }] });
  } else {
    const wrong = last + 5;
    // judged notes show up even with guidance off: right, early, late, and a missed ghost
    const judged = new Map<number, 'correct' | 'early' | 'late' | 'missed'>();
    const order = ['missed', 'late', 'correct', 'early', 'correct'] as const;
    played.slice(0, 5).forEach((n, i) => judged.set(n.id, order[i]));
    engine.setGuides({ notesVisible: false, autoKeys: false, title: false, revealJudged: true });
    engine.setLiveOverlay({
      now,
      noteStates: judged,
      pressed: new Map([[last, true], [wrong, false]]),
      hints: [],
      pulses: [
        { pitch: last, t0: now - 0.15, ok: true },
        { pitch: next, t0: now - 0.7, ok: true },
        { pitch: wrong, t0: now - 0.3, ok: false },
      ],
    });
  }
}

window.__stills = async (cfg, times) => {
  const tl = await loadTimeline(cfg.title);
  await document.fonts.ready;
  await ensureFonts();
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  canvas.width = cfg.width;
  canvas.height = cfg.height;
  const engine = createEngine(canvas, {
    width: cfg.width,
    height: cfg.height,
    pixelRatio: 1,
    theme: cfg.theme,
    labels: cfg.labels,
    keyLabels: cfg.keyLabels,
    view: cfg.view,
    framing: cfg.framing,
    mode: cfg.mode,
    quality: 'high',
    preserveDrawingBuffer: true,
  });
  engine.load(tl);
  applyPack(engine, cfg.pack);
  const out: string[] = [];
  const composite = cfg.lyrics ? karaokeCompositor(canvas, cfg.lyrics, tl) : null;
  for (const t of times) {
    if (cfg.overlayDemo) applyOverlayDemo(engine, cfg.overlayDemo, tl, t);
    engine.render(t);
    out.push((composite ? composite(t) : canvas).toDataURL('image/png').split(',', 2)[1]);
  }
  engine.dispose();
  return { images: out, gpu: gpuName(canvas) };
};

/**
 * Frame-time benchmark (spike S4): render consecutive frames at cfg.fps through the live engine,
 * forcing the GPU to finish each one (1-pixel readback), and report per-frame milliseconds.
 * Starts at the densest second of the song.
 */
window.__bench = async (cfg, seconds) => {
  const tl = await loadTimeline(cfg.title);
  await ensureFonts();
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  canvas.width = cfg.width;
  canvas.height = cfg.height;
  const engine = createEngine(canvas, { width: cfg.width, height: cfg.height, pixelRatio: 1, theme: cfg.theme, labels: cfg.labels, keyLabels: cfg.keyLabels, view: cfg.view, mode: cfg.mode, quality: 'high' });
  engine.load(tl);
  applyPack(engine, cfg.pack);
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  const px = new Uint8Array(4);
  // densest window: the second with the most onsets
  const counts = new Map<number, number>();
  for (const n of tl.notes) counts.set(Math.floor(n.start), (counts.get(Math.floor(n.start)) ?? 0) + 1);
  const peak = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? tl.meta.trimStart;
  const start = Math.max(tl.meta.trimStart, peak - seconds / 2);
  for (let i = 0; i < 30; i++) engine.render(start + i / cfg.fps); // warm-up (shader compile)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const frameMs: number[] = [];
  const frames = Math.round(seconds * cfg.fps);
  for (let f = 0; f < frames; f++) {
    const t0 = performance.now();
    engine.render(start + f / cfg.fps);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    frameMs.push(performance.now() - t0);
  }
  engine.dispose();
  return { frameMs, gpu: gpuName(canvas), notes: tl.notes.length };
};

/**
 * Full-length determinism (P4.8): render every frame of the trimmed song, read back every pixel and
 * fold it into one FNV-1a 32-bit digest per frame, then over all frames. Two runs must match.
 */
window.__hash = async (cfg) => {
  const tl = await loadTimeline(cfg.title);
  await ensureFonts();
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  canvas.width = cfg.width;
  canvas.height = cfg.height;
  const engine = createEngine(canvas, { width: cfg.width, height: cfg.height, pixelRatio: 1, theme: cfg.theme, labels: cfg.labels, keyLabels: cfg.keyLabels, view: cfg.view, mode: cfg.mode, quality: 'high' });
  engine.load(tl);
  applyPack(engine, cfg.pack);
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  const px = new Uint8Array(cfg.width * cfg.height * 4);
  const { trimStart, trimEnd } = tl.meta;
  const frames = Math.ceil(Math.min(trimEnd - trimStart, cfg.limitSeconds ?? Infinity) * cfg.fps);
  let all = 0x811c9dc5;
  for (let f = 0; f < frames; f++) {
    engine.render(trimStart + f / cfg.fps);
    gl.readPixels(0, 0, cfg.width, cfg.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let h = 0x811c9dc5;
    for (let i = 0; i < px.length; i += 4) h = Math.imul(h ^ (px[i] | (px[i + 1] << 8) | (px[i + 2] << 16)), 0x01000193);
    all = Math.imul(all ^ h, 0x01000193);
    if (f % 120 === 0) window.__progress({ stage: 'hash', frame: f, frames });
  }
  engine.dispose();
  return { frames, digest: (all >>> 0).toString(16).padStart(8, '0'), gpu: gpuName(canvas) };
};

window.__renderAudio = async () => {
  const tl = await loadTimeline();
  // the samples are served next to this page (export.mjs copies them)
  (globalThis as { __KEYSUTRA_SAMPLES__?: string }).__KEYSUTRA_SAMPLES__ = '/';
  const buffer = await renderOfflineAudio(tl, 48000);
  const wav = new Uint8Array(encodeWav(buffer));
  const CHUNK = 1 << 20;
  for (let o = 0; o < wav.length; o += CHUNK) await window.__audioChunk(await toBase64(wav.subarray(o, o + CHUNK)));
  return { seconds: buffer.duration };
};
