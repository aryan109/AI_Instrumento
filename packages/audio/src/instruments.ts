/**
 * Guitar and drum-kit voices with the piano chain's interface (`sampler.triggerAttack…`), so the
 * performance player, live input and the learning runner play them unchanged. Synthesised (no
 * downloads): a plucked guitar, and a kit that turns each General MIDI drum note into its sound.
 */
import * as Tone from 'tone';
import type { PianoChain } from './index';

const pitchOf = (f: number | string) => Math.round(69 + 12 * Math.log2(Tone.Frequency(f).toFrequency() / 440));

/** GM drum note → voice */
function drumVoice(p: number): 'kick' | 'snare' | 'rim' | 'hat' | 'open' | 'cymbal' | 'tom' {
  if (p === 35 || p === 36) return 'kick';
  if (p === 37) return 'rim';
  if (p === 38 || p === 39 || p === 40) return 'snare';
  if (p === 42 || p === 44) return 'hat';
  if (p === 46) return 'open';
  if ([49, 51, 52, 53, 55, 57, 59].includes(p)) return 'cymbal';
  return 'tom';
}

export function createInstrumentChain(kind: 'guitar' | 'drums'): PianoChain {
  const limiter = new Tone.Limiter(-1).toDestination();
  const disposables: { dispose(): void }[] = [limiter];
  let sampler: unknown;
  if (kind === 'guitar') {
    const verb = new Tone.Reverb({ decay: 1.8, wet: 0.2 }).connect(limiter);
    const synth = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fmtriangle', modulationIndex: 1.6, harmonicity: 2 } as never, envelope: { attack: 0.002, decay: 0.9, sustain: 0.12, release: 0.6 }, volume: -10 }).connect(verb);
    synth.maxPolyphony = 32;
    disposables.push(verb, synth);
    sampler = {
      loaded: true,
      triggerAttack: (f: number, t?: number, v?: number) => synth.triggerAttack(f, t, v),
      triggerRelease: (f: number, t?: number) => synth.triggerRelease(f, t),
      triggerAttackRelease: (f: number, d: number, t?: number, v?: number) => synth.triggerAttackRelease(f, d, t, v),
      releaseAll: () => synth.releaseAll(),
    };
  } else {
    const kick = new Tone.MembraneSynth({ pitchDecay: 0.04, octaves: 6, envelope: { attack: 0.001, decay: 0.35, sustain: 0 }, volume: -2 }).connect(limiter);
    const tom = new Tone.PolySynth(Tone.MembraneSynth, { pitchDecay: 0.06, octaves: 3, envelope: { attack: 0.001, decay: 0.4, sustain: 0 }, volume: -8 } as never).connect(limiter);
    const snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 }, volume: -10 }).connect(limiter);
    const hp = new Tone.Filter(7000, 'highpass').connect(limiter);
    const hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0 }, volume: -18 }).connect(hp);
    const cym = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 1.2, sustain: 0 }, volume: -18 }).connect(new Tone.Filter(4500, 'highpass').connect(limiter));
    disposables.push(kick, tom, snare, hp, hat, cym);
    const hit = (f: number, t: number | undefined, v = 0.8) => {
      const p = pitchOf(f);
      const at = t ?? Tone.now();
      try {
        switch (drumVoice(p)) {
          case 'kick':
            return kick.triggerAttackRelease('C1', 0.2, at, v);
          case 'snare':
            return snare.triggerAttackRelease(0.14, at, v);
          case 'rim':
            return snare.triggerAttackRelease(0.03, at, v * 0.7);
          case 'hat':
            return hat.triggerAttackRelease(0.04, at, v);
          case 'open':
            return hat.triggerAttackRelease(0.3, at, v);
          case 'cymbal':
            return cym.triggerAttackRelease(p === 51 || p === 59 ? 0.4 : 1.2, at, v * 0.8);
          default:
            return tom.triggerAttackRelease(Tone.Frequency(p - 12, 'midi').toFrequency(), 0.3, at, v);
        }
      } catch {
        // two hits on one mono voice at the same instant: the second is dropped
      }
    };
    sampler = {
      loaded: true,
      triggerAttack: (f: number, t?: number, v?: number) => hit(f, t, v),
      triggerRelease: () => undefined,
      triggerAttackRelease: (f: number, _d: number, t?: number, v?: number) => hit(f, t, v),
      releaseAll: () => undefined,
    };
  }
  return {
    sampler: sampler as Tone.Sampler,
    ready: Promise.resolve(),
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
