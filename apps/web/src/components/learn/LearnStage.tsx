'use client';

import { useEffect, useRef } from 'react';
import type { Engine, GuideOptions, LabelMode, LiveOverlay, ThemeId, ViewMode, KeyboardFraming } from '@keysutra/engine';
import type { Timeline } from '@keysutra/timeline-schema';
import { shouldReduceMotion, useReducedMotion } from '../motion';

export interface Frame {
  t: number;
  live: LiveOverlay | null;
}

interface Props {
  timeline: Timeline | null;
  theme: ThemeId;
  view: ViewMode;
  /** how much keyboard to show: follow the notes, the song's range, or all 88 keys */
  framing?: KeyboardFraming;
  noteLabels: LabelMode;
  keyLabels: LabelMode;
  guides: GuideOptions;
  /** called every animation frame; returns song time + live overlay */
  getFrame: (now: number) => Frame;
}

/** WebGL stage for the learning modes. The parent owns time; this just renders frames. */
export default function LearnStage({ timeline, theme, view, framing = 'full', noteLabels, keyLabels, guides, getFrame }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const frameRef = useRef(getFrame);
  frameRef.current = getFrame;
  const optsRef = useRef({ timeline, theme, view, framing, noteLabels, keyLabels, guides });
  optsRef.current = { timeline, theme, view, framing, noteLabels, keyLabels, guides };

  useEffect(() => {
    let raf = 0;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    void import('@keysutra/engine').then(({ createEngine }) => {
      if (disposed) return;
      const canvas = canvasRef.current!;
      const wrap = wrapRef.current!;
      const o = optsRef.current;
      const dpr = Math.min(window.devicePixelRatio, 2);
      const engine = createEngine(canvas, {
        width: Math.max(1, wrap.clientWidth),
        height: Math.max(1, wrap.clientHeight),
        pixelRatio: dpr,
        theme: o.theme,
        view: o.view,
        labels: o.noteLabels,
        keyLabels: o.keyLabels,
        quality: 'high',
      });
      engine.setGuides(o.guides);
      engine.setReducedMotion(shouldReduceMotion());
      engine.setFraming(o.framing);
      if (o.timeline) engine.load(o.timeline);
      engineRef.current = engine;
      ro = new ResizeObserver(([e]) => {
        const { width, height } = e.contentRect;
        if (width > 0 && height > 0) engine.resize(Math.floor(width), Math.floor(height), Math.min(window.devicePixelRatio, 2));
      });
      ro.observe(wrap);
      const loop = () => {
        const f = frameRef.current(performance.now());
        engine.setLiveOverlay(f.live);
        engine.render(f.t);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __learnEngine: Engine }).__learnEngine = engine;
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (timeline) engineRef.current?.load(timeline);
  }, [timeline]);
  useEffect(() => engineRef.current?.setTheme(theme), [theme]);
  useEffect(() => engineRef.current?.setView(view), [view]);
  useEffect(() => engineRef.current?.setFraming(framing), [framing]);
  const reduced = useReducedMotion();
  useEffect(() => engineRef.current?.setReducedMotion(reduced), [reduced]);
  useEffect(() => engineRef.current?.setLabels(noteLabels), [noteLabels]);
  useEffect(() => engineRef.current?.setKeyLabels(keyLabels), [keyLabels]);
  useEffect(() => engineRef.current?.setGuides(guides), [guides]);

  return (
    <div ref={wrapRef} className="learn-stage">
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
