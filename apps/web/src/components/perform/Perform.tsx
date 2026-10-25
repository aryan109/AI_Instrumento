'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Engine, ThemeId, ViewMode } from '@keysutra/engine';
import type { PianoChain } from '@keysutra/audio';
import { WebMidiAdapter, PerformanceRecorder, type InputEvent } from '@keysutra/learning-engine';
import { LANE_NOTE, laneOf, writeMultiTrackSmf, writeSmf, type WrittenNote } from '@keysutra/music-core';
import { guitarPosition, renderDrums, renderGuitar, type DrumLane, type DrumViewNote, type GuitarViewNote } from '@keysutra/engine';
import { INSTRUMENT_LABELS, type ViewInstrument } from '../instruments/model';
import DrumPads from '../instruments/DrumPads';
import { openLibraryStore } from '@keysutra/storage';
import { VirtualPiano } from '@keysutra/ui';
import ExportPanel, { type ExportSource } from '../ExportPanel';
import type { Aspect } from '../Stage';
import { importMidi } from '../learn/songs';
import { track } from '../metrics/track';
import { shouldReduceMotion, useReducedMotion } from '../motion';

const QWERTY: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };
const LO = 36;
const HI = 96;

type LiveEvent = { id: number; pitch: number; velocity: number; t0: number; t1: number };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Live Performance mode (plan P4.4 + P4.5): play a MIDI keyboard (or the on-screen / computer keys)
 * and the light comes from what you play — no song needed. Record a take, keep it as a song, and
 * export it as a video through the same deterministic exporter.
 */
