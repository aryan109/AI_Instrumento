/**
 * Spike S3: audio scheduling jitter from a loopback recording of the /lab/clicks page.
 *
 * The page schedules N clicks on the Web Audio clock at a fixed interval (the same way the app's
 * metronome and count-in are scheduled). Record the computer's own output (loopback cable or
 * "Stereo Mix"/"What U Hear") to a WAV, then:
 *
 *     node scripts/analyze-clicks.mjs recording.wav [--interval 250] [--out evidence/phase-0/s3-jitter.json]
 *
 * Onsets are found with an amplitude threshold and a refractory gap; a straight-line fit removes the
 * constant offset and any clock drift between the output and recording devices, and what remains
 * is the scheduling jitter (pass: p95 < 3 ms).
 */

/** minimal WAV (PCM 16/24/32-bit int or 32-bit float) → mono Float32 samples */
export function readWav(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let o = 12;
  let fmt = null;
  let data = null;
  while (o + 8 <= buf.length) {
    const id = tag(o);
    const size = view.getUint32(o + 4, true);
    if (id === 'fmt ') {
      const format = view.getUint16(o + 8, true);
      // WAVE_FORMAT_EXTENSIBLE keeps the real format code at the start of the sub-format GUID
      const real = format === 0xfffe && size >= 26 ? view.getUint16(o + 8 + 24, true) : format;
      fmt = { format: real, channels: view.getUint16(o + 10, true), rate: view.getUint32(o + 12, true), bits: view.getUint16(o + 22, true) };
    }
    if (id === 'data') data = { start: o + 8, size: Math.min(size, buf.length - o - 8) };
    o += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV without fmt/data chunk');
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.size / (bytes * fmt.channels));
  const out = new Float32Array(frames);
  const float = fmt.format === 3;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c++) {
      const p = data.start + (i * fmt.channels + c) * bytes;
      let v;
      if (float) v = view.getFloat32(p, true);
      else if (fmt.bits === 16) v = view.getInt16(p, true) / 32768;
      else if (fmt.bits === 24) v = ((buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16)) << 8 >> 8) / 8388608;
      else v = view.getInt32(p, true) / 2147483648;
      sum += v;
    }
    out[i] = sum / fmt.channels;
  }
  return { samples: out, rate: fmt.rate };
}

/** sample indices where |x| first rises above a threshold, at least `gapMs` apart */
export function detectOnsets(samples, rate, { gapMs = 60, thresholdRatio = 0.3 } = {}) {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const thr = peak * thresholdRatio;
  const gap = Math.round((gapMs / 1000) * rate);
  const onsets = [];
  let last = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= thr && i - last >= gap) {
      onsets.push(i);
      last = i;
    }
  }
  return onsets;
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

/**
 * Residual error of each onset against an evenly spaced grid (least-squares line through onset
 * time vs. click index; the click index is taken from the nominal interval so a dropped click
 * does not shift the rest).
 */
export function jitterStats(onsetsSec, intervalSec) {
  if (onsetsSec.length < 10) throw new Error(`Only ${onsetsSec.length} clicks found; check the recording level`);
  const t0 = onsetsSec[0];
  const idx = onsetsSec.map((t) => Math.round((t - t0) / intervalSec));
  const n = idx.length;
  const mx = idx.reduce((a, b) => a + b, 0) / n;
  const my = onsetsSec.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (idx[i] - mx) * (onsetsSec[i] - my);
    sxx += (idx[i] - mx) ** 2;
  }
  const slope = sxy / sxx;
  const icpt = my - slope * mx;
  const errMs = onsetsSec.map((t, i) => (t - (icpt + slope * idx[i])) * 1000);
  const abs = errMs.map(Math.abs).sort((a, b) => a - b);
  const expectedClicks = idx[n - 1] + 1;
  return {
    clicks: n,
    missing: expectedClicks - n,
    intervalMs: +(slope * 1000).toFixed(4),
    driftPpm: +(((slope - intervalSec) / intervalSec) * 1e6).toFixed(1),
    p50Ms: +quantile(abs, 0.5).toFixed(3),
    p95Ms: +quantile(abs, 0.95).toFixed(3),
    maxMs: +abs[abs.length - 1].toFixed(3),
    pass: quantile(abs, 0.95) < 3,
  };
}

export function analyzeWav(buf, intervalMs = 250) {
  const { samples, rate } = readWav(buf);
  const onsets = detectOnsets(samples, rate).map((i) => i / rate);
  return { sampleRate: rate, ...jitterStats(onsets, intervalMs / 1000) };
}
