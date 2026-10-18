/**
 * Headless render page (bundled by esbuild, driven by Puppeteer). Renders every frame with the
 * same engine as the live player, encodes in-page with WebCodecs and streams chunks to Node.
 */
import { createEngine, type LabelMode, type ThemeId, type ViewMode } from '@keysutra/engine';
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

function gpuName(canvas: HTMLCanvasElement): string {
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
  if (!gl) return 'unknown';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
}

window.__export = async (cfg) => {
  const tl = await loadTimeline(cfg.title);
  await document.fonts.ready;
  await Promise.all([document.fonts.load('600 100px Cinzel'), document.fonts.load('300 60px Outfit'), document.fonts.load('700 60px Outfit')]);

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
    quality: 'high',
    preserveDrawingBuffer: true,
  });
  engine.load(tl);
  const gpu = gpuName(canvas);

  const { trimStart, trimEnd } = tl.meta;
  const seconds = Math.min(trimEnd - trimStart, cfg.limitSeconds ?? Infinity);
  const frames = Math.ceil(seconds * cfg.fps);
  engine.render(trimStart); // warm up shaders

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
      engine.render(trimStart + f / cfg.fps);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(f * frameUs), duration: Math.round(frameUs) });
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
    engine.render(trimStart + f / cfg.fps);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.96));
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
    engine.setGuides({ notesVisible: false, autoKeys: false, title: false });
    engine.setLiveOverlay({
      now,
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
  await Promise.all([document.fonts.load('600 100px Cinzel'), document.fonts.load('300 60px Outfit'), document.fonts.load('700 60px Outfit')]);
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
    quality: 'high',
    preserveDrawingBuffer: true,
  });
  engine.load(tl);
  const out: string[] = [];
  for (const t of times) {
    if (cfg.overlayDemo) applyOverlayDemo(engine, cfg.overlayDemo, tl, t);
    engine.render(t);
    out.push(canvas.toDataURL('image/png').split(',', 2)[1]);
  }
  engine.dispose();
  return { images: out, gpu: gpuName(canvas) };
};

window.__renderAudio = async () => {
  const tl = await loadTimeline();
  const buffer = await renderOfflineAudio(tl, 48000);
  const wav = new Uint8Array(encodeWav(buffer));
  const CHUNK = 1 << 20;
  for (let o = 0; o < wav.length; o += CHUNK) await window.__audioChunk(await toBase64(wav.subarray(o, o + CHUNK)));
  return { seconds: buffer.duration };
};
