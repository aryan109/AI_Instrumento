'use client';

/**
 * The microphone setup (⚙ → Microphone): a moment of quiet to learn the room's noise, then middle C
 * to learn how the piano is tuned, then G4 to check that notes are heard. The results are kept on
 * the device and used every time the microphone listens.
 */
import { useState } from 'react';
import { estimateTuning, measureNoise } from '@keysutra/learning-engine';
import { attackAt, hears, loadMicSettings, record, saveMicSettings, type MicSettings } from './mic';

type Step = 'idle' | 'quiet' | 'c' | 'g' | 'done' | 'failed';

export default function MicSetup({ onDone }: { onDone?: (s: MicSettings) => void }) {
  const [step, setStep] = useState<Step>('idle');
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState('');
  const [saved, setSaved] = useState<MicSettings | null>(() => (typeof window === 'undefined' ? null : loadMicSettings()));

  const run = async () => {
    try {
      setStep('quiet');
      setMsg('Stay quiet for a moment…');
      const quiet = await record(1.5, setLevel);
      const noiseFloor = measureNoise(quiet.samples);

      setStep('c');
      setMsg('Now play middle C (C4) once, firmly, and let it ring.');
      const c = await record(4, setLevel);
      const at = attackAt(c.samples, c.sampleRate);
      const strike = c.samples.subarray(at);
      const tuningCents = estimateTuning(strike, c.sampleRate, 60);
      if (!hears(c.samples, c.sampleRate, 60, { tuningCents, noiseFloor })) {
        setStep('failed');
        setMsg('Middle C was not heard. Put the phone closer to the piano, play a little louder and try again.');
        return;
      }

      setStep('g');
      setMsg('Good. Now play G4 (the G above middle C).');
      const g = await record(4, setLevel);
      if (!hears(g.samples, g.sampleRate, 67, { tuningCents, noiseFloor })) {
        setStep('failed');
        setMsg('G4 was not heard. Try again, a little louder, or closer to the piano.');
        return;
      }

      const s: MicSettings = { noiseFloor, tuningCents, at: Date.now() };
      saveMicSettings(s);
      setSaved(s);
      setStep('done');
      setMsg(`Ready. Your piano is ${Math.abs(tuningCents) < 5 ? 'in tune' : `${Math.abs(Math.round(tuningCents))} cents ${tuningCents < 0 ? 'flat' : 'sharp'}`}.`);
      onDone?.(s);
    } catch (e) {
      setStep('failed');
      const err = e as Error;
      setMsg(/denied|not allowed|permission/i.test(`${err.name} ${err.message}`) ? 'The app may not use the microphone. Allow it in the phone’s settings for KeySutra.' : `The microphone did not start: ${err.message}`);
    } finally {
      setLevel(0);
    }
  };

  const busy = step === 'quiet' || step === 'c' || step === 'g';
  return (
    <div className="sheet-row mic-setup" data-testid="mic-setup" data-help="mic-setup">
      <span>
        <b>Microphone</b>
        <br />
        <small data-testid="mic-setup-msg">{msg || (saved ? 'Set up for this room and piano.' : 'Set it up once so it can hear your piano.')}</small>
        {busy && (
          <span className="meter" aria-hidden>
            <i style={{ width: `${Math.round(level * 100)}%` }} />
          </span>
        )}
      </span>
      {!busy && (
        <button className="ghost" onClick={() => void run()} data-testid="mic-setup-start">
          {saved || step === 'done' ? 'Set up again' : step === 'failed' ? 'Try again' : 'Set up'}
        </button>
      )}
    </div>
  );
}
