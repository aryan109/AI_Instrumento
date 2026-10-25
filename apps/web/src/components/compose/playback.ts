/**
 * Composer playback (C6.3b): simple Tone.js synths for each part — a plucked guitar, a lead, a
 * bass, a synth drum kit and the song's own melody — scheduled with a small look-ahead loop so
 * mute / solo apply straight away and Stop is instant. No samples are downloaded.
 */
import type { Composition, Lane } from '@keysutra/music-core';

export type PartId = 'melody' | 'rhythm' | 'lead' | 'bass' | 'drums';
export const PART_LABELS: Record<PartId, string> = { melody: 'Melody', rhythm: 'Rhythm guitar', lead: 'Lead guitar', bass: 'Bass', drums: 'Drums' };

interface Ev {
  t: number;
  dur: number;
  pitch: number;
  velocity: number;
  part: PartId;
  lane?: Lane;
}

const freq = (p: number) => 440 * Math.pow(2, (p - 69) / 12);

export class ComposerPlayer {
  private events: Ev[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private startAt = 0;
  private from = 0;
  private next = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tone: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private voices: Record<string, any> = {};
  muted = new Set<PartId>();
  solo: PartId | null = null;
  /** for tests: how many notes were handed to the synths, per part */
  played: Record<PartId, number> = { melody: 0, rhythm: 0, lead: 0, bass: 0, drums: 0 };
  onEnd?: () => void;

  load(comp: Composition, toSec: (tick: number) => number) {
    const ev: Ev[] = [];
    const add = (part: PartId, notes: { tick: number; dur: number; pitch: number; velocity: number; lane?: Lane }[]) => {
      for (const n of notes) {
        const t = toSec(n.tick);
        ev.push({ t, dur: Math.max(0.03, toSec(n.tick + n.dur) - t), pitch: n.pitch, velocity: n.velocity, part, lane: n.lane });
      }
    };
    add('melody', comp.melody);
    add('rhythm', comp.parts.rhythm);
    add('lead', comp.parts.lead);
    add('bass', comp.parts.bass);
    add('drums', comp.parts.drums);
    this.events = ev.sort((a, b) => a.t - b.t);
  }

  get duration() {
    return this.events.reduce((m, e) => Math.max(m, e.t + e.dur), 0);
  }

  audible(part: PartId) {
    return this.solo ? this.solo === part : !this.muted.has(part);
  }

  private async ensure() {
    if (this.tone) return this.tone;
    const Tone = await import('tone');
    await Tone.start();
    const out = new Tone.Gain(0.8).toDestination();
    const verb = new Tone.Reverb({ decay: 1.6, wet: 0.18 }).connect(out);
    this.voices = {
      melody: new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.005, decay: 0.3, sustain: 0.35, release: 0.4 }, volume: -8 }).connect(verb),
      rhythm: new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fmtriangle', modulationIndex: 1.5, harmonicity: 2 } as never, envelope: { attack: 0.002, decay: 0.6, sustain: 0.1, release: 0.5 }, volume: -16 }).connect(verb),
      lead: new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fmsquare', modulationIndex: 0.8 } as never, envelope: { attack: 0.004, decay: 0.25, sustain: 0.4, release: 0.3 }, volume: -15 }).connect(verb),
      bass: new Tone.MonoSynth({ oscillator: { type: 'square' }, filter: { Q: 1, type: 'lowpass' }, filterEnvelope: { attack: 0.005, decay: 0.2, sustain: 0.3, baseFrequency: 120, octaves: 2.2 }, envelope: { attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.2 }, volume: -10 }).connect(out),
      kick: new Tone.MembraneSynth({ pitchDecay: 0.04, octaves: 6, envelope: { attack: 0.001, decay: 0.35, sustain: 0 }, volume: -4 }).connect(out),
      tom: new Tone.PolySynth(Tone.MembraneSynth, { pitchDecay: 0.06, octaves: 3, envelope: { attack: 0.001, decay: 0.4, sustain: 0 }, volume: -10 } as never).connect(out),
      snare: new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 }, volume: -14 }).connect(out),
      hat: new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.04, sustain: 0 }, volume: -24 }).connect(new Tone.Filter(8000, 'highpass').connect(out)),
      cymbal: new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 1.1, sustain: 0 }, volume: -22 }).connect(new Tone.Filter(5000, 'highpass').connect(out)),
    };
    for (const k of ['melody', 'rhythm', 'lead']) this.voices[k].maxPolyphony = 48;
    this.tone = Tone;
    return Tone;
  }

  private trigger(e: Ev, at: number) {
    const v = Math.max(0.05, e.velocity / 127);
    const V = this.voices;
    if (e.part === 'drums') {
      switch (e.lane) {
        case 'kick':
          return V.kick.triggerAttackRelease('C1', 0.2, at, v);
        case 'tomHigh':
        case 'tomMid':
        case 'tomLow':
          return V.tom.triggerAttackRelease(e.lane === 'tomHigh' ? 'A2' : e.lane === 'tomMid' ? 'F2' : 'C2', 0.3, at, v);
        case 'snare':
        case 'rim':
          return V.snare.triggerAttackRelease(e.lane === 'rim' ? 0.03 : 0.12, at, v);
        case 'crash':
        case 'ride':
        case 'hatOpen':
          return V.cymbal.triggerAttackRelease(e.lane === 'crash' ? 1 : e.lane === 'ride' ? 0.4 : 0.25, at, v * (e.lane === 'crash' ? 1 : 0.6));
        default:
          return V.hat.triggerAttackRelease(0.03, at, v);
      }
    }
    const synth = V[e.part];
    synth.triggerAttackRelease(freq(e.pitch), e.dur, at, v);
  }

  async play(from = 0) {
    this.stop();
    const Tone = await this.ensure();
    this.from = from;
    this.startAt = Tone.now() + 0.15;
    this.next = this.events.findIndex((e) => e.t >= from);
    if (this.next < 0) this.next = this.events.length;
    const tick = () => {
      const now = Tone.now();
      const horizon = now - this.startAt + this.from + 0.3;
      while (this.next < this.events.length && this.events[this.next].t <= horizon) {
        const e = this.events[this.next++];
        if (!this.audible(e.part)) continue;
        this.played[e.part]++;
        try {
          this.trigger(e, Math.max(now, this.startAt + e.t - this.from));
        } catch {
          // a voice still busy at that exact time: skip the note rather than stop playback
        }
      }
      if (this.next >= this.events.length && now - this.startAt + this.from > this.duration + 0.5) {
        this.stop();
        this.onEnd?.();
      }
    };
    tick();
    this.timer = setInterval(tick, 80);
  }

  /** song seconds now (or null when stopped) */
  position(): number | null {
    if (!this.timer || !this.tone) return null;
    return Math.max(0, this.tone.now() - this.startAt + this.from);
  }

  get playing() {
    return this.timer !== null;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const k of ['melody', 'rhythm', 'lead']) this.voices[k]?.releaseAll?.();
  }

  dispose() {
    this.stop();
    for (const v of Object.values(this.voices)) v.dispose?.();
    this.voices = {};
    this.tone = null;
  }
}
