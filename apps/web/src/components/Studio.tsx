'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { LabelMode, Quality, ThemeId, ViewMode } from '@keysutra/engine';
import type { PerformancePlayer } from '@keysutra/audio';
import { assertTimeline, type Timeline } from '@keysutra/timeline-schema';
import type { Aspect } from './Stage';
import ExportPanel, { type ExportSource } from './ExportPanel';
import Link from 'next/link';
import { openLibraryStore } from '@keysutra/storage';
import { applyReview, keyName, type AnalysisReview, type LyricTrack, type SongAnalysis } from '@keysutra/music-core';
import Karaoke from './lyrics/Karaoke';
import { effectiveDrops, requestAnalysis } from './analysis/songAnalysis';
import { IMPORT_RIGHTS_NOTE } from './privacy/notes';

const Stage = dynamic(() => import('./Stage'), { ssr: false });

const THEME_SWATCHES: { id: ThemeId; label: string; colors: string[] }[] = [
  { id: 'aurora', label: 'Aurora', colors: ['#00f0ff', '#2f8bff', '#8a5cff', '#ff4fd8'] },
  { id: 'royal-gold', label: 'Royal Gold', colors: ['#ff9a1f', '#ffc94d', '#ffe9a3'] },
  { id: 'tiranga', label: 'Tiranga', colors: ['#ff8a1c', '#fff7ee', '#139a22'] },
  { id: 'synthwave', label: 'Synthwave', colors: ['#00f6ff', '#ff2bd6', '#ff7a00'] },
  { id: 'mono', label: 'Mono', colors: ['#cfe6ff', '#ffffff'] },
  { id: 'monsoon', label: 'Monsoon', colors: ['#5fe3d0', '#3fb6e6', '#7c9cff'] },
  { id: 'festival', label: 'Festival', colors: ['#ff7a00', '#ffb81c', '#ff4f8b'] },
];

const PACK_OPTIONS = [
  { id: '', label: 'No pack (theme as chosen)' },
  { id: 'cosmic-piano', label: 'Cosmic Piano' },
  { id: 'golden-stage', label: 'Golden Stage' },
  { id: 'minimal-studio', label: 'Minimal Studio' },
  { id: 'monsoon', label: 'Monsoon (rain)' },
  { id: 'festival', label: 'Festival (fireworks)' },
];

const VIEW_OPTIONS: { id: ViewMode; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'Notes fall down onto the keys' },
  { id: 'runway', label: 'Runway', hint: "Player's seat, notes glide toward the keys from the far front" },
  { id: 'topdown', label: 'Top-down', hint: "Bird's-eye view of the keyboard, notes travel down to the keys" },
  { id: 'cinematic', label: 'Cinematic', hint: 'Automatic camera shots (crane, orbit, side, macro) cut on phrases' },
];

const ROLE_LABEL: Record<string, string> = {
  PIANO_LEAD: 'Main Piano Lead',
  PIANO: 'Piano',
  GUITAR: 'Guitar',
  BASS: 'Bass',
  DRUMS: 'Drums',
  OTHER: 'Instrument',
};

const fmt = (s: number) => {
  const m = Math.floor(Math.max(0, s) / 60);
  const r = Math.max(0, s) - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
};