export default function Perform() {
  const host = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const chainRef = useRef<PianoChain | null>(null);
  const events = useRef<LiveEvent[]>([]);
  const held = useRef(new Map<number, LiveEvent>());
  const nextId = useRef(1);
  const recorder = useRef<PerformanceRecorder | null>(null);
  const [view, setView] = useState<ViewMode>('runway');
  const [theme, setTheme] = useState<ThemeId>('synthwave');
  const [sound, setSound] = useState(true);
  const [showPiano, setShowPiano] = useState(true);
  const [hud, setHud] = useState({ fps: 0, quality: 'high', keys: 0 });
  const [midi, setMidi] = useState('Connecting MIDI…');
  const [rec, setRec] = useState<{ state: 'idle' | 'recording' | 'saved'; notes: number; secs: number; id?: string; title?: string; base64?: string }>({ state: 'idle', notes: 0, secs: 0 });
  const [quantize, setQuantize] = useState(0);
  const [aspect, setAspect] = useState<Aspect>('9:16');
  // what you play: the piano, a MIDI guitar or an e-drum kit (its own view and sound)
  const [instrument, setInstrument] = useState<ViewInstrument>('piano');
  const instrumentRef = useRef<ViewInstrument>('piano');
  instrumentRef.current = instrument;
  const overlay = useRef<HTMLCanvasElement>(null);
  const pianoChain = useRef<PianoChain | null>(null);
  const voices = useRef<Partial<Record<'guitar' | 'drums', PianoChain>>>({});
  const reduced = useReducedMotion();
  useEffect(() => engineRef.current?.setReducedMotion(reduced), [reduced]);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  // ------------------------------------------------------------------ engine + render loop
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let raf = 0;
    void Promise.all([import('@keysutra/engine'), import('@keysutra/audio')]).then(([E, A]) => {
      if (disposed) return;
      const canvas = document.createElement('canvas');
      el.appendChild(canvas);
      const engine = E.createEngine(canvas, { width: el.clientWidth, height: el.clientHeight, pixelRatio: Math.min(2, devicePixelRatio), view: 'runway', theme: 'synthwave', keyLabels: 'none', mode: 'performance' });
      engine.load(E.liveStageTimeline(LO, HI));
      engine.setGuides({ notesVisible: false, autoKeys: false, title: false });
      engine.setReducedMotion(shouldReduceMotion());
      engineRef.current = engine;
      chainRef.current = A.createPianoChain();
      pianoChain.current = chainRef.current;
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __perform: unknown }).__perform = { engine, press, release, events, library: openLibraryStore() };
      const quality = new E.AdaptiveQuality(1000 / 60);
      let last = performance.now();
      let frames = 0;
      let fpsAt = last;
      const loop = () => {
        const now = performance.now();
        const dt = now - last;
        last = now;
        // only recent events are kept: the energy of an old note has long faded
        events.current = events.current.filter((e) => e.t1 === Infinity || now / 1000 - e.t1 < 2.5);
        engine.setLiveOverlay({ now: now / 1000, pressed: new Map([...held.current.keys()].map((p) => [p, true])), hints: [], pulses: [], energy: events.current });
        engine.render(now / 1000);
        if (quality.sample(now / 1000, dt)) {
          engine.setRenderScale(quality.current.scale);
          engine.setModuleSettings('energy', { aura: quality.current.aura });
        }
        frames++;
        if (now - fpsAt > 500) {
          setHud({ fps: Math.round((frames * 1000) / (now - fpsAt)), quality: quality.current.name, keys: held.current.size });
          frames = 0;
          fpsAt = now;
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    const ro = new ResizeObserver(() => engineRef.current?.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      engineRef.current?.dispose();
      pianoChain.current?.dispose();
      for (const v of Object.values(voices.current)) v?.dispose();
      el.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => engineRef.current?.setView(view), [view]);

  // the instrument's sound, and its view drawn from the live notes (a pure function of the clock)
  useEffect(() => {
    let raf = 0;
    let stop = false;
    void import('@keysutra/audio').then(({ createInstrumentChain }) => {
      if (stop) return;
      chainRef.current = instrument === 'piano' ? pianoChain.current : (voices.current[instrument] ??= createInstrumentChain(instrument));
    });
    if (instrument === 'piano')
      return () => {
        stop = true;
      };
    const canvas = overlay.current!;
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const now = performance.now() / 1000;
      const live = { now, pressed: new Map([...held.current.keys()].map((p) => [p, true])), hints: [], pulses: [] };
      if (instrument === 'guitar') {
        const notes: GuitarViewNote[] = events.current.flatMap((e) => {
          const at = guitarPosition(e.pitch);
          return at ? [{ id: e.id, start: e.t0, end: e.t1 === Infinity ? now + 0.05 : e.t1, pitch: e.pitch, velocity: e.velocity, ...at }] : [];
        });
        renderGuitar(ctx, w, h, notes, now, live, { lookahead: 3, reducedMotion: shouldReduceMotion() });
      } else {
        const notes: DrumViewNote[] = events.current.flatMap((e) => {
          const lane = laneOf(e.pitch);
          return lane ? [{ id: e.id, start: e.t0, pitch: e.pitch, velocity: e.velocity, lane: lane as DrumLane }] : [];
        });
        const lanes: DrumLane[] = ['hatClosed', 'crash', 'snare', 'tomHigh', 'tomMid', 'tomLow', 'ride'];
        const pressedLanes = new Map<DrumLane, boolean>();
        for (const p of held.current.keys()) {
          const l = laneOf(p);
          if (l) pressedLanes.set(l as DrumLane, true);
        }
        renderDrums(ctx, w, h, notes, now, live, { lanes, pressedLanes, reducedMotion: shouldReduceMotion() });
      }
      (window as unknown as { __performView?: unknown }).__performView = { instrument, notes: events.current.length };
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [instrument]);
  useEffect(() => engineRef.current?.setTheme(theme), [theme]);

  // ------------------------------------------------------------------ input
  const press = useCallback((raw: number, velocity = 100, hostMs = performance.now()) => {
    // an e-kit: any snare note is the snare, any hi-hat note the hi-hat
    const lane = instrumentRef.current === 'drums' ? laneOf(raw) : null;
    const pitch = lane ? LANE_NOTE[lane] : raw;
    if (held.current.has(pitch)) return;
    const e: LiveEvent = { id: nextId.current++, pitch, velocity, t0: hostMs / 1000, t1: Infinity };
    held.current.set(pitch, e);
    events.current.push(e);
    recorder.current?.noteOn(pitch, velocity, hostMs);
    const chain = chainRef.current;
    if (soundRef.current && chain?.sampler.loaded) {
      void import('tone').then((Tone) => {
        if (Tone.getContext().state !== 'running') void Tone.start();
        chain.sampler.triggerAttack(440 * 2 ** ((pitch - 69) / 12), Tone.now(), (velocity / 127) ** 1.35 * 0.95 + 0.05);
      });
    }
  }, []);
  const release = useCallback((raw: number, hostMs = performance.now()) => {
    const lane = instrumentRef.current === 'drums' ? laneOf(raw) : null;
    const pitch = lane ? LANE_NOTE[lane] : raw;
    const e = held.current.get(pitch);
    if (!e) return;
    e.t1 = hostMs / 1000;
    held.current.delete(pitch);
    recorder.current?.noteOff(pitch, hostMs);
    const chain = chainRef.current;
    if (chain?.sampler.loaded) void import('tone').then((Tone) => chain.sampler.triggerRelease(440 * 2 ** ((pitch - 69) / 12), Tone.now()));
  }, []);

  useEffect(() => {
    const a = new WebMidiAdapter();
    const l = (e: InputEvent) => (e.kind === 'on' ? press(e.pitch, e.velocity, e.hostTime) : release(e.pitch, e.hostTime));
    a.addListener(l);
    const off = a.onDevicesChanged((d) => setMidi(d.length ? `MIDI: ${d.map((x) => x.name).join(', ')}` : 'No MIDI keyboard connected'));
    void a.init().then((ok) => !ok && setMidi(window.isSecureContext ? 'No MIDI access — use the on-screen piano or keys A–K' : 'MIDI needs https or localhost'));
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || (ev.target as HTMLElement).tagName === 'INPUT') return;
      const k = QWERTY[ev.key.toLowerCase()];
      if (k !== undefined) press(60 + k, 96);
    };
    const up = (ev: KeyboardEvent) => {
      const k = QWERTY[ev.key.toLowerCase()];
      if (k !== undefined) release(60 + k);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      a.removeListener(l);
      off();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [press, release]);

  // ------------------------------------------------------------------ recording (P4.5)
  const startRec = () => {
    recorder.current = new PerformanceRecorder();
    setRec({ state: 'recording', notes: 0, secs: 0 });
  };
  useEffect(() => {
    if (rec.state !== 'recording') return;
    const started = performance.now();
    const t = setInterval(() => setRec((r) => ({ ...r, notes: recorder.current?.noteCount ?? 0, secs: Math.round((performance.now() - started) / 1000) })), 500);
    return () => clearInterval(t);
  }, [rec.state]);
  const stopRec = async () => {
    const r = recorder.current;
    recorder.current = null;
    if (!r) return;
    const notes: WrittenNote[] = r.stop(performance.now());
    if (!notes.length) return setRec({ state: 'idle', notes: 0, secs: 0 });
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
    const name = `performance_${stamp}.mid`;
    const inst = instrumentRef.current;
    const ppq = 960;
    const snap = (sec: number) => {
      const tick = Math.round(sec * ppq * 2); // 120 BPM: 2 beats a second
      const step = quantize ? ppq / quantize : 1;
      return Math.round(tick / step) * step;
    };
    // a guitar take is a guitar track (GM 26), a drum take a channel-10 kit, so both come back as that instrument
    const bytes =
      inst === 'piano'
        ? writeSmf(notes, { bpm: 120, quantize, trackName: 'Performance' })
        : writeMultiTrackSmf({
            ppq,
            tempos: [{ tick: 0, usPerBeat: 500000 }],
            timeSig: [4, 4],
            title: 'Performance',
            tracks: [{ name: inst === 'drums' ? 'Drums' : 'Guitar', channel: inst === 'drums' ? 9 : 0, program: inst === 'drums' ? null : 25, notes: notes.map((n) => ({ tick: snap(n.start), dur: Math.max(1, snap(n.end) - snap(n.start)), pitch: n.pitch, velocity: n.velocity })) }],
          });
    const song = await importMidi(new File([new Uint8Array(bytes)], name, { type: 'audio/midi' }), openLibraryStore(), 'userPerformance');
    setRec({ state: 'saved', notes: notes.length, secs: Math.round(notes[notes.length - 1].end), id: song.id, title: song.title, base64: toBase64(bytes) });
    track({ type: 'performance_session', songId: song.id, seconds: Math.round(notes[notes.length - 1].end), notes: notes.length });
  };

  const source: ExportSource | null = rec.base64 && rec.title ? { kind: 'bytes', title: rec.title, base64: rec.base64 } : null;

  return (
    <div className="perform">
      <div ref={host} className="perform-stage" data-testid="perform-stage" />
      {instrument !== 'piano' && <canvas ref={overlay} className={`perform-overlay${showPiano ? ' above-input' : ''}`} data-testid={`perform-${instrument}`} role="img" aria-label={`${INSTRUMENT_LABELS[instrument]} view of what you play`} />}
      <header className="perform-bar">
        <nav className="learn-nav">
          <Link href="/" className="ghost">
            ← Studio
          </Link>
          <Link href="/learn" className="ghost">
            Learn
          </Link>
        </nav>
        <span className="perform-hud" data-testid="perform-hud">
          {midi} · {hud.fps} fps · quality {hud.quality} · {hud.keys} held
        </span>
        <select value={instrument} onChange={(e) => setInstrument(e.target.value as ViewInstrument)} aria-label="Instrument" data-testid="perform-instrument">
          <option value="piano">Piano</option>
          <option value="guitar">Guitar (MIDI guitar)</option>
          <option value="drums">Drums (e-drum kit)</option>
        </select>
        <select value={view} onChange={(e) => setView(e.target.value as ViewMode)} aria-label="View" disabled={instrument !== 'piano'}>
          <option value="runway">Runway</option>
          <option value="classic">Classic</option>
          <option value="topdown">Top-down</option>
          <option value="cinematic">Cinematic</option>
        </select>
        <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)} aria-label="Theme">
          <option value="synthwave">Synthwave</option>
          <option value="aurora">Aurora</option>
          <option value="royal-gold">Royal Gold</option>
          <option value="tiranga">Tiranga</option>
          <option value="mono">Mono</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> {INSTRUMENT_LABELS[instrument]} sound (off if your instrument makes its own)
        </label>
        <label className="check">
          <input type="checkbox" checked={showPiano} onChange={(e) => setShowPiano(e.target.checked)} /> On-screen piano
        </label>
        <button className="ghost" onClick={() => void host.current?.parentElement?.requestFullscreen?.()}>
          Full screen
        </button>
      </header>

      <aside className="perform-rec" aria-label="Record">
        {rec.state !== 'recording' ? (
          <button className="primary rec-btn" onClick={startRec} data-testid="rec-start">
            ● Record
          </button>
        ) : (
          <button className="primary rec-btn on" onClick={() => void stopRec()} data-testid="rec-stop">
            ■ Stop ({rec.notes} notes, {rec.secs} s)
          </button>
        )}
        <label className="row">
          Clean up timing
          <select value={quantize} onChange={(e) => setQuantize(Number(e.target.value))} disabled={rec.state === 'recording'} aria-label="Quantise">
            <option value={0}>Off (as played)</option>
            <option value={2}>To 8th notes</option>
            <option value={4}>To 16th notes</option>
          </select>
        </label>
        {rec.state === 'saved' && rec.id && (
          <div className="rec-saved" data-testid="rec-saved">
            <p>
              Saved “{rec.title}” ({rec.notes} notes) to your library.{' '}
              <Link href={`/learn?song=${encodeURIComponent(rec.id)}`}>Practise it</Link> ·{' '}
              <Link href={`/compose?song=${encodeURIComponent(rec.id)}`} data-testid="rec-compose">
                Compose chords, guitar and drums
              </Link>
            </p>
            <label className="row">
              Video shape
              <select value={aspect} onChange={(e) => setAspect(e.target.value as Aspect)} aria-label="Video shape">
                <option value="9:16">9:16 (Shorts / Reels)</option>
                <option value="1:1">1:1</option>
                <option value="16:9">16:9</option>
              </select>
            </label>
            <ExportPanel instruments={instrument === 'piano' ? ['piano', 'guitar'] : [instrument, 'piano']} source={source} selection="lead" theme={theme} labels="none" keyLabels="none" view={view} aspect={aspect} mode="performance" />
          </div>
        )}
      </aside>

      {showPiano && (
        <div className="perform-piano">
          {instrument === 'drums' ? (
            <DrumPads lanes={['hatClosed', 'hatOpen', 'crash', 'snare', 'tomHigh', 'tomMid', 'kick', 'tomLow', 'ride']} held={new Set(held.current.keys())} onHit={(p) => press(p, 100)} onRelease={(p) => release(p)} />
          ) : (
            <VirtualPiano pitchMin={instrument === 'guitar' ? 40 : 48} pitchMax={instrument === 'guitar' ? 76 : 84} activePitches={new Set(held.current.keys())} highlightedPitches={new Map()} labelMode="western" tonicPc={0} onNoteOn={(p, v) => press(p, v)} onNoteOff={(p) => release(p)} />
          )}
        </div>
      )}
    </div>
  );
}
