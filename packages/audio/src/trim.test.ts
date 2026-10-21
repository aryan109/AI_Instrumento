import { describe, it, expect } from 'vitest';
import { leadingSilence } from './trim';

describe('sample lead trimming', () => {
  const rate = 48000;
  const tone = (lead: number, noise = 0) => {
    const ch = new Float32Array(rate);
    for (let i = 0; i < ch.length; i++) ch[i] = i < lead ? noise * Math.sin(i) : Math.sin(i * 0.05) * Math.exp(-(i - lead) / 8000);
    return ch;
  };

  it('finds the padding before the strike and keeps a 0.5 ms pre-roll', () => {
    expect(leadingSilence([tone(600)], rate)).toBe(600 - 24); // 12.5 ms padding
    expect(leadingSilence([tone(600, 1e-4)], rate)).toBe(600 - 24); // decoder noise below 0.5 % of the peak
  });

  it('takes the earliest channel and never trims a sample that starts right away', () => {
    expect(leadingSilence([tone(800), tone(500)], rate)).toBe(500 - 24);
    expect(leadingSilence([tone(10)], rate)).toBe(0);
    expect(leadingSilence([new Float32Array(100)], rate)).toBe(0);
  });
});
