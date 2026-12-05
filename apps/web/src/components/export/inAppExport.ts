/**
 * Video export inside the page (desktop app, and the web app without its Node exporter): the same
 * frames as services/exporter — engine.render(t) for the piano, the 2D views for guitar and drums,
 * a pure function of song time — encoded with WebCodecs (H.264 + AAC, or VP9 / Opus where H.264 or
 * AAC is missing) and written as an MP4 by mp4-muxer. No server, no FFmpeg, nothing uploaded.
 */
import { createEngine, packById, renderDrums, renderGuitar, type DrumLane, type DrumViewNote, type GuitarViewNote, type KeyboardFraming, type LabelMode, type ThemeId, type ViewMode } from '@keysutra/engine';
import { fingerGuitar, laneOf } from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export interface InAppExportOptions {
  timeline: Timeline;
  width: number;
  height: number;
  fps: number;
  theme: ThemeId;
  view: ViewMode;
  labels: LabelMode;
  keyLabels: LabelMode;
  mode?: 'learning' | 'performance';
  framing?: KeyboardFraming;
  pack?: string;
  /** render only this many seconds (tests) */
  limitSeconds?: number;
  onProgress?: (stage: 'video' | 'audio' | 'mux', done: number, total: number) => void;
  signal?: AbortSignal;
}

export const canExportInApp = () => typeof window !== 'undefined' && 'VideoEncoder' in window && 'AudioEncoder' in window;

async function videoConfig(w: number, h: number, fps: number): Promise<{ config: VideoEncoderConfig; codec: 'avc' | 'vp9' }> {
  const bitrate = Math.round(w * h * fps * 0.12);
  for (const [codec, kind] of [['avc1.640033', 'avc'], ['avc1.4d0033', 'avc'], ['vp09.00.41.08', 'vp9']] as const) {
    const config: VideoEncoderConfig = { codec, width: w, height: h, framerate: fps, bitrate, ...(kind === 'avc' ? { avc: { format: 'avc' } } : {}) };
    if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, codec: kind };
  }
  throw new Error('This browser cannot encode video (no H.264 or VP9 encoder).');
}

async function audioConfig(sampleRate: number): Promise<{ config: AudioEncoderConfig; codec: 'aac' | 'opus' }> {
  for (const [codec, kind] of [['mp4a.40.2', 'aac'], ['opus', 'opus']] as const) {
    const config: AudioEncoderConfig = { codec, sampleRate, numberOfChannels: 2, bitrate: 192_000 };
    if ((await AudioEncoder.isConfigSupported(config)).supported) return { config, codec: kind };
  }
  throw new Error('This browser cannot encode audio (no AAC or Opus encoder).');
}

/** the frame source for this timeline: the 3D engine (piano) or a guitar / drum 2D view */
function frames(o: InAppExportOptions): { draw: (t: number) => HTMLCanvasElement; dispose: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = o.width;
  canvas.height = o.height;
  const tl = o.timeline;
  if (tl.meta.instrument === 'guitar' || tl.meta.instrument === 'drums') {
    const ctx = canvas.getContext('2d')!;
    if (tl.meta.instrument === 'guitar') {
      const pos = fingerGuitar(tl.notes);
      const notes: GuitarViewNote[] = tl.notes
        .map((n) => ({ id: n.id, start: n.start, end: n.end, pitch: n.pitch, velocity: n.velocity, string: pos.get(n.id)?.string ?? 5, fret: pos.get(n.id)?.fret ?? 0, ...(n.bends ? { bends: n.bends } : {}) }))
        .sort((a, b) => a.start - b.start);
      return { draw: (t) => (renderGuitar(ctx, o.width, o.height, notes, t, null, { title: tl.meta.title, beats: tl.beats }), canvas), dispose: () => undefined };
    }
    const notes: DrumViewNote[] = tl.notes.flatMap((n) => {
      const lane = laneOf(n.pitch);
      return lane ? [{ id: n.id, start: n.start, pitch: n.pitch, velocity: n.velocity, lane: lane as DrumLane }] : [];
    });
    return { draw: (t) => (renderDrums(ctx, o.width, o.height, notes, t, null, { title: tl.meta.title, beats: tl.beats }), canvas), dispose: () => undefined };
  }
  const engine = createEngine(canvas, { width: o.width, height: o.height, pixelRatio: 1, theme: o.theme, labels: o.labels, keyLabels: o.keyLabels, view: o.view, framing: o.framing, mode: o.mode, quality: 'high', preserveDrawingBuffer: true });
  engine.load(tl);
  if (o.pack) {
    const p = packById(o.pack);
    if (p) engine.applyPreset(p);
  }
  return { draw: (t) => (engine.render(t), canvas), dispose: () => engine.dispose() };
}

export async function exportInApp(o: InAppExportOptions): Promise<Blob> {
  const { trimStart, trimEnd } = o.timeline.meta;
  const seconds = Math.min(trimEnd - trimStart, o.limitSeconds ?? Infinity);
  const total = Math.ceil(seconds * o.fps);
  const v = await videoConfig(o.width, o.height, o.fps);

  // audio first (the same offline render as the exporter), so its codec is known for the muxer
  o.onProgress?.('audio', 0, 1);
  const { renderOfflineAudio } = await import('@keysutra/audio');
  const rendered = await renderOfflineAudio({ ...o.timeline, meta: { ...o.timeline.meta, trimEnd: trimStart + seconds } }, 48000);
  const a = await audioConfig(rendered.sampleRate);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: v.codec, width: o.width, height: o.height, frameRate: o.fps },
    audio: { codec: a.codec, sampleRate: rendered.sampleRate, numberOfChannels: 2 },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let failure: Error | null = null;
  const fail = (e: unknown) => (failure ??= e instanceof Error ? e : new Error(String(e)));
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: fail });
  venc.configure(v.config);
  const src = frames(o);
  try {
    const frameUs = 1e6 / o.fps;
    for (let f = 0; f < total; f++) {
      if (o.signal?.aborted) throw new Error('Export cancelled.');
      if (failure) throw failure;
      const frame = new VideoFrame(src.draw(trimStart + f / o.fps), { timestamp: Math.round(f * frameUs), duration: Math.round(frameUs) });
      venc.encode(frame, { keyFrame: f % (o.fps * 2) === 0 });
      frame.close();
      while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 0));
      if (f % 15 === 0) {
        o.onProgress?.('video', f, total);
        await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
      }
    }
    await venc.flush();
  } finally {
    venc.close();
    src.dispose();
  }
  o.onProgress?.('video', total, total);

  // audio: planar float chunks of 1024 frames into the encoder
  const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: fail });
  aenc.configure(a.config);
  const L = rendered.getChannelData(0);
  const R = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : L;
  const N = Math.min(L.length, Math.round(seconds * rendered.sampleRate));
  for (let i = 0; i < N; i += 1024) {
    const n = Math.min(1024, N - i);
    const planar = new Float32Array(n * 2);
    planar.set(L.subarray(i, i + n), 0);
    planar.set(R.subarray(i, i + n), n);
    const data = new AudioData({ format: 'f32-planar', sampleRate: rendered.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / rendered.sampleRate) * 1e6), data: planar });
    aenc.encode(data);
    data.close();
  }
  await aenc.flush();
  aenc.close();
  if (failure) throw failure;
  o.onProgress?.('mux', 1, 1);
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
