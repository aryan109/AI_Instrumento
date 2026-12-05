'use client';

import { useEffect, useMemo, useRef } from 'react';
import { renderDrums, renderGuitar, type DrumLane, type DrumViewNote, type GuitarViewNote, type NoteStateName } from '@keysutra/engine';
import { laneOf } from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';
import type { Frame } from '../learn/LearnStage';
import { useReducedMotion } from '../motion';
import { drumNotes, guitarNotes } from './model';

interface Props {
  timeline: Timeline | null;
  instrument: 'guitar' | 'drums';
  /** called every animation frame; returns song time + live overlay (same as the piano stage) */
  getFrame: (now: number) => Frame;
  title?: string;
}

/** Guitar (tab highway + fretboard) or drum (lanes + kit) stage; a frame is a function of song time. */
export default function InstrumentStage({ timeline, instrument, getFrame, title }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(getFrame);
  frameRef.current = getFrame;
  const reduced = useReducedMotion();
  const model = useMemo<{ beats: Timeline['beats']; g?: GuitarViewNote[]; d?: DrumViewNote[] } | null>(
    () => (timeline ? { beats: timeline.beats, ...(instrument === 'guitar' ? { g: guitarNotes(timeline) } : { d: drumNotes(timeline) }) } : null),
    [timeline, instrument],
  );
  const state = useRef({ model, instrument, reduced, title });
  state.current = { model, instrument, reduced, title };

  useEffect(() => {
    let raf = 0;
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext('2d')!;
    let w = 1;
    let h = 1;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, wrap.clientWidth);
      h = Math.max(1, wrap.clientHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    const loop = () => {
      const s = state.current;
      const f = frameRef.current(performance.now());
      const noteStates = f.live?.noteStates as ReadonlyMap<number, NoteStateName> | undefined;
      const opts = { reducedMotion: s.reduced, noteStates, title: s.title, beats: s.model?.beats };
      if (s.model?.g) renderGuitar(ctx, w, h, s.model.g, f.t, f.live, opts);
      else if (s.model?.d) {
        const pressedLanes = new Map<DrumLane, boolean>();
        for (const [p, ok] of f.live?.pressed ?? []) {
          const lane = laneOf(p);
          if (lane) pressedLanes.set(lane as DrumLane, ok);
        }
        renderDrums(ctx, w, h, s.model.d, f.t, f.live, { ...opts, pressedLanes });
      }
      (window as unknown as { __instrumentStage?: unknown }).__instrumentStage = { instrument: s.instrument, t: f.t, notes: s.model?.g?.length ?? s.model?.d?.length ?? 0 };
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={wrapRef} className="learn-stage instrument-stage" data-testid={`${instrument}-stage`}>
      <canvas ref={canvasRef} role="img" aria-label={instrument === 'guitar' ? 'Guitar view: tab and fretboard' : 'Drum view: lanes and drum kit'} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
