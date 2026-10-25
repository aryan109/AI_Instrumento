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
import { addPluginListener, invoke } from '@tauri-apps/api/core';
import { MidiFramer } from '@keysutra/learning-engine';
import { listen } from '@tauri-apps/api/event';
import { copyLibrary, DocLibraryStore, DocResultsStore, IndexedDbLibraryStore, IndexedDbResultsStore, setDocBackend, hasIndexedDb, type DocBackend } from '@keysutra/storage';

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
  const deliver = (id: string, data: number[]) => {
    const inp = inputs.get(id);
    if (!inp) return;
    // the time it reached the page (the native layer adds well under a millisecond)
    const msg = { data: new Uint8Array(data), timeStamp: performance.now() };
    inp.onmidimessage?.(msg);
    for (const f of inp.listeners) f(msg);
  };
  const start = async () => {
    const os = (await invoke<{ os: string }>('app_info').catch(() => ({ os: '' }))).os;
    if (os === 'android' || os === 'ios') {
      // phones and tablets: the keysutra-midi plugin (Android MIDI / CoreMIDI) sends raw bytes
      const framers = new Map<string, MidiFramer>();
      await addPluginListener<{ id: string; data: number[] }>('keysutra-midi', 'message', ({ id, data }) => {
        if (!framers.has(id)) framers.set(id, new MidiFramer((m) => deliver(id, m)));
        framers.get(id)!.feed(data);
      });
      await addPluginListener<{ ports: Port[] }>('keysutra-midi', 'ports', ({ ports }) => sync(ports));
      sync((await invoke<{ ports: Port[] }>('plugin:keysutra-midi|start')).ports);
      return;
    }
    await listen<{ id: string; data: number[] }>('midi-message', (ev) => deliver(ev.payload.id, ev.payload.data));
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

/** page errors go to the app's error log (a file on this computer; nothing is sent anywhere) */
function installErrorLog() {
  const send = (message: string, stack?: string) => void invoke('log_client_error', { message: message.slice(0, 2000), stack: (stack ?? '').slice(0, 8000), page: location.pathname }).catch(() => undefined);
  window.addEventListener('error', (e) => send(e.message || 'error', e.error instanceof Error ? e.error.stack : undefined));
  window.addEventListener('unhandledrejection', (e) => send(e.reason instanceof Error ? e.reason.message : String(e.reason), e.reason instanceof Error ? e.reason.stack : undefined));
}

/** where the app keeps its error and crash logs (desktop only) */
export async function logsDir(): Promise<string | null> {
  if (!isDesktop()) return null;
  return invoke<string>('logs_dir').catch(() => null);
}

/**
 * The app's data in its own SQLite file (app data folder), not the WebView2 profile. The first
 * time, whatever an earlier version kept in IndexedDB is copied across, then the page reloads.
 */
function installStore() {
  const backend: DocBackend = {
    get: (table, key) => invoke<string | null>('doc_get', { table, key }),
    put: (table, key, json, index) => invoke('doc_put', { table, key, json, index: index ?? null }),
    delete: (table, key) => invoke('doc_delete', { table, key }),
    list: (table, index) => invoke<string[]>('doc_list', { table, index: index ?? null }),
    deleteWhere: (table, index) => invoke('doc_delete_where', { table, index }),
    clear: (table) => invoke('doc_clear', { table }),
  };
  setDocBackend(backend);
  void (async () => {
    const store = new DocLibraryStore(backend);
    if (await store.getKv('migratedFromIndexedDb')) return;
    let copied = 0;
    try {
      if (hasIndexedDb()) {
        const r = await copyLibrary(new IndexedDbLibraryStore(), store, new IndexedDbResultsStore(), new DocResultsStore(backend));
        copied = r.songs + r.results;
      }
    } catch {
      /* nothing to move */
    }
    await store.setKv('migratedFromIndexedDb', { at: Date.now(), copied });
    if (copied) location.reload();
  })();
}

/** the platform the app runs on ('windows', 'macos', 'linux', 'android', 'ios'), '' in a browser */
export async function appOs(): Promise<string> {
  if (!isDesktop()) return '';
  return (await invoke<{ os: string }>('app_info').catch(() => ({ os: '' }))).os;
}

/** Android: the Bluetooth devices paired with the phone (asks for the Bluetooth permission) */
export async function pairedBluetoothDevices(): Promise<{ name: string; address: string }[]> {
  return (await invoke<{ devices: { name: string; address: string }[] }>('plugin:keysutra-midi|paired_devices')).devices;
}

/** Android: open a paired Bluetooth LE MIDI device by its address (iOS pairs them in Settings) */
export async function openBluetoothMidi(address: string): Promise<void> {
  await invoke('plugin:keysutra-midi|open_bluetooth', { address });
}

/** the app's database file (desktop only) */
export async function dbPath(): Promise<string | null> {
  if (!isDesktop()) return null;
  return invoke<string>('db_path').catch(() => null);
}

if (isDesktop()) {
  installStore();
  installFetch();
  installMidi();
  installErrorLog();
  document.documentElement.dataset.shell = 'desktop';
}
