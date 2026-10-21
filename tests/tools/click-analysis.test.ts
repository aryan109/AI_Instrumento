import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS tool module
import { analyzeWav, jitterStats } from '../../scripts/click-analysis.mjs';

/** 16-bit mono WAV with short clicks at the given times (seconds) over light noise */
function wav(times: number[], rate = 48000, seconds = 30): Uint8Array {
  const n = rate * seconds;
  const pcm = new Int16Array(n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  for (let i = 0; i < n; i++) pcm[i] = rnd() * 300;
  for (const t of times) {
    const s = Math.round(t * rate);
    for (let k = 0; k < 120 && s + k < n; k++) pcm[s + k] = Math.round(Math.sin(k * 0.9) * 20000 * Math.exp(-k / 40));
  }
  const buf = new Uint8Array(44 + n * 2);
  const v = new DataView(buf.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => (buf[o + i] = c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, n * 2, true);
  new Uint8Array(buf.buffer, 44).set(new Uint8Array(pcm.buffer));
  return buf;
}

describe('S3 click-jitter analysis', () => {
  it('perfect clicks → ~0 ms error, PASS', () => {
    const times = Array.from({ length: 100 }, (_, i) => 1 + i * 0.25);
    const r = analyzeWav(wav(times), 250);
    expect(r.clicks).toBe(100);
    expect(r.missing).toBe(0);
    expect(r.p95Ms).toBeLessThan(0.1);
    expect(r.pass).toBe(true);
  });

  it('removes constant offset and clock drift; reports injected jitter', () => {
    let s = 3;
    const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
    // 1.5 s offset, +200 ppm drift, ±4 ms uniform jitter
    const times = Array.from({ length: 100 }, (_, i) => 1.5 + i * 0.25 * (1 + 200e-6) + rnd() * 0.004);
    const r = analyzeWav(wav(times), 250);
    expect(r.driftPpm).toBeGreaterThan(100);
    expect(r.p95Ms).toBeGreaterThan(3);
    expect(r.p95Ms).toBeLessThan(4.5);
    expect(r.pass).toBe(false);
  });

  it('a dropped click is counted, not mistaken for jitter', () => {
    const times = Array.from({ length: 100 }, (_, i) => 1 + i * 0.25).filter((_, i) => i !== 40);
    const r = jitterStats(times, 0.25);
    expect(r.missing).toBe(1);
    expect(r.maxMs).toBeLessThan(0.01);
  });
});
