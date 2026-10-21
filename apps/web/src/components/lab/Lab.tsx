'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as Tone from 'tone';
import { WebMidiAdapter, PracticeClock, metronomeClicks, type InputEvent, type MidiDevice } from '@keysutra/learning-engine';

type Tab = 's1' | 's2' | 's3';

/**
 * L2.5 offline check: render the app's metronome schedule (8 bars, 100 → 140 BPM at bar 5) with
 * Tone's offline renderer and the same click synth, find every click's onset in the audio, and
 * report the error against the beat grid. Exposed for tests as window.__labOfflineMetronome.
 */
/**
 * P4.1 module contract on the real GPU: rebuild every module many times (themes, note labels,
 * modes, views) and check the renderer's live geometry/texture counts come back to the same
 * numbers after a warm-up that draws every mode and view once — a module that forgets to free
 * GPU memory makes them grow with every rebuild.
 */
export async function engineModuleContract() {
  const [{ createEngine }, { loadExample }] = await Promise.all([import('@keysutra/engine'), import('../learn/songs')]);
  const song = await loadExample('jan gan man_piano_lead.mid');
  const canvas = document.createElement('canvas');
  const engine = createEngine(canvas, { width: 640, height: 360, view: 'classic', theme: 'aurora' });
  engine.load(song.timeline);
  const t = song.timeline.meta.firstNote + 2;
  // warm-up: draw every mode and view once (some modules upload to the GPU on first draw only)
  for (const m of ['learning', 'performance'] as const)
    for (const v of ['classic', 'runway', 'topdown', 'cinematic'] as const) {
      engine.setMode(m);
      engine.setView(v);
      engine.render(t);
    }
  engine.setMode('learning');
  engine.setView('classic');
  engine.render(t);
  const before = engine.gpuMemory();
  const themes = ['royal-gold', 'tiranga', 'synthwave', 'mono', 'aurora'] as const;
  const views = ['runway', 'topdown', 'cinematic', 'classic'] as const;
  for (let i = 0; i < 10; i++) {
    engine.setTheme(themes[i % themes.length]);
    engine.setLabels(i % 2 ? 'western' : 'none');
    engine.setMode(i % 2 ? 'performance' : 'learning');
    engine.setView(views[i % views.length]);
    engine.render(t + i * 0.3);
  }
  engine.setMode('learning');
  engine.setView('classic');
  engine.setLabels('none');
  engine.render(t);
  const after = engine.gpuMemory();
  const modules = engine.modules;
  // per change, to name a leaking module if the totals ever differ
  const steps: Record<string, ReturnType<typeof engine.gpuMemory>> = {};
  const probe = (name: string, fn: () => void) => {
    fn();
    engine.render(t);
    fn();
    engine.render(t);
    steps[name] = engine.gpuMemory();
  };
  probe('theme', () => engine.setTheme('aurora'));
  probe('labels', () => engine.setLabels('none'));
  probe('mode', () => (engine.setMode('performance'), engine.render(t), engine.setMode('learning')));
  probe('view', () => (engine.setView('runway'), engine.render(t), engine.setView('classic')));
  engine.dispose();
  return { before, after, modules, steps };
}

export async function offlineMetronomeCheck(scale = 1, rate = 48000) {
  const beats: { t: number; beat: number }[] = [];
  let t = 1;
  for (let bar = 1; bar <= 8; bar++)
    for (let k = 1; k <= 4; k++) {
      beats.push({ t, beat: k });
      t += bar <= 4 ? 0.6 : 60 / 140;
    }
  const clock = new PracticeClock({ now: () => 0 });
  clock.start(beats[0].t, 0, scale);
  const clicks = metronomeClicks(beats, clock, beats[0].t, beats[beats.length - 1].t, 0, -100);
  const dur = clicks[clicks.length - 1].at + 0.5;
  const buf = await Tone.Offline(() => {
    const s = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 } }).toDestination();
    s.volume.value = -10;
    for (const c of clicks) s.triggerAttackRelease(c.accent ? 'A5' : 'E5', 0.05, c.at);
  }, dur, 1, rate);
  const data = buf.getChannelData(0);
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const thr = peak * 0.02;
  const errorsMs = clicks.map((c) => {
    const from = Math.max(0, Math.floor((c.at - 0.005) * rate));
    const to = Math.min(data.length, Math.ceil((c.at + 0.02) * rate));
    for (let i = from; i < to; i++) if (Math.abs(data[i]) >= thr) return (i / rate - c.at) * 1000;
    return Infinity;
  });
  // the grid itself: every click must sit on its beat (song gap / tempo scale)
  const gridMs = clicks.slice(1).map((c, i) => Math.abs((c.at - clicks[i].at) - (c.song - clicks[i].song) / scale) * 1000);
  const abs = errorsMs.map(Math.abs).sort((a, b) => a - b);
  return { scale, rate, clicks: clicks.length, maxOnsetErrorMs: abs[abs.length - 1], p95OnsetErrorMs: abs[Math.floor(abs.length * 0.95)], maxGridErrorMs: Math.max(...gridMs) };
}

