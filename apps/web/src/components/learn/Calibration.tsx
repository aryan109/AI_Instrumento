'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { estimateLatency, type CalibrationResult } from '@keysutra/learning-engine';

export type InputKind = 'midi' | 'screen';
export type Offsets = Record<InputKind, number>;
const KEY = 'keysutra.latency';

export function loadOffsets(): Offsets {
  try {
    return { midi: 0, screen: 0, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { midi: 0, screen: 0 };
  }
}
function saveOffsets(o: Offsets) {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    /* storage blocked */
  }
}

const CLICKS = 12;
const COUNT_IN = 4;
const INTERVAL_MS = 600; // 100 BPM

interface Props {
  offsets: Offsets;
  onChange: (o: Offsets) => void;
  /** the page forwards every key press (with its input kind) while calibrating */
  register: (fn: ((kind: InputKind, hostMs: number) => void) | null) => void;
}

/**
 * Input-delay calibration (plan L2.6): 12 clicks at 100 BPM; tap along on the last 8 with the
 * keyboard you will play on. The median offset is saved per input kind (MIDI keyboard vs. on-screen
 * piano / computer keys) and subtracted from press times before scoring.
 */
export default function Calibration({ offsets, onChange, register }: Props) {
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');
  const [beat, setBeat] = useState(0);
  const [result, setResult] = useState<(CalibrationResult & { kind: InputKind }) | null>(null);
  const clicks = useRef<number[]>([]);
  const taps = useRef<{ kind: InputKind; t: number }[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const cleanup = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    register(null);
  }, [register]);
  useEffect(() => cleanup, [cleanup]);

  const run = useCallback(async () => {
    await Tone.start();
    cleanup();
    setResult(null);
    setState('running');
    clicks.current = [];
    taps.current = [];
    const synth = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 } }).toDestination();
    synth.volume.value = -8;
    const ctx = Tone.getContext().rawContext as AudioContext;
    // a click is heard at its audio time plus the output latency; map that to performance.now()
    const outMs = ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
    const toneNow = Tone.now();
    const hostNow = performance.now();
    for (let i = 0; i < CLICKS; i++) {
      const at = toneNow + 0.4 + (i * INTERVAL_MS) / 1000;
      synth.triggerAttackRelease(i % 4 === 0 ? 'A5' : 'E5', 0.04, at);
      const host = hostNow + (at - toneNow) * 1000 + outMs;
      if (i >= COUNT_IN) clicks.current.push(host);
      timers.current.push(setTimeout(() => setBeat(i + 1), host - performance.now()));
    }
    register((kind, t) => taps.current.push({ kind, t }));
    timers.current.push(
      setTimeout(() => {
        register(null);
        synth.dispose();
        const kind: InputKind = taps.current.filter((x) => x.kind === 'midi').length >= taps.current.length / 2 && taps.current.length ? 'midi' : 'screen';
        const r = estimateLatency(clicks.current, taps.current.filter((x) => x.kind === kind).map((x) => x.t));
        setResult({ ...r, kind });
        setState('done');
      }, hostNow + 400 + CLICKS * INTERVAL_MS + 500 - performance.now()),
    );
  }, [cleanup, register]);

  const save = () => {
    if (!result) return;
    const next = { ...offsets, [result.kind]: result.offsetMs };
    saveOffsets(next);
    onChange(next);
    setState('idle');
  };
  const reset = () => {
    const next = { midi: 0, screen: 0 };
    saveOffsets(next);
    onChange(next);
  };

  return (
    <section className="calibration" aria-label="Input delay">
      <h3>Input delay</h3>
      <p className="hint">
        MIDI keyboard: <b data-testid="offset-midi">{offsets.midi} ms</b> · On-screen / computer keys: <b data-testid="offset-screen">{offsets.screen} ms</b>
      </p>
      {state === 'idle' && (
        <div className="row-btns">
          <button onClick={() => void run()}>Calibrate</button>
          {(offsets.midi !== 0 || offsets.screen !== 0) && (
            <button className="ghost" onClick={reset}>
              Reset
            </button>
          )}
        </div>
      )}
      {state === 'running' && (
        <p className="calib-run" aria-live="polite">
          {beat <= COUNT_IN ? `Listen… ${beat || ''}` : `Tap any key on each click (${beat - COUNT_IN} of ${CLICKS - COUNT_IN})`}
        </p>
      )}
      {state === 'done' && result && (
        <div className="calib-result" data-testid="calibration-result">
          {result.reliable ? (
            <p>
              Your {result.kind === 'midi' ? 'MIDI keyboard' : 'on-screen / computer keys'} taps land <b>{result.offsetMs} ms</b> {result.offsetMs >= 0 ? 'after' : 'before'} the click (spread ±{result.spreadMs} ms, {result.used} taps).
            </p>
          ) : (
            <p>Not enough steady taps ({result.used}). Try again and tap on every click.</p>
          )}
          <div className="row-btns">
            {result.reliable && (
              <button className="primary" onClick={save}>
                Save
              </button>
            )}
            <button onClick={() => void run()}>Again</button>
            <button className="ghost" onClick={() => setState('idle')}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
