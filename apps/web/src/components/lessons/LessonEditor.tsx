'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { parseLesson, serializeLesson, type Lesson, type Timeline } from '@keysutra/timeline-schema';
import { checkLesson, criticalNoteIds, draftLesson, lessonSections, toggleCritical, toggleStepAt } from '@keysutra/learning-engine';
import { openLibraryStore, type LibraryStore } from '@keysutra/storage';
import { lessonSong, lessonTimeline, listExamples, toBase64 } from '../learn/songs';
import { noteName } from '../learn/runner';
import AppNav from '../nav/AppNav';

const PX_PER_SEC = 70;
const ROW = 7;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const newId = () => `lesson-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

type ClickMode = 'step' | 'critical';

/**
 * Lesson editor (plan C6.1): pick a source, set the steps on a piano roll, write instructions per
 * step, choose difficulty, mastery rules, plan and tempo, mark critical notes. Lessons are kept on
 * this device and exported / imported as one JSON file (the MIDI file travels inside it).
 */
export default function LessonEditor() {
  const lib = useMemo<LibraryStore | null>(() => (typeof window === 'undefined' ? null : openLibraryStore()), []);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [examples, setExamples] = useState<string[]>([]);
  const [songs, setSongs] = useState<{ id: string; title: string }[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [clickMode, setClickMode] = useState<ClickMode>('step');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!lib) return;
    setLessons(await lib.listLessons<Lesson>());
    setSongs((await lib.listSongs()).map((s) => ({ id: s.id, title: s.title })));
  }, [lib]);

  useEffect(() => {
    void refresh();
    listExamples().then(setExamples, () => setExamples([]));
  }, [refresh]);

  /** open a lesson: build (or import) its song and the timeline its note ids refer to */
  const open = useCallback(
    async (l: Lesson) => {
      if (!lib) return;
      setBusy(true);
      setError(null);
      try {
        const song = await lessonSong(l.source, lib);
        setTimeline(lessonTimeline(song, l.selection));
        setLesson(l);
        setSaved(true);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [lib],
  );

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('lesson');
    if (id && lib) void lib.getLesson<Lesson>(id).then((l) => l && open(l));
  }, [lib, open]);

  const create = async (sourceId: string) => {
    if (!lib || !sourceId) return;
    setBusy(true);
    setError(null);
    try {
      let source: Lesson['source'];
      if (sourceId.startsWith('example:')) source = { kind: 'example', name: sourceId.slice('example:'.length) };
      else {
        const saved = await lib.getSong(sourceId);
        if (!saved?.bytes) throw new Error('That song has no original file on this device; import it again.');
        source = { kind: 'midi', fileName: saved.sourceName, hash: saved.hash, base64: toBase64(new Uint8Array(saved.bytes)) };
      }
      const song = await lessonSong(source, lib);
      const tl = lessonTimeline(song, 'lead');
      const l = draftLesson({ id: newId(), title: `${song.title} — lesson`, source, timeline: tl });
      setTimeline(tl);
      setLesson(l);
      setSaved(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const update = (next: Lesson) => {
    setLesson({ ...next, updatedAt: Date.now() });
    setSaved(false);
  };

  const save = async () => {
    if (!lib || !lesson) return;
    try {
      parseLesson(serializeLesson(lesson)); // validates
      await lib.saveLesson(lesson);
      setSaved(true);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const exportFile = () => {
    if (!lesson) return;
    const blob = new Blob([serializeLesson(lesson)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${lesson.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'lesson'}.keysutra-lesson.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const importFile = async (file: File) => {
    if (!lib) return;
    setError(null);
    try {
      const l = parseLesson(await file.text());
      await lib.saveLesson(l);
      await refresh();
      await open(l);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!lib || !lesson) return;
    await lib.deleteLesson(lesson.id);
    setLesson(null);
    setTimeline(null);
    await refresh();
  };

  const sections = useMemo(() => (lesson && timeline ? lessonSections(timeline, lesson) : []), [lesson, timeline]);
  const critical = useMemo(() => (lesson && timeline ? new Set(lesson.criticalNoteIds ?? criticalNoteIds(timeline)) : new Set<number>()), [lesson, timeline]);
  const issues = useMemo(() => (lesson && timeline ? checkLesson(lesson, timeline) : []), [lesson, timeline]);
  const starts = useMemo(() => new Set(lesson?.steps.map((s) => s.startNoteId)), [lesson]);

  return (
    <div className="lessons">
      <header className="learn-top">
        <AppNav />
        <div className="learn-title">
          <strong>Lessons</strong>
          <span>Build a lesson for a student: steps, instructions, rules. Kept on this device; share it as a file.</span>
        </div>
      </header>

      <div className="lessons-body">
        <aside className="lessons-side">
          <h3>Your lessons</h3>
          <ul className="lesson-list" data-testid="lesson-list">
            {lessons.map((l) => (
              <li key={l.id}>
                <button className={lesson?.id === l.id ? 'on' : ''} onClick={() => void open(l)}>
                  <b>{l.title}</b>
                  <small>
                    {l.steps.length} steps · {l.difficulty}
                  </small>
                </button>
              </li>
            ))}
            {!lessons.length && <li className="hint">No lessons yet.</li>}
          </ul>
          <h3>New lesson from</h3>
          <select aria-label="New lesson from" defaultValue="" onChange={(e) => void create(e.target.value)} disabled={busy}>
            <option value="" disabled>
              Pick a song…
            </option>
            {examples.map((n) => (
              <option key={n} value={`example:${n}`}>
                {n} (example)
              </option>
            ))}
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} (your song)
              </option>
            ))}
          </select>
          <label className="upload">
            Import a lesson file
            <input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} aria-label="Import a lesson file" />
          </label>
        </aside>

        <main className="lessons-main">
          {error && <p className="toast-inline error">{error}</p>}
          {busy && <p className="hint">Loading the song…</p>}
          {!lesson && !busy && (
            <section className="ks-empty" data-testid="lessons-empty">
              <span className="ks-empty-icon" aria-hidden>
                ✎
              </span>
              <h2>Build a lesson</h2>
              <p className="hint">Pick a lesson on the left, or start a new one from a song. Add steps, instructions and the rules to pass, then share it as a file with your students.</p>
              <div className="ks-empty-actions">
                <Link href="/library" className="ghost">
                  Browse your songs
                </Link>
              </div>
            </section>
          )}
          {lesson && timeline && (
            <>
              <div className="lesson-head">
                <input className="lesson-title" value={lesson.title} onChange={(e) => update({ ...lesson, title: e.target.value.slice(0, 120) || ' ' })} aria-label="Lesson title" />
                <span className={saved ? 'hint' : 'unsaved'}>{saved ? 'Saved on this device' : 'Not saved yet'}</span>
                <button className="primary" onClick={() => void save()} data-testid="save-lesson">
                  Save
                </button>
                <button className="ghost" onClick={exportFile} data-testid="export-lesson">
                  Export file
                </button>
                <Link className="ghost" href={`/learn?lesson=${encodeURIComponent(lesson.id)}`} onClick={(e) => !saved && (e.preventDefault(), setError('Save the lesson first.'))}>
                  Try it in Learn →
                </Link>
                <button className="ghost danger" onClick={() => void remove()}>
                  Delete
                </button>
              </div>

              <div className="lesson-settings">
                <label className="row">
                  Author
                  <input value={lesson.author} onChange={(e) => update({ ...lesson, author: e.target.value.slice(0, 80) })} aria-label="Author" />
                </label>
                <label className="row">
                  Difficulty
                  <select value={lesson.difficulty} onChange={(e) => update({ ...lesson, difficulty: e.target.value as Lesson['difficulty'] })} aria-label="Difficulty">
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </label>
                <label className="row">
                  Plan
                  <select value={lesson.schedule.plan} onChange={(e) => update({ ...lesson, schedule: { ...lesson.schedule, plan: e.target.value as 'single' | 'bracket' } })} aria-label="Plan">
                    <option value="single">One step at a time</option>
                    <option value="bracket">Bracketed (join each new step with the last)</option>
                  </select>
                </label>
                <label className="row">
                  <span>
                    Start tempo <b>{pct(lesson.tempo.start)}</b>
                  </span>
                  <input type="range" min={0.25} max={1.25} step={0.05} value={lesson.tempo.start} onChange={(e) => update({ ...lesson, tempo: { ...lesson.tempo, start: Number(e.target.value) } })} aria-label="Start tempo" />
                </label>
                <label className="row">
                  <span>
                    Target tempo <b>{pct(lesson.tempo.target)}</b>
                  </span>
                  <input type="range" min={0.25} max={1.25} step={0.05} value={lesson.tempo.target} onChange={(e) => update({ ...lesson, tempo: { ...lesson.tempo, target: Number(e.target.value) } })} aria-label="Target tempo" />
                </label>
                <fieldset className="mastery">
                  <legend>To pass a test</legend>
                  <label>
                    right notes ≥ <b>{pct(lesson.mastery.minAccuracy)}</b>
                    <input type="range" min={0.5} max={1} step={0.05} value={lesson.mastery.minAccuracy} onChange={(e) => update({ ...lesson, mastery: { ...lesson.mastery, minAccuracy: Number(e.target.value) } })} aria-label="Minimum right notes" />
                  </label>
                  <label>
                    on time ≥ <b>{pct(lesson.mastery.minTiming)}</b>
                    <input type="range" min={0.5} max={1} step={0.05} value={lesson.mastery.minTiming} onChange={(e) => update({ ...lesson, mastery: { ...lesson.mastery, minTiming: Number(e.target.value) } })} aria-label="Minimum on time" />
                  </label>
                  <label>
                    passes in a row to master
                    <input type="number" min={1} max={10} value={lesson.mastery.passesToMaster} onChange={(e) => update({ ...lesson, mastery: { ...lesson.mastery, passesToMaster: Math.max(1, Math.min(10, Number(e.target.value) || 1)) } })} aria-label="Passes to master" />
                  </label>
                  <label>
                    key notes that may be missed
                    <input type="number" min={0} max={10} value={lesson.mastery.criticalMissesAllowed} onChange={(e) => update({ ...lesson, mastery: { ...lesson.mastery, criticalMissesAllowed: Math.max(0, Math.min(10, Number(e.target.value) || 0)) } })} aria-label="Key notes that may be missed" />
                  </label>
                </fieldset>
              </div>

              <div className="seg lesson-click" role="tablist" aria-label="Clicking a note">
                <button role="tab" aria-selected={clickMode === 'step'} className={clickMode === 'step' ? 'on' : ''} onClick={() => setClickMode('step')}>
                  Click a note: start / remove a step
                </button>
                <button role="tab" aria-selected={clickMode === 'critical'} className={clickMode === 'critical' ? 'on' : ''} onClick={() => setClickMode('critical')}>
                  Click a note: key note (must not be missed)
                </button>
                {lesson.criticalNoteIds && (
                  <button className="link" onClick={() => update({ ...lesson, criticalNoteIds: undefined })} title="Let the app choose key notes (phrase ends, downbeats, long notes)">
                    automatic key notes
                  </button>
                )}
              </div>
              <Roll timeline={timeline} starts={starts} critical={critical} onNote={(id) => update(clickMode === 'step' ? toggleStepAt(lesson, timeline, id) : toggleCritical(lesson, timeline, id))} />
              {issues.map((i) => (
                <p key={i.kind} className="hint">
                  ⚠ {i.message}
                </p>
              ))}

              <h3>Steps ({lesson.steps.length})</h3>
              <ol className="lesson-steps" data-testid="lesson-steps">
                {lesson.steps.map((s, i) => {
                  const sec = sections.find((x) => x.noteIds.includes(s.startNoteId));
                  return (
                    <li key={s.startNoteId}>
                      <div className="step-meta">
                        <input value={s.title} placeholder={`Step ${i + 1}`} onChange={(e) => update({ ...lesson, steps: lesson.steps.map((x, k) => (k === i ? { ...x, title: e.target.value.slice(0, 80) } : x)) })} aria-label={`Title of step ${i + 1}`} />
                        <small>{sec ? `bars ${sec.startBar}–${sec.endBar} · ${sec.noteCount} notes · starts on ${noteName(timeline.notes.find((n) => n.id === s.startNoteId)?.pitch ?? 60, timeline.meta.keyTonicPc ?? undefined)}` : ''}</small>
                      </div>
                      <textarea
                        value={s.instructions}
                        placeholder="What should the student focus on? (fingering, hand position, counting…)"
                        onChange={(e) => update({ ...lesson, steps: lesson.steps.map((x, k) => (k === i ? { ...x, instructions: e.target.value.slice(0, 2000) } : x)) })}
                        aria-label={`Instructions for step ${i + 1}`}
                        rows={2}
                      />
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

/** a compact piano roll: step starts in cyan, key notes ringed in gold; click to edit */
function Roll({ timeline, starts, critical, onNote }: { timeline: Timeline; starts: Set<number>; critical: Set<number>; onNote: (id: number) => void }) {
  const notes = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  if (!notes.length) return null;
  const t0 = notes[0].start - 0.5;
  const t1 = Math.max(...notes.map((n) => n.end)) + 0.5;
  const lo = Math.min(...notes.map((n) => n.pitch)) - 1;
  const hi = Math.max(...notes.map((n) => n.pitch)) + 1;
  const W = Math.ceil((t1 - t0) * PX_PER_SEC);
  const H = (hi - lo + 1) * ROW + 18;
  const x = (t: number) => (t - t0) * PX_PER_SEC;
  const y = (p: number) => 14 + (hi - p) * ROW;
  const downbeats = timeline.beats.filter((b) => b.beat === 1 && b.t >= t0 && b.t <= t1);
  return (
    <div className="roll-scroll" tabIndex={0} role="region" aria-label="Piano roll: click a note to edit the lesson">
      <svg width={W} height={H} className="roll lesson-roll" data-testid="lesson-roll">
        {downbeats.map((b) => (
          <g key={b.t}>
            <line x1={x(b.t)} x2={x(b.t)} y1={10} y2={H} className="bar-line" />
            <text x={x(b.t) + 2} y={9} className="bar-no">
              {b.bar}
            </text>
          </g>
        ))}
        {notes.map((n) =>
          starts.has(n.id) ? <line key={`s${n.id}`} x1={x(n.start) - 2} x2={x(n.start) - 2} y1={10} y2={H} className="step-line" /> : null,
        )}
        {notes.map((n) => (
          <rect
            key={n.id}
            data-note-id={n.id}
            x={x(n.start)}
            y={y(n.pitch)}
            width={Math.max(3, (n.end - n.start) * PX_PER_SEC)}
            height={ROW - 1}
            rx={2}
            className={`roll-note${starts.has(n.id) ? ' step-start' : ''}${critical.has(n.id) ? ' critical' : ''}`}
            onClick={() => onNote(n.id)}
          >
            <title>
              Note {n.id}
              {starts.has(n.id) ? ' · step starts here' : ''}
              {critical.has(n.id) ? ' · key note' : ''}
            </title>
          </rect>
        ))}
      </svg>
    </div>
  );
}
