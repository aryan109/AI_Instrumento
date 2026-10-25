'use client';

import { useEffect, useState } from 'react';
import type { LabelMode, ThemeId, ViewMode } from '@keysutra/engine';
import type { Aspect } from './Stage';
import type { LyricTrack } from '@keysutra/music-core';
import { LYRICS_RIGHTS_NOTE } from './lyrics/Karaoke';
import { track } from './metrics/track';
import { EXPORT_RIGHTS_NOTE } from './privacy/notes';
import { isDesktop } from './desktop/bridge';
import { buildPerformanceTimeline, instrumentTimeline } from '@keysutra/music-core';
import { assertTimeline, type Timeline } from '@keysutra/timeline-schema';
import { exampleBytes } from './learn/songs';
import { canExportInApp, exportInApp } from './export/inAppExport';

const SIZES: Record<string, Record<string, [number, number]>> = {
  '16:9': { '720p': [1280, 720], '1080p': [1920, 1080], '4k': [3840, 2160] },
  '9:16': { '720p': [720, 1280], '1080p': [1080, 1920], '4k': [2160, 3840] },
  '1:1': { '720p': [720, 720], '1080p': [1080, 1080], '4k': [2160, 2160] },
};

const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** the timeline to render in the page: from the song's MIDI file, with the app's own builder */
async function timelineFor(source: ExportSource, selection: 'lead' | 'all', instrument: 'piano' | 'guitar' | 'drums'): Promise<Timeline> {
  let bytes: Uint8Array | null = null;
  let name = 'song.mid';
  if (source.kind === 'example') {
    bytes = await exampleBytes(source.name);
    name = source.name;
  } else if (source.kind === 'bytes') {
    bytes = fromB64(source.base64);
    name = `${source.title}.mid`;
  } else {
    // an upload kept by the analyzer: its timeline comes from there
    const r = await fetch(`/api/analyzer/scores/${source.id}/timeline?selection=${selection}`);
    if (!r.ok) throw new Error('The analyzer is needed for this song.');
    return assertTimeline(await r.json());
  }
  if (!bytes) throw new Error('The MIDI file of this song is not available.');
  const tl = instrument === 'piano' ? buildPerformanceTimeline(bytes, name, selection) : instrumentTimeline(bytes, name, instrument);
  if (source.kind === 'bytes') tl.meta.title = source.title;
  return assertTimeline(tl);
}

export type ExportSource =
  | { kind: 'example'; name: string }
  | { kind: 'upload'; id: string; title: string; fileName: string }
  /** a song kept in the browser (e.g. a recorded performance): its MIDI bytes, base64 */
  | { kind: 'bytes'; title: string; base64: string };

interface Props {
  source: ExportSource | null;
  selection: 'lead' | 'all';
  theme: ThemeId;
  labels: LabelMode;
  keyLabels: LabelMode;
  view: ViewMode;
  aspect: Aspect;
  /** learning (incoming notes, default) or performance (light from the keys) */
  mode?: 'learning' | 'performance';
  /** visual pack id (P4.6) */
  pack?: string;
  /** drop points from markers or reviewed song sections (song seconds) */
  drops?: number[];
  /** keyboard shown in the video */
  framing?: 'full' | 'song' | 'follow';
  /** the song's lyric track, offered as a karaoke line in the video */
  lyrics?: LyricTrack;
  /** offer guitar / drum videos (the song has those parts, or a guitar can play its melody) */
  instruments?: ('piano' | 'guitar' | 'drums')[];
}

interface Progress {
  stage: string;
  frame?: number;
  frames?: number;
  fps?: number;
  file?: string;
  message?: string;
}

