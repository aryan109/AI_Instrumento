'use client';

/**
 * The microphone for Practise (feedback plan item 3): raw samples from the microphone (echo
 * cancellation, noise suppression and auto-gain off, so the piano reaches us as it is) through a
 * tiny AudioWorklet that hands over blocks of 512 samples, into the expected-note detector.
 * The setup's results (the room's noise and the piano's tuning) are kept on the device.
 */
import { useEffect, useRef, useState } from 'react';
import { ExpectedNoteDetector, type MicHeard } from '@keysutra/learning-engine';

export interface MicSettings {
  noiseFloor: number;
  tuningCents: number;
  /** when the setup was done */
  at: number;
}

const KEY = 'keysutra.mic';
export function loadMicSettings(): MicSettings | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as MicSettings | null;
    return s && Number.isFinite(s.noiseFloor) && Number.isFinite(s.tuningCents) ? s : null;
  } catch {
    return null;
  }
}
export function saveMicSettings(s: MicSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

const TAP = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(512); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === 512) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('keysutra-tap', Tap);`;

export interface OpenMic {
  sampleRate: number;
  stop: () => void;
}

/** start the microphone; `onBlock` gets each block of samples. Throws when it is refused. */
export async function openMic(onBlock: (x: Float32Array) => void): Promise<OpenMic> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This device has no microphone the app can use.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  if (ctx.state === 'suspended') await ctx.resume();
  const source = ctx.createMediaStreamSource(stream);
  // the node must reach the speakers to be run; it outputs silence
  const sink = ctx.createGain();
  sink.gain.value = 0;
  sink.connect(ctx.destination);
  let node: AudioNode;
  if (ctx.audioWorklet) {
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const w = new AudioWorkletNode(ctx, 'keysutra-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    w.port.onmessage = (e: MessageEvent<Float32Array>) => onBlock(e.data);
    node = w;
  } else {
    // older WebViews
    const sp = ctx.createScriptProcessor(1024, 1, 1);
    sp.onaudioprocess = (e) => onBlock(e.inputBuffer.getChannelData(0).slice());
    node = sp;
  }
  source.connect(node).connect(sink);
  return {
    sampleRate: ctx.sampleRate,
    stop: () => {
      stream.getTracks().forEach((t) => t.stop());
      source.disconnect();
      node.disconnect();
      void ctx.close();
    },
  };
}

/** record `sec` seconds from the microphone (for the setup); `onLevel` gets 0–1 for a meter */
export async function record(sec: number, onLevel?: (l: number) => void): Promise<{ samples: Float32Array; sampleRate: number }> {
  const parts: Float32Array[] = [];
  let got = 0;
  let need = Infinity;
  let done: () => void = () => {};
  const finished = new Promise<void>((r) => (done = r));
  const mic = await openMic((x) => {
    if (got >= need) return;
    parts.push(x);
    got += x.length;
    let e = 0;
    for (let i = 0; i < x.length; i++) e += x[i] * x[i];
    onLevel?.(Math.min(1, Math.sqrt(e / x.length) * 8));
    if (got >= need) done();
  });
  need = Math.round(sec * mic.sampleRate);
  await finished;
  mic.stop();
  const samples = new Float32Array(got);
  let o = 0;
  for (const p of parts) samples.set(p, (o += p.length) - p.length);
  return { samples, sampleRate: mic.sampleRate };
}

/** where the loudest strike starts (a little before the level first reaches a third of the peak) */
export function attackAt(x: Float32Array, sampleRate: number): number {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  let i = 0;
  while (i < x.length && Math.abs(x[i]) < peak / 3) i++;
  return Math.max(0, i - Math.round(0.005 * sampleRate));
}

/** does the detector hear `pitch` in this recording? */
export function hears(x: Float32Array, sampleRate: number, pitch: number, s: { tuningCents: number; noiseFloor: number }): boolean {
  const d = new ExpectedNoteDetector({ sampleRate, ...s });
  d.setExpected([pitch]);
  for (let i = 0; i < x.length; i += 512) if (d.push(x.subarray(i, i + 512)).some((h) => h.expected)) return true;
  return false;
}

export type MicState = 'off' | 'starting' | 'on' | 'refused' | 'error';

/**
 * Listen while `on`: the detector is told the `expected` pitches, and every note it hears goes to
 * `onHeard`. `level` (0–1) is for a small meter.
 */
export function useMicListener(on: boolean, expected: number[], onHeard: (h: MicHeard) => void) {
  const [state, setState] = useState<MicState>('off');
  const [level, setLevel] = useState(0);
  const det = useRef<ExpectedNoteDetector | null>(null);
  const cb = useRef(onHeard);
  cb.current = onHeard;
  const want = useRef(expected);
  want.current = expected;
  det.current?.setExpected(expected);

  useEffect(() => {
    if (!on) {
      setState('off');
      return;
    }
    let mic: OpenMic | null = null;
    let alive = true;
    let lastMeter = 0;
    setState('starting');
    const settings = loadMicSettings();
    openMic((x) => {
      const d = det.current;
      if (!d) return;
      for (const h of d.push(x)) cb.current(h);
      const now = performance.now();
      if (now - lastMeter > 100) {
        lastMeter = now;
        setLevel(Math.min(1, Math.sqrt(d.level) * 8));
      }
    })
      .then((m) => {
        if (!alive) return m.stop();
        mic = m;
        det.current = new ExpectedNoteDetector({ sampleRate: m.sampleRate, tuningCents: settings?.tuningCents, noiseFloor: settings?.noiseFloor });
        det.current.setExpected(want.current);
        setState('on');
      })
      .catch((e: Error) => alive && setState(/denied|not allowed|permission/i.test(`${e.name} ${e.message}`) ? 'refused' : 'error'));
    return () => {
      alive = false;
      mic?.stop();
      det.current = null;
      setLevel(0);
    };
  }, [on]);

  return { state, level };
}
