import * as Tone from 'tone';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { leadingSilence } from './trim';

export { leadingSilence } from './trim';

/** Salamander Grand Piano V3 (CC-BY 3.0, Alexander Holm), hosted by the Tone.js project. */
/** where the samples came from (the Tone.js project); kept for reference and as a last resort */
export const SALAMANDER_BASE_URL = 'https://tonejs.github.io/audio/salamander/';

/**
 * The Salamander samples ship with the app (apps/web/public/audio/salamander, CC-BY 3.0), so the
 * piano needs no network and tells no outside site anything. A page can point elsewhere with
 * `globalThis.__KEYSUTRA_SAMPLES__` (the exporter serves them at its root).
 */
export function sampleBaseUrl(): string {
  const g = globalThis as { __KEYSUTRA_SAMPLES__?: string; location?: { protocol: string } };
  if (g.__KEYSUTRA_SAMPLES__) return g.__KEYSUTRA_SAMPLES__;
  if (g.location && /^(https?|tauri):$/.test(g.location.protocol)) return '/audio/salamander/';
  return SALAMANDER_BASE_URL;
}
const SAMPLE_NOTES = [
  'A0', 'C1', 'D#1', 'F#1', 'A1', 'C2', 'D#2', 'F#2', 'A2', 'C3', 'D#3', 'F#3', 'A3', 'C4', 'D#4', 'F#4',
  'A4', 'C5', 'D#5', 'F#5', 'A5', 'C6', 'D#6', 'F#6', 'A6', 'C7', 'D#7', 'F#7', 'A7', 'C8',
];

export const velocityGain = (velocity: number) => Math.pow(velocity / 127, 1.35) * 0.95 + 0.05;
export const midiToFreq = (pitch: number) => 440 * Math.pow(2, (pitch - 69) / 12);

export interface PianoChain {
  sampler: Tone.Sampler;
  ready: Promise<void>;
  dispose(): void;
}

/**
 * Remove the MP3 padding before each sample's strike (see trim.ts), so a note sounds when it is
 * scheduled. Uses the sampler's buffer map (Tone keeps it private); if Tone ever changes that,
 * this does nothing rather than break playback.
 */
function trimSampleLeads(sampler: Tone.Sampler) {
  try {
    const map = (sampler as unknown as { _buffers: { _buffers: Map<string, Tone.ToneAudioBuffer> } })._buffers._buffers;
    for (const buf of map.values()) {
      const ab = buf.get();
      if (!ab) continue;
      const chans = Array.from({ length: ab.numberOfChannels }, (_, c) => ab.getChannelData(c));
      const lead = leadingSilence(chans, ab.sampleRate);
      if (lead > 0) buf.set(buf.slice(lead / ab.sampleRate).get()!);
    }
  } catch {
    /* keep the untrimmed samples */
  }
}

/** Sampler -> concert-hall reverb -> limiter, built in whatever Tone context is current. */
export function createPianoChain(baseUrl = sampleBaseUrl()): PianoChain {
  const urls = Object.fromEntries(SAMPLE_NOTES.map((n) => [n, `${n.replace('#', 's')}.mp3`]));
  const reverb = new Tone.Reverb({ decay: 3.4, preDelay: 0.025, wet: 0.22 });
  const limiter = new Tone.Limiter(-0.8);
  const sampler = new Tone.Sampler({ urls, baseUrl, release: 1.1, attack: 0 });
  sampler.chain(reverb, limiter, Tone.getDestination());
  const ready = Promise.all([Tone.loaded(), reverb.ready]).then(() => trimSampleLeads(sampler));
  return {
    sampler,
    ready,
    dispose() {
      sampler.dispose();
      reverb.dispose();
      limiter.dispose();
    },
  };
}

/**
 * Real-time performance clock. The AudioContext is the master clock: notes are scheduled ahead on
 * it, and the visual time is derived from the same anchor, so audio and picture cannot drift.
 */
export class PerformancePlayer {
  private chain: PianoChain | null;
  /** a chain passed in is shared (e.g. with live input) and stays owned by the caller */
  private ownsChain: boolean;
  private notes: TimelineNote[] = [];
  private anchorCtx = 0;
  private anchorSong = 0;
  private rate = 1;
  private playing = false;
  private cursor = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private muted = new Set<'L' | 'R'>();
  onEnded: (() => void) | null = null;
  private start = 0;
  private end = Infinity;

  constructor(chain: PianoChain | null = null) {
    this.chain = chain;
    this.ownsChain = !chain;
  }

