'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { notate, keySignatureFor, spellPitch, type NotationEvent, type NotationMeasure } from '@keysutra/music-core';
import { MARK, type SheetNoteState } from './SheetStrip';

interface Props {
  timeline: Timeline;
  notes: TimelineNote[];
  /** song time of the cursor */
  time: number;
  stateOf: (note: TimelineNote) => SheetNoteState;
  wrongPresses?: { time: number; pitch: number }[];
  showNames: boolean;
  /** note names in the current label style */
  nameOf: (pitch: number) => string;
}

// ink on paper; state colours chosen to stay readable on the light page
const INK = '#1d2033';
const COLORS: Record<SheetNoteState, string> = {
  upcoming: INK,
  current: '#0284c7',
  correct: '#16a34a',
  close: '#d97706',
  missed: '#dc2626',
};
const STAVE_H = 110;
const NAMES_H = 18;

type Anchor = { time: number; x: number; system: number };
type Layout = { anchors: Anchor[]; systems: { y: number; h: number }[]; marks: { x: number; y: number; time: number }[] };

/** one rendered measure: its index and pixel box in the system */
type Slot = { m: number; x: number; w: number };

// VexFlow is loaded once, with its embedded Bravura font (no network fetch)
let vexflow: Promise<typeof import('vexflow/bravura')> | null = null;
function loadVexFlow() {
  vexflow ??= import('vexflow/bravura').then(async (VF) => {
    try {
      await document.fonts.load('30px Bravura');
    } catch {
      /* draw with whatever font is available */
    }
    return VF;
  });
  return vexflow;
}

function widthOf(measure: NotationMeasure, head: number) {
  return head + 36 + measure.events.length * 30;
}

/**
 * Guided sheet music in standard notation: measures, stems, beams, ties, rests and the key signature,
 * engraved with VexFlow. Notes colour by state, a cursor follows the music, wrong presses show as ✗.
 */
