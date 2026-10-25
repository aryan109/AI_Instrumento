'use client';

/**
 * Motion preference (R7): follow the system's "reduce motion" setting by default, or choose
 * always-reduced / full motion in the app. Engines on every page read it.
 */
import { useEffect, useState } from 'react';

export type MotionPref = 'system' | 'reduce' | 'full';
const KEY = 'keysutra.motion';
const EVENT = 'keysutra-motion';

export function getMotionPref(): MotionPref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'reduce' || v === 'full' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function setMotionPref(p: MotionPref) {
  localStorage.setItem(KEY, p);
  window.dispatchEvent(new Event(EVENT));
}

export function shouldReduceMotion(): boolean {
  const p = getMotionPref();
  if (p !== 'system') return p === 'reduce';
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** live value: follows the setting and the system preference */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const update = () => setReduced(shouldReduceMotion());
    update();
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener('change', update);
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener(EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return reduced;
}
