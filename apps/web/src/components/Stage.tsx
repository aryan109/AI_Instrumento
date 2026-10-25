'use client';

import type React from 'react';
import { useReducedMotion } from './motion';
import { useEffect, useRef, useState } from 'react';
import type { Engine, LabelMode, Quality, ThemeId, ViewMode, EngineMode, KeyboardFraming } from '@keysutra/engine';
import type { PerformancePlayer } from '@keysutra/audio';
import type { Timeline } from '@keysutra/timeline-schema';

export type Aspect = '16:9' | '9:16' | '1:1';
const RATIO: Record<Aspect, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 };

interface Props {
  timeline: Timeline | null;
  player: PerformancePlayer | null;
  theme: ThemeId;
  labels: LabelMode;
  keyLabels: LabelMode;
  view: ViewMode;
  aspect: Aspect;
  /** outline the areas Shorts/Reels cover with UI (preview only, never exported) */
  showSafeZone: boolean;
  quality: Quality;
  onFrame: (t: number) => void;
  /** learning (incoming notes) or performance (light from the keys, P4.2) */
  mode?: EngineMode;
  /** visual pack id (P4.6); applies its theme and settings */
  pack?: string;
  /** keyboard shown: all 88 keys (default), the song's range, or follow the notes */
  framing?: KeyboardFraming;
  /** drawn over the stage, inside its frame (e.g. the karaoke line) */
  overlay?: React.ReactNode;
}

/** Owns the WebGL canvas + engine and runs the rAF loop, reading time from the audio clock. */
export default function Stage({ timeline, player, theme, labels, keyLabels, view, aspect, showSafeZone, quality, onFrame, mode = 'learning', pack, framing = 'full', overlay }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [fps, setFps] = useState(0);
  const frameCb = useRef(onFrame);
  frameCb.current = onFrame;
  const playerRef = useRef(player);
  playerRef.current = player;
  const boxRef = useRef(box);
  boxRef.current = box;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  // fit the largest box of the chosen aspect into the available space
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const r = RATIO[aspect];
      const w = Math.min(width, height * r);
      setBox({ w: Math.floor(w), h: Math.floor(w / r) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  // engine lifetime (re-created when quality changes: MSAA is fixed at creation)
  useEffect(() => {
    let disposed = false;
    let raf = 0;
    let frames = 0;
    let lastFps = performance.now();
    void import('@keysutra/engine').then(({ createEngine }) => {
      if (disposed) return;
      const canvas = canvasRef.current!;
      const engine = createEngine(canvas, {
        width: Math.max(1, canvas.clientWidth),
        height: Math.max(1, canvas.clientHeight),
        pixelRatio: Math.min(window.devicePixelRatio, quality === 'low' ? 1 : 2),
        theme,
        labels,
        keyLabels,
        view,
        quality,
      });
      engineRef.current = engine;
      if (boxRef.current.w) engine.resize(boxRef.current.w, boxRef.current.h);
      if (timelineRef.current) engine.load(timelineRef.current);
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __engine: Engine }).__engine = engine;
      const loop = () => {
        const p = playerRef.current;
        const start = engine.duration.start;
        // idle poster: show the fully revealed title instead of the black fade-in frame
        const t = p && (p.isPlaying || Math.abs(p.time - start) > 1e-3) ? p.time : start + 2.2;
        engine.render(t);
        frameCb.current(t);
        frames++;
        const now = performance.now();
        if (now - lastFps > 1000) {
          setFps(Math.round((frames * 1000) / (now - lastFps)));
          frames = 0;
          lastFps = now;
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality]);

  useEffect(() => {
    if (timeline) engineRef.current?.load(timeline);
  }, [timeline]);
  useEffect(() => engineRef.current?.setTheme(theme), [theme]);
  useEffect(() => engineRef.current?.setLabels(labels), [labels]);
  useEffect(() => engineRef.current?.setKeyLabels(keyLabels), [keyLabels]);
  useEffect(() => engineRef.current?.setView(view), [view]);
  useEffect(() => engineRef.current?.setFraming(framing), [framing, timeline]);
  const reduced = useReducedMotion();
  useEffect(() => engineRef.current?.setReducedMotion(reduced), [reduced, timeline]);
  useEffect(() => {
    const e = engineRef.current;
    if (!e) return;
    void import('@keysutra/engine').then(({ packById }) => {
      const p = pack ? packById(pack) : undefined;
      if (p) e.applyPreset(p);
      else {
        e.setTheme(theme);
        e.setMode(mode);
        e.setModuleSettings('energy', {});
      }
    });
  }, [mode, pack, theme, timeline]);
  useEffect(() => {
    if (!box.w) return;
    engineRef.current?.resize(box.w, box.h, Math.min(window.devicePixelRatio, quality === 'low' ? 1 : 2));
  }, [box, quality]);

  return (
    <div ref={wrapRef} className="stage-wrap">
      <div className="stage" style={{ width: box.w, height: box.h }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
        <span className="fps">{fps} fps</span>
        {overlay}
        {showSafeZone && aspect === '9:16' && (
          <div className="safe-zone" aria-hidden>
            <i className="sz-top" />
            <i className="sz-right" />
            <i className="sz-bottom">captions &amp; buttons</i>
          </div>
        )}
      </div>
    </div>
  );
}
