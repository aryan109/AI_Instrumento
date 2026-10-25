'use client';

import { useEffect, useRef, useState } from 'react';
import { LYRIC_PPQ, editLineText, lrcToTrack, parseLrc, removeLine, shiftTrack, tapLine, textToTrack, tickClock, trackToLrc, type LyricTrack } from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';
import { LYRICS_RIGHTS_NOTE } from './Karaoke';

interface Props {
  track: LyricTrack | null;
  timeline: Timeline;
  onChange: (next: LyricTrack | undefined) => void;
  /** song time of the inspector's player, for tap-to-sync */
  playerTime: () => number;
  play: (from: number) => Promise<void>;
  stop: () => void;
}

/**
 * Lyrics in the timeline inspector (C6.2): import an LRC file or paste plain text, edit lines,
 * shift everything, tap-to-sync while the song plays, export LRC. Lines are dragged onto bars in
 * the inspector's lyrics lane. Lyrics are their own track: nothing here can move a note.
 */
export default function LyricsPanel({ track, timeline, onChange, playerTime, play, stop }: Props) {
  const [rights, setRights] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tapping, setTapping] = useState<number | null>(null);
  const trackRef = useRef(track);
  trackRef.current = track;
  const clock = tickClock(timeline);
  const firstBar = (() => {
    const first = Math.min(...timeline.notes.map((n) => n.start));
    return clock.barOf(clock.toTick(first));
  })();

  const tap = () => {
    const t = trackRef.current;
    if (!t || tapping === null) return;
    const r = tapLine(t, tapping, playerTime(), timeline);
    onChange(r.track);
    if (r.next >= t.lines.length) {
      setTapping(null);
      stop();
    } else setTapping(r.next);
  };
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    if (tapping === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyT' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        tapRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tapping]);

  const importLrc = async (file: File) => {
    setError(null);
    if (!rights) return setError('Please confirm the note about lyrics rights first.');
    const lrc = parseLrc(await file.text());
    if (!lrc.lines.length) return setError('No timed lines found in this file. Paste the words as plain text instead and tap-sync them.');
    setWarnings(lrc.warnings.slice(0, 5));
    onChange(lrcToTrack(lrc, timeline, true));
  };
  const importText = () => {
    setError(null);
    if (!rights) return setError('Please confirm the note about lyrics rights first.');
    if (!paste.trim()) return;
    onChange(textToTrack(paste, timeline, firstBar, true));
    setPaste('');
  };
  const exportLrc = () => {
    if (!track) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([trackToLrc(track, timeline)], { type: 'text/plain' }));
    a.download = 'lyrics.lrc';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const where = (tick: number) => {
    const bar = clock.barOf(tick);
    const beat = (tick - clock.barTick(bar)) / LYRIC_PPQ + 1;
    return `bar ${bar}.${beat.toFixed(2).replace(/\.?0+$/, '')}`;
  };

  return (
    <section className="analysis lyrics" aria-label="Lyrics" data-testid="lyrics-panel">
      <header className="analysis-head">
        <h3>Lyrics</h3>
        <span className="hint">{track ? `${track.lines.length} lines · kept on beats, so they follow any tempo` : 'Add the words: an LRC file, or paste them and tap-sync'}</span>
        {track && (
          <>
            <button className="ghost" onClick={() => onChange(shiftTrack(track, -LYRIC_PPQ / 2))} title="All lines half a beat earlier">
              ← ½ beat
            </button>
            <button className="ghost" onClick={() => onChange(shiftTrack(track, LYRIC_PPQ / 2))} title="All lines half a beat later">
              ½ beat →
            </button>
            <button className="ghost" onClick={exportLrc}>
              Export LRC
            </button>
            <button className="ghost danger" onClick={() => onChange(undefined)}>
              Remove lyrics
            </button>
          </>
        )}
      </header>

      {!track && (
        <>
          <label className="check rights" data-testid="lyrics-rights">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /> {LYRICS_RIGHTS_NOTE} I understand.
          </label>
          <div className="an-row">
            <label className="upload">
              Import an LRC file
              <input type="file" accept=".lrc,.txt,text/plain" onChange={(e) => e.target.files?.[0] && void importLrc(e.target.files[0])} aria-label="Import an LRC file" />
            </label>
          </div>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} placeholder="…or paste the words, one lyric line per line. They start one per bar; then tap-sync them." aria-label="Paste lyrics" />
          <div className="an-row">
            <button className="ghost" onClick={importText} disabled={!paste.trim()}>
              Add these lines
            </button>
          </div>
        </>
      )}
      {error && <p className="hint error">{error}</p>}
      {warnings.map((w) => (
        <p key={w} className="hint">
          ⚠ {w}
        </p>
      ))}

      {track && (
        <>
          <div className="an-row">
            {tapping === null ? (
              <button
                className="primary"
                data-testid="tap-start"
                onClick={() => {
                  setTapping(0);
                  void play(Math.max(0, timeline.meta.trimStart));
                }}
              >
                Tap-sync from the start
              </button>
            ) : (
              <>
                <button className="primary" onClick={tap} data-testid="tap">
                  Tap: “{track.lines[tapping]?.text.slice(0, 30)}” (T)
                </button>
                <button
                  className="ghost"
                  onClick={() => {
                    setTapping(null);
                    stop();
                  }}
                >
                  Stop
                </button>
              </>
            )}
            <span className="hint">Or drag a line along the lyrics lane above onto its bar.</span>
          </div>
          <ol className="an-sections lyric-lines" data-testid="lyric-lines">
            {track.lines.map((l, i) => (
              <li key={l.id} className={tapping === i ? 'on' : ''}>
                <span className="conf">{where(l.tick)}</span>
                <input defaultValue={l.text} onBlur={(e) => e.target.value !== l.text && onChange(editLineText(track, l.id, e.target.value))} aria-label={`Lyric line ${i + 1}`} size={34} />
                <button className="link" onClick={() => onChange(removeLine(track, l.id))}>
                  remove
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
