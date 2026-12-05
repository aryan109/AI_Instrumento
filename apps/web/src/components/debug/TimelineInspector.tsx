'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import type { PerformancePlayer } from '@keysutra/audio';
import { BeatClock } from '@keysutra/music-core';
import { applyTempoMode, buildSections, NO_EDITS, type SectionEdits, type SectionSize, type TempoMode } from '@keysutra/learning-engine';
import { openLibraryStore } from '@keysutra/storage';
import { dropSchedule, BUILD_BEATS } from '@keysutra/engine';
import { applyReview, moveLineToBar, tickClock, type AnalysisReview, type LyricTrack, type SongAnalysis } from '@keysutra/music-core';
import LyricsPanel from '../lyrics/LyricsPanel';
import ArrangePanel from '../arrange/ArrangePanel';
import AnalysisPanel from '../analysis/AnalysisPanel';
import { requestAnalysis, reviewedForm } from '../analysis/songAnalysis';
import { loadSong, type Song } from '../learn/songs';
import { noteName } from '../learn/runner';
import AppNav from '../nav/AppNav';

const PX_PER_SEC = 90;
const ROW = 9;

/** bar.beat of a song time from the beat grid (extrapolated outside it) */
export function barBeat(tl: Timeline, t: number): { bar: number; beat: number } {
  const clock = new BeatClock(tl.beats, tl.meta.bpm);
  const b = clock.toBeats(t);
  const i = Math.floor(b + 1e-9);
  const frac = b - i;
  const per = tl.meta.timeSig[0] || 4;
  const first = tl.beats[0];
  if (!first) return { bar: 1 + Math.floor(b / per), beat: 1 + (b % per) };
  if (i >= 0 && i < tl.beats.length) return { bar: tl.beats[i].bar, beat: tl.beats[i].beat + frac };
  const abs = (first.bar - 1) * per + (first.beat - 1) + b;
  return { bar: 1 + Math.floor(abs / per), beat: 1 + (abs % per) };
}

/**
 * Timeline inspector (plan L1.7): piano roll with bar/beat grid and a tempo lane, section bands
 * (automatic vs. edited), a note table with bar.beat / seconds / pitch / velocity / part, "play
 * from here", and original vs. steady tempo. Also where the song analysis is reviewed (P5.3).
 */