export default function Studio() {
  const [examples, setExamples] = useState<string[]>([]);
  const [source, setSource] = useState<ExportSource | null>(null);
  const [selection, setSelection] = useState<'lead' | 'all'>('lead');
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [theme, setTheme] = useState<ThemeId>('aurora');
  const [mode, setMode] = useState<'learning' | 'performance'>('learning');
  const [pack, setPack] = useState('');
  const [framing, setFraming] = useState<'full' | 'song' | 'follow'>('full');
  const [lyrics, setLyrics] = useState<LyricTrack | null>(null);
  const frameT = useRef(0);
  const [labels, setLabels] = useState<LabelMode>('none');
  const [keyLabels, setKeyLabels] = useState<LabelMode>('western');
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [view, setView] = useState<ViewMode>('classic');
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [quality, setQuality] = useState<Quality>('high');
  const [player, setPlayer] = useState<PerformancePlayer | null>(null);
  // song analysis (P5.3): shown here, reviewed in the timeline inspector; drops follow the review
  const [songAnalysis, setSongAnalysis] = useState<{ songId: string; analysis: SongAnalysis | null; review: AnalysisReview | null; markers: number[] } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [rate, setRate] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const timeRef = useRef<HTMLSpanElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const scrubbing = useRef(false);

  // audio player lives for the whole session
  useEffect(() => {
    let p: PerformancePlayer | null = null;
    void import('@keysutra/audio').then(({ PerformancePlayer }) => {
      p = new PerformancePlayer();
      p.onEnded = () => setPlaying(false);
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __player: PerformancePlayer }).__player = p;
      setPlayer(p);
    });
    return () => p?.dispose();
  }, []);

  useEffect(() => {
    fetch('/api/analyzer/examples')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Analyzer is not running on :8000'))))
      .then((list: { name: string }[]) => {
        const names = list.map((e) => e.name);
        setExamples(names);
        const preferred = names.find((n) => n.includes('piano_lead')) ?? names[0];
        if (preferred) setSource({ kind: 'example', name: preferred });
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  // (re)load the timeline whenever the source or part selection changes
  useEffect(() => {
    if (!source) return;
    const url =
      source.kind === 'example'
        ? `/api/analyzer/examples/${encodeURIComponent(source.name)}/timeline?selection=${selection}`
        : source.kind === 'upload'
          ? `/api/analyzer/scores/${source.id}/timeline?selection=${selection}`
          : null; // device-held songs are not opened in the Studio
    if (!url) return;
    setBusy(true);
    fetch(url)
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).detail ?? r.statusText))))
      .then((json) => {
        const tl = assertTimeline(json);
        if (source.kind === 'upload') tl.meta.title = source.title;
        setTimeline(tl);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  }, [source, selection]);

  useEffect(() => {
    if (!player || !timeline) return;
    player.load(timeline);
    setPlaying(false);
  }, [player, timeline]);

  const upload = useCallback(async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    setBusy(true);
    try {
      const r = await fetch('/api/analyzer/scores', { method: 'POST', body });
      const json = await r.json();
      if (!r.ok) throw new Error(json.detail ?? 'Upload failed');
      setSource({ kind: 'upload', id: json.id, title: json.timeline.meta.title, fileName: file.name });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const togglePlay = useCallback(async () => {
    if (!player) return;
    if (player.isPlaying) {
      player.pause();
      setPlaying(false);
    } else {
      setLoadingAudio(true);
      try {
        await player.play();
        setPlaying(true);
      } catch (e) {
        setError(`Audio failed: ${(e as Error).message}`);
      } finally {
        setLoadingAudio(false);
      }
    }
  }, [player]);

  const seekBy = useCallback(
    (d: number) => {
      if (!player || !timeline) return;
      const { trimStart, trimEnd } = timeline.meta;
      player.seek(Math.min(trimEnd, Math.max(trimStart, player.time + d)));
    },
    [player, timeline],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlay();
      } else if (e.code === 'ArrowRight') seekBy(5);
      else if (e.code === 'ArrowLeft') seekBy(-5);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, seekBy]);

  const onFrame = useCallback(
    (t: number) => {
      frameT.current = t;
      if (!timeline) return;
      const { trimStart, trimEnd } = timeline.meta;
      if (timeRef.current) timeRef.current.textContent = `${fmt(t - trimStart)} / ${fmt(trimEnd - trimStart)}`;
      if (scrubRef.current && !scrubbing.current) scrubRef.current.value = String(t);
    },
    [timeline],
  );

  useEffect(() => {
    setSongAnalysis(null);
    setLyrics(null);
    if (source?.kind !== 'example') return;
    const songId = `example:${source.name}`;
    const lib = openLibraryStore();
    let live = true;
    void lib.getLyrics<LyricTrack>(songId).then((l) => live && setLyrics(l ?? null));
    void (async () => {
      const [review, markers] = await Promise.all([lib.getAnalysisReview<AnalysisReview>(songId), lib.getDrops(songId)]);
      const analysis = await requestAnalysis(songId, lib).catch(() => null);
      if (live) setSongAnalysis({ songId, analysis, review: review ?? null, markers });
    })();
    return () => {
      live = false;
    };
  }, [source]);
  const drops = useMemo(
    () => (timeline && songAnalysis ? effectiveDrops(timeline, songAnalysis.markers, songAnalysis.analysis, songAnalysis.review) : undefined),
    [timeline, songAnalysis],
  );
  const stageTimeline = useMemo(() => (timeline && drops ? { ...timeline, drops } : timeline), [timeline, drops]);
  const reviewed = songAnalysis?.analysis ? applyReview(songAnalysis.analysis, songAnalysis.review ?? undefined) : null;

  const meta = timeline?.meta;

  return (
    <div
      className={`studio ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) void upload(f);
      }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          <span>
            AI <b>Instrumento</b>
          </span>
          <small>Studio</small>
        </div>
        <div className="now">
          {meta ? (
            <>
              <strong>{meta.title}</strong>
              <span>
                {meta.noteCount} notes · {Math.round(meta.bpm)} BPM · {meta.timeSig.join('/')}
                {meta.key ? ` · key ${meta.key}` : ''}
              </span>
            </>
          ) : (
            <span>{busy ? 'Analysing…' : 'Load a MIDI file to begin'}</span>
          )}
        </div>
        <div style={{ marginLeft: 'auto' }}>
          <Link href="/learn" className="primary learn-link" onClick={() => player?.pause()}>
            🎹 Learn this song
          </Link>
        </div>
      </header>

      <main className="main">
        <section className="viewport">
          <Stage
            timeline={stageTimeline}
            player={player}
            theme={theme}
            labels={labels}
            keyLabels={keyLabels}
            view={view}
            aspect={aspect}
            showSafeZone={showSafeZone}
            quality={quality}
            onFrame={onFrame}
            mode={pack ? 'performance' : mode}
            pack={pack || undefined}
            framing={framing}
            overlay={lyrics && stageTimeline ? <Karaoke track={lyrics} timeline={stageTimeline} getTime={() => frameT.current} /> : null}
          />
          {error && <div className="toast error">{error}</div>}
          {dragging && <div className="drop-hint">Drop a .mid file to analyse it</div>}

          <div className="transport">
            <button className="play" onClick={() => void togglePlay()} disabled={!timeline || loadingAudio} aria-label="Play or pause">
              {loadingAudio ? <span className="spinner" /> : playing ? '❚❚' : '▶'}
            </button>
            <button className="ghost" onClick={() => seekBy(-5)} disabled={!timeline} aria-label="Back 5 seconds">
              ↺ 5
            </button>
            <div className="scrub">
              <input
                ref={scrubRef}
                type="range"
                min={meta?.trimStart ?? 0}
                max={meta?.trimEnd ?? 1}
                step={0.01}
                defaultValue={meta?.trimStart ?? 0}
                disabled={!timeline}
                onPointerDown={() => (scrubbing.current = true)}
                onPointerUp={() => (scrubbing.current = false)}
                onChange={(e) => player?.seek(Number(e.target.value))}
                aria-label="Timeline"
              />
              {meta &&
                timeline!.phrases.map((p) => (
                  <i
                    key={p.id}
                    className="phrase-mark"
                    style={{ left: `${((p.start - meta.trimStart) / (meta.trimEnd - meta.trimStart)) * 100}%` }}
                  />
                ))}
            </div>
            <span ref={timeRef} className="time">
              0:00.0 / 0:00.0
            </span>
            <select
              value={rate}
              onChange={(e) => {
                const r = Number(e.target.value);
                setRate(r);
                player?.setRate(r);
              }}
              aria-label="Playback speed"
            >
              {[0.25, 0.5, 0.75, 1, 1.25, 1.5].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
        </section>

        <aside className="panel">
          <section>
            <h3>Score</h3>
            <select
              value={source?.kind === 'example' ? source.name : ''}
              aria-label="Song"
              onChange={(e) => setSource({ kind: 'example', name: e.target.value })}
            >
              {source?.kind === 'upload' && <option value="">{source.fileName}</option>}
              {examples.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <label className="upload" title={IMPORT_RIGHTS_NOTE}>
              <input type="file" accept=".mid,.midi" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              <span>Upload MIDI…</span>
            </label>
            <div className="seg">
              {(['lead', 'all'] as const).map((s) => (
                <button key={s} className={selection === s ? 'on' : ''} onClick={() => setSelection(s)}>
                  {s === 'lead' ? 'Piano lead' : 'All parts'}
                </button>
              ))}
            </div>
          </section>

          {timeline && (
            <section>
              <h3>Parts</h3>
              <ul className="parts">
                {timeline.parts.map((p) => (
                  <li key={p.id} className={p.included ? 'in' : ''}>
                    <div>
                      <strong>{p.name}</strong>
                      <span>
                        {ROLE_LABEL[p.role] ?? p.role} · {p.noteCount} notes
                        {p.trackIds.length > 1 ? ` · ${p.trackIds.length} tracks` : ''}
                      </span>
                    </div>
                    <meter min={-1} max={1.5} value={p.score} title={`score ${p.score}`} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3>View</h3>
            <div className="views">
              {VIEW_OPTIONS.map((v) => (
                <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)} title={v.hint}>
                  <span className={`view-icon ${v.id}`} aria-hidden />
                  {v.label}
                </button>
              ))}
            </div>
            <p className="hint">{VIEW_OPTIONS.find((v) => v.id === view)?.hint}</p>
          </section>

          {reviewed && songAnalysis && (
            <section data-testid="studio-analysis">
              <h3>Song analysis</h3>
              <p className="hint">
                {reviewed.key.value ? keyName(reviewed.key.value) : 'Key unclear'} ({reviewed.key.source === 'user' ? 'your choice' : `${Math.round(reviewed.key.confidence * 100)}% sure`}) · sections{' '}
                {(reviewed.sections.value ?? []).map((x) => x.label).join(' ')}
                {reviewed.sections.source === 'user' ? ' (reviewed)' : ''}
              </p>
              <p className="hint">
                Drop: {songAnalysis.markers.length ? 'your markers' : songAnalysis.review?.sections ? 'start of the big section (your sections)' : 'automatic'}
              </p>
              <Link className="ghost" href={`/debug/timeline?song=${encodeURIComponent(songAnalysis.songId)}`}>
                Review analysis
              </Link>
            </section>
          )}

          <section>
            <h3>Keyboard</h3>
            <select value={framing} onChange={(e) => setFraming(e.target.value as 'full' | 'song' | 'follow')} aria-label="Keyboard shown">
              <option value="full">All 88 keys</option>
              <option value="song">Whole song range</option>
              <option value="follow">Follow the notes (zooms)</option>
            </select>
            <p className="hint">Every key stays in frame at any shape (16:9, 9:16, 1:1). The Cinematic view directs its own shots.</p>
          </section>

          <section>
            <h3>Mode</h3>
            <div className="seg" role="tablist" aria-label="Mode">
              <button role="tab" aria-selected={mode === 'learning' && !pack} className={mode === 'learning' && !pack ? 'on' : ''} onClick={() => (setMode('learning'), setPack(''))} title="Incoming notes fall onto the keys">
                Learning
              </button>
              <button role="tab" aria-selected={mode === 'performance' || !!pack} className={mode === 'performance' || pack ? 'on' : ''} onClick={() => setMode('performance')} title="No incoming notes: light radiates from the keys">
                Performance
              </button>
            </div>
            <label className="row">
              Visual pack
              <select value={pack} onChange={(e) => setPack(e.target.value)} aria-label="Visual pack">
                {PACK_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section>
            <h3>Look</h3>
            <div className="swatches">
              {THEME_SWATCHES.map((s) => (
                <button key={s.id} className={theme === s.id ? 'on' : ''} onClick={() => setTheme(s.id)} title={s.label}>
                  <span style={{ background: `linear-gradient(135deg, ${s.colors.join(',')})` }} />
                  {s.label}
                </button>
              ))}
            </div>
            <label className="row">
              Note labels
              <select value={labels} onChange={(e) => setLabels(e.target.value as LabelMode)}>
                <option value="none">None</option>
                <option value="western">Western (C D E)</option>
                <option value="sargam">Sargam (Sa Re Ga)</option>
              </select>
            </label>
            <label className="row">
              Key labels
              <select value={keyLabels} onChange={(e) => setKeyLabels(e.target.value as LabelMode)}>
                <option value="none">None</option>
                <option value="western">Western (C4 D E)</option>
                <option value="sargam">Sargam (Sa Re Ga)</option>
              </select>
            </label>
            <label className="row">
              Format
              <select value={aspect} onChange={(e) => setAspect(e.target.value as Aspect)}>
                <option value="16:9">16:9 landscape</option>
                <option value="9:16">9:16 Shorts / Reels</option>
                <option value="1:1">1:1 square</option>
              </select>
            </label>
            {aspect === '9:16' && (
              <label className="check">
                <input type="checkbox" checked={showSafeZone} onChange={(e) => setShowSafeZone(e.target.checked)} />
                Show Shorts / Reels safe zone
              </label>
            )}
            <label className="row">
              Preview quality
              <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
          </section>

          <ExportPanel source={source} selection={selection} theme={theme} labels={labels} keyLabels={keyLabels} view={view} aspect={aspect} mode={pack ? 'performance' : mode} pack={pack || undefined} drops={drops} framing={framing} lyrics={lyrics ?? undefined} />
        </aside>
      </main>
    </div>
  );
}
