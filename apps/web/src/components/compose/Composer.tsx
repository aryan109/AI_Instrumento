'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CHORD_MODES,
  FILLS,
  LANES,
  LANE_NAMES,
  ROLES,
  ROLE_NAMES,
  STRING_NAMES,
  applyReview,
  barClock,
  barEnergy,
  chordShapes,
  compose,
  compositionText,
  defaultPlans,
  exportComposition,
  grooveById,
  groovesForRole,
  nameSections,
  patternsFor,
  shapeText,
  toggleStep,
  type AnalysisReview,
  type ChordMode,
  type ChordShape,
  type GuitarPart,
  type Role,
  type SectionPlan,
  type SongAnalysis,
} from '@keysutra/music-core';
import { openLibraryStore, type LibraryStore } from '@keysutra/storage';
import type { Timeline } from '@keysutra/timeline-schema';
import { importMidi, listExamples, loadSong } from '../learn/songs';
import { defaultGrid, requestAnalysis, type Grid } from '../analysis/songAnalysis';
import { ComposerPlayer, PART_LABELS, type PartId } from './playback';

interface Saved {
  roles: (Role | undefined)[];
  plans: SectionPlan[];
  shapeChoice: Record<string, number>;
  basedOn: string;
}

const kvKey = (songId: string, grid: Grid) => `compose:${songId}:${grid}`;
const PARTS: PartId[] = ['melody', 'rhythm', 'lead', 'bass', 'drums'];

