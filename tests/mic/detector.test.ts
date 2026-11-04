/**
 * Practise with the microphone: the expected-note detector on real piano recordings (the
 * Salamander Grand samples), at two volumes, with and without room noise, plus chords, repeated
 * notes, legato melodies, a detuned piano and wrong notes. Targets from the feedback plan: at least
 * 95% of right notes accepted, very few wrong notes accepted, under 80 ms from strike to "right"
 * (bass notes below C3 need a longer window and take up to about 100 ms).
 */
import { describe, it, expect } from 'vitest';
import { ExpectedNoteDetector, estimateTuning, measureNoise, type MicHeard } from '../../packages/learning-engine/src/mic/detector';
import { SR, hasFfmpeg, pianoNote, roomNoise, scene } from './piano-samples';

function listen(x: Float32Array, expected: number[] | ((heard: MicHeard[]) => number[]), opts: { tuningCents?: number; noiseFloor?: number } = {}): MicHeard[] {
  const d = new ExpectedNoteDetector({ sampleRate: SR, ...opts });
  const heard: MicHeard[] = [];
  for (let i = 0; i < x.length; i += 128) {
    d.setExpected(typeof expected === 'function' ? expected(heard) : expected);
    heard.push(...d.push(x.subarray(i, i + 128)));
  }
  return heard;
}
const right = (h: MicHeard[]) => h.filter((e) => e.expected).map((e) => e.pitch);
const one = (p: number, gain = 0.5, cents = 0) => scene(1.2, [{ at: 0.4, x: pianoNote(p, 0.7, gain, cents) }]);

describe.skipIf(!hasFfmpeg)('microphone: the expected-note detector', () => {
  it('accepts right notes and rejects the neighbours, octaves and fifth (C2–C7, loud and soft, with and without noise)', () => {
    let ok = 0;
    let all = 0;
    let wrong = 0;
    let tries = 0;
    const delay: number[] = [];
    for (const noise of [0, 0.003])
      for (const gain of [0.5, 0.05])
        for (let p = 36; p <= 96; p++) {
          const x = scene(1.2, [{ at: 0.4, x: pianoNote(p, 0.7, gain) }], noise);
          all++;
          const hit = listen(x, [p]).find((e) => e.expected && e.pitch === p);
          if (hit) {
            ok++;
            if (p >= 48) delay.push(hit.decidedAt - 0.4);
          }
          for (const d of [-12, -7, -1, 1, 7, 12]) {
            tries++;
            if (listen(x, [p + d]).some((e) => e.expected)) wrong++;
          }
        }
    delay.sort((a, b) => a - b);
    expect(ok / all).toBeGreaterThanOrEqual(0.95);
    expect(wrong / tries).toBeLessThanOrEqual(0.01);
    expect(delay[Math.floor(delay.length * 0.95)]).toBeLessThan(0.08);
  }, 120000);

  it('hears every note of a chord', () => {
    for (const ch of [[60, 64, 67], [48, 52, 55], [57, 60, 64], [72, 76, 79], [55, 59, 62, 67]]) {
      const x = scene(1.2, ch.map((p) => ({ at: 0.4, x: pianoNote(p, 0.7, 0.3) })));
      expect(right(listen(x, ch)).sort(), `${ch}`).toEqual([...ch].sort());
    }
  });

  it('counts a repeated note again, even while it still rings', () => {
    for (const p of [48, 60, 72]) {
      const x = scene(1.4, [{ at: 0.3, x: pianoNote(p, 1.0, 0.5) }, { at: 0.6, x: pianoNote(p, 0.7, 0.5) }, { at: 0.9, x: pianoNote(p, 0.5, 0.5) }]);
      expect(right(listen(x, [p])), `${p}`).toEqual([p, p, p]);
    }
  });

  it('counts a long high note once, though its strings beat', () => {
    for (const p of [80, 85, 90, 95]) for (const cents of [-40, 0, 20]) expect(right(listen(scene(1.6, [{ at: 0.4, x: pianoNote(p, 1.1, 0.5, cents) }]), [p], { tuningCents: cents })), `${p} ${cents}c`).toEqual([p]);
  });

  it('does not take a ringing note for a new one', () => {
    for (const [a, b] of [[60, 62], [60, 67], [64, 65], [67, 55]]) {
      const x = scene(1.2, [{ at: 0.3, x: pianoNote(a, 0.9, 0.5) }, { at: 0.6, x: pianoNote(b, 0.6, 0.5) }]);
      // waiting for `a` again: only its first strike counts
      expect(right(listen(x, [a])), `${a} then ${b}`).toEqual([a]);
    }
  });

  it('follows a legato melody at four notes a second, up and down', () => {
    const mel = [60, 62, 64, 65, 67, 65, 64, 62, 60];
    const x = scene(3, mel.map((p, i) => ({ at: 0.3 + i * 0.25, x: pianoNote(p, 0.6, 0.4) })));
    const heard = listen(x, (h) => {
      const k = h.filter((e) => e.expected).length;
      return k < mel.length ? [mel[k]] : [];
    });
    expect(right(heard)).toEqual(mel);
    expect(heard.filter((e) => !e.expected)).toEqual([]);
  });

  it('names the wrong note that was played', () => {
    for (const [want, play] of [[60, 62], [60, 59], [60, 72], [67, 64], [55, 57]]) {
      const h = listen(one(play), [want]);
      expect(h.map((e) => `${e.pitch}${e.expected ? '✓' : '✗'}`), `${want} <- ${play}`).toEqual([`${play}✗`]);
    }
  });

  it('the setup finds a flat or sharp piano, and then hears it', () => {
    for (const cents of [-40, -25, 20]) {
      const tuning = estimateTuning(pianoNote(60, 0.6, 0.5, cents), SR, 60);
      expect(Math.abs(tuning - cents)).toBeLessThanOrEqual(4);
      for (let p = 40; p <= 90; p += 5) expect(right(listen(one(p, 0.5, cents), [p], { tuningCents: tuning })), `${cents}c ${p}`).toEqual([p]);
    }
  });

  it('works in a normal room: soft notes with noise, and nothing heard in noise alone', () => {
    const rms = 0.01;
    const noiseFloor = measureNoise(roomNoise(SR, rms, 7));
    let ok = 0;
    let n = 0;
    for (let p = 40; p <= 90; p += 2) {
      n++;
      if (right(listen(scene(1, [{ at: 0.3, x: pianoNote(p, 0.6, 0.15) }], rms), [p], { noiseFloor })).includes(p)) ok++;
    }
    expect(ok / n).toBeGreaterThanOrEqual(0.95);
    expect(listen(roomNoise(SR * 3, 0.02, 3), [60, 64, 67])).toEqual([]);
    expect(listen(new Float32Array(SR * 2), [60])).toEqual([]);
  });
});
