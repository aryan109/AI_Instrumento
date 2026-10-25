'use client';
/**
 * Desktop shell bridge (plan X1). Runs when this module loads — before any page code — and only
 * inside the Tauri app:
 *   - `/api/analyzer/…` goes straight to the analyzer (the static build has no Next server to
 *     forward it); the address can be changed in localStorage `keysutra.analyzer`
 *   - `navigator.requestMIDIAccess` is backed by native MIDI (Rust `midir`), so every page's MIDI
 *     code works unchanged — needed on macOS, where the system webview has no Web MIDI
 * In a normal browser it does nothing.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type Listener = (e: { data: Uint8Array; timeStamp: number }) => void;

export const isDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function analyzerBase(): string {
  try {
    return localStorage.getItem('keysutra.analyzer') || 'http://127.0.0.1:8000';
  } catch {
    return 'http://127.0.0.1:8000';
  }
}

function installFetch() {
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith(window.location.origin) ? url.slice(window.location.origin.length) : url;
    if (path.startsWith('/api/analyzer/')) return real(analyzerBase() + path.slice('/api/analyzer'.length), init);
    return real(input, init);
  };
}

interface Port {
  id: string;
  name: string;
}

function installMidi() {
  const inputs = new Map<string, { id: string; name: string; state: string; type: 'input'; onmidimessage: Listener | null; addEventListener: (t: string, f: Listener) => void; removeEventListener: (t: string, f: Listener) => void; listeners: Set<Listener> }>();
  const access: { inputs: typeof inputs; outputs: Map<string, unknown>; onstatechange: ((e: unknown) => void) | null; sysexEnabled: boolean } = { inputs, outputs: new Map<string, unknown>(), onstatechange: null, sysexEnabled: false };
  let started: Promise<void> | null = null;
  const makeInput = (p: Port) => {
    const listeners = new Set<Listener>();
    return {
      id: p.id,
      name: p.name,
      state: 'connected',
      type: 'input' as const,
      onmidimessage: null as Listener | null,
      listeners,
      addEventListener: (t: string, f: Listener) => t === 'midimessage' && listeners.add(f),
      removeEventListener: (t: string, f: Listener) => listeners.delete(f),
    };
  };
  const sync = (ports: Port[]) => {
    const ids = new Set(ports.map((p) => p.id));
    let changed = false;
    for (const p of ports)
      if (!inputs.has(p.id)) {
        inputs.set(p.id, makeInput(p));
        changed = true;
      }
    for (const [id, inp] of inputs)
      if (!ids.has(id)) {
        inp.state = 'disconnected';
        inputs.delete(id);
        changed = true;
      }
    if (changed) access.onstatechange?.({ port: null });
  };
  const start = async () => {
    await listen<{ id: string; data: number[] }>('midi-message', (ev) => {
      const inp = inputs.get(ev.payload.id);
      if (!inp) return;
      // the time it reached the page (the native layer adds well under a millisecond)
      const msg = { data: new Uint8Array(ev.payload.data), timeStamp: performance.now() };
      inp.onmidimessage?.(msg);
      for (const f of inp.listeners) f(msg);
    });
    await listen<Port[]>('midi-ports', (ev) => sync(ev.payload));
    sync(await invoke<Port[]>('midi_start'));
  };
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: async () => {
      started ??= start();
      await started;
      return access;
    },
  });
}

if (isDesktop()) {
  installFetch();
  installMidi();
  document.documentElement.dataset.shell = 'desktop';
}
