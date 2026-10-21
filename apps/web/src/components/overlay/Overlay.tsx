'use client';

import { useEffect, useRef, useState } from 'react';
import { WebMidiAdapter, type InputEvent } from '@keysutra/learning-engine';

/**
 * Stream overlay (plan P4.7) for OBS's browser source: a transparent page with a compact keyboard
 * and light rising from the keys you play. Plain 2D canvas (no WebGL post-processing), so the
 * background stays truly transparent and it is light on the streaming machine.
 *
 *   /overlay?range=48-84&palette=aurora&labels=1&height=180
 */

const PALETTES: Record<string, string[]> = {
  aurora: ['#00f0ff', '#2f8bff', '#8a5cff', '#ff4fd8'],
  gold: ['#ff9a1f', '#ffc94d', '#ffe9a3'],
  festival: ['#ff7a00', '#ffb81c', '#ff4f8b'],
  monsoon: ['#5fe3d0', '#3fb6e6', '#7c9cff'],
  mono: ['#cfe6ff', '#ffffff'],
};
const BLACK = new Set([1, 3, 6, 8, 10]);
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const QWERTY: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12 };

type Beam = { pitch: number; velocity: number; t0: number; t1: number };

function lerpColor(stops: string[], x: number): string {
  const t = Math.min(1, Math.max(0, x)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const f = t - i;
  const a = parseInt(stops[i].slice(1), 16);
  const b = parseInt(stops[i + 1].slice(1), 16);
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - f) + ((b >> s) & 255) * f);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

export default function Overlay() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const beams = useRef<Beam[]>([]);
  const held = useRef(new Map<number, Beam>());
  const [status, setStatus] = useState('');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const [lo, hi] = (q.get('range') ?? '48-84').split('-').map(Number);
    const stops = PALETTES[q.get('palette') ?? 'aurora'] ?? PALETTES.aurora;
    const labels = q.get('labels') === '1';
    const height = Number(q.get('height') ?? 180);
    // transparent page for OBS
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    const press = (pitch: number, velocity = 100, hostMs = performance.now()) => {
      if (held.current.has(pitch)) return;
      const b = { pitch, velocity, t0: hostMs / 1000, t1: Infinity };
      held.current.set(pitch, b);
      beams.current.push(b);
    };
    const release = (pitch: number, hostMs = performance.now()) => {
      const b = held.current.get(pitch);
      if (b) b.t1 = hostMs / 1000;
      held.current.delete(pitch);
    };
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __overlay: unknown }).__overlay = { press, release, beams, held };

    const midi = new WebMidiAdapter();
    const l = (e: InputEvent) => (e.kind === 'on' ? press(e.pitch, e.velocity, e.hostTime) : release(e.pitch, e.hostTime));
    midi.addListener(l);
    const off = midi.onDevicesChanged((d) => setStatus(d.length ? '' : 'Waiting for a MIDI keyboard…'));
    void midi.init().then((ok) => !ok && setStatus('No Web MIDI here: open this page in Chrome/Edge (or allow MIDI in the browser source).'));
    const kd = (e: KeyboardEvent) => QWERTY[e.key] !== undefined && !e.repeat && press(60 + QWERTY[e.key]);
    const ku = (e: KeyboardEvent) => QWERTY[e.key] !== undefined && release(60 + QWERTY[e.key]);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const whites: number[] = [];
    for (let p = lo; p <= hi; p++) if (!BLACK.has(p % 12)) whites.push(p);
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const W = window.innerWidth;
      const H = height;
      if (c.width !== W * dpr || c.height !== H * dpr) {
        c.width = W * dpr;
        c.height = H * dpr;
        c.style.width = `${W}px`;
        c.style.height = `${H}px`;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const kbH = Math.round(H * 0.32);
      const top = H - kbH;
      const ww = W / whites.length;
      const keyX = (p: number) => {
        if (!BLACK.has(p % 12)) return whites.indexOf(p) * ww + ww / 2;
        return whites.indexOf(p - 1) * ww + ww; // between its neighbours
      };
      const now = performance.now() / 1000;
      beams.current = beams.current.filter((b) => b.t1 === Infinity || now - b.t1 < 1.2);
      // light rising from the keys
      ctx.globalCompositeOperation = 'lighter';
      for (const b of beams.current) {
        const x = keyX(b.pitch);
        const rel = b.t1 === Infinity ? 0 : now - b.t1;
        const h = Math.min(top, (now - b.t0) * 900);
        const lift = rel * 500;
        const alpha = Math.exp(-rel * 2.6) * (0.45 + 0.55 * (b.velocity / 127));
        const col = lerpColor(stops, (b.pitch - lo) / Math.max(1, hi - lo));
        const g = ctx.createLinearGradient(0, top - lift, 0, top - lift - h);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = g;
        const w = ww * (BLACK.has(b.pitch % 12) ? 0.5 : 0.7);
        ctx.fillRect(x - w / 2, top - lift - h, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // compact keyboard
      for (const p of whites) {
        const on = held.current.has(p);
        ctx.fillStyle = on ? lerpColor(stops, (p - lo) / Math.max(1, hi - lo)) : 'rgba(240,238,232,0.92)';
        ctx.fillRect(whites.indexOf(p) * ww + 1, top, ww - 2, kbH);
        if (labels && p % 12 === 0) {
          ctx.fillStyle = '#334';
          ctx.font = `${Math.max(9, ww * 0.35)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`${NAMES[0]}${Math.floor(p / 12) - 1}`, whites.indexOf(p) * ww + ww / 2, H - 6);
        }
      }
      for (let p = lo; p <= hi; p++) {
        if (!BLACK.has(p % 12)) continue;
        const on = held.current.has(p);
        ctx.fillStyle = on ? lerpColor(stops, (p - lo) / Math.max(1, hi - lo)) : 'rgba(12,12,16,0.95)';
        ctx.fillRect(keyX(p) - ww * 0.3, top, ww * 0.6, kbH * 0.62);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      midi.removeListener(l);
      off();
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, []);

  return (
    <div className="overlay-root">
      <canvas ref={canvas} data-testid="overlay-canvas" />
      {status && <p className="overlay-status">{status}</p>}
    </div>
  );
}