function download(bytes: BlobPart, type: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** a chord box: six strings, frets from the shape's base fret, dots, a barre, x / o above the nut */
function ChordDiagram({ label, shape, onNext, alternatives }: { label: string; shape: ChordShape; onNext?: () => void; alternatives: number }) {
  const W = 84;
  const H = 104;
  const x = (s: number) => 14 + s * 11;
  const y = (f: number) => 26 + f * 15;
  const base = shape.baseFret;
  return (
    <figure className="chord-box" data-testid={`chord-${label}`}>
      <figcaption>{label}</figcaption>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${shapeText(shape)}${shape.barre ? `, barre at fret ${shape.barre.fret}` : ''}`}>
        {[0, 1, 2, 3, 4].map((f) => (
          <line key={f} x1={x(0)} x2={x(5)} y1={y(f)} y2={y(f)} stroke="currentColor" strokeWidth={f === 0 && base === 1 ? 3 : 1} opacity={0.7} />
        ))}
        {[0, 1, 2, 3, 4, 5].map((s) => (
          <line key={s} x1={x(s)} x2={x(s)} y1={y(0)} y2={y(4)} stroke="currentColor" opacity={0.7} />
        ))}
        {base > 1 && (
          <text x={2} y={y(0) + 11} fontSize={9} fill="currentColor">
            {base}
          </text>
        )}
        {shape.barre && <rect x={x(shape.barre.from) - 4} y={y(shape.barre.fret - base) + 3} width={x(shape.barre.to) - x(shape.barre.from) + 8} height={8} rx={4} fill="currentColor" />}
        {shape.frets.map((f, s) =>
          f < 0 ? (
            <text key={s} x={x(s)} y={18} fontSize={9} textAnchor="middle" fill="currentColor">
              ×
            </text>
          ) : f === 0 ? (
            <circle key={s} cx={x(s)} cy={14} r={3} fill="none" stroke="currentColor" />
          ) : shape.barre && f === shape.barre.fret ? null : (
            <circle key={s} cx={x(s)} cy={y(f - base) + 7.5 + (base === 1 ? 0 : 0)} r={4} fill="currentColor" />
          ),
        )}
      </svg>
      <code>{shapeText(shape)}</code>
      {alternatives > 1 && onNext && (
        <button className="ghost tiny" onClick={onNext} aria-label={`Another shape for ${label}`}>
          Other shape ({alternatives})
        </button>
      )}
    </figure>
  );
}

export default function Composer() {
  const params = useSearchParams();
  const songParam = params.get('song');
  const lib = useMemo<LibraryStore | null>(() => (typeof window === 'undefined' ? null : openLibraryStore()), []);
  const [choices, setChoices] = useState<{ id: string; title: string }[]>([]);
  const [song, setSong] = useState<{ id: string; title: string; timeline: Timeline } | null>(null);
  const [grid, setGrid] = useState<Grid>('file');
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);
  const [review, setReview] = useState<AnalysisReview | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editDrums, setEditDrums] = useState<number | null>(null);
  const [parts, setParts] = useState<Record<PartId, boolean>>({ melody: true, rhythm: true, lead: true, bass: true, drums: true });
  const [solo, setSolo] = useState<PartId | null>(null);
  const [playing, setPlaying] = useState(false);
  const [kept, setKept] = useState<{ id: string; title: string } | null>(null);
  const player = useRef<ComposerPlayer | null>(null);

  // the song list, when no song is chosen
  useEffect(() => {
    if (!lib || songParam) return;
    void (async () => {
      const mine = (await lib.listSongs()).map((s) => ({ id: s.id, title: s.title }));
      const ex = (await listExamples().catch(() => [])).map((n) => ({ id: `example:${n}`, title: n.replace(/\.midi?$/i, '') }));
      setChoices([...mine, ...ex]);
    })();
  }, [lib, songParam]);

  // load the song, its grid choice and any analysis already on this device
  useEffect(() => {
    if (!lib || !songParam) return;
    void (async () => {
      try {
        const s = await loadSong(songParam, lib);
        setSong({ id: s.id, title: s.title, timeline: s.timeline });
        const g = await defaultGrid(s.id, lib);
        setGrid(g);
        setReview((await lib.getAnalysisReview<AnalysisReview>(s.id)) ?? null);
        const cached = await lib.getAnalysis<SongAnalysis>(s.id);
        if (cached && (cached.grid ?? 'file') === g) setAnalysis(cached);
        else await analyse(s.id, g);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, songParam]);

  const analyse = async (id: string, g: Grid, force = false) => {
    if (!lib) return;
    setBusy(g === 'estimate' ? 'Finding the beat, metre and bar 1 from the playing…' : 'Analysing chords and sections…');
    setError(null);
    try {
      const a = await requestAnalysis(id, lib, { grid: g, force });
      setAnalysis(a);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // saved choices for this song and grid
  useEffect(() => {
    if (!lib || !song || !analysis) return;
    void lib.getKv<Saved>(kvKey(song.id, grid)).then((s) => setSaved(s && s.basedOn === analysis.sourceHash + analysis.version ? s : null));
  }, [lib, song, analysis, grid]);

  const reviewed = useMemo(() => (analysis ? applyReview(analysis, review ?? undefined) : null), [analysis, review]);
  const meter: [number, number] = analysis ? [analysis.meter.numerator, analysis.meter.denominator] : [4, 4];
  const key = reviewed?.key.value ?? analysis?.key.best ?? { tonicPc: 0, mode: 'major' as const };
  const keyName = analysis ? (reviewed?.key.value && reviewed.key.source === 'user' ? `${['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][key.tonicPc]} ${key.mode}` : analysis.key.best.name) : '';

  const sections = useMemo(() => {
    if (!analysis || !reviewed || !song) return [];
    const secs = reviewed.sections.value ?? analysis.sections;
    return nameSections(secs, barEnergy(song.timeline.notes, analysis.bars), saved?.roles);
  }, [analysis, reviewed, song, saved?.roles]);
  const plans = useMemo(() => (saved?.plans?.length === sections.length ? saved.plans : defaultPlans(sections, meter[0])), [saved, sections, meter]);

  const comp = useMemo(() => {
    if (!analysis || !reviewed || !song || !sections.length) return null;
    return compose({
      bars: analysis.bars,
      chords: reviewed.chords.map((c) => ({ bar: c.bar, chord: c.value })),
      key,
      meter,
      sections,
      plans,
      melody: song.timeline.notes,
      shapeChoice: saved?.shapeChoice,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, reviewed, song, sections, plans, saved?.shapeChoice, key.tonicPc, key.mode]);

  const clock = useMemo(() => (analysis ? barClock(analysis.bars, meter[0]) : null), [analysis, meter]);

  useEffect(() => {
    if (!comp || !clock) return;
    player.current ??= new ComposerPlayer();
    player.current.load(comp, clock.toSec);
    player.current.onEnd = () => setPlaying(false);
    (window as unknown as { __composer?: unknown }).__composer = { comp, sections, plans, player: player.current };
  }, [comp, clock, sections, plans]);
  useEffect(() => () => player.current?.dispose(), []);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    p.muted = new Set(PARTS.filter((x) => !parts[x]));
    p.solo = solo;
  }, [parts, solo, comp]);

  const save = (next: Partial<Saved>) => {
    if (!song || !analysis || !lib) return;
    const s: Saved = { roles: saved?.roles ?? [], plans, shapeChoice: saved?.shapeChoice ?? {}, basedOn: analysis.sourceHash + analysis.version, ...next };
    setSaved(s);
    void lib.setKv(kvKey(song.id, grid), s);
  };
  const setPlan = (i: number, patch: Partial<SectionPlan>) => save({ plans: plans.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const setRole = (i: number, role: Role) => {
    const roles = sections.map((_, k) => saved?.roles?.[k]);
    roles[i] = role;
    // a new role brings that role's grooves and patterns
    const fresh = defaultPlans(nameSections(sections, undefined, roles.map((r, k) => r ?? sections[k].role)), meter[0]);
    save({ roles, plans: plans.map((p, k) => (k === i ? fresh[k] : p)) });
  };

  if (!songParam)
    return (
      <div className="composer">
        <Header />
        <main className="composer-main">
          <h2>Compose a song from your playing</h2>
          <p className="hint">
            Pick a song — a take you recorded on <Link href="/perform">Perform</Link> or any MIDI you imported. KeySutra finds its tempo, key, metre and sections, then writes chords, guitar
            chords and tabs, bass and drum beats for each section. Everything is a suggestion you change.
          </p>
          <ul className="song-list" aria-label="Songs to compose from">
            {choices.map((c) => (
              <li key={c.id} className="song-row">
                <div className="song-info">
                  <strong>{c.title}</strong>
                </div>
                <Link className="primary button" href={`/compose?song=${encodeURIComponent(c.id)}`}>
                  Compose
                </Link>
              </li>
            ))}
          </ul>
        </main>
      </div>
    );

  const exportName = (ext: string) => `${(song?.title ?? 'song').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'song'}_composition.${ext}`;
  const which = { melody: parts.melody, rhythm: parts.rhythm, lead: parts.lead, bass: parts.bass, drums: parts.drums };
  const midiBytes = () => new Uint8Array(exportComposition(comp!, analysis!.bars, song!.title, meter, which)) as Uint8Array<ArrayBuffer>;
  const sheet = comp && analysis ? compositionText({ title: song?.title ?? '', bpm: analysis.bpm, key: keyName, meter, grid: analysis.grid ?? 'file' }, comp, sections, key) : '';

  return (
    <div className="composer">
      <Header title={song?.title} />
      {error && <div className="toast error">{error}</div>}
      <main className="composer-main">
        {busy && (
          <p className="hint" role="status">
            {busy}
          </p>
        )}
        {analysis && comp && (
          <>
            <section className="facts" data-testid="song-facts" aria-label="Song facts">
              <div>
                <small>Tempo</small>
                <strong data-testid="fact-bpm">{Math.round(analysis.bpm)} BPM</strong>
              </div>
              <div>
                <small>Key</small>
                <strong data-testid="fact-key">{keyName}</strong>
              </div>
              <div>
                <small>Metre</small>
                <strong data-testid="fact-meter">
                  {meter[0]}/{meter[1]}
                </strong>
              </div>
              <div>
                <small>Sections</small>
                <strong>{sections.length}</strong>
              </div>
              <label className="grid-choice">
                <small>Bars from</small>
                <select
                  data-testid="grid-choice"
                  value={grid}
                  onChange={(e) => {
                    const g = e.target.value as Grid;
                    setGrid(g);
                    setSaved(null);
                    if (song) void analyse(song.id, g);
                  }}
                >
                  <option value="estimate">the playing (beat tracking)</option>
                  <option value="file">the file&apos;s tempo map</option>
                </select>
              </label>
              {analysis.key.conflict?.resolvedBy === 'fileKey' && analysis.key.conflict.accompaniment && (
                <p className="hint" data-testid="key-mix">
                  This file mixes keys: the melody is in {analysis.key.best.name}, the accompaniment plays in {analysis.key.conflict.accompaniment.name}. The chords below are what the
                  accompaniment plays; choose “Re-harmonised” for chords that fit the melody.
                </p>
              )}
              {analysis.grid === 'estimate' && (
                <p className="hint">
                  Tempo, metre and bar 1 found from the notes ({Math.round((analysis.tempoConfidence ?? analysis.meter.confidence) * 100)}% sure). If the chords look shifted, try the file&apos;s
                  grid.
                </p>
              )}
            </section>

            <section className="play-bar" aria-label="Playback">
              <button
                className="primary"
                data-testid="compose-play"
                onClick={() => {
                  const p = player.current;
                  if (!p) return;
                  if (p.playing) {
                    p.stop();
                    setPlaying(false);
                  } else void p.play(0).then(() => setPlaying(true));
                }}
              >
                {playing ? '■ Stop' : '▶ Play the song'}
              </button>
              {PARTS.map((id) => (
                <span key={id} className="part-toggle">
                  <label>
                    <input type="checkbox" data-testid={`part-${id}`} checked={parts[id]} onChange={(e) => setParts((x) => ({ ...x, [id]: e.target.checked }))} /> {PART_LABELS[id]}
                  </label>
                  <button className={`ghost tiny${solo === id ? ' on' : ''}`} aria-pressed={solo === id} onClick={() => setSolo((s) => (s === id ? null : id))} aria-label={`Solo ${PART_LABELS[id]}`}>
                    S
                  </button>
                </span>
              ))}
            </section>

            <section className="shapes" aria-label="Chord shapes">
              <h3>Guitar chords</h3>
              <div className="chord-boxes">
                {Object.entries(comp.shapes).map(([label, shape]) => {
                  const bar = comp.bars.find((b) => b.label === label);
                  const all = bar?.chord ? chordShapes(bar.chord) : [shape];
                  return (
                    <ChordDiagram
                      key={label}
                      label={label}
                      shape={shape}
                      alternatives={all.length}
                      onNext={() => save({ shapeChoice: { ...(saved?.shapeChoice ?? {}), [label]: ((saved?.shapeChoice?.[label] ?? 0) + 1) % all.length } })}
                    />
                  );
                })}
              </div>
            </section>

            <ol className="compose-sections" aria-label="Sections">
              {sections.map((s, i) => {
                const plan = plans[i];
                const bars = comp.bars.filter((b) => b.section === i);
                const groove = plan.grooveEdit ?? (plan.groove === 'off' ? null : grooveById(plan.groove, meter[0]));
                return (
                  <li key={`${s.startBar}-${i}`} className="compose-section" data-testid="compose-section">
                    <header>
                      <select aria-label={`Role of section ${i + 1}`} data-testid="section-role" value={s.role} onChange={(e) => setRole(i, e.target.value as Role)}>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_NAMES[r]}
                          </option>
                        ))}
                      </select>
                      <strong data-testid="section-name">{s.name}</strong>
                      <span className="hint">
                        bars {s.startBar}–{s.endBar} · {s.why} {s.confidence < 1 && `(${Math.round(s.confidence * 100)}%)`}
                      </span>
                    </header>
                    <div className="chart" data-testid="chord-chart">
                      {bars.map((b) => (
                        <div key={b.bar} className="chart-bar">
                          <strong>{b.label}</strong>
                          <small>{b.roman}</small>
                        </div>
                      ))}
                    </div>
                    <div className="section-controls">
                      <label>
                        Chords
                        <select data-testid="chord-mode" value={plan.chordMode} onChange={(e) => setPlan(i, { chordMode: e.target.value as ChordMode })}>
                          {Object.entries(CHORD_MODES).map(([k, v]) => (
                            <option key={k} value={k} title={v.hint}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {plan.chordMode === 'reharm' && (
                        <button className="ghost tiny" onClick={() => setPlan(i, { variant: (plan.variant ?? 0) + 1 })}>
                          Try other chords
                        </button>
                      )}
                      <label>
                        Guitar
                        <select data-testid="guitar-part" value={plan.guitar} onChange={(e) => setPlan(i, { guitar: e.target.value as GuitarPart })}>
                          <option value="strum">Chords</option>
                          <option value="lead">Lead (the melody)</option>
                          <option value="both">Chords + lead</option>
                          <option value="off">Off</option>
                        </select>
                      </label>
                      <label>
                        Strum
                        <select data-testid="strum" value={plan.strum} onChange={(e) => setPlan(i, { strum: e.target.value })}>
                          {patternsFor(meter[0]).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Drums
                        <select data-testid="groove" value={plan.grooveEdit ? plan.grooveEdit.id : plan.groove} onChange={(e) => setPlan(i, { groove: e.target.value, grooveEdit: undefined })}>
                          {plan.grooveEdit && <option value={plan.grooveEdit.id}>{plan.grooveEdit.name}</option>}
                          {groovesForRole(s.role, meter[0]).map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                              {g.roles.includes(s.role) ? '' : ' (other)'}
                            </option>
                          ))}
                          <option value="off">No drums</option>
                        </select>
                      </label>
                      <label>
                        Fill at the end
                        <select data-testid="fill" value={plan.fill} onChange={(e) => setPlan(i, { fill: e.target.value })}>
                          {FILLS.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Bass
                        <select data-testid="bass" value={plan.bass} onChange={(e) => setPlan(i, { bass: e.target.value as SectionPlan['bass'] })}>
                          <option value="roots">Roots (whole bars)</option>
                          <option value="root-fifth">Root and fifth</option>
                          <option value="eighths">Driving eighths</option>
                          <option value="off">Off</option>
                        </select>
                      </label>
                      {groove && (
                        <button className="ghost tiny" aria-expanded={editDrums === i} onClick={() => setEditDrums(editDrums === i ? null : i)}>
                          {editDrums === i ? 'Close drum grid' : 'Edit drum beat'}
                        </button>
                      )}
                    </div>
                    {editDrums === i && groove && (
                      <table className="drum-grid" data-testid="drum-grid" aria-label={`Drum beat of ${s.name}`}>
                        <tbody>
                          {LANES.filter((l) => l !== 'hatPedal').map((lane) => {
                            const steps = groove.beats * groove.perBeat;
                            const row = (groove.lanes[lane] ?? '').padEnd(steps, '-');
                            return (
                              <tr key={lane}>
                                <th scope="row">{LANE_NAMES[lane]}</th>
                                {row.split('').map((c, k) => (
                                  <td key={k} className={k % groove.perBeat === 0 ? 'beat' : undefined}>
                                    <button
                                      className={`cell cell-${c === '-' ? 'off' : c}`}
                                      aria-label={`${LANE_NAMES[lane]} step ${k + 1}: ${c === '-' ? 'off' : c === 'x' ? 'accent' : c === 'g' ? 'ghost' : 'on'}`}
                                      onClick={() => setPlan(i, { grooveEdit: toggleStep(groove, lane, k) })}
                                    >
                                      {c === '-' ? '' : c === 'x' ? '●' : c === 'g' ? '·' : '○'}
                                    </button>
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </li>
                );
              })}
            </ol>

            <section className="tab-sheet" aria-label="Chord chart and tabs">
              <h3>
                Chords and tabs{' '}
                <small className="hint">
                  strings {STRING_NAMES.slice().reverse().join(' ')} (top to bottom) · D / U = down / up strum
                </small>
              </h3>
              <pre data-testid="tab-sheet" tabIndex={0} aria-label="Chord chart and tabs (text)">{sheet}</pre>
            </section>

            <section className="exports" aria-label="Export">
              <button className="primary" data-testid="export-midi" onClick={() => download(midiBytes(), 'audio/midi', exportName('mid'))}>
                Download MIDI (the ticked parts)
              </button>
              <button className="ghost" data-testid="export-tab" onClick={() => download(sheet, 'text/plain;charset=utf-8', exportName('txt'))}>
                Download chords and tabs (.txt)
              </button>
              <button className="ghost" onClick={() => window.print()}>
                Print / save as PDF
              </button>
              <button
                className="ghost"
                data-testid="keep-composition"
                onClick={async () => {
                  if (!lib) return;
                  const s = await importMidi(new File([midiBytes()], exportName('mid'), { type: 'audio/midi' }), lib);
                  setKept({ id: s.id, title: s.title });
                }}
              >
                Keep as a new song
              </button>
              {kept && (
                <span role="status">
                  Saved as <Link href={`/learn?song=${encodeURIComponent(kept.id)}`}>{kept.title}</Link>
                </span>
              )}
              <button className="ghost" onClick={() => song && void analyse(song.id, grid, true)}>
                Analyse again
              </button>
              <button className="ghost" onClick={() => save({ roles: [], plans: defaultPlans(nameSections(reviewed?.sections.value ?? analysis.sections, barEnergy(song!.timeline.notes, analysis.bars)), meter[0]), shapeChoice: {} })}>
                Reset my choices
              </button>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function Header({ title }: { title?: string }) {
  return (
    <header className="learn-top">
      <nav className="learn-nav">
        <Link href="/library" className="ghost">
          ← Songs
        </Link>
        <Link href="/perform" className="ghost">
          Perform
        </Link>
        <Link href="/compose" className="ghost">
          Compose
        </Link>
      </nav>
      <div className="learn-title">
        <strong>{title ?? 'Composer'}</strong>
        <span>Chords, guitar and drums from your playing — suggestions to change</span>
      </div>
    </header>
  );
}
