'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { LabelMode, ThemeId, ViewMode, GuideOptions } from '@keysutra/engine';
import type { PerformancePlayer, PianoChain } from '@keysutra/audio';
import { assertTimeline, type Timeline, type TimelineNote } from '@keysutra/timeline-schema';
import { buildSections, sectionNotes, WebMidiAdapter, type LoopCount, type InputEvent } from '@keysutra/learning-engine';
import { openResultsStore, type LearnMode, type LearnResult, type ResultsStore } from '@keysutra/storage';
import { VirtualPiano, type KeyHighlightState } from '@keysutra/ui';
import { ModeRunner, noteName, type RunnerUi } from './runner';
import SheetStrip, { type SheetNoteState } from './SheetStrip';
import ProgressTimeline from './ProgressTimeline';
import type { Frame } from './LearnStage';

const LearnStage = dynamic(() => import('./LearnStage'), { ssr: false });

type Song = { id: string; title: string; timeline: Timeline };

const MODES: { id: LearnMode; label: string; hint: string }[] = [
  { id: 'learn', label: '1 · Learn', hint: 'Watch and listen. The lights show which key to press, in order. You do not need to play.' },
  { id: 'practise', label: '2 · Practise', hint: 'The music waits for you. Press the glowing key to move to the next note.' },
  { id: 'test', label: '3 · Test', hint: 'No guide lights. Play from the sheet in time; every note is scored live.' },
];

const GUIDES: Record<LearnMode, GuideOptions> = {
  learn: { notesVisible: true, autoKeys: true, title: false },
  practise: { notesVisible: true, autoKeys: false, title: false },
  test: { notesVisible: false, autoKeys: false, title: false },
};

const LOOPS: LoopCount[] = [1, 3, 5, 'infinite'];
// computer keyboard: home row = white keys, top row = black keys, starting on the lowest C shown
const QWERTY: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };

const pctLabel = (x?: number) => (x === undefined ? '–' : `${Math.round(x * 100)}%`);