  load(timeline: Timeline) {
    this.pause();
    this.notes = [...timeline.notes].sort((a, b) => a.start - b.start);
    this.start = timeline.meta.trimStart;
    this.anchorSong = this.start;
    this.end = timeline.meta.trimEnd;
  }

  /** must be called from a user gesture the first time */
  async init(): Promise<void> {
    await Tone.start();
    if (!this.chain) this.chain = createPianoChain();
    await this.chain.ready;
  }

  /** play through another voice (guitar, drums); the caller owns it */
  setChain(chain: PianoChain) {
    this.pause();
    if (this.ownsChain) this.chain?.dispose();
    this.chain = chain;
    this.ownsChain = false;
  }

  get isPlaying() {
    return this.playing;
  }

  get playbackRate() {
    return this.rate;
  }

  /** song time for visuals, compensated for the audio output latency */
  get time(): number {
    if (!this.playing) return this.anchorSong;
    const ctx = Tone.getContext().rawContext as AudioContext;
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return this.anchorSong + (ctx.currentTime - latency - this.anchorCtx) * this.rate;
  }

  async play() {
    if (this.playing) return;
    await this.init();
    if (this.anchorSong >= this.end - 0.05) this.anchorSong = this.start;
    this.anchorCtx = Tone.immediate() + 0.06;
    this.cursor = lowerBoundStart(this.notes, this.anchorSong);
    this.playing = true;
    this.timer = setInterval(() => this.tick(), 25);
    this.tick();
  }

  pause() {
    if (!this.playing) return;
    this.anchorSong = this.time;
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.chain?.sampler.releaseAll();
  }

  seek(t: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.anchorSong = t;
    if (wasPlaying) void this.play();
  }

  setRate(rate: number) {
    const wasPlaying = this.playing;
    const t = this.time;
    if (wasPlaying) this.pause();
    this.rate = rate;
    this.anchorSong = t;
    if (wasPlaying) void this.play();
  }

  setMuted(hand: 'L' | 'R', muted: boolean) {
    if (muted) this.muted.add(hand);
    else this.muted.delete(hand);
  }

  private tick() {
    if (!this.playing || !this.chain) return;
    const now = this.time;
    if (now >= this.end) {
      this.pause();
      this.anchorSong = this.end;
      this.onEnded?.();
      return;
    }
    const horizon = now + 0.25 * this.rate;
    const ctxNow = Tone.immediate();
    while (this.cursor < this.notes.length && this.notes[this.cursor].start < horizon) {
      const n = this.notes[this.cursor++];
      if (this.muted.has(n.hand)) continue;
      const when = this.anchorCtx + (n.start - this.anchorSong) / this.rate;
      if (when < ctxNow - 0.02) continue; // already in the past (after a seek)
      this.chain.sampler.triggerAttackRelease(
        midiToFreq(n.pitch),
        Math.max(0.05, (n.end - n.start) / this.rate),
        Math.max(when, ctxNow),
        velocityGain(n.velocity),
      );
    }
  }

  dispose() {
    this.pause();
    if (this.ownsChain) this.chain?.dispose();
    this.chain = null;
  }
}

function lowerBoundStart(notes: TimelineNote[], t: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Sample-accurate offline render of [trimStart, trimEnd] with the exact same piano chain. */
export async function renderOfflineAudio(timeline: Timeline, sampleRate = 48000): Promise<AudioBuffer> {
  const { trimStart, trimEnd } = timeline.meta;
  const voice = timeline.meta.instrument;
  const buffer = await Tone.Offline(async () => {
    // a guitar or drum timeline is heard with that instrument's voice
    const chain = voice === 'guitar' || voice === 'drums' ? createInstrumentChain(voice) : createPianoChain();
    await chain.ready;
    for (const n of timeline.notes) {
      const at = n.start - trimStart;
      if (at < 0) continue;
      chain.sampler.triggerAttackRelease(midiToFreq(n.pitch), Math.max(0.05, n.end - n.start), at, velocityGain(n.velocity));
    }
  }, trimEnd - trimStart, 2, sampleRate);
  return buffer.get() as AudioBuffer;
}

/** 16-bit PCM WAV */
export function encodeWav(buffer: AudioBuffer): ArrayBuffer {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const out = new ArrayBuffer(44 + frames * channels * 2);
  const view = new DataView(out);
  const writeStr = (o: number, s: string) => [...s].forEach((ch, i) => view.setUint8(o + i, ch.charCodeAt(0)));
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + frames * channels * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, frames * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return out;
}
export { createInstrumentChain } from './instruments';
import { createInstrumentChain } from './instruments';