/** Starts an offline render job and streams its progress (Server-Sent Events). */
export default function ExportPanel({ source, selection, theme, labels, keyLabels, view, aspect, mode = 'learning', pack, drops, framing = 'full', lyrics, instruments = ['piano', 'guitar'] }: Props) {
  const [instrument, setInstrument] = useState<'piano' | 'guitar' | 'drums'>(instruments[0] ?? 'piano');
  const [withLyrics, setWithLyrics] = useState(false);
  const [res, setRes] = useState<'720p' | '1080p' | '4k'>('1080p');
  const [fps, setFps] = useState(60);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [running, setRunning] = useState(false);
  // known only in the browser (the server renders without them): set after mounting
  const [desktop, setDesktop] = useState(false);
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    setDesktop(isDesktop());
    setInApp(canExportInApp());
  }, []);
  const [local, setLocal] = useState<{ pct: number; stage: string; url?: string; name?: string; error?: string } | null>(null);

  /** render and encode in this page (desktop app; or the web app without its exporter) */
  const startInApp = async () => {
    if (!source) return;
    setRunning(true);
    setLocal({ pct: 0, stage: 'preparing' });
    try {
      const tl = await timelineFor(source, selection, instrument);
      const [w, h] = SIZES[aspect][res];
      const blob = await exportInApp({
        timeline: tl,
        width: w,
        height: h,
        fps,
        theme,
        view,
        labels,
        keyLabels,
        mode,
        framing,
        pack,
        onProgress: (stage, done, total) => setLocal({ pct: Math.round((done / Math.max(1, total)) * 100), stage }),
      });
      const name = `${tl.meta.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'song'}${instrument === 'piano' ? '' : `_${instrument}`}_${aspect.replace(':', 'x')}_${res}${fps}.mp4`;
      setLocal({ pct: 100, stage: 'done', url: URL.createObjectURL(blob), name });
      track({ type: 'export_completed', songId: source.kind === 'example' ? `example:${source.name}` : undefined, job: name, ok: true });
    } catch (e) {
      setLocal({ pct: 0, stage: 'error', error: (e as Error).message });
    } finally {
      setRunning(false);
    }
  };

  const start = async () => {
    if (!source) return;
    setRunning(true);
    setProgress({ stage: 'starting' });
    const job = `x-${Date.now().toString(36)}`;
    const songId = source.kind === 'example' ? `example:${source.name}` : undefined;
    track({ type: 'export_started', songId, job, aspect, mode });
    let ok = false;
    try {
      const r = await fetch('/api/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source, selection, theme, labels, keyLabels, view, aspect, res, fps, mode, pack, framing, instrument, drops: drops?.length ? drops : undefined, lyrics: lyrics && withLyrics ? lyrics : undefined }),
      });
      if (!r.ok || !r.body) throw new Error(await r.text());
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const events = buf.split('\n\n');
        buf = events.pop() ?? '';
        for (const ev of events) {
          const line = ev.split('\n').find((l) => l.startsWith('data: '));
          if (line) {
            const p = JSON.parse(line.slice(6)) as Progress;
            if (p.stage === 'done') ok = true;
            setProgress(p);
          }
        }
      }
    } catch (e) {
      setProgress({ stage: 'error', message: (e as Error).message });
    } finally {
      track({ type: 'export_completed', songId, job, ok });
      setRunning(false);
    }
  };

  const pct =
    progress?.frame !== undefined && progress.frames ? Math.round((progress.frame / progress.frames) * 100) : null;

  return (
    <section>
      <h3>Export video</h3>
      <div className="seg">
        {(['720p', '1080p', '4k'] as const).map((r) => (
          <button key={r} className={res === r ? 'on' : ''} onClick={() => setRes(r)}>
            {r.toUpperCase()}
          </button>
        ))}
      </div>
      {instruments.length > 1 && (
        <div className="seg" role="group" aria-label="Video of" data-testid="export-instrument">
          {instruments.map((i) => (
            <button key={i} className={instrument === i ? 'on' : ''} aria-pressed={instrument === i} onClick={() => setInstrument(i)}>
              {i === 'piano' ? 'Piano' : i === 'guitar' ? 'Guitar (tab)' : 'Drums'}
            </button>
          ))}
        </div>
      )}
      <div className="seg">
        {[30, 60].map((f) => (
          <button key={f} className={fps === f ? 'on' : ''} onClick={() => setFps(f)}>
            {f} fps
          </button>
        ))}
      </div>
      {lyrics && (
        <label className="check" title={LYRICS_RIGHTS_NOTE} data-testid="export-lyrics">
          <input type="checkbox" checked={withLyrics} onChange={(e) => setWithLyrics(e.target.checked)} /> Karaoke lyrics in the video
        </label>
      )}
      {lyrics && withLyrics && <p className="hint">{LYRICS_RIGHTS_NOTE}</p>}
      <p className="hint" data-testid="export-rights">{EXPORT_RIGHTS_NOTE}</p>
      {!desktop && (
        <button className="primary" disabled={!source || running} onClick={() => void start()}>
          {running ? 'Rendering…' : `Render ${aspect === '9:16' ? 'vertical' : aspect} MP4`}
        </button>
      )}
      {inApp && (
        <button className={desktop ? 'primary' : 'ghost'} disabled={!source || running} onClick={() => void startInApp()} data-testid="export-in-app">
          {desktop ? `Render ${aspect === '9:16' ? 'vertical' : aspect} MP4` : 'Make it in this browser (no server)'}
        </button>
      )}
      {local && (
        <div className={`export-status ${local.stage}`} data-testid="export-in-app-status">
          <div className="bar">
            <i style={{ width: `${local.pct}%` }} />
          </div>
          <span>{local.stage === 'error' ? local.error : local.stage === 'done' ? 'Finished' : `${local.stage} · ${local.pct}%`}</span>
          {local.url && local.name && (
            <a href={local.url} download={local.name}>
              Download {local.name}
            </a>
          )}
        </div>
      )}
      {progress && (
        <div className={`export-status ${progress.stage}`}>
          <div className="bar">
            <i style={{ width: `${progress.stage === 'done' ? 100 : pct ?? 0}%` }} />
          </div>
          <span>
            {progress.stage === 'error'
              ? progress.message
              : progress.stage === 'done'
                ? 'Finished'
                : pct !== null
                  ? `${progress.stage} · ${pct}%${progress.fps ? ` · ${progress.fps.toFixed(0)} fps` : ''}`
                  : progress.message ?? progress.stage}
          </span>
          {progress.stage === 'done' && progress.file && (
            <a href={`/api/export?file=${encodeURIComponent(progress.file)}`} download>
              Download {progress.file}
            </a>
          )}
        </div>
      )}
      <p className="hint">{desktop ? 'Rendered and encoded in the app: frame-exact, nothing is uploaded.' : 'Deterministic offline render: frame-exact, encoded with WebCodecs + FFmpeg.'}</p>
    </section>
  );
}