export default function LearnApp() {
  const [examples, setExamples] = useState<string[]>([]);
  const [song, setSong] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sectionIdx, setSectionIdx] = useState(0);
  const [mode, setMode] = useState<LearnMode>('learn');
  const [loops, setLoops] = useState<LoopCount>(3);
  const [tempo, setTempo] = useState(0.75);
  const [view, setView] = useState<ViewMode>('classic');
  const [theme, setTheme] = useState<ThemeId>('aurora');
  const [keyLabels, setKeyLabels] = useState<LabelMode>('western');
  const [noteLabels, setNoteLabels] = useState<LabelMode>('western');
  const [metronome, setMetronome] = useState(true);
  const [ui, setUi] = useState<RunnerUi | null>(null);
  const [history, setHistory] = useState<LearnResult[]>([]);
  const [lastResult, setLastResult] = useState<LearnResult | null>(null);
  const [midiStatus, setMidiStatus] = useState('Connecting MIDI…');
  const [held, setHeld] = useState<Map<number, boolean>>(new Map());

  const playerRef = useRef<PerformancePlayer | null>(null);
  const chainRef = useRef<PianoChain | null>(null);
  const runnerRef = useRef<ModeRunner | null>(null);
  const storeRef = useRef<ResultsStore | null>(null);

  const sections = useMemo(() => (song ? buildSections(song.timeline) : []), [song]);
  const section = sections[Math.min(sectionIdx, Math.max(0, sections.length - 1))];
  const notes = useMemo(() => (song && section ? sectionNotes(song.timeline, section) : []), [song, section]);
  const tonicPc = song?.timeline.meta.keyTonicPc ?? 0;
  const range = useMemo(() => {
    if (!notes.length) return { lo: 60, hi: 72 };
    const lo = Math.min(...notes.map((n) => n.pitch));
    const hi = Math.max(...notes.map((n) => n.pitch));
    const c = lo - (lo % 12);
    return { lo: c, hi: Math.max(c + 12, hi + (11 - (hi % 12))) };
  }, [notes]);

  // ------------------------------------------------------------------ boot: audio, store, examples
  useEffect(() => {
    storeRef.current = openResultsStore();
    let disposed = false;
    void import('@keysutra/audio').then(({ PerformancePlayer, createPianoChain }) => {
      if (disposed) return;
      playerRef.current = new PerformancePlayer();
      chainRef.current = createPianoChain();
    });
    fetch('/api/analyzer/examples')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Analyzer is not running (port 8000). Start it with npm run dev.'))))
      .then((list: { name: string }[]) => {
        const names = list.map((e) => e.name);
        setExamples(names);
        const first = names.find((n) => n.includes('piano_lead')) ?? names[0];
        if (first) void loadExample(first);
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      disposed = true;
      runnerRef.current?.dispose();
      playerRef.current?.dispose();
      chainRef.current?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadExample = useCallback(async (name: string) => {
    try {
      const r = await fetch(`/api/analyzer/examples/${encodeURIComponent(name)}/timeline?selection=lead`);
      if (!r.ok) throw new Error((await r.json()).detail ?? r.statusText);
      const tl = assertTimeline(await r.json());
      setSong({ id: `example:${name}`, title: tl.meta.title, timeline: tl });
      setSectionIdx(0);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const upload = useCallback(async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    try {
      const r = await fetch('/api/analyzer/scores?selection=lead', { method: 'POST', body });
      const json = await r.json();
      if (!r.ok) throw new Error(json.detail ?? 'Upload failed');
      const tl = assertTimeline(json.timeline);
      setSong({ id: `upload:${json.id}`, title: tl.meta.title, timeline: tl });
      setSectionIdx(0);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // history for this song
  const refreshHistory = useCallback(async () => {
    if (!song || !storeRef.current) return;
    setHistory(await storeRef.current.list(song.id));
  }, [song]);
  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    if (song) playerRef.current?.load(song.timeline);
  }, [song]);

  // ------------------------------------------------------------------ runner lifecycle
  const buildRunner = useCallback(() => {
    if (!song || !section || !playerRef.current) return null;
    runnerRef.current?.dispose();
    const runner = new ModeRunner({
      timeline: song.timeline,
      section,
      notes,
      mode,
      loops,
      tempo,
      metronome,
      player: playerRef.current,
      chain: chainRef.current,
      onUi: setUi,
      onFinish: (r) => {
        if (!storeRef.current) return;
        void storeRef.current.add({ ...r, songId: song.id, songTitle: song.title }).then((row) => {
          setLastResult(row);
          void refreshHistory();
        });
      },
    });
    runnerRef.current = runner;
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __learnRunner: ModeRunner }).__learnRunner = runner;
    return runner;
  }, [song, section, notes, mode, loops, tempo, metronome, refreshHistory]);

  // a fresh idle runner whenever the selection changes, so the stage shows the right section
  useEffect(() => {
    buildRunner();
    setUi(null);
    setLastResult(null);
  }, [buildRunner]);

  const start = useCallback(async () => {
    const r = buildRunner();
    setLastResult(null);
    await r?.start();
  }, [buildRunner]);

  const stop = useCallback(() => {
    runnerRef.current?.stop();
    buildRunner();
    setUi(null);
  }, [buildRunner]);

  // ------------------------------------------------------------------ input (MIDI, virtual, QWERTY)
  const onPress = useCallback((pitch: number, hostTime: number, velocity = 100) => {
    runnerRef.current?.press(pitch, hostTime, velocity);
    setHeld((m) => new Map(m).set(pitch, true));
  }, []);
  const onRelease = useCallback((pitch: number) => {
    runnerRef.current?.release(pitch);
    setHeld((m) => {
      const n = new Map(m);
      n.delete(pitch);
      return n;
    });
  }, []);

  useEffect(() => {
    const adapter = new WebMidiAdapter();
    const listener = (e: InputEvent) => (e.kind === 'on' ? onPress(e.pitch, e.hostTime, e.velocity) : onRelease(e.pitch));
    adapter.addListener(listener);
    void adapter.init().then((ok) => setMidiStatus(ok ? 'MIDI ready: play your keyboard' : 'No MIDI access (use the on-screen piano or keys A–K)'));
    return () => adapter.removeListener(listener);
  }, [onPress, onRelease]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (runnerRef.current?.running) stop();
        else void start();
        return;
      }
      const off = QWERTY[e.key.toLowerCase()];
      if (off !== undefined) onPress(range.lo + off, performance.now());
    };
    const up = (e: KeyboardEvent) => {
      const off = QWERTY[e.key.toLowerCase()];
      if (off !== undefined) onRelease(range.lo + off);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [onPress, onRelease, range.lo, start, stop]);

  // ------------------------------------------------------------------ rendering helpers
  const getFrame = useCallback((now: number): Frame => {
    const r = runnerRef.current;
    if (!r) return { t: section?.start ?? 0, live: null };
    return r.frame(now);
  }, [section]);

  const stateOf = useCallback(
    (n: TimelineNote): SheetNoteState => {
      if (!ui) return 'upcoming';
      if (ui.mode === 'test') {
        const o = ui.outcomes?.get(n.id);
        if (o === 'correct') return 'correct';
        if (o === 'early' || o === 'late') return 'close';
        if (o === 'missed') return 'missed';
        return Math.abs(n.start - ui.time) < 0.25 && ui.state === 'running' ? 'current' : 'upcoming';
      }
      if (ui.mode === 'practise') {
        if (n.start < ui.time - 1e-3) return 'correct';
        if (ui.awaiting.includes(n.pitch) && Math.abs(n.start - ui.time) < 0.05) return 'current';
        return 'upcoming';
      }
      return n.start <= ui.time && ui.state === 'running' ? 'correct' : 'upcoming';
    },
    [ui],
  );

  const pianoHighlights = useMemo(() => {
    const m = new Map<number, KeyHighlightState>();
    for (const p of ui?.awaiting ?? []) m.set(p, 'expected');
    for (const [p, ok] of held) m.set(p, ok ? 'correct' : 'wrong');
    const fb = ui?.lastFeedback;
    if (fb && !fb.ok && performance.now() - fb.at < 400) m.set(fb.pitch, 'wrong');
    return m;
  }, [ui, held]);

  const best = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of history) if (r.mode === 'test' && r.accuracy !== undefined) m.set(r.sectionIndex, Math.max(m.get(r.sectionIndex) ?? 0, r.accuracy));
    return m;
  }, [history]);
  const practised = useMemo(() => new Set(history.filter((r) => r.mode === 'practise').map((r) => r.sectionIndex)), [history]);
  const sectionHistory = history.filter((r) => r.sectionIndex === section?.index).slice(-6).reverse();
  const running = ui?.state === 'running' || ui?.state === 'countIn';
  const modeInfo = MODES.find((m) => m.id === mode)!;

  return (
    <div className="learn">
      <header className="learn-top">
        <Link href="/" className="ghost">← Studio</Link>
        <div className="learn-title">
          <strong>{song?.title ?? 'KeySutra Learn'}</strong>
          {song && (
            <span>
              {song.timeline.meta.noteCount} notes · {Math.round(song.timeline.meta.bpm)} BPM · {sections.length} sections
            </span>
          )}
        </div>
        <select value={song?.id.startsWith('example:') ? song.id.slice(8) : ''} onChange={(e) => void loadExample(e.target.value)} aria-label="Choose a song">
          {song?.id.startsWith('upload:') && <option value="">{song.title}</option>}
          {examples.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <label className="upload small">
          <input type="file" accept=".mid,.midi" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          <span>Upload MIDI</span>
        </label>
      </header>
      {error && <div className="toast error">{error}</div>}

      <div className="learn-body">
        <aside className="learn-sections" aria-label="Sections">
          <h3>Sections</h3>
          <ol>
            {sections.map((s) => (
              <li key={s.index}>
                <button className={s.index === section?.index ? 'on' : ''} onClick={() => setSectionIdx(s.index)} disabled={running}>
                  <span className="sec-name">{s.name}</span>
                  <span className="sec-meta">
                    Bars {s.startBar}–{s.endBar} · {s.noteCount} notes
                  </span>
                  <span className="sec-badges">
                    {practised.has(s.index) && <em className="badge ok" title="Practised">✓</em>}
                    {best.has(s.index) && <em className="badge">{pctLabel(best.get(s.index))}</em>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </aside>

        <main className="learn-main">
          <div className="mode-tabs" role="tablist">
            {MODES.map((m) => (
              <button key={m.id} role="tab" aria-selected={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)} disabled={running}>
                {m.label}
              </button>
            ))}
          </div>
          <p className="mode-hint">{modeInfo.hint}</p>

          <div className="learn-controls">
            <button className="play" onClick={() => (running ? stop() : void start())} disabled={!section} aria-label={running ? 'Stop' : 'Start'}>
              {running ? '■' : '▶'}
            </button>
            {mode !== 'test' && (
              <div className="seg" aria-label="Repeat count">
                {LOOPS.map((l) => (
                  <button key={String(l)} className={loops === l ? 'on' : ''} onClick={() => setLoops(l)} disabled={running}>
                    {l === 'infinite' ? '∞ loop' : `${l}×`}
                  </button>
                ))}
              </div>
            )}
            <label className="tempo">
              Tempo {Math.round(tempo * 100)}%
              <input type="range" min={0.25} max={1.25} step={0.05} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} disabled={running} />
              <small>{Math.round((song?.timeline.meta.bpm ?? 120) * tempo)} BPM</small>
            </label>
            {mode === 'test' && (
              <label className="check">
                <input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} disabled={running} /> Metronome
              </label>
            )}
            <span className="pass">
              {ui && ui.mode !== 'test' && (ui.state === 'running' || ui.state === 'finished') ? `Pass ${ui.pass}${ui.passes ? ` of ${ui.passes}` : ''}` : ''}
            </span>
          </div>

          <div className="stage-box">
            <LearnStage timeline={song?.timeline ?? null} theme={theme} view={view} noteLabels={mode === 'test' ? 'none' : noteLabels} keyLabels={keyLabels} guides={GUIDES[mode]} getFrame={getFrame} />
            {ui?.callout && <div className={`callout ${ui.state === 'countIn' ? 'count' : ''}`}>{ui.callout}</div>}
            {mode === 'test' && ui?.test && (
              <div className="live-score" aria-live="polite">
                <b className="ok">{ui.test.correct + ui.test.early + ui.test.late}</b> right · <b className="bad">{ui.test.wrong}</b> wrong · <b className="bad">{ui.test.missed}</b> missed
              </div>
            )}
          </div>

          <SheetStrip notes={notes} time={ui?.time ?? section?.start ?? 0} tonicPc={tonicPc} stateOf={stateOf} wrongPresses={mode === 'test' ? ui?.wrongPresses : []} showNames={noteLabels !== 'none'} />
          {mode !== 'learn' && <ProgressTimeline notes={notes} time={ui?.time ?? section?.start ?? 0} stateOf={stateOf} wrongPresses={mode === 'test' ? ui?.wrongPresses : []} />}

          <div className="piano-row">
            <VirtualPiano
              pitchMin={range.lo}
              pitchMax={range.hi}
              activePitches={new Set(held.keys())}
              highlightedPitches={pianoHighlights}
              labelMode={keyLabels}
              tonicPc={tonicPc}
              onNoteOn={(p, v) => onPress(p, performance.now(), v)}
              onNoteOff={onRelease}
            />
            <p className="input-hint">
              {midiStatus} · Computer keys: <kbd>A</kbd>–<kbd>K</kbd> = white keys from {noteName(range.lo, tonicPc)}, <kbd>W E T Y U</kbd> = black keys ·{' '}
              <kbd>Space</kbd> start/stop
            </p>
          </div>
        </main>

        <aside className="learn-side">
          <section>
            <h3>{mode === 'test' ? 'Score' : mode === 'practise' ? 'Practice' : 'Playback'}</h3>
            {mode === 'test' && (
              <dl className="stats">
                <dt>Accuracy</dt>
                <dd>{pctLabel(ui?.accuracy)}</dd>
                <dt>On time</dt>
                <dd>{pctLabel(ui?.timing)}</dd>
                <dt>Right</dt>
                <dd>{ui?.test ? ui.test.correct + ui.test.early + ui.test.late : 0} / {ui?.test?.total ?? notes.length}</dd>
                <dt>Early / late</dt>
                <dd>
                  {ui?.test?.early ?? 0} / {ui?.test?.late ?? 0}
                </dd>
                <dt>Wrong keys</dt>
                <dd>{ui?.test?.wrong ?? 0}</dd>
                <dt>Missed</dt>
                <dd>{ui?.test?.missed ?? 0}</dd>
              </dl>
            )}
            {mode === 'practise' && (
              <dl className="stats">
                <dt>Notes done</dt>
                <dd>
                  {ui?.practise?.groupsDone ?? 0} / {ui?.practise?.groupsTotal ?? '–'}
                </dd>
                <dt>First try</dt>
                <dd>{ui?.practise?.cleanGroups ?? 0}</dd>
                <dt>Wrong keys</dt>
                <dd>{ui?.practise?.wrongPresses ?? 0}</dd>
                <dt>Next</dt>
                <dd>{ui?.awaiting.length ? ui.awaiting.map((p) => noteName(p, tonicPc)).join(' + ') : '–'}</dd>
              </dl>
            )}
            {mode === 'learn' && (
              <dl className="stats">
                <dt>Section</dt>
                <dd>{section ? `${section.noteCount} notes, bars ${section.startBar}–${section.endBar}` : '–'}</dd>
                <dt>Repeats</dt>
                <dd>{loops === 'infinite' ? 'until you stop' : `${loops}×`}</dd>
              </dl>
            )}
            {lastResult && (
              <div className="result-card">
                <strong>{lastResult.mode === 'test' ? `Test: ${pctLabel(lastResult.accuracy)}` : lastResult.mode === 'practise' ? `Practised ${lastResult.cleanGroups}/${lastResult.groupsTotal} first try` : `Watched ${lastResult.loops}×`}</strong>
                <span>Saved on this device.</span>
                {section && section.index < sections.length - 1 && (
                  <button className="primary" onClick={() => setSectionIdx(section.index + 1)}>
                    Next section →
                  </button>
                )}
              </div>
            )}
          </section>

          <section>
            <h3>History · {section?.name}</h3>
            {sectionHistory.length === 0 ? (
              <p className="hint">No attempts yet.</p>
            ) : (
              <ul className="history">
                {sectionHistory.map((r) => (
                  <li key={r.id}>
                    <span>{r.mode}</span>
                    <span>{r.mode === 'test' ? pctLabel(r.accuracy) : r.mode === 'practise' ? `${r.cleanGroups}/${r.groupsTotal}` : `${r.loops}×`}</span>
                    <span>{Math.round(r.tempo * 100)}%</span>
                    <time>{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3>Look</h3>
            <label className="row">
              View
              <select value={view} onChange={(e) => setView(e.target.value as ViewMode)}>
                <option value="classic">Classic (falling)</option>
                <option value="runway">Runway (toward you)</option>
                <option value="topdown">Top-down</option>
              </select>
            </label>
            <label className="row">
              Theme
              <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)}>
                <option value="aurora">Aurora</option>
                <option value="royal-gold">Royal Gold</option>
                <option value="tiranga">Tiranga</option>
                <option value="synthwave">Synthwave</option>
                <option value="mono">Mono</option>
              </select>
            </label>
            <label className="row">
              Key names
              <select value={keyLabels} onChange={(e) => setKeyLabels(e.target.value as LabelMode)}>
                <option value="western">Western</option>
                <option value="sargam">Sargam</option>
                <option value="none">None</option>
              </select>
            </label>
            <label className="row">
              Note names
              <select value={noteLabels} onChange={(e) => setNoteLabels(e.target.value as LabelMode)}>
                <option value="western">Western</option>
                <option value="sargam">Sargam</option>
                <option value="none">None</option>
              </select>
            </label>
          </section>
        </aside>
      </div>
    </div>
  );
}