export default function RhythmSheet({ timeline, notes, time, stateOf, wrongPresses = [], showNames, nameOf }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [failed, setFailed] = useState(false);

  const measures = useMemo(
    () => notate(notes, timeline.beats, { timeSig: timeline.meta.timeSig, bpm: timeline.meta.bpm }),
    [notes, timeline],
  );
  const key = keySignatureFor(timeline.meta.keyTonicPc);
  const clef = useMemo(() => {
    const ps = notes.map((n) => n.pitch).sort((a, b) => a - b);
    return ps.length && ps[ps.length >> 1] < 57 ? 'bass' : 'treble';
  }, [notes]);
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  // redraw only when a colour changes, not on every clock tick
  const stateKey = notes.map((n) => stateOf(n)[0]).join('');

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    ro.observe(el);
    setWidth(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const div = host.current;
    if (!div || !width || !measures.length) return;
    let cancelled = false;
    void loadVexFlow()
      .then((VF) => {
        if (cancelled) return;
        const { Renderer, Stave, StaveNote, Voice, Formatter, Beam, StaveTie, Accidental, Dot, Annotation, Fraction } = VF;
        div.innerHTML = '';

        // ---- break measures into systems that fit the width
        const keyHead = 40 + Math.abs(key.fifths) * 11;
        const firstHead = keyHead + 30; // + time signature
        const systems: Slot[][] = [];
        let line: Slot[] = [];
        let used = 0;
        const usable = width - 12;
        measures.forEach((m, i) => {
          const head = i === 0 ? firstHead : line.length === 0 ? keyHead : 0;
          let w = widthOf(m, head);
          if (line.length && used + w > usable) {
            systems.push(line);
            line = [];
            used = 0;
            w = widthOf(m, keyHead);
          }
          line.push({ m: i, x: used, w });
          used += w;
        });
        if (line.length) systems.push(line);
        // stretch every full system to the width; the last one only up to 1.6×
        for (const [si, sys] of systems.entries()) {
          const total = sys.reduce((a, s) => a + s.w, 0);
          const scale = si === systems.length - 1 ? Math.min(1.6, usable / total) : usable / total;
          let x = 6;
          for (const s of sys) {
            s.x = x;
            s.w = Math.floor(s.w * scale);
            x += s.w;
          }
        }

        const sysH = STAVE_H + (showNames ? NAMES_H : 0);
        const renderer = new Renderer(div, Renderer.Backends.SVG);
        renderer.resize(width, systems.length * sysH + 10);
        const ctx = renderer.getContext();
        ctx.setFillStyle(INK);
        ctx.setStrokeStyle(INK);

        const anchors: Anchor[] = [];
        const marks: Layout['marks'] = [];
        const staveNotes = new Map<NotationEvent, InstanceType<typeof StaveNote>>();
        const ordered: NotationEvent[] = [];

        systems.forEach((sys, si) => {
          const y = si * sysH;
          sys.forEach((slot, k) => {
            const measure = measures[slot.m];
            const stave = new Stave(slot.x, y, slot.w);
            if (k === 0) stave.addClef(clef).addKeySignature(key.name);
            if (slot.m === 0) stave.addTimeSignature(`${measure.beatsPerBar}/${measure.beatUnit}`);
            if (k === 0) stave.setMeasure(measure.bar);
            stave.setContext(ctx).draw();

            const tickables = measure.events.map((e) => {
              const color = e.kind === 'note' ? COLORS[stateOf(byId.get(e.noteIds[0])!)] : INK;
              const n = new StaveNote({
                keys: e.kind === 'rest' ? [clef === 'bass' ? 'd/3' : 'b/4'] : e.pitches.map((p) => spellPitch(p, key.fifths)),
                duration: `${e.value}${e.kind === 'rest' ? 'r' : ''}`,
                dots: e.dots,
                clef,
                autoStem: true,
              });
              if (e.dots) Dot.buildAndAttach([n], { all: true });
              if (showNames && e.kind === 'note' && e.onset) {
                n.addModifier(new Annotation(e.pitches.map(nameOf).join(' ')).setVerticalJustification(Annotation.VerticalJustify.BOTTOM).setFont('Academico', 10), 0);
              }
              // judged notes also get a symbol, so the result never depends on colour alone (R7)
              const judged = e.kind === 'note' ? MARK[stateOf(byId.get(e.noteIds[0])!)] : undefined;
              if (judged && e.onset) n.addModifier(new Annotation(judged).setVerticalJustification(Annotation.VerticalJustify.TOP).setFont('Academico', 11), 0);
              n.setStyle({ fillStyle: color, strokeStyle: color });
              staveNotes.set(e, n);
              ordered.push(e);
              return n;
            });
            const voice = new Voice({ numBeats: measure.beatsPerBar, beatValue: measure.beatUnit }).setStrict(false).addTickables(tickables);
            Accidental.applyAccidentals([voice], key.name);
            new Formatter().joinVoices([voice]).format([voice], Math.max(30, slot.w - (stave.getNoteStartX() - slot.x) - 14));
            const beams = Beam.generateBeams(tickables, { groups: [new Fraction(1, 4)] });
            voice.draw(ctx, stave);
            beams.forEach((b) => b.setContext(ctx).draw());

            measure.events.forEach((e, i) => anchors.push({ time: e.time, x: tickables[i].getAbsoluteX() + 6, system: si }));
            anchors.push({ time: measure.endTime, x: slot.x + slot.w - 2, system: si });
          });
        });

        // ties (also across a line break: half ties at the line end / start)
        const systemOf = new Map<NotationEvent, number>();
        systems.forEach((sys, si) => sys.forEach((slot) => measures[slot.m].events.forEach((e) => systemOf.set(e, si))));
        ordered.forEach((e, i) => {
          const next = ordered[i + 1];
          if (!e.tieToNext || !next) return;
          const idx = e.pitches.map((_, j) => j);
          const a = staveNotes.get(e)!;
          const b = staveNotes.get(next)!;
          if (systemOf.get(e) === systemOf.get(next)) {
            new StaveTie({ firstNote: a, lastNote: b, firstIndexes: idx, lastIndexes: idx }).setContext(ctx).draw();
          } else {
            new StaveTie({ firstNote: a, lastNote: null, firstIndexes: idx, lastIndexes: idx }).setContext(ctx).draw();
            new StaveTie({ firstNote: null, lastNote: b, firstIndexes: idx, lastIndexes: idx }).setContext(ctx).draw();
          }
        });

        anchors.sort((p, q) => p.time - q.time);
        for (const w of wrongPresses) {
          const at = locate(anchors, w.time);
          if (at) marks.push({ x: at.x, y: at.system * sysH + 18, time: w.time });
        }
        setLayout({ anchors, systems: systems.map((_, si) => ({ y: si * sysH, h: sysH })), marks });
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
    // stateOf is read through stateKey; nameOf through showNames
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measures, width, stateKey, showNames, key.name, clef, wrongPresses.length]);

  const cursor = layout ? locate(layout.anchors, time) : null;

  // keep the line being played in view
  useEffect(() => {
    const el = scroller.current;
    if (!el || !cursor || !layout) return;
    const sys = layout.systems[cursor.system];
    if (sys.y < el.scrollTop || sys.y + sys.h > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, sys.y - 4), behavior: 'smooth' });
  }, [cursor?.system, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rhythm-sheet" ref={scroller} data-testid="rhythm-sheet" role="img" aria-label="Sheet music">
      {failed && <p className="hint">Sheet music could not be drawn.</p>}
      <div className="rhythm-page">
        <div ref={host} />
        {cursor && layout && <div className="sheet-cursor" style={{ left: cursor.x, top: layout.systems[cursor.system].y + 22, height: STAVE_H - 44 }} />}
        {layout?.marks.map((m, i) => (
          <span key={i} className="sheet-wrong" style={{ left: m.x - 5, top: m.y }} title="Wrong key">
            ✗
          </span>
        ))}
      </div>
    </div>
  );
}

/** x position (and line) for a song time, interpolated between engraved notes */
function locate(anchors: Anchor[], t: number): { x: number; system: number } | null {
  if (!anchors.length) return null;
  if (t <= anchors[0].time) return anchors[0];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (t >= a.time && t < b.time) {
      if (a.system !== b.system || b.time === a.time) return a;
      return { x: a.x + ((t - a.time) / (b.time - a.time)) * (b.x - a.x), system: a.system };
    }
  }
  return anchors[anchors.length - 1];
}