/**
 * Hardware test bench for the F0 spikes the owner runs by hand (docs/OWNER_TEST_GUIDE.md):
 *   S1  MIDI monitor: devices, hot-plug log, note events with their timestamps
 *   S2  latency flash: the screen flashes on every key-down, to film at 240 fps
 *   S3  click generator: 1,000 clicks scheduled on the audio clock, for a loopback recording
 */
export default function Lab() {
  const [tab, setTab] = useState<Tab>('s1');
  const [devices, setDevices] = useState<MidiDevice[]>([]);
  const [midiOk, setMidiOk] = useState<boolean | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [events, setEvents] = useState<InputEvent[]>([]);
  const [flash, setFlash] = useState(0);
  const [sound, setSound] = useState(false);
  const [clicks, setClicks] = useState<{ state: 'idle' | 'running' | 'done'; done: number }>({ state: 'idle', done: 0 });
  const synth = useRef<Tone.Synth | null>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const soundRef = useRef(sound);
  soundRef.current = sound;

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      const w = window as unknown as { __labOfflineMetronome: typeof offlineMetronomeCheck; __labEngineContract: typeof engineModuleContract };
      w.__labOfflineMetronome = offlineMetronomeCheck;
      w.__labEngineContract = engineModuleContract;
    }
  }, []);

  useEffect(() => {
    const a = new WebMidiAdapter();
    const stamp = () => new Date().toLocaleTimeString();
    const off = a.onDevicesChanged((d) => {
      setDevices(d);
      setLog((l) => [`${stamp()}  devices: ${d.map((x) => x.name).join(', ') || 'none'}`, ...l].slice(0, 50));
    });
    a.addListener((e) => {
      setEvents((ev) => [e, ...ev].slice(0, 200));
      if (e.kind === 'on') {
        if (tabRef.current === 's2') setFlash((f) => f + 1);
        if (soundRef.current) {
          synth.current ??= new Tone.Synth({ envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.02 } }).toDestination();
          synth.current.triggerAttackRelease('C6', 0.05, Tone.now());
        }
      }
    });
    void a.init().then(setMidiOk);
    const key = (ev: KeyboardEvent) => {
      if (tabRef.current === 's2' && !ev.repeat) setFlash((f) => f + 1);
    };
    window.addEventListener('keydown', key);
    return () => {
      off();
      window.removeEventListener('keydown', key);
    };
  }, []);

  // monotonic timestamps check for S1 (newest first in the list)
  const ons = events.slice().reverse();
  const monotonic = ons.every((e, i) => i === 0 || e.hostTime >= ons[i - 1].hostTime);
  const gaps = ons.slice(1).map((e, i) => e.hostTime - ons[i].hostTime);

  const runClicks = async () => {
    await Tone.start();
    const s = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.0005, decay: 0.012, sustain: 0, release: 0.005 } }).toDestination();
    s.volume.value = -6;
    const N = 1000;
    const interval = 0.25;
    const t0 = Tone.now() + 1;
    for (let i = 0; i < N; i++) s.triggerAttackRelease('A5', 0.01, t0 + i * interval);
    setClicks({ state: 'running', done: 0 });
    const started = performance.now();
    const timer = setInterval(() => {
      const done = Math.min(N, Math.floor((performance.now() - started - 1000) / (interval * 1000)) + 1);
      setClicks({ state: done >= N ? 'done' : 'running', done: Math.max(0, done) });
      if (done >= N) {
        clearInterval(timer);
        setTimeout(() => s.dispose(), 1000);
      }
    }, 250);
  };

  return (
    <div className="lab">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/learn" className="ghost">
            ← Learn
          </Link>
        </nav>
        <div className="learn-title">
          <strong>Hardware test bench</strong>
          <span>F0 spikes S1–S3 · see docs/OWNER_TEST_GUIDE.md</span>
        </div>
      </header>
      <div className="mode-tabs lab-tabs" role="tablist">
        {(['s1', 's2', 's3'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 's1' ? 'S1 · MIDI monitor' : t === 's2' ? 'S2 · Latency flash' : 'S3 · Click generator'}
          </button>
        ))}
      </div>

      {tab === 's1' && (
        <main className="lab-main">
          <section className="card">
            <h3>Web MIDI</h3>
            <p data-testid="lab-midi">
              {midiOk === null ? 'Asking for MIDI access…' : midiOk ? `MIDI access granted · ${devices.length} input${devices.length === 1 ? '' : 's'}: ${devices.map((d) => d.name).join(', ') || 'none'}` : window.isSecureContext ? 'No MIDI access (browser without Web MIDI, or permission denied)' : 'Web MIDI needs https or localhost'}
            </p>
            <p>
              Timestamps monotonic: <b data-testid="lab-monotonic">{events.length < 2 ? '–' : monotonic ? 'yes' : 'NO'}</b> · events: {events.length}
              {gaps.length ? ` · smallest gap ${Math.min(...gaps).toFixed(2)} ms` : ''}
            </p>
          </section>
          <section className="card">
            <h3>Hot-plug log</h3>
            <ul className="lab-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
          <section className="card">
            <h3>Note events (newest first)</h3>
            <table className="attempts">
              <thead>
                <tr>
                  <th>kind</th>
                  <th>pitch</th>
                  <th>velocity</th>
                  <th>timeStamp (ms)</th>
                  <th>device</th>
                </tr>
              </thead>
              <tbody>
                {events.slice(0, 40).map((e, i) => (
                  <tr key={i}>
                    <td>{e.kind}</td>
                    <td>{e.pitch}</td>
                    <td>{e.velocity}</td>
                    <td>{e.hostTime.toFixed(2)}</td>
                    <td>{devices.find((d) => d.id === e.deviceId)?.name ?? e.deviceId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </main>
      )}

      {tab === 's2' && (
        <main className="lab-main">
          <p className="hint">
            Film the keyboard and this panel together at 240 fps. Each key-down (MIDI keyboard, or a computer key for the keyboard path) flashes the panel for exactly one frame
            change. Count frames from the key reaching the bottom to the panel turning white. <label className="check"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> also click on each press (input-to-sound path)</label>
          </p>
          <div key={flash} className={`flash-panel ${flash ? 'hit' : ''}`} data-testid="flash-panel">
            <span>{flash} presses</span>
          </div>
        </main>
      )}

      {tab === 's3' && (
        <main className="lab-main">
          <section className="card">
            <h3>1,000 clicks, every 250 ms (≈ 4 min 10 s)</h3>
            <p>
              Scheduled on the Web Audio clock exactly like the metronome and count-in. Record the computer&apos;s own output with a loopback cable or &quot;Stereo Mix&quot;, save it as WAV, then run{' '}
              <code>node scripts/analyze-clicks.mjs recording.wav --out evidence/phase-0/s3-jitter.json</code>.
            </p>
            <div className="row-btns">
              <button className="primary" onClick={() => void runClicks()} disabled={clicks.state === 'running'}>
                {clicks.state === 'running' ? 'Playing…' : 'Start clicks'}
              </button>
            </div>
            <p data-testid="lab-clicks">{clicks.state === 'idle' ? 'Start recording first, then press Start.' : `${clicks.done} / 1000 clicks${clicks.state === 'done' ? ' · done, stop the recording' : ''}`}</p>
          </section>
        </main>
      )}
    </div>
  );
}