export default function TimelineInspector() {
  const [song, setSong] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<TempoMode>('original');
  const [size, setSize] = useState<SectionSize>('medium');
  const [edits, setEdits] = useState<SectionEdits>(NO_EDITS);
  const [selected, setSelected] = useState<TimelineNote | null>(null);
  const [playing, setPlaying] = useState(false);
  const [markers, setMarkers] = useState<number[]>([]);
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);
  const [review, setReview] = useState<AnalysisReview | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState<LyricTrack | null>(null);
  /** a lyric line being dragged along the lyrics lane: its id and the pointer x */
  const [drag, setDrag] = useState<{ id: string; x: number } | null>(null);
  const player = useRef<PerformancePlayer | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('song');
    if (!id) return setError('Add ?song=<id> (open it from the Learn page footer link, or e.g. ?song=example:jan%20gan%20man_piano_lead.mid).');
    const lib = openLibraryStore();
    void (async () => {
      try {
        const [s, pos] = await Promise.all([loadSong(id, lib), lib.getPosition(id)]);
        const sz = (pos?.size as SectionSize) ?? 'medium';
        const o = await lib.getOverride(id, sz);
        setMarkers(await lib.getDrops(id));
        setAnalysis((await lib.getAnalysis<SongAnalysis>(id)) ?? null);
        setReview((await lib.getAnalysisReview<AnalysisReview>(id)) ?? null);
        setLyrics((await lib.getLyrics<LyricTrack>(id)) ?? null);
        setSize(sz);
        if (o) setEdits({ add: o.add, remove: o.remove });
        setSong(s);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    void import('@keysutra/audio').then(({ PerformancePlayer }) => (player.current = new PerformancePlayer()));
    return () => player.current?.dispose();
  }, []);

  const tl = useMemo(() => (song ? applyTempoMode(song.timeline, mode) : null), [song, mode]);
  useEffect(() => {
    if (tl) player.current?.load(tl);
  }, [tl]);
  const sections = useMemo(() => (tl ? buildSections(tl, { size, edits }) : []), [tl, size, edits]);
  const auto = useMemo(() => (tl ? buildSections(tl, { size }) : []), [tl, size]);
  const autoStarts = useMemo(() => new Set(auto.map((s) => s.noteIds[0])), [auto]);

  const runAnalysis = async (force: boolean) => {
    if (!song) return;
    setAnalysing(true);
    setAnalysisError(null);
    try {
      setAnalysis(await requestAnalysis(song.id, openLibraryStore(), { force }));
    } catch (e) {
      setAnalysisError((e as Error).message);
    } finally {
      setAnalysing(false);
    }
  };
  const saveReview = (next: AnalysisReview | undefined) => {
    setReview(next ?? null);
    if (song) void openLibraryStore().setAnalysisReview(song.id, next);
  };
  const form = reviewedForm(analysis, review);
  const formLane = analysis ? (() => {
    const secs = applyReview(analysis, review ?? undefined).sections.value ?? [];
    const byBar = new Map(analysis.bars.map((b) => [b.bar, b]));
    return secs.map((s) => ({ ...s, start: byBar.get(s.startBar)?.start ?? 0, end: byBar.get(s.endBar)?.end ?? 0 }));
  })() : [];

  const saveLyrics = (next: LyricTrack | undefined) => {
    setLyrics(next ?? null);
    if (song) void openLibraryStore().setLyrics(song.id, next);
  };

  const saveMarkers = (next: number[]) => {
    setMarkers(next);
    if (song) void openLibraryStore().setDrops(song.id, next);
  };

  if (error) return <p className="toast error">{error}</p>;
  if (!tl || !song) return <p className="hint" style={{ padding: 20 }}>Loading timeline…</p>;

  const notes = [...tl.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const t0 = Math.max(0, tl.meta.trimStart);
  const t1 = tl.meta.trimEnd;
  const W = Math.ceil((t1 - t0) * PX_PER_SEC) + 40;
  const lo = tl.meta.pitchMin - 1;
  const hi = tl.meta.pitchMax + 1;
  const rollH = (hi - lo + 1) * ROW;
  const TEMPO_H = 46;
  const DROP_H = 20;
  const BAND_H = 18;
  const FORM_H = analysis ? 18 : 0;
  const LYR_H = lyrics ? 22 : 0;
  const x = (t: number) => 20 + (t - t0) * PX_PER_SEC;
  const y = (p: number) => TEMPO_H + DROP_H + FORM_H + LYR_H + BAND_H + (hi - p) * ROW;
  // drops (P4.3): manual markers win; otherwise the automatic one. Edited in original tempo only.
  const drops = dropSchedule(song.timeline, markers, BUILD_BEATS, form?.map((f) => f.start));
  const shownDrops = mode === 'original' ? drops : [];
  const toggleDrop = (t: number) => {
    const has = markers.some((m) => Math.abs(m - t) < 1e-3);
    saveMarkers(has ? markers.filter((m) => Math.abs(m - t) >= 1e-3) : [...markers, t]);
  };
  const beats = tl.beats.filter((b) => b.t >= t0 - 1 && b.t <= t1 + 1);
  const bpms = beats.slice(1).map((b, i) => ({ t: (b.t + beats[i].t) / 2, bpm: 60 / (b.t - beats[i].t) }));
  const bpmMin = Math.min(...bpms.map((b) => b.bpm), tl.meta.bpm) - 5;
  const bpmMax = Math.max(...bpms.map((b) => b.bpm), tl.meta.bpm) + 5;
  const ty = (bpm: number) => 6 + (1 - (bpm - bpmMin) / (bpmMax - bpmMin)) * (TEMPO_H - 14);
  const sel = selected ? barBeat(tl, selected.start) : null;

  const playFrom = async (t: number) => {
    const p = player.current;
    if (!p) return;
    p.seek(t);
    await p.play();
    setPlaying(true);
  };

  return (
    <div className="inspector">
      <header className="learn-top">
        <AppNav>
          <Link href={`/learn?song=${encodeURIComponent(song.id)}`} className="ghost">
            ← Back to Learn
          </Link>
        </AppNav>
        <div className="learn-title">
          <strong>Timeline inspector · {song.title}</strong>
          <span>
            {drops.length ? `drop${drops.length > 1 ? 's' : ''} at bar ${drops.map((d) => barBeat(song.timeline, d.t).bar).join(', ')} (${markers.length ? 'your markers' : form ? 'your song sections' : 'automatic'}) · ` : ''}
            {tl.notes.length} notes · {tl.meta.timeSig.join('/')} · {Math.round(tl.meta.bpm)} BPM · {sections.length} sections ({size}) · {edits.add.length + edits.remove.length ? 'edited' : 'automatic'}
          </span>
        </div>
        <select value={mode} onChange={(e) => setMode(e.target.value as TempoMode)} aria-label="Tempo">
          <option value="original">Original tempo</option>
          <option value="simplifiedFixed">Steady tempo (simplified)</option>
        </select>
        {markers.length > 0 && (
          <button className="ghost" onClick={() => saveMarkers([])} title="Back to the automatic drop">
            Clear drop markers
          </button>
        )}
        <button className="ghost" onClick={() => (playing ? (player.current?.pause(), setPlaying(false)) : void playFrom(selected?.start ?? t0))}>
          {playing ? 'Stop' : selected ? 'Play from selected note' : 'Play'}
        </button>
      </header>

      <div className="roll-scroll" tabIndex={0} role="region" aria-label="Piano roll">
        <svg width={W} height={TEMPO_H + DROP_H + FORM_H + LYR_H + BAND_H + rollH + 8} className="roll" data-testid="piano-roll">
          {/* tempo lane */}
          <text x={4} y={12} className="lane-label">
            tempo
          </text>
          <polyline className="tempo-line" points={bpms.map((b) => `${x(b.t)},${ty(b.bpm)}`).join(' ')} />
          {/* grid */}
          {beats.map((b, i) => (
            <g key={i}>
              <line x1={x(b.t)} x2={x(b.t)} y1={TEMPO_H} y2={TEMPO_H + DROP_H + FORM_H + LYR_H + BAND_H + rollH} className={b.beat === 1 ? 'bar-line' : 'beat-line'} />
              {b.beat === 1 && mode === 'original' && (
                <rect x={x(b.t) - 6} y={TEMPO_H} width={12} height={DROP_H - 2} className="drop-hit" data-testid="drop-slot" onClick={() => toggleDrop(b.t)}>
                  <title>Bar {b.bar}: click to {markers.some((m) => Math.abs(m - b.t) < 1e-3) ? 'remove the' : 'add a'} drop marker</title>
                </rect>
              )}
              {b.beat === 1 && (
                <text x={x(b.t) + 2} y={TEMPO_H + DROP_H + FORM_H + LYR_H + BAND_H + rollH + 8} className="bar-no">
                  {b.bar}
                </text>
              )}
            </g>
          ))}
          {/* drops lane: build-up shaded, the downbeat as a diamond */}
          <text x={4} y={TEMPO_H + 13} className="lane-label">
            drops
          </text>
          {shownDrops.map((d) => (
            <g key={d.t} data-testid={`drop-${d.source}`}>
              <rect x={x(d.buildStart)} y={TEMPO_H + 4} width={x(d.t) - x(d.buildStart)} height={DROP_H - 8} className="drop-build" />
              <path d={`M ${x(d.t)} ${TEMPO_H + 2} l 6 7 l -6 7 l -6 -7 z`} className={d.source === 'marker' ? 'drop-mark' : 'drop-auto'} />
            </g>
          ))}
          {/* song form (P5.3): the analysis' sections, or the learner's reviewed ones */}
          {formLane.map((f, i) => (
            <g key={`${f.startBar}-${i}`} data-testid="form-band">
              <rect x={x(f.start)} y={TEMPO_H + DROP_H} width={Math.max(2, x(f.end) - x(f.start) - 2)} height={FORM_H - 3} className={form ? 'band form reviewed' : 'band form'} rx={4} />
              <text x={x(f.start) + 4} y={TEMPO_H + DROP_H + 11} className="band-label">
                {f.label}
              </text>
            </g>
          ))}
          {/* lyrics lane (C6.2): drag a line onto a bar; it snaps to that bar's first beat */}
          {lyrics && (
            <text x={4} y={TEMPO_H + DROP_H + FORM_H + 14} className="lane-label">
              lyrics
            </text>
          )}
          {lyrics &&
            (() => {
              const clock = tickClock(tl);
              const downs = beats.filter((b) => b.beat === 1);
              const toBar = (px: number) => {
                const t = t0 + (px - 20) / PX_PER_SEC;
                let best = downs[0];
                for (const d of downs) if (Math.abs(d.t - t) < Math.abs(best.t - t)) best = d;
                return best?.bar;
              };
              return lyrics.lines.map((l) => {
                const lx = drag?.id === l.id ? drag.x : x(clock.toSeconds(l.tick));
                return (
                  <g
                    key={l.id}
                    className={`lyric-chip${drag?.id === l.id ? ' dragging' : ''}`}
                    data-testid="lyric-chip"
                    data-line={l.text}
                    onPointerDown={(e) => {
                      (e.target as Element).setPointerCapture(e.pointerId);
                      setDrag({ id: l.id, x: lx });
                    }}
                    onPointerMove={(e) => drag?.id === l.id && setDrag({ id: l.id, x: lx + e.movementX })}
                    onPointerUp={() => {
                      if (drag?.id !== l.id) return;
                      const bar = toBar(drag.x);
                      setDrag(null);
                      if (bar !== undefined) saveLyrics(moveLineToBar(lyrics, l.id, bar, tl));
                    }}
                  >
                    <rect x={lx} y={TEMPO_H + DROP_H + FORM_H + 2} width={Math.min(220, 7 + l.text.length * 6)} height={LYR_H - 5} rx={5} />
                    <text x={lx + 4} y={TEMPO_H + DROP_H + FORM_H + 14}>
                      {l.text.length > 34 ? `${l.text.slice(0, 33)}…` : l.text}
                    </text>
                  </g>
                );
              });
            })()}
          {/* section bands */}
          {sections.map((s) => {
            const editedBand = !autoStarts.has(s.noteIds[0]) || (s.index + 1 < sections.length && !autoStarts.has(sections[s.index + 1].noteIds[0]));
            return (
              <g key={s.key} data-testid="section-band">
                <rect x={x(s.firstNote)} y={TEMPO_H + DROP_H + FORM_H + LYR_H} width={Math.max(2, x(s.lastNote) - x(s.firstNote))} height={BAND_H - 3} className={editedBand ? 'band edited' : 'band'} rx={4} />
                <text x={x(s.firstNote) + 4} y={TEMPO_H + DROP_H + FORM_H + LYR_H + 11} className="band-label">
                  {s.index + 1}
                </text>
              </g>
            );
          })}
          {/* notes */}
          {notes.map((n) => (
            <rect
              key={n.id}
              data-note-id={n.id}
              x={x(n.start)}
              y={y(n.pitch) + 1}
              width={Math.max(2, (n.end - n.start) * PX_PER_SEC)}
              height={ROW - 2}
              rx={2}
              className={selected?.id === n.id ? 'roll-note on' : 'roll-note'}
              onClick={() => setSelected(n)}
            />
          ))}
        </svg>
      </div>

      <LyricsPanel
        track={lyrics}
        timeline={tl}
        onChange={saveLyrics}
        playerTime={() => player.current?.time ?? 0}
        play={async (from) => {
          await playFrom(from);
        }}
        stop={() => {
          player.current?.pause();
          setPlaying(false);
        }}
      />

      <AnalysisPanel analysis={analysis} review={review} busy={analysing} error={analysisError} songId={song.id} onAnalyse={(f) => void runAnalysis(f)} onReview={saveReview} />

      <ArrangePanel analysis={analysis} review={review} timeline={song.timeline} title={song.title} />

      {selected && sel && (
        <p className="inspector-sel" data-testid="selected-note">
          Note {selected.id}: {noteName(selected.pitch, tl.meta.keyTonicPc ?? undefined)} · bar {sel.bar} · beat {sel.beat.toFixed(2)} · {selected.start.toFixed(3)} s · velocity {selected.velocity}
        </p>
      )}

      <div className="note-table-wrap">
        <table className="attempts note-table" data-testid="note-table">
          <thead>
            <tr>
              <th>id</th>
              <th>bar.beat</th>
              <th>start (s)</th>
              <th>length (s)</th>
              <th>pitch</th>
              <th>velocity</th>
              <th>section</th>
              <th>part</th>
            </tr>
          </thead>
          <tbody>
            {notes.map((n) => {
              const bb = barBeat(tl, n.start);
              const sec = sections.find((s) => s.noteIds.includes(n.id));
              return (
                <tr key={n.id} className={selected?.id === n.id ? 'on' : ''} onClick={() => setSelected(n)}>
                  <td>{n.id}</td>
                  <td>
                    {bb.bar}.{bb.beat.toFixed(2)}
                  </td>
                  <td>{n.start.toFixed(3)}</td>
                  <td>{(n.end - n.start).toFixed(3)}</td>
                  <td>
                    {noteName(n.pitch, tl.meta.keyTonicPc ?? undefined)} ({n.pitch})
                  </td>
                  <td>{n.velocity}</td>
                  <td>{sec ? sec.index + 1 : '–'}</td>
                  <td>{n.part.split('|')[0]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
