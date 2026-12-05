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
 * Progress (progress.ts) is kept per song: it continues where the learner stopped and shows how
 * much is learned. The Letters view (letters.ts) writes the section as a line of note letters.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Timeline } from '@keysutra/timeline-schema';
import { buildSections, sectionNotes, type LearnSection } from '@keysutra/learning-engine';
import { pianoFingering } from '@keysutra/music-core';
import { loadBundle, openBundled, type Bundle } from './bundled';
import { connectHub, DEFAULT_HUB, forgetHub, hubFetch, hubLink, hubUrl, needsHubAddress } from './hub-client';
import { forget, getKept, keep, listKept, megabytes, type KeptSong } from './offline';
import Logo from '../Logo';
import HelpButton from '../help/HelpButton';
import { letterLine, tokenAt, type LetterToken } from './letters';
import { EMPTY, isLearned, keepStorage, learnedShare, loadProgress, resetProgress, saveProgress, withPlace, withScore, type SongProgress } from './progress';
import { useMicListener } from './mic';
import MicSetup from './MicSetup';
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
const VIEW = 'keysutra.view';
const FINGERS = 'keysutra.fingers';
type View = 'video' | 'letters' | 'both';
const VIEWS: { id: View; label: string }[] = [
  { id: 'video', label: 'Video' },
  { id: 'letters', label: 'Letters' },
  { id: 'both', label: 'Both' },
];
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
  // each song's saved progress, read again when coming back to the list
  const [progress, setProgress] = useState<Record<string, SongProgress>>({});
  const [playing, setPlaying] = useState(false);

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
    keepStorage();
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
  const listedIds = listed.map((s) => s.id).join(',');
  useEffect(() => {
    if (songId) return;
    setProgress(Object.fromEntries(listedIds.split(',').filter(Boolean).map((id) => [id, loadProgress(id)])));
  }, [songId, listedIds]);
  const learnedNote = (id: string) => {
    const p = progress[id];
    if (!p?.updated) return null;
    const pct = Math.round((p.share ?? 0) * 100);
    return (
      <span className="play-song-progress" data-testid="play-song-progress">
        <span className="ring" style={{ ['--pct' as string]: `${pct}%` }} aria-hidden="true" />
        <em>{pct}% learned</em>
      </span>
    );
  };
  // the song played last, to continue
  const lastId = Object.entries(progress)
    .filter(([id, p]) => p.place && listed.some((s) => s.id === id && s.state === 'ready'))
    .sort((a, b) => b[1].updated - a[1].updated)[0]?.[0];
  const last = lastId ? listed.find((s) => s.id === lastId) : undefined;
  const lastPlace = lastId ? progress[lastId].place : null;
  const continueCard = last && lastPlace && (
    <button className="play-continue" onClick={() => open(last.id)} data-testid="play-continue" data-help="continue">
      <span className="k">Continue</span>
      <span className="t">{last.title}</span>
      <span className="s">
        {lastPlace.mode === 'practise' ? 'Practise' : 'Learn'} · {Math.round(lastPlace.rate * 100)}% speed
      </span>
    </button>
  );
  const card = (s: HubSong, status: React.ReactNode, disabled = false) => (
    <li key={s.id}>
      <button className="play-song" disabled={disabled} onClick={() => open(s.id)} data-testid="play-song" data-help="song">
        <span className="mastery" style={{ ['--pct' as string]: `${Math.round((progress[s.id]?.share ?? 0) * 100)}%` }} aria-hidden="true">
          {Math.round((progress[s.id]?.share ?? 0) * 100)}%
        </span>
        <span className="body">
          <span className="t">{s.title}</span>
          <span className="s">{status}</span>
          {!disabled && learnedNote(s.id)}
        </span>
        {!disabled && <span className="go">{progress[s.id]?.updated ? 'Resume' : 'Play'}</span>}
      </button>
    </li>
  );

  return (
    <div className="play">
      {!song && (
        <header className="play-top">
          <h1 className="brand-title">
            <Logo size={30} /> <span className="ks-word">KEYSUTRA</span>
          </h1>
          <span className="grow" />
          <Link href="/help" className="ghost">
            Help
          </Link>
          {!bundle && (
            <Link href="/learn" className="ghost">
              Full app
            </Link>
          )}
        </header>
      )}

      {linked === false && !song ? (
        <ConnectHub
          onDone={() => {
            setLinked(true);
            setHub(true);
            setSongs(null);
          }}
        />
      ) : song ? (
        <Player key={song.id} song={song} bundled={!!bundle} kept={kept.find((k) => k.id === song.id) ?? null} online={hub} onKeptChange={refreshKept} onBack={() => open(null)} onPlaying={setPlaying} />
      ) : bundle ? (
        <main className="play-list">
          {continueCard}
          <ul>{listed.map((s) => card(s, `${Math.round(s.duration ?? 0)} s · in this app`))}</ul>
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
          {continueCard}
          <ul>
            {listed.map((s) =>
              card(
                s,
                s.state === 'ready'
                  ? `${Math.round(s.duration ?? 0)} s · ${keptIds.has(s.id) ? 'on this device' : 'ready'}`
                  : s.state === 'rendering'
                    ? `making the video… ${Math.round((s.progress ?? 0) * 100)}%`
                    : s.state === 'queued'
                      ? 'waiting to be made'
                      : `could not be made: ${s.error ?? ''}`,
                s.state !== 'ready',
              ),
            )}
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
      {linked !== false || song ? <HelpButton dim={playing && !!song} /> : null}
    </div>
  );
}

// -------------------------------------------------------------------------------------- player

function Player({ song, bundled, kept, online, onKeptChange, onBack, onPlaying }: { song: HubSong; bundled: boolean; kept: KeptSong | null; online: boolean; onKeptChange: () => void; onBack: () => void; onPlaying: (on: boolean) => void }) {
  const [sheet, setSheet] = useState(false);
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
  const [playing, setPlaying] = useState(false);
  const [view, setViewState] = useState<View>('video');
  const [cur, setCur] = useState(-1);
  const [prog, setProg] = useState<SongProgress>(EMPTY);
  const [resumed, setResumed] = useState<number | null>(null);
  const [showFingers, setShowFingersState] = useState(true);
  const [micOn, setMicOn] = useState(false);

  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW) as View | null;
      if (v && VIEWS.some((x) => x.id === v)) setViewState(v);
    } catch {}
    setProg(loadProgress(song.id));
    try {
      if (localStorage.getItem(FINGERS) === 'off') setShowFingersState(false);
    } catch {}
  }, [song.id]);
  const setShowFingers = (on: boolean) => {
    setShowFingersState(on);
    try {
      localStorage.setItem(FINGERS, on ? 'on' : 'off');
    } catch {}
  };
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW, v);
    } catch {}
  };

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

  // which finger plays each note (the same fingers the video shows on the falling notes)
  const fingers = useMemo(() => (tl ? pianoFingering(tl.notes) : new Map<number, number>()), [tl]);
  const pitchOf = useMemo(() => new Map((tl?.notes ?? []).map((n) => [n.id, n.pitch])), [tl]);
  const tokens = useMemo<LetterToken[]>(() => (tl && section ? letterLine(sectionNotes(tl, section), tl.meta.bpm) : []), [tl, section]);

  // progress: save it, and continue where the learner stopped
  const progRef = useRef(prog);
  progRef.current = prog;
  const updateProgress = useCallback(
    (f: (p: SongProgress) => SongProgress) => {
      const next = { ...f(progRef.current) };
      next.share = learnedShare(sections, next);
      progRef.current = next;
      setProg(next);
      saveProgress(song.id, next);
    },
    [sections, song.id],
  );
  const pendingSeek = useRef<number | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !sections.length || !src) return;
    restored.current = true;
    const place = loadProgress(song.id).place;
    if (!place) return;
    const i = sections.findIndex((s) => s.key === place.section);
    if (i < 0) return;
    setSecIdx(i);
    setMode(place.mode);
    setRate(place.rate);
    setResumed(i);
    const v = video.current;
    if (v && v.readyState >= 1) v.currentTime = place.time;
    else pendingSeek.current = place.time;
  }, [sections, src, song.id]);

  // the frame loop reads these without re-subscribing
  const micLive = useRef(false);
  const live = useRef({ mode, loop, win, steps, wait, running, tokens, t0, section, rate });
  live.current = { mode, loop, win, steps, wait, running, tokens, t0, section, rate };

  const savePlace = useCallback(
    (el?: HTMLVideoElement | null) => {
      const { section, mode, rate } = live.current;
      const v = el ?? video.current;
      if (!section || !v || !restored.current) return;
      // a restored place not applied to the video yet is still the place
      updateProgress((p) => withPlace(p, { section: section.key, mode, rate, time: pendingSeek.current ?? v.currentTime }));
    },
    [updateProgress],
  );
  // also when the app is closed or sent to the background
  useEffect(() => {
    const el = video.current;
    const save = () => savePlace(el);
    const hide = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', save);
    const every = setInterval(() => el && !el.paused && save(), 5000);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', save);
      clearInterval(every);
      save(); // leaving the song (back to the list)
    };
  }, [savePlace]);

  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate]);

  const curRef = useRef(-1);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      const { mode, loop, win, steps, wait, running, tokens, t0 } = live.current;
      if (!v || !win || v.paused) return;
      const t = v.currentTime;
      if (mode === 'learn') {
        const k = tokenAt(tokens, t + t0);
        if (k !== curRef.current) setCur((curRef.current = k));
      }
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
    setResumed(null);
    setCur((curRef.current = -1));
    const s = sections[i];
    if (video.current && s) {
      video.current.pause();
      video.current.currentTime = Math.max(0, s.start - t0);
      live.current.section = s;
      savePlace();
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
    // with the microphone on the app stays silent, so it hears only the piano
    if (!micLive.current) tone(pitch);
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

  // the microphone: hears the notes Practise waits for (and names a wrong one), with the video muted
  const listening = micOn && mode === 'practise';
  micLive.current = listening;
  const mic = useMicListener(listening, lit, (h) => onPress(h.pitch));
  useEffect(() => {
    if (video.current) video.current.muted = listening;
  }, [listening, src]);
  const finished = mode === 'practise' && !running && wait.step > 0 && isDone(steps, wait);

  // a finished Practise run counts towards "learned"
  useEffect(() => {
    if (finished && section) updateProgress((p) => withScore(p, section.key, accuracy(wait)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finished run
  }, [finished]);
  useEffect(() => {
    if (restored.current) savePlace();
  }, [mode, rate, savePlace]);

  const share = learnedShare(sections, prog);
  // the transport bar (design system v2): our own play / pause, time and scrubber instead of the browser's
  const [clock, setClock] = useState({ now: 0, dur: 0 });
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const tick = () => setClock({ now: v.currentTime, dur: Number.isFinite(v.duration) ? v.duration : 0 });
    v.addEventListener('timeupdate', tick);
    v.addEventListener('loadedmetadata', tick);
    v.addEventListener('seeked', tick);
    return () => {
      v.removeEventListener('timeupdate', tick);
      v.removeEventListener('loadedmetadata', tick);
      v.removeEventListener('seeked', tick);
    };
  }, [src]);
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const shownTok = mode === 'practise' ? (running || finished ? wait.step : -1) : cur;
  // the finger for each key to press now
  const litFingers = new Map<number, number>();
  if (showFingers && lit.length && tokens[wait.step])
    for (const id of tokens[wait.step].noteIds) {
      const f = fingers.get(id);
      const pitch = pitchOf.get(id);
      if (f && pitch !== undefined) litFingers.set(pitch, f);
    }

  useEffect(() => onPlaying(playing), [playing, onPlaying]);
  const switchMode = (m: 'learn' | 'practise') => {
    setMode(m);
    setRunning(false);
    setWait(START);
    video.current?.pause();
  };
  const playSection = () => {
    const v = video.current;
    if (!v || !win) return;
    if (playing) return v.pause();
    if (v.currentTime < win.start || v.currentTime >= win.end - 0.05) v.currentTime = win.start;
    void v.play();
  };

  return (
    <main className="play-player">
      <div className="play-bar">
        <button className="icon-btn" onClick={onBack} aria-label="Songs" data-help="back">
          ←
        </button>
        <h1>{song.title}</h1>
        <div className="seg" role="tablist" aria-label="Mode" data-help="mode">
          {(['learn', 'practise'] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => switchMode(m)} data-help={m === 'learn' ? 'mode-learn' : 'mode-practise'}>
              {m === 'learn' ? 'Learn' : 'Practise'}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => setSheet(true)} aria-label="Settings" aria-expanded={sheet} data-testid="play-settings" data-help="settings">
          ⚙
        </button>
      </div>

      <video
        ref={video}
        src={src ?? undefined}
        playsInline
        preload="metadata"
        className={view === 'letters' ? 'hidden-picture' : undefined}
        onLoadedMetadata={() => {
          const v = video.current;
          if (!v) return;
          v.playbackRate = rate;
          if (pendingSeek.current !== null) v.currentTime = pendingSeek.current;
          pendingSeek.current = null;
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          savePlace();
        }}
        data-testid="play-video"
        data-help="video"
      />
      {mode === 'learn' && view !== 'letters' && (
        <div className="play-transport" data-testid="play-transport">
          <button className="tp-play" onClick={() => (playing ? video.current?.pause() : void video.current?.play())} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <span className="play-time">{mmss(clock.now)}</span>
          <input
            type="range"
            min={0}
            max={clock.dur || 1}
            step={0.1}
            value={Math.min(clock.now, clock.dur || 1)}
            onChange={(e) => {
              if (video.current) video.current.currentTime = Number(e.target.value);
            }}
            aria-label="Position in the song"
            style={{ ['--pct' as string]: `${clock.dur ? (clock.now / clock.dur) * 100 : 0}%` }}
          />
          <span className="play-time">{mmss(clock.dur)}</span>
        </div>
      )}
      {view !== 'video' && <NoteStrip tokens={tokens} current={shownTok} fingers={showFingers ? fingers : null} pitchOf={pitchOf} />}
      {resumed !== null && (
        <p className="play-resume" data-testid="play-resume">
          Continued where you stopped: section {resumed + 1}.{' '}
          <button className="link" onClick={() => goTo(0)}>
            Start over
          </button>
        </p>
      )}
      {error && <p className="hint">{error}</p>}

      <div className="play-controls" data-testid={mode === 'practise' ? 'play-practise' : 'play-learn'}>
        {mode === 'learn' ? (
          <>
            <button className="primary" onClick={playSection} data-testid="play-learn-play" data-help="play">
              {playing ? '❚❚ Pause' : `▶ Play section ${secIdx + 1}`}
            </button>
            <button className={`toggle ${loop ? 'on' : ''}`} aria-pressed={loop} onClick={() => setLoop(!loop)} data-help="loop">
              ⟲ Loop
            </button>
          </>
        ) : (
          <>
            {!running && (
              <button className="primary" onClick={startPractise} data-help="start">
                {finished ? 'Again' : `Start section ${secIdx + 1}`}
              </button>
            )}
            <button className={`toggle mic ${micOn ? 'on' : ''}`} aria-pressed={micOn} onClick={() => setMicOn(!micOn)} data-testid="play-mic" data-help="mic">
              🎤 Mic
              {mic.state === 'on' && (
                <span className="meter" aria-hidden>
                  <i style={{ width: `${Math.round(mic.level * 100)}%` }} />
                </span>
              )}
            </button>
            {finished && secIdx + 1 < sections.length && (
              <button className="ghost" onClick={() => goTo(secIdx + 1)}>
                Next section →
              </button>
            )}
          </>
        )}
        <div className="seg" aria-label="Speed" data-help="speed">
          {RATES.map((r) => (
            <button key={r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)} aria-pressed={rate === r}>
              {r * 100}%
            </button>
          ))}
        </div>
      </div>
      {mode === 'practise' && micOn && mic.state !== 'on' && (
        <p className="hint" data-testid="play-mic-state">
          {mic.state === 'starting' && 'Starting the microphone…'}
          {mic.state === 'refused' && 'The app may not use the microphone. Allow it for KeySutra in the phone’s settings, then press 🎤 Mic again.'}
          {mic.state === 'error' && 'The microphone did not start on this device. Use the on-screen keys, a MIDI keyboard or the computer keys.'}
        </p>
      )}
      <p className={`play-status${mode === 'practise' && running && lit.length > 0 ? ' has-hud' : ''}`} aria-live="polite">
        {mode === 'learn' && (view === 'video' ? 'Watch the lit keys, then switch to Practise.' : 'Follow the letters, then switch to Practise.')}
        {mode === 'practise' && running && lit.length > 0 && `Press ${lit.map(noteName).join(' + ')}`}
        {mode === 'practise' && running && !lit.length && 'Well done…'}
        {mode === 'practise' && finished && `Section ${secIdx + 1}: ${Math.round(accuracy(wait) * 100)}% right (${wait.hits} right, ${wait.wrong} wrong)`}
        {mode === 'practise' && !running && !finished && (micOn ? 'Listening. Press Start, then play each note on your piano.' : 'The video stops at each note until you press it.')}
      </p>

      <div className="play-progress" data-testid="play-progress" data-help="progress">
        <span className="bar">
          <i style={{ width: `${Math.round(share * 100)}%` }} />
        </span>
        <span>{Math.round(share * 100)}% learned</span>
      </div>
      <nav className="play-sections" aria-label="Sections" data-testid="play-sections" data-help="sections">
        {sections.map((s, i) => (
          <button key={s.key} className={[i === secIdx ? 'on' : '', isLearned(prog, s.key) ? 'learned' : ''].join(' ')} onClick={() => goTo(i)}>
            {isLearned(prog, s.key) ? `${i + 1} ✓` : i + 1}
            <small>{s.noteCount} notes</small>
          </button>
        ))}
      </nav>

      {mode === 'practise' && running && lit.length > 0 && (
        <div className="play-hud" data-testid="play-hud" aria-hidden>
          {lit.map((p) => litFingers.get(p)).filter((f): f is number => f !== undefined).slice(0, 1).map((f) => (
            <span key={f} className="hud-finger">{f}</span>
          ))}
          <b>
            Press <em>{lit.map(noteName).join(' + ')}</em>
          </b>
          {lit.some((p) => litFingers.has(p)) && <span className="hud-sub">Finger {lit.map((p) => litFingers.get(p)).filter(Boolean).join(' + ')}</span>}
          <span className="hud-sub">{micOn ? 'Waiting for your piano' : 'Waiting for the key'}</span>
        </div>
      )}
      <div data-help="keys">
        <Keys lo={range.lo} hi={range.hi} lit={lit} fingers={litFingers} flash={flash} onPress={onPress} />
      </div>

      {sheet && (
        <div className="sheet-back" onClick={() => setSheet(false)}>
          <section className="sheet" role="dialog" aria-label="Settings" data-testid="play-sheet" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>Settings</h2>
              <button className="icon-btn" onClick={() => setSheet(false)} aria-label="Close" data-help="sheet-close">
                ✕
              </button>
            </header>
            <div className="sheet-row">
              <span>Show</span>
              <div className="seg" aria-label="View" data-testid="play-view" data-help="view">
                {VIEWS.map((v) => (
                  <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)} aria-pressed={view === v.id}>
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="sheet-row check" data-testid="play-fingers-toggle" data-help="fingers">
              <span>Finger numbers on the keys and letters</span>
              <input type="checkbox" checked={showFingers} onChange={(e) => setShowFingers(e.target.checked)} />
            </label>
            <MicSetup />
            {!bundled && (
              <div className="sheet-row">
                <span>{kept ? `On this device (${megabytes(kept.bytes)}): plays without the hub.` : saving !== null ? `Keeping it on this device… ${Math.round(saving * 100)}%` : 'Plays from the hub.'}</span>
                {kept ? (
                  <button className="ghost" onClick={() => void forget(song.id).then(onKeptChange)}>
                    Remove
                  </button>
                ) : saving === null && online ? (
                  <button className="ghost" onClick={() => void keepHere()} data-testid="play-keep">
                    Keep on this device
                  </button>
                ) : null}
              </div>
            )}
            {Object.keys(prog.sections).length > 0 && (
              <div className="sheet-row">
                <span>{Math.round(share * 100)}% of this song learned</span>
                <button
                  className="ghost danger"
                  data-help="reset"
                  onClick={() => {
                    if (!window.confirm('Forget the progress on this song?')) return;
                    resetProgress(song.id);
                    progRef.current = EMPTY;
                    setProg(EMPTY);
                  }}
                >
                  Reset progress
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

/** the section as a caption of note letters; the current one lit, the ones before it dimmed */
function NoteStrip({ tokens, current, fingers, pitchOf }: { tokens: LetterToken[]; current: number; fingers: Map<number, number> | null; pitchOf: Map<number, number> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  return (
    <div className="note-strip" ref={box} data-testid="play-letters" aria-label="Notes of this section">
      {tokens.map((t, i) => (
        <span key={i} className="tok-wrap">
          {t.before === 'line' && <span className="tok-break" />}
          <span className={['tok', t.before === 'rest' ? 'rest' : '', i === current ? 'now' : i < current ? 'past' : ''].join(' ')}>
            {t.text}
            {fingers && <small className="fng">{tokenFingers(t, fingers, pitchOf)}</small>}
          </span>
        </span>
      ))}
    </div>
  );
}

/** the fingers of a token, in the same low-to-high order as its letters ("1 3 5") */
function tokenFingers(t: LetterToken, fingers: Map<number, number>, pitchOf: Map<number, number>) {
  const byPitch = new Map<number, number>();
  for (const id of t.noteIds) {
    const f = fingers.get(id);
    const p = pitchOf.get(id);
    if (f && p !== undefined && !byPitch.has(p)) byPitch.set(p, f);
  }
  return [...byPitch.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, f]) => f)
    .join(' ');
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

function Keys({ lo, hi, lit, fingers, flash, onPress }: { lo: number; hi: number; lit: number[]; fingers: Map<number, number>; flash: { pitch: number; ok: boolean } | null; onPress: (p: number) => void }) {
  const whites = [];
  for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites.push(p);
  const w = 100 / whites.length;
  const cls = (p: number) => [lit.includes(p) ? 'lit' : '', flash?.pitch === p ? (flash.ok ? 'ok' : 'bad') : ''].join(' ');
  return (
    <div className="play-keys" role="group" aria-label="Piano keys">
      {whites.map((p, i) => (
        <button key={p} className={`white ${cls(p)}`} style={{ left: `${i * w}%`, width: `${w}%` }} onPointerDown={(e) => (e.preventDefault(), onPress(p))} aria-label={noteName(p)}>
          {fingers.has(p) && <b className="finger" data-testid="play-key-finger">{fingers.get(p)}</b>}
          {p % 12 === 0 && <span>{noteName(p)}</span>}
        </button>
      ))}
      {whites.map((p, i) =>
        isBlack(p + 1) && p + 1 <= hi ? (
          <button key={p + 1} className={`black ${cls(p + 1)}`} style={{ left: `${(i + 1) * w - w * 0.3}%`, width: `${w * 0.6}%` }} onPointerDown={(e) => (e.preventDefault(), onPress(p + 1))} aria-label={noteName(p + 1)}>
            {fingers.has(p + 1) && <b className="finger" data-testid="play-key-finger">{fingers.get(p + 1)}</b>}
          </button>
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
