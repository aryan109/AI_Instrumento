'use client';

/**
 * Play: songs rendered once on the hub (npm run hub) and played back here as plain video, so a small
 * phone or an old laptop can learn and practise without drawing anything itself.
 *   Learn: watch a section, loop it, slow it down.
 *   Practise: the video stops at each note until you press it (on-screen keys, a MIDI keyboard or
 *   the computer keyboard), then plays on; you get a score per section.
 * A song can be kept on the device (offline.ts): it then plays from there, even without the hub.
 * In the phone and desktop apps the hub is reached by its address (hub-client.ts), and every song is
 * kept on the device by default, so a slow or small device only ever plays finished videos.
 * An app built with its songs inside (bundled.ts) plays only those: no hub, no download.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Timeline } from '@keysutra/timeline-schema';
import { buildSections, sectionNotes, type LearnSection } from '@keysutra/learning-engine';
import { loadBundle, openBundled, type Bundle } from './bundled';
import { connectHub, DEFAULT_HUB, forgetHub, hubFetch, hubLink, hubUrl, needsHubAddress } from './hub-client';
import { forget, getKept, keep, listKept, megabytes, type KeptSong } from './offline';
import { accuracy, isDone, mustWait, press, START, waitSteps, wanted, type WaitState, type WaitStep } from './wait';

interface HubSong {
  id: string;
  name: string;
  title: string;
  state: 'ready' | 'rendering' | 'queued' | 'failed';
  progress?: number;
  error?: string;
  duration?: number;
}

const file = (id: string, f: string) => `/api/hub/renders/${id}/${f}`;
const KEEP_ALL = 'keysutra.keepAll';
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const noteName = (p: number) => `${NAMES[p % 12]}${Math.floor(p / 12) - 1}`;
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
const RATES = [0.5, 0.75, 1];

export default function PlayApp() {
  const [songs, setSongs] = useState<HubSong[] | null>(null);
  const [hub, setHub] = useState(true);
  const [songId, setSongId] = useState<string | null>(null);
  const [upload, setUpload] = useState<string | null>(null);
  const [kept, setKept] = useState<KeptSong[]>([]);
  const refreshKept = useCallback(() => void listKept().then(setKept), []);
  // the apps: is a hub address saved (null: not known yet), and should every song be kept here
  const [linked, setLinked] = useState<boolean | null>(null);
  const [keepAll, setKeepAll] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const failedKeep = useRef(new Set<string>());
  // songs built into the app (undefined: still looking)
  const [bundle, setBundle] = useState<Bundle | null | undefined>(undefined);

  useEffect(() => {
    setSongId(new URLSearchParams(window.location.search).get('song'));
    void (async () => {
      const b = needsHubAddress() ? await loadBundle() : null;
      setBundle(b);
      if (b) setSongs(b.songs.map((s) => ({ id: s.id, name: s.title, title: s.title, state: 'ready', duration: s.duration })));
      else setLinked(hubLink() !== null);
    })();
    try {
      setKeepAll((localStorage.getItem(KEEP_ALL) ?? (needsHubAddress() ? '1' : '0')) === '1');
    } catch {}
    refreshKept();
  }, [refreshKept]);

  const refresh = useCallback(async () => {
    if (hubLink() === null) return;
    const r = await hubFetch('/api/hub/songs', { cache: 'no-store' });
    if (r?.status === 401) {
      // the access code is needed again (a new code on the hub, or the cookie was cleared)
      if (needsHubAddress()) {
        forgetHub();
        setLinked(false);
      } else window.location.href = `/unlock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return;
    }
    if (!r?.ok) {
      setHub(false);
      setSongs([]);
      return;
    }
    const j = (await r.json()) as { hub: boolean; songs: HubSong[] };
    setHub(j.hub);
    setSongs(j.songs);
  }, []);

  useEffect(() => {
    if (!linked) return;
    void refresh();
    const busy = songs?.some((s) => s.state === 'rendering' || s.state === 'queued');
    const t = setInterval(() => void refresh(), busy ? 3000 : 20000);
    return () => clearInterval(t);
  }, [refresh, songs, linked]);

  // keep every song on this device, one at a time, while the hub can be reached
  useEffect(() => {
    if (bundle || !keepAll || !hub || syncing !== null || !songs) return;
    const todo = songs.filter((s) => s.state === 'ready' && !kept.some((k) => k.id === s.id) && !failedKeep.current.has(s.id));
    if (!todo.length) return;
    const s = todo[0];
    const more = todo.length > 1 ? ` (${todo.length - 1} more)` : '';
    setSyncing(`Keeping ${s.title} on this device… 0%${more}`);
    void keep(s, (f) => setSyncing(`Keeping ${s.title} on this device… ${Math.round(f * 100)}%${more}`))
      .catch(() => failedKeep.current.add(s.id))
      .finally(() => {
        setSyncing(null);
        refreshKept();
      });
  }, [bundle, keepAll, hub, syncing, songs, kept, refreshKept]);

  const setKeepAllSaved = (on: boolean) => {
    setKeepAll(on);
    try {
      localStorage.setItem(KEEP_ALL, on ? '1' : '0');
    } catch {}
  };

  const open = (id: string | null) => {
    setSongId(id);
    const url = id ? `/play?song=${id}` : '/play';
    window.history.pushState(null, '', url);
  };

  const add = async (f: File) => {
    setUpload(`Sending ${f.name}…`);
    const body = new FormData();
    body.append('file', f);
    const r = await hubFetch('/api/hub/songs', { method: 'POST', body });
    const j = r ? await r.json().catch(() => ({})) : {};
    setUpload(r?.ok ? `${j.name} added: its video is being made.` : (j.error ?? 'Could not reach the hub.'));
    void refresh();
  };

  // the hub's songs, plus kept ones the hub no longer has (or cannot be reached for)
  const keptIds = new Set(kept.map((k) => k.id));
  const listed: HubSong[] = [
    ...(songs ?? []),
    ...kept.filter((k) => !songs?.some((s) => s.id === k.id)).map((k) => ({ id: k.id, name: k.title, title: k.title, state: 'ready' as const, duration: k.duration })),
  ];
  const song = listed.find((s) => s.id === songId && s.state === 'ready');

  return (
    <div className="play">
      <header className="play-top">
        {song ? (
          <button className="ghost" onClick={() => open(null)}>
            ← Songs
          </button>
        ) : (
          <Link href="/learn" className="ghost">
            Full app
          </Link>
        )}
        <h1>{song ? song.title : 'Play'}</h1>
      </header>

      {linked === false && !song ? (
        <ConnectHub
          onDone={() => {
            setLinked(true);
            setHub(true);
            setSongs(null);
          }}
        />
      ) : song ? (
        <Player key={song.id} song={song} bundled={!!bundle} kept={kept.find((k) => k.id === song.id) ?? null} online={hub} onKeptChange={refreshKept} />
      ) : bundle ? (
        <main className="play-list">
          <ul>
            {listed.map((s) => (
              <li key={s.id}>
                <button className="play-song" onClick={() => open(s.id)} data-testid="play-song">
                  <span className="t">{s.title}</span>
                  <span className="s">{Math.round(s.duration ?? 0)} s · in this app</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="hint" data-testid="play-bundle">
            {bundle.songs.length} song{bundle.songs.length > 1 ? 's' : ''} built into this app (version {bundle.version}). New songs come with a new version of the app.
          </p>
        </main>
      ) : (
        <main className="play-list">
          {!hub && (
            <p className="hint">
              {kept.length ? 'The hub cannot be reached right now: these are the songs kept on this device.' : 'The hub cannot be reached. Start it with npm run hub on the hub computer; songs and their videos appear here.'}
            </p>
          )}
          {songs === null && <p className="hint">Loading…</p>}
          <ul>
            {listed.map((s) => (
              <li key={s.id}>
                <button className="play-song" disabled={s.state !== 'ready'} onClick={() => open(s.id)} data-testid="play-song">
                  <span className="t">{s.title}</span>
                  <span className="s">
                    {s.state === 'ready' && `${Math.round(s.duration ?? 0)} s · ${keptIds.has(s.id) ? 'on this device' : 'ready'}`}
                    {s.state === 'rendering' && `making the video… ${Math.round((s.progress ?? 0) * 100)}%`}
                    {s.state === 'queued' && 'waiting to be made'}
                    {s.state === 'failed' && `could not be made: ${s.error ?? ''}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hub && (
            <label className="ghost play-add">
              Add a song (MIDI)
              <input type="file" accept=".mid,.midi,audio/midi" hidden onChange={(e) => e.target.files?.[0] && void add(e.target.files[0])} />
            </label>
          )}
          {upload && <p className="hint">{upload}</p>}
          <div className="play-sync">
            <label className="check">
              <input type="checkbox" checked={keepAll} onChange={(e) => setKeepAllSaved(e.target.checked)} data-testid="play-keep-all" /> Keep every song on this device
            </label>
            <span className="hint" data-testid="play-sync-status">
              {syncing ?? (kept.length ? `${kept.length} song${kept.length > 1 ? 's' : ''} on this device (${megabytes(kept.reduce((n, k) => n + k.bytes, 0))})` : 'Kept songs play without the Wi-Fi.')}
            </span>
            {needsHubAddress() && linked && (
              <span className="hint">
                Hub: {hubLink()?.base}{' '}
                <button
                  className="link"
                  onClick={() => {
                    forgetHub();
                    setLinked(false);
                  }}
                >
                  Change
                </button>
              </span>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

// -------------------------------------------------------------------------------------- player

function Player({ song, bundled, kept, online, onKeptChange }: { song: HubSong; bundled: boolean; kept: KeptSong | null; online: boolean; onKeptChange: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [tl, setTl] = useState<Timeline | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [mode, setMode] = useState<'learn' | 'practise'>('learn');
  const [secIdx, setSecIdx] = useState(0);
  const [loop, setLoop] = useState(true);
  const [rate, setRate] = useState(1);
  const [wait, setWait] = useState<WaitState>(START);
  const [running, setRunning] = useState(false);
  const [flash, setFlash] = useState<{ pitch: number; ok: boolean } | null>(null);

  // a kept song plays from the device; otherwise the video streams from the hub
  const isKept = !!kept;
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    (async () => {
      if (bundled) {
        // built into the app: the last one opened stays in memory, so no URL to revoke here
        setError('Opening the song…');
        try {
          const b = await openBundled(song.id);
          if (gone) return;
          setTl(b.timeline);
          setSrc(b.url);
          setError(null);
        } catch (e) {
          if (!gone) setError(`Could not open the song: ${(e as Error).message}`);
        }
        return;
      }
      const rec = isKept ? await getKept(song.id) : undefined;
      if (gone) return;
      if (rec) {
        url = URL.createObjectURL(rec.video);
        setTl(rec.timeline);
        setSrc(url);
        return;
      }
      setSrc(hubUrl(file(song.id, 'video.mp4')));
      const r = await hubFetch(file(song.id, 'timeline.json'));
      if (gone) return;
      if (r?.ok) setTl((await r.json()) as Timeline);
      else setError(`Could not load the song${r ? `: ${r.statusText}` : ': the hub cannot be reached'}`);
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [song.id, isKept, bundled]);

  const keepHere = async () => {
    setSaving(0);
    setError(null);
    try {
      await keep(song, setSaving);
      onKeptChange();
    } catch (e) {
      setError(`Could not keep it on this device: ${(e as Error).message}`);
    } finally {
      setSaving(null);
    }
  };

  const sections = useMemo(() => (tl ? buildSections(tl) : []), [tl]);
  const section: LearnSection | undefined = sections[secIdx];
  const t0 = tl?.meta.trimStart ?? 0;
  const win = useMemo(() => {
    if (!section) return null;
    const dur = song.duration ?? Infinity;
    return { start: Math.max(0, section.start - t0), end: Math.min(dur, section.end - t0) };
  }, [section, t0, song.duration]);
  const steps = useMemo<WaitStep[]>(() => (tl && section ? waitSteps(sectionNotes(tl, section), t0) : []), [tl, section, t0]);
  const range = useMemo(() => {
    if (!tl?.notes.length) return { lo: 60, hi: 71 };
    const ps = tl.notes.map((n) => n.pitch);
    return { lo: Math.floor(Math.min(...ps) / 12) * 12, hi: Math.floor(Math.max(...ps) / 12) * 12 + 11 };
  }, [tl]);

  // the frame loop reads these without re-subscribing
  const live = useRef({ mode, loop, win, steps, wait, running });
  live.current = { mode, loop, win, steps, wait, running };

  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      const { mode, loop, win, steps, wait, running } = live.current;
      if (!v || !win || v.paused) return;
      const t = v.currentTime;
      if (mode === 'practise' && running) {
        if (mustWait(steps, wait, t)) {
          v.pause();
          v.currentTime = steps[wait.step].t;
          return;
        }
        if (isDone(steps, wait) && t >= win.end) {
          v.pause();
          setRunning(false);
        }
        return;
      }
      if (mode === 'learn' && t >= win.end) {
        if (loop) v.currentTime = win.start;
        else v.pause();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const goTo = (i: number) => {
    setSecIdx(i);
    setRunning(false);
    setWait(START);
    const s = sections[i];
    if (video.current && s) {
      video.current.pause();
      video.current.currentTime = Math.max(0, s.start - t0);
    }
  };

  const startPractise = () => {
    const v = video.current;
    if (!v || !win) return;
    setWait(START);
    setRunning(true);
    v.currentTime = win.start;
    void v.play();
  };

  const onPress = useCallback((pitch: number) => {
    tone(pitch);
    const { mode, steps, wait, running } = live.current;
    if (mode !== 'practise' || !running) return;
    const r = press(steps, wait, pitch);
    setWait(r.state);
    live.current.wait = r.state;
    if (r.result === 'hit' || r.result === 'wrong') setFlash({ pitch, ok: r.result === 'hit' });
    const v = video.current;
    if (v && v.paused && r.result === 'hit' && !mustWait(steps, r.state, v.currentTime)) void v.play();
  }, []);

  useMidiInput(onPress);
  useComputerKeys(range.lo, onPress);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 250);
    return () => clearTimeout(t);
  }, [flash]);

  const lit = mode === 'practise' && running ? wanted(steps, wait) : [];
  const finished = mode === 'practise' && !running && wait.step > 0 && isDone(steps, wait);

  return (
    <main className="play-player">
      <video
        ref={video}
        src={src ?? undefined}
        playsInline
        preload="metadata"
        controls={mode === 'learn'}
        onLoadedMetadata={() => video.current && (video.current.playbackRate = rate)}
        data-testid="play-video"
      />
      {error && <p className="hint">{error}</p>}
      <p className="play-keep">
        {bundled ? null : kept ? (
          <>
            On this device ({megabytes(kept.bytes)}): plays without the hub.{' '}
            <button className="link" onClick={() => void forget(song.id).then(onKeptChange)}>
              Remove
            </button>
          </>
        ) : saving !== null ? (
          `Keeping it on this device… ${Math.round(saving * 100)}%`
        ) : online ? (
          <button className="ghost" onClick={() => void keepHere()} data-testid="play-keep">
            Keep on this device
          </button>
        ) : null}
      </p>

      <div className="play-controls">
        <div className="seg" role="tablist" aria-label="Mode">
          {(['learn', 'practise'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              className={mode === m ? 'on' : ''}
              onClick={() => {
                setMode(m);
                setRunning(false);
                setWait(START);
                video.current?.pause();
              }}
            >
              {m === 'learn' ? 'Learn' : 'Practise'}
            </button>
          ))}
        </div>
        <div className="seg" aria-label="Speed">
          {RATES.map((r) => (
            <button key={r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)} aria-pressed={rate === r}>
              {r * 100}%
            </button>
          ))}
        </div>
        {mode === 'learn' && (
          <label className="check">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop section
          </label>
        )}
      </div>

      <nav className="play-sections" aria-label="Sections" data-testid="play-sections">
        {sections.map((s, i) => (
          <button key={s.key} className={i === secIdx ? 'on' : ''} onClick={() => goTo(i)}>
            {i + 1}
            <small>{s.noteCount} notes</small>
          </button>
        ))}
      </nav>

      {mode === 'learn' ? (
        <div className="play-actions">
          <button
            className="primary"
            onClick={() => {
              if (!video.current || !win) return;
              video.current.currentTime = win.start;
              void video.current.play();
            }}
          >
            ▶ Play section {secIdx + 1}
          </button>
          <p className="hint">Watch the lit keys, then switch to Practise.</p>
        </div>
      ) : (
        <div className="play-actions" data-testid="play-practise">
          {!running && (
            <button className="primary" onClick={startPractise}>
              {finished ? 'Again' : `Start section ${secIdx + 1}`}
            </button>
          )}
          {finished && secIdx + 1 < sections.length && (
            <button className="ghost" onClick={() => goTo(secIdx + 1)}>
              Next section →
            </button>
          )}
          <p className="play-status" aria-live="polite">
            {running && lit.length > 0 && `Press ${lit.map(noteName).join(' + ')}`}
            {running && !lit.length && 'Well done…'}
            {finished && `Section ${secIdx + 1}: ${Math.round(accuracy(wait) * 100)}% right (${wait.hits} right, ${wait.wrong} wrong)`}
            {!running && !finished && 'The video stops at each note until you press it.'}
          </p>
        </div>
      )}

      <Keys lo={range.lo} hi={range.hi} lit={lit} flash={flash} onPress={onPress} />
    </main>
  );
}

// -------------------------------------------------------------------------------------- the apps: connect to the hub

function ConnectHub({ onDone }: { onDone: () => void }) {
  const [address, setAddress] = useState(DEFAULT_HUB);
  const [code, setCode] = useState('');
  const [state, setState] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('Connecting…');
    const r = await connectHub(address, code);
    if (r.ok) onDone();
    else setState(r.error);
  };
  return (
    <main className="play-connect" data-testid="play-connect">
      <p className="hint">The hub computer makes the videos; this device plays them. Connect once, on the same Wi-Fi.</p>
      <form onSubmit={(e) => void submit(e)} className="unlock-form">
        <label htmlFor="hub-address">Hub address</label>
        <input id="hub-address" value={address} onChange={(e) => setAddress(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} />
        <label htmlFor="hub-code">Access code</label>
        <input id="hub-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH" autoCapitalize="characters" autoComplete="off" spellCheck={false} required />
        <button className="primary" type="submit">
          Connect
        </button>
      </form>
      <p className="hint" role="status">
        {state ?? 'Both are shown on the hub computer when npm run hub starts.'}
      </p>
    </main>
  );
}

// -------------------------------------------------------------------------------------- keyboard

function Keys({ lo, hi, lit, flash, onPress }: { lo: number; hi: number; lit: number[]; flash: { pitch: number; ok: boolean } | null; onPress: (p: number) => void }) {
  const whites = [];
  for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites.push(p);
  const w = 100 / whites.length;
  const cls = (p: number) => [lit.includes(p) ? 'lit' : '', flash?.pitch === p ? (flash.ok ? 'ok' : 'bad') : ''].join(' ');
  return (
    <div className="play-keys" role="group" aria-label="Piano keys">
      {whites.map((p, i) => (
        <button key={p} className={`white ${cls(p)}`} style={{ left: `${i * w}%`, width: `${w}%` }} onPointerDown={(e) => (e.preventDefault(), onPress(p))} aria-label={noteName(p)}>
          {p % 12 === 0 && <span>{noteName(p)}</span>}
        </button>
      ))}
      {whites.map((p, i) =>
        isBlack(p + 1) && p + 1 <= hi ? (
          <button key={p + 1} className={`black ${cls(p + 1)}`} style={{ left: `${(i + 1) * w - w * 0.3}%`, width: `${w * 0.6}%` }} onPointerDown={(e) => (e.preventDefault(), onPress(p + 1))} aria-label={noteName(p + 1)} />
        ) : null,
      )}
    </div>
  );
}

// -------------------------------------------------------------------------------------- input and sound

/** a MIDI keyboard, where the browser allows it (it needs https or localhost) */
function useMidiInput(onPress: (p: number) => void) {
  const cb = useRef(onPress);
  cb.current = onPress;
  useEffect(() => {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    if (!nav.requestMIDIAccess) return;
    let access: MIDIAccess | null = null;
    const listen = (a: MIDIAccess) =>
      a.inputs.forEach((input) => {
        input.onmidimessage = (e) => {
          const d = e.data;
          if (d && (d[0] & 0xf0) === 0x90 && d[2] > 0) cb.current(d[1]);
        };
      });
    nav
      .requestMIDIAccess()
      .then((a) => {
        access = a;
        listen(a);
        a.onstatechange = () => listen(a);
      })
      .catch(() => {});
    return () => access?.inputs.forEach((i) => (i.onmidimessage = null));
  }, []);
}

/** a laptop keyboard: A S D F G H J K L are the white keys from the lowest C shown, W E T Y U O P the black keys */
function useComputerKeys(lo: number, onPress: (p: number) => void) {
  const cb = useRef(onPress);
  cb.current = onPress;
  useEffect(() => {
    const map: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15 };
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const off = map[e.key.toLowerCase()];
      if (off !== undefined) cb.current(lo + off);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [lo]);
}

let ctx: AudioContext | null = null;
/** a short soft tone for the key you pressed (the video carries the song's own piano) */
function tone(pitch: number) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.55);
  } catch {
    // no audio on this device: the lit keys still show what to press
  }
}
