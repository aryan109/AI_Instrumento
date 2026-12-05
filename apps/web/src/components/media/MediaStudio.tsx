'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MEDIA_MAX_BYTES,
  MEDIA_TYPES,
  addSegment,
  anchorAt,
  gridBeats,
  gridFromTaps,
  mediaTypeOf,
  removeSegment,
  segmentRanges,
  snapToGrid,
  tapTempo,
  toMediaTime,
  toSongTime,
  twoAnchors,
  waveformPeaks,
  type TapTempo,
} from '@keysutra/music-core';
import { openLibraryStore, type LibraryStore, type SavedMedia } from '@keysutra/storage';
import type { PerformancePlayer } from '@keysutra/audio';
import type { Timeline } from '@keysutra/timeline-schema';
import { listExamples, loadSong } from '../learn/songs';
import DraftNotes from './DraftNotes';
import Link from 'next/link';
import AppNav from '../nav/AppNav';

const BUCKETS = 1200;
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const newId = () => `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** decode any supported file with the browser's own decoder (no upload) */
async function decode(bytes: ArrayBuffer): Promise<{ duration: number; peaks: [number, number][] }> {
  const ctx = new OfflineAudioContext(1, 1, 44100);
  const buf = await ctx.decodeAudioData(bytes.slice(0));
  const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const w = waveformPeaks(channels, buf.sampleRate, BUCKETS);
  return { duration: w.duration, peaks: w.peaks.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]) };
}

/**
 * Audio / video import (plan C6.4): play a recording, see its waveform, mark sections, tap the
 * tempo to lay a beat grid, and align it to a MIDI song (offset and speed) to practise along.
 * Everything stays on this device. No notes are read from the audio (no scoring from audio).
 */
export default function MediaStudio() {
  const lib = useMemo<LibraryStore | null>(() => (typeof window === 'undefined' ? null : openLibraryStore()), []);
  const [items, setItems] = useState<SavedMedia[]>([]);
  const [media, setMedia] = useState<SavedMedia | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [taps, setTaps] = useState<number[]>([]);
  const [songs, setSongs] = useState<{ id: string; title: string }[]>([]);
  const [song, setSong] = useState<{ id: string; timeline: Timeline } | null>(null);
  const [along, setAlong] = useState(false);
  const [now, setNow] = useState(0);
  const el = useRef<HTMLMediaElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<PerformancePlayer | null>(null);

  const refresh = useCallback(async () => lib && setItems(await lib.listMedia()), [lib]);
  useEffect(() => {
    void refresh();
    if (!lib) return;
    void (async () => {
      const ex = await listExamples().catch(() => [] as string[]);
      const mine = (await lib.listSongs()).map((s) => ({ id: s.id, title: s.title }));
      setSongs([...ex.map((n) => ({ id: `example:${n}`, title: `${n} (example)` })), ...mine]);
    })();
    void import('@keysutra/audio').then(({ PerformancePlayer }) => (player.current = new PerformancePlayer()));
    return () => player.current?.dispose();
  }, [lib, refresh]);

  const persist = useCallback(
    (next: SavedMedia) => {
      const m = { ...next, updatedAt: Date.now() };
      setMedia(m);
      void lib?.saveMedia(m).then(refresh);
    },
    [lib, refresh],
  );

  const open = useCallback(
    async (m: SavedMedia) => {
      if (!lib) return;
      setError(null);
      setTaps([]);
      setAlong(false);
      const bytes = await lib.getMediaBytes(m.id);
      if (!bytes) return setError('The file of this recording is missing on this device.');
      setUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(new Blob([bytes], { type: m.type }));
      });
      setMedia(m);
      setSong(null);
      if (m.alignment) {
        const s = await loadSong(m.alignment.songId, lib).catch(() => null);
        if (s) setSong({ id: s.id, timeline: s.timeline });
      }
    },
    [lib],
  );

  const importFile = async (file: File) => {
    if (!lib) return;
    setError(null);
    const type = mediaTypeOf(file.name, file.type);
    if (!type) return setError('This file type is not supported. Use MP3, WAV, M4A or MP4.');
    if (file.size > MEDIA_MAX_BYTES) return setError('This file is larger than 300 MB.');
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const { duration, peaks } = await decode(bytes);
      const m: SavedMedia = { id: newId(), name: file.name, type, kind: MEDIA_TYPES[type].kind, size: file.size, addedAt: Date.now(), updatedAt: Date.now(), duration, peaks, segments: [] };
      await lib.saveMedia(m, bytes);
      await refresh();
      await open(m);
    } catch {
      setError('The browser could not decode this file.');
    } finally {
      setBusy(false);
    }
  };

  // playhead + "play the song along"
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = el.current?.currentTime ?? 0;
      setNow((prev) => (Math.abs(prev - t) > 0.03 ? t : prev));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const startAlong = useCallback(async () => {
    const p = player.current;
    const a = media?.alignment;
    const e = el.current;
    if (!p || !a || !song || !e) return;
    p.load(song.timeline);
    p.setRate(a.rate);
    p.seek(Math.max(0, toSongTime(a, e.currentTime)));
    await p.play();
    if (e.paused) await e.play().catch(() => undefined);
  }, [media, song]);
  useEffect(() => {
    if (!along) player.current?.pause();
  }, [along]);

  // draw the waveform, grid, segments, aligned song notes and the playhead
  useEffect(() => {
    const c = canvas.current;
    if (!c || !media) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * devicePixelRatio;
    c.height = h * devicePixelRatio;
    const g = c.getContext('2d')!;
    g.scale(devicePixelRatio, devicePixelRatio);
    g.clearRect(0, 0, w, h);
    const x = (t: number) => (t / media.duration) * w;
    g.fillStyle = 'rgba(89,216,255,0.55)';
    media.peaks.forEach(([lo, hi], i) => {
      const px = (i / media.peaks.length) * w;
      g.fillRect(px, h / 2 - hi * (h / 2 - 4), Math.max(1, w / media.peaks.length), Math.max(1, (hi - lo) * (h / 2 - 4)));
    });
    if (media.grid)
      for (const b of gridBeats(media.grid, media.duration)) {
        g.fillStyle = b.beat === 1 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)';
        g.fillRect(x(b.t), 0, 1, h);
      }
    if (media.alignment && song) {
      g.fillStyle = '#ffc459';
      for (const n of song.timeline.notes) {
        const mt = toMediaTime(media.alignment, n.start);
        if (mt >= 0 && mt <= media.duration) g.fillRect(x(mt) - 1, h - 10, 2, 8);
      }
    }
    for (const s of media.segments) {
      g.fillStyle = '#a77bff';
      g.fillRect(x(s.start) - 1, 0, 2, h);
      g.font = '11px sans-serif';
      g.fillText(s.label, x(s.start) + 4, 12);
    }
    g.fillStyle = '#fff';
    g.fillRect(x(now), 0, 2, h);
  }, [media, song, now]);

  const tt: TapTempo | null = useMemo(() => tapTempo(taps), [taps]);
  const tap = () => setTaps((t) => [...t.filter((x) => (el.current?.currentTime ?? 0) - x < 12), el.current?.currentTime ?? 0]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'KeyT') tap();
      if (e.code === 'KeyM' && media) persist({ ...media, segments: addSegment(media.segments, el.current?.currentTime ?? 0) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const chooseSong = async (id: string) => {
    if (!lib || !media) return;
    if (!id) {
      setSong(null);
      return persist({ ...media, alignment: undefined });
    }
    const s = await loadSong(id, lib).catch((e: Error) => (setError(e.message), null));
    if (!s) return;
    setSong({ id: s.id, timeline: s.timeline });
    persist({ ...media, alignment: { songId: s.id, offset: 0, rate: 1 } });
  };
  const firstNote = song ? Math.min(...song.timeline.notes.map((n) => n.start)) : 0;
  const lastNote = song ? Math.max(...song.timeline.notes.map((n) => n.start)) : 0;

  return (
    <div className="lessons media">
      <header className="learn-top">
        <AppNav />
        <div className="learn-title">
          <strong>Recordings</strong>
          <span>Audio or video of a song: waveform, sections, tap-tempo grid, align it to a MIDI song. Kept on this device.</span>
        </div>
      </header>
      <div className="lessons-body">
        <aside className="lessons-side">
          <label className="upload">
            {busy ? 'Reading the file…' : 'Import audio or video (MP3, WAV, M4A, MP4)'}
            <input type="file" accept=".mp3,.wav,.m4a,.aac,.mp4,audio/*,video/mp4" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} aria-label="Import audio or video" disabled={busy} />
          </label>
          <ul className="lesson-list" data-testid="media-list">
            {items.map((m) => (
              <li key={m.id}>
                <button className={media?.id === m.id ? 'on' : ''} onClick={() => void open(m)}>
                  <b>{m.name}</b>
                  <small>
                    {MEDIA_TYPES[m.type]?.label ?? m.type} · {fmt(m.duration)}
                    {m.alignment ? ' · aligned' : ''}
                  </small>
                </button>
              </li>
            ))}
            {!items.length && <li className="hint">No recordings yet.</li>}
          </ul>
        </aside>
        <main className="lessons-main">
          {error && <p className="toast-inline error">{error}</p>}
          {!media && (
            <section className="ks-empty" data-testid="media-empty">
              <span className="ks-empty-icon" aria-hidden>
                ♫
              </span>
              <h2>Import audio or video</h2>
              <p className="hint">Import a recording on the left. Nothing is uploaded; the browser decodes it. See its waveform, tap a tempo grid and turn it into a song you can learn.</p>
              <div className="ks-empty-actions">
                <label className="primary">
                  Choose audio or video file
                  <input type="file" hidden accept=".mp3,.wav,.m4a,.aac,.mp4,audio/*,video/mp4" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} disabled={busy} />
                </label>
                <Link href="/perform" className="ghost">
                  Open live Perform
                </Link>
              </div>
            </section>
          )}
          {media && url && (
            <>
              <div className="lesson-head">
                <strong className="lesson-title-static">{media.name}</strong>
                <span className="hint" data-testid="media-duration">
                  {fmt(media.duration)} · {(media.size / 1e6).toFixed(1)} MB
                </span>
                <button
                  className="ghost danger"
                  onClick={async () => {
                    await lib?.deleteMedia(media.id);
                    setMedia(null);
                    await refresh();
                  }}
                >
                  Delete
                </button>
              </div>
              {media.kind === 'video' ? (
                <video ref={(v) => void (el.current = v)} src={url} controls className="media-el" data-testid="media-el" />
              ) : (
                <audio ref={(a) => void (el.current = a)} src={url} controls className="media-el" data-testid="media-el" />
              )}
              <canvas
                ref={canvas}
                className="waveform"
                data-testid="waveform"
                data-buckets={media.peaks.length}
                data-duration={media.duration.toFixed(3)}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const t = ((e.clientX - r.left) / r.width) * media.duration;
                  if (el.current) el.current.currentTime = t;
                }}
                title="Click to jump there"
              />
              <p className="hint">Purple: your section marks. White: the beat grid. Gold: the aligned song's notes.</p>

              <h3>Notes from the recording</h3>
              <DraftNotes media={media} />

              <h3>Sections</h3>
              <div className="an-row">
                <button className="ghost" onClick={() => persist({ ...media, segments: addSegment(media.segments, el.current?.currentTime ?? 0) })} data-testid="mark-section">
                  Mark a section here (M)
                </button>
                {media.grid && media.segments.length > 0 && (
                  <button className="ghost" onClick={() => persist({ ...media, segments: media.segments.map((s) => ({ ...s, start: Math.max(0, snapToGrid(s.start, media.grid!, true)) })) })}>
                    Snap marks to bars
                  </button>
                )}
              </div>
              <ol className="an-sections" data-testid="media-sections">
                {segmentRanges(media.segments, media.duration).map((s) => (
                  <li key={s.start}>
                    <input
                      defaultValue={s.label}
                      size={8}
                      aria-label={`Label of the section at ${fmt(s.start)}`}
                      onBlur={(e) => e.target.value.trim() && persist({ ...media, segments: media.segments.map((x) => (x.start === s.start ? { ...x, label: e.target.value.trim().slice(0, 20) } : x)) })}
                    />
                    <span>
                      {fmt(s.start)} – {fmt(s.end)}
                    </span>
                    <button className="link" onClick={() => el.current && ((el.current.currentTime = s.start), void el.current.play())}>
                      play
                    </button>
                    <button className="link" onClick={() => persist({ ...media, segments: removeSegment(media.segments, s.start) })}>
                      remove
                    </button>
                  </li>
                ))}
              </ol>

              <h3>Tempo and beat grid</h3>
              <div className="an-row">
                <button className="primary" onClick={tap} data-testid="tap-tempo">
                  Tap the beat (T)
                </button>
                <span className="hint" data-testid="tap-result">
                  {tt ? `${tt.bpm.toFixed(1)} BPM · ${Math.round(tt.confidence * 100)}% even · ${tt.taps} taps` : taps.length ? `${taps.length} taps — tap at least 4` : 'Play the recording and tap along'}
                </span>
                {tt && (
                  <button className="ghost" onClick={() => persist({ ...media, grid: gridFromTaps(tt, el.current?.currentTime ?? tt.phase, media.grid?.meter ?? [4, 4]) })} data-testid="set-bar-one">
                    Bar 1 starts here
                  </button>
                )}
                <label className="row">
                  Metre
                  <select
                    value={(media.grid?.meter ?? [4, 4]).join('/')}
                    onChange={(e) => media.grid && persist({ ...media, grid: { ...media.grid, meter: e.target.value.split('/').map(Number) as [number, number] } })}
                    disabled={!media.grid}
                    aria-label="Metre"
                  >
                    <option value="4/4">4/4</option>
                    <option value="3/4">3/4</option>
                    <option value="6/8">6/8</option>
                  </select>
                </label>
              </div>
              {media.grid && (
                <p className="hint" data-testid="grid">
                  Grid: {media.grid.bpm.toFixed(1)} BPM, bar 1 at {fmt(media.grid.firstDownbeat)}
                </p>
              )}

              <h3>Align to a song</h3>
              <div className="an-row">
                <select value={media.alignment?.songId ?? ''} onChange={(e) => void chooseSong(e.target.value)} aria-label="Song to align with">
                  <option value="">No song</option>
                  {songs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                {media.alignment && song && (
                  <>
                    <button className="ghost" onClick={() => persist({ ...media, alignment: anchorAt(media.alignment!, el.current?.currentTime ?? 0, firstNote) })} data-testid="anchor-first">
                      The song’s first note is here
                    </button>
                    <button
                      className="ghost"
                      onClick={() => {
                        const a = media.alignment!;
                        const m1 = toMediaTime(a, firstNote);
                        const both = twoAnchors(a.songId, m1, firstNote, el.current?.currentTime ?? 0, lastNote);
                        if (both) persist({ ...media, alignment: both });
                        else setError('Set the first note first, then play to the last note and press this.');
                      }}
                    >
                      …and its last note is here
                    </button>
                    <button className="ghost" onClick={() => persist({ ...media, alignment: { ...media.alignment!, offset: media.alignment!.offset - 0.02 } })}>
                      ← 20 ms
                    </button>
                    <button className="ghost" onClick={() => persist({ ...media, alignment: { ...media.alignment!, offset: media.alignment!.offset + 0.02 } })}>
                      20 ms →
                    </button>
                  </>
                )}
              </div>
              {media.alignment && (
                <p className="hint" data-testid="alignment">
                  Song time 0 at {media.alignment.offset.toFixed(3)} s of the recording · speed ×{media.alignment.rate.toFixed(3)}
                </p>
              )}
              {media.alignment && song && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={along}
                    onChange={(e) => {
                      setAlong(e.target.checked);
                      if (e.target.checked) void startAlong();
                    }}
                  />{' '}
                  Play the song’s notes along with the recording
                </label>
              )}
              <p className="hint">
                Now: {fmt(now)}
                {media.alignment ? ` → song ${toSongTime(media.alignment, now).toFixed(2)} s` : ''}. Recordings are for listening and aligning; notes are never scored from audio.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
