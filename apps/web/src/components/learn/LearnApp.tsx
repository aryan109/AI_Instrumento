'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { LabelMode, ThemeId, ViewMode, GuideOptions, KeyboardFraming } from '@keysutra/engine';
import type { PerformancePlayer, PianoChain } from '@keysutra/audio';
import type { TimelineNote } from '@keysutra/timeline-schema';
import {
  buildSections,
  joinSections,
  sectionNotes,
  buildBracketPlan,
  bracketLabel,
  SECTION_SIZES,
  WebMidiAdapter,
  stageFor,
  coach,
  suggestedStartTempo,
  applyTempoMode,
  pianoHands,
  forHand,
  type HandChoice,
  hasTempoChanges,
  medianBpm,
  splitSectionEdit,
  trackGroups,
  mergeSectionEdit,
  moveBoundaryEdit,
  NO_EDITS,
  type SectionEdits,
  type TempoMode,
  type Progress,
  type Recommendation,
  type CoachSuggestion,
  type SectionSize,
  type LearnSection,
  type LoopCount,
  type InputEvent,
} from '@keysutra/learning-engine';
import { openResultsStore, openLibraryStore, type LearnMode, type LearnResult, type ResultsStore, type LibraryStore } from '@keysutra/storage';
import { VirtualPiano, type KeyHighlightState } from '@keysutra/ui';
import { ModeRunner, noteName, type RunnerUi } from './runner';
import SheetStrip, { type SheetNoteState } from './SheetStrip';
import ProgressTimeline from './ProgressTimeline';
import RhythmSheet from './RhythmSheet';
import type { Frame } from './LearnStage';
import CoachPanel from './CoachPanel';
import type { AnalysisReview, LyricTrack, SongAnalysis } from '@keysutra/music-core';
import { formIn, reviewedForm, type FormSection } from '../analysis/songAnalysis';
import Karaoke from '../lyrics/Karaoke';
import SyncBadge from '../sync/SyncBadge';
import { track } from '../metrics/track';
import { isPassingTest } from '@keysutra/learning-engine';
import type { Lesson } from '@keysutra/timeline-schema';
import { lessonCritical, lessonMastery, lessonSections, stepForSection } from '@keysutra/learning-engine';
import Calibration, { loadOffsets, type InputKind, type Offsets } from './Calibration';
import { listExamples, loadSong, importMidi, lessonSong, type Song } from './songs';
import { IMPORT_RIGHTS_NOTE } from '../privacy/notes';
import type { Timeline } from '@keysutra/timeline-schema';
import { INSTRUMENT_LABELS, normaliseDrumPitch, songInstruments, viewTimeline, type ViewInstrument } from '../instruments/model';

const LearnStage = dynamic(() => import('./LearnStage'), { ssr: false });
import DrumPads from '../instruments/DrumPads';
import { DRUM_SHORT, drumLanes, guitarPosition, type DrumLane } from '@keysutra/engine';
import { laneOf } from '@keysutra/music-core';

const GUITAR_STRINGS = ['low E', 'A', 'D', 'G', 'B', 'high e'];
/** a practise hint on guitar: the string and fret nearest the nut */
const guitarHint = (p: number) => {
  const at = guitarPosition(p);
  return at ? (at.fret === 0 ? `open ${GUITAR_STRINGS[at.string]}` : `${GUITAR_STRINGS[at.string]} string, fret ${at.fret}`) : String(p);
};
import { drumNotes } from '../instruments/model';
const InstrumentStage = dynamic(() => import('../instruments/InstrumentStage'), { ssr: false });

const MODES: { id: LearnMode; label: string; hint: string }[] = [
  { id: 'learn', label: '1 · Learn', hint: 'Watch and listen. The lights show which key to press, in order. You do not need to play.' },
  { id: 'practise', label: '2 · Practise', hint: 'The music waits for you. Press the glowing key to move to the next note.' },
  { id: 'test', label: '3 · Test', hint: 'No guide lights. Play from the sheet in time; every note is scored live.' },
  { id: 'rhythm', label: '4 · Rhythm', hint: 'Rhythm only: pitch is ignored and any key counts. Tap in time on every note; chords count once.' },
];

const GUIDES: Record<LearnMode, GuideOptions> = {
  learn: { notesVisible: true, autoKeys: true, title: false },
  practise: { notesVisible: true, autoKeys: false, title: false },
  // test modes hide what is coming, but show each note once it has been judged
  test: { notesVisible: false, autoKeys: false, title: false, revealJudged: true },
  rhythm: { notesVisible: false, autoKeys: false, title: false, revealJudged: true },
};
const timed = (m: LearnMode) => m === 'test' || m === 'rhythm';
const SIZE_ORDER: SectionSize[] = ['small', 'medium', 'large', 'phrase'];

const LOOPS: LoopCount[] = [1, 3, 5, 'infinite'];
// computer keyboard: home row = white keys, top row = black keys, starting on the lowest C shown
const QWERTY: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };

const pctLabel = (x?: number) => (x === undefined ? '–' : `${Math.round(x * 100)}%`);

type PlanMode = 'single' | 'bracket';
/** 'none': only the visual notation (the default: the falling notes, tab lanes or drum lanes are the notation) */
type SheetStyle = 'none' | 'standard' | 'strip';
const SARGAM = ['Sa', 're', 'Re', 'ga', 'Ga', 'ma', 'Ma', 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
type PianoStatus = 'loading' | 'ready' | 'failed';
const PREFS_KEY = 'keysutra.learn.prefs';
/** 'form': the song's own sections, once reviewed in the timeline inspector (P5.3) */
type SizeChoice = SectionSize | 'form';
interface Prefs {
  size: SizeChoice;
  plan: PlanMode;
  joinPrevious: boolean;
  fromStart: boolean;
  /** traditional sheet music under the stage; hidden unless the learner turns it on */
  notation: SheetStyle;
  tempoMode: TempoMode;
  hands: HandChoice;
  hearOtherHand: boolean;
  /** camera: player's seat (falling or runway) or top-down */
  view: ViewMode;
  /** how much keyboard the stage shows */
  framing: KeyboardFraming;
  /** karaoke line when the song has lyrics */
  lyrics: boolean;
}
const DEFAULT_PREFS: Prefs = { size: 'medium', plan: 'single', joinPrevious: true, fromStart: false, notation: 'none', tempoMode: 'original', hands: 'R', hearOtherHand: true, view: 'classic', framing: 'full', lyrics: true };
const VIEW_CHOICES: { id: ViewMode; label: string; title: string }[] = [
  { id: 'classic', label: 'Player · falling', title: "Player's seat: notes fall onto the keys" },
  { id: 'runway', label: 'Player · runway', title: "Player's seat: notes glide toward you along the floor" },
  { id: 'topdown', label: 'Top-down', title: 'From above: the whole keyboard, notes travel down the screen' },
];
function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}
/** rows saved before range keys existed have none; they simply do not light up badges */
const keyOf = (r: LearnResult) => r.rangeKey ?? '';
const rangeKey = (sections: LearnSection[], from: number, to: number) =>
  from === to ? sections[from].key : `n${sections[from].noteIds[0]}-${sections[to].noteIds[sections[to].noteIds.length - 1]}`;

export default function LearnApp() {
  const [examples, setExamples] = useState<string[]>([]);
  const [savedSongs, setSavedSongs] = useState<{ id: string; title: string }[]>([]);
  const [offsets, setOffsets] = useState<Offsets>({ midi: 0, screen: 0 });
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [midiDevices, setMidiDevices] = useState<string[]>([]);
  const [edits, setEdits] = useState<SectionEdits>(NO_EDITS);
  const [editing, setEditing] = useState(false);
  const [song, setSong] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sectionIdx, setSectionIdx] = useState(0);
  const [mode, setMode] = useState<LearnMode>('learn');
  const [loops, setLoops] = useState<LoopCount>(3);
  const [tempo, setTempo] = useState(0.75);
  const tempoAtGrab = useRef(0.75);
  /** a teacher's lesson (C6.1): its steps, rules, tempo and instructions drive the session */
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [theme, setTheme] = useState<ThemeId>('aurora');
  const [keyLabels, setKeyLabels] = useState<LabelMode>('western');
  const [noteLabels, setNoteLabels] = useState<LabelMode>('western');
  const [metronome, setMetronome] = useState(true);
  const [followMe, setFollowMe] = useState(false);
  const [ui, setUi] = useState<RunnerUi | null>(null);
  const [history, setHistory] = useState<LearnResult[]>([]);
  const [lastResult, setLastResult] = useState<LearnResult | null>(null);
  const [midiStatus, setMidiStatus] = useState('Connecting MIDI…');
  const [held, setHeld] = useState<Map<number, boolean>>(new Map());
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [stepIdx, setStepIdx] = useState(0);
  const [piano, setPiano] = useState<PianoStatus>('loading');
  const [silentPress, setSilentPress] = useState(false);

  const playerRef = useRef<PerformancePlayer | null>(null);
  const chainRef = useRef<PianoChain | null>(null);
  const pianoChainRef = useRef<PianoChain | null>(null);
  const voicesRef = useRef<Partial<Record<'guitar' | 'drums', PianoChain>>>({});
  // which instrument is learnt: the piano, or the guitar / drum view of the song (MIDI guitar, e-drums)
  const [instrument, setInstrument] = useState<ViewInstrument>('piano');
  const [views, setViews] = useState<ViewInstrument[]>(['piano']);
  const [instTimeline, setInstTimeline] = useState<Timeline | null>(null);
  const instrumentRef = useRef<ViewInstrument>('piano');
  instrumentRef.current = instrument;
  const runnerRef = useRef<ModeRunner | null>(null);
  const storeRef = useRef<ResultsStore | null>(null);
  const libraryRef = useRef<LibraryStore | null>(null);
  const calibTap = useRef<((kind: InputKind, hostMs: number) => void) | null>(null);
  const restoring = useRef(false);

  useEffect(() => {
    setPrefs(loadPrefs());
    setOffsets(loadOffsets());
  }, []);
  const updatePrefs = useCallback((p: Partial<Prefs>) => {
    setPrefs((old) => {
      const next = { ...old, ...p };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);

  // the timeline actually practised: the song's own tempo, or one steady tempo (labelled in the UI)
  // hands: only when the song really has two piano hands (plan L3.6)
  const hands = useMemo(() => (song?.timelineAll ? pianoHands(song.timelineAll) : null), [song]);
  const handChoice: HandChoice = hands ? prefs.hands : 'R';
  const onInstrument = instrument !== 'piano' && instTimeline !== null;
  const timeline = useMemo(
    () => (song ? (onInstrument ? applyTempoMode(instTimeline!, prefs.tempoMode) : applyTempoMode(hands ? forHand(hands.timeline, handChoice) : song.timeline, prefs.tempoMode)) : null),
    [song, hands, handChoice, prefs.tempoMode, onInstrument, instTimeline],
  );
  // Learn mode plays both hands when asked, so the practised hand is heard with its partner
  const playerTimeline = useMemo(() => (song && hands && !onInstrument ? applyTempoMode(hands.timeline, prefs.tempoMode) : timeline), [song, hands, prefs.tempoMode, timeline, onInstrument]);

  // the instruments this song's file has (guitar always: a melody can be played on guitar)
  useEffect(() => {
    let live = true;
    setViews(['piano']);
    if (!song || !libraryRef.current) return;
    void songInstruments(song.id, libraryRef.current).then((info) => {
      if (!live) return;
      const v = info?.views ?? ['piano'];
      setViews(v);
      const wanted = new URLSearchParams(window.location.search).get('instrument') as ViewInstrument | null;
      setInstrument((cur) => (wanted && v.includes(wanted) ? wanted : v.includes(cur) ? cur : 'piano'));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [song]);
  // the instrument's timeline, and its sound for playback and your own notes
  useEffect(() => {
    let live = true;
    if (!song || instrument === 'piano' || !libraryRef.current) {
      setInstTimeline(null);
      if (pianoChainRef.current && chainRef.current !== pianoChainRef.current) {
        chainRef.current = pianoChainRef.current;
        playerRef.current?.setChain(pianoChainRef.current);
      }
      return;
    }
    void viewTimeline(song.id, libraryRef.current, instrument, `${song.title}.mid`).then(
      async (tl) => {
        if (!live) return;
        const { createInstrumentChain } = await import('@keysutra/audio');
        const voice = (voicesRef.current[instrument] ??= createInstrumentChain(instrument));
        chainRef.current = voice;
        playerRef.current?.setChain(voice);
        setInstTimeline(tl);
      },
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [song, instrument]);
  const tempoVaries = useMemo(() => (song ? hasTempoChanges(song.timeline) : false), [song]);

  // manual boundary edits for this song + section size (stored on the device)
  useEffect(() => {
    let live = true;
    setEdits(NO_EDITS);
    if (song) void libraryRef.current?.getOverride(song.id, prefs.size).then((o) => live && o && setEdits({ add: o.add, remove: o.remove }));
    return () => {
      live = false;
    };
  }, [song, prefs.size]);
  const saveEdits = useCallback(
    (next: SectionEdits) => {
      setEdits(next);
      if (song) void libraryRef.current?.setOverride(song.id, prefs.size, next);
    },
    [song, prefs.size],
  );
  const edited = edits.add.length + edits.remove.length > 0;

  // reviewed song sections (cached on this device); none until the learner reviews them
  const [songForm, setSongForm] = useState<FormSection[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setSongForm(undefined);
    const lib = libraryRef.current;
    if (song && lib)
      void Promise.all([lib.getAnalysis<SongAnalysis>(song.id), lib.getAnalysisReview<AnalysisReview>(song.id)]).then(([a, r]) => live && setSongForm(reviewedForm(a, r)));
    return () => {
      live = false;
    };
  }, [song]);
  // the song's lyric track (C6.2), shown as a karaoke line over the stage
  const [lyrics, setLyrics] = useState<LyricTrack | null>(null);
  useEffect(() => {
    let live = true;
    setLyrics(null);
    if (song) void libraryRef.current?.getLyrics<LyricTrack>(song.id).then((l) => live && setLyrics(l ?? null));
    return () => {
      live = false;
    };
  }, [song]);
  const useForm = prefs.size === 'form' && !!songForm;
  const sections = useMemo(
    () =>
      !timeline
        ? []
        : lesson
          ? lessonSections(timeline, lesson, edits)
          : buildSections(timeline, { size: prefs.size === 'form' ? 'medium' : prefs.size, edits, form: useForm && songForm ? formIn(timeline, songForm) : undefined }),
    [timeline, prefs.size, edits, useForm, songForm, lesson],
  );
  /** files that keep one phrase per track get one section per track; the size choice does not apply */
  const byTrack = useMemo(() => !!timeline && !lesson && !useForm && trackGroups(timeline) !== null, [timeline, lesson, useForm]);
  const masteryRules = useMemo(() => lessonMastery(lesson), [lesson]);
  const plan = useMemo(
    () => buildBracketPlan(sections.length, { joinPrevious: prefs.joinPrevious, window: prefs.fromStart ? Infinity : 4 }),
    [sections.length, prefs.joinPrevious, prefs.fromStart],
  );
  const step = plan[Math.min(stepIdx, Math.max(0, plan.length - 1))];
  // the practice unit: one section, or a bracketed range of sections played as one
  const section: LearnSection | undefined = useMemo(() => {
    if (!timeline || !sections.length) return undefined;
    if (prefs.plan === 'bracket' && step) return joinSections(timeline, sections, step.from, step.to);
    return sections[Math.min(sectionIdx, sections.length - 1)];
  }, [timeline, sections, prefs.plan, step, sectionIdx]);
  const notes = useMemo(() => (timeline && section ? sectionNotes(timeline, section) : []), [timeline, section]);
  const tonicPc = song?.timeline.meta.keyTonicPc ?? 0;
  const range = useMemo(() => {
    if (!notes.length) return { lo: 60, hi: 72 };
    const lo = Math.min(...notes.map((n) => n.pitch));
    const hi = Math.max(...notes.map((n) => n.pitch));
    const c = lo - (lo % 12);
    return { lo: c, hi: Math.max(c + 12, hi + (11 - (hi % 12))) };
  }, [notes]);

  // ------------------------------------------------------------------ boot: audio, store, examples
  useEffect(() => {
    storeRef.current = openResultsStore();
    let disposed = false;
    void import('@keysutra/audio').then(({ PerformancePlayer, createPianoChain }) => {
      if (disposed) return;
      // one piano for playback and live keys, so its download state is the one the banner shows
      const chain = createPianoChain();
      chainRef.current = chain;
      pianoChainRef.current = chain;
      playerRef.current = new PerformancePlayer(chain);
      chain.ready.then(
        () => !disposed && setPiano('ready'),
        () => !disposed && setPiano('failed'),
      );
    });
    libraryRef.current = openLibraryStore();
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __learnStores: unknown }).__learnStores = { results: storeRef.current, library: libraryRef.current };
    void refreshSaved();
    // ?lesson=<id> opens a teacher's lesson; ?song=<id> a song (the library's "Continue"); otherwise the first example
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get('song');
    const wantedLesson = params.get('lesson');
    if (wantedLesson) {
      void openLesson(wantedLesson);
      listExamples().then(setExamples, () => undefined);
    } else {
      listExamples()
        .then((names) => {
          setExamples(names);
          const first = names.find((n) => n.includes('piano_lead')) ?? names[0];
          if (wanted) void openSong(wanted);
          else if (first) void openSong(`example:${first}`);
        })
        .catch((e: Error) => {
          setError(e.message);
          if (wanted && !wanted.startsWith('example:')) void openSong(wanted);
        });
    }
    return () => {
      disposed = true;
      runnerRef.current?.dispose();
      playerRef.current?.dispose();
      pianoChainRef.current?.dispose();
      for (const v of Object.values(voicesRef.current)) v?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshSaved = useCallback(async () => {
    const lib = libraryRef.current;
    if (lib) setSavedSongs((await lib.listSongs()).map((x) => ({ id: x.id, title: x.title })));
  }, []);

  /** show a song, resuming where the learner left off (or at a comfortable tempo the first time) */
  const showSong = useCallback(
    async (next: Song) => {
      const pos = await libraryRef.current?.getPosition(next.id);
      restoring.current = true;
      setSong(next);
      setError(null);
      if (pos) {
        updatePrefs({ plan: pos.plan, size: pos.size as SectionSize });
        setSectionIdx(pos.sectionIndex);
        setStepIdx(pos.stepIndex);
        setMode(pos.mode as LearnMode);
        setTempo(pos.tempo);
      } else {
        setSectionIdx(0);
        setStepIdx(0);
        setMode('learn');
        setTempo(suggestedStartTempo(next.timeline.notes, next.timeline.meta.bpm));
      }
      setTimeout(() => (restoring.current = false), 0);
    },
    [updatePrefs],
  );

  const openLesson = useCallback(
    async (id: string) => {
      const lib = libraryRef.current ?? openLibraryStore();
      try {
        const l = await lib.getLesson<Lesson>(id);
        if (!l) throw new Error('That lesson is not on this device. Import its file on the Lessons page.');
        const next = await lessonSong(l.source, lib);
        const pos = await lib.getPosition(next.id);
        await showSong(next);
        setLesson(l);
        track({ type: 'lesson_started', songId: next.id, lessonId: l.id });
        updatePrefs({ plan: l.schedule.plan, joinPrevious: l.schedule.joinPrevious, hands: l.hands });
        if (!pos) setTempo(l.tempo.start);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [showSong, updatePrefs],
  );

  const openSong = useCallback(
    async (id: string) => {
      setLesson(null);
      try {
        await showSong(await loadSong(id, libraryRef.current ?? openLibraryStore()));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [showSong],
  );

  const upload = useCallback(
    async (file: File) => {
      try {
        const next = await importMidi(file, libraryRef.current ?? openLibraryStore());
        await refreshSaved();
        await showSong(next);
        window.history.replaceState(null, '', `/learn?song=${encodeURIComponent(next.id)}`);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [refreshSaved, showSong],
  );

  // history for this song
  const refreshHistory = useCallback(async () => {
    if (!song || !storeRef.current) return;
    setHistory(await storeRef.current.list(song.id));
  }, [song]);
  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    if (playerTimeline) playerRef.current?.load(playerTimeline);
  }, [playerTimeline]);
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    p.setMuted('L', handChoice === 'R' && !prefs.hearOtherHand);
    p.setMuted('R', handChoice === 'L' && !prefs.hearOtherHand);
  }, [handChoice, prefs.hearOtherHand, playerTimeline]);

  // ------------------------------------------------------------------ runner lifecycle
  // the tempo is handed to the running runner (it may change while Learn / Practise play),
  // so changing it does not rebuild the runner and stop the music
  const tempoRef = useRef(tempo);
  tempoRef.current = tempo;
  useEffect(() => runnerRef.current?.setTempo(tempo), [tempo]);
  const buildRunner = useCallback(() => {
    if (!song || !timeline || !section || !playerRef.current) return null;
    runnerRef.current?.dispose();
    const runner = new ModeRunner({
      timeline,
      section,
      notes,
      mode,
      loops,
      tempo: tempoRef.current,
      metronome,
      followMe: mode === 'test' && followMe,
      critical: lesson ? lessonCritical(timeline, notes, lesson) : undefined,
      player: playerRef.current,
      chain: chainRef.current,
      describe: instrument === 'drums' ? (p: number) => DRUM_SHORT[(laneOf(p) ?? 'snare') as DrumLane] : instrument === 'guitar' ? guitarHint : undefined,
      onUi: setUi,
      onFinish: (r) => {
        track({ type: 'attempt_completed', songId: song.id, unit: section.key, mode: r.mode, passed: isPassingTest(r, masteryRules), accuracy: r.accuracy, durationSec: r.durationSec });
        if (!storeRef.current) return;
        void storeRef.current.add({ ...r, songId: song.id, songTitle: song.title }).then((row) => {
          setLastResult(row);
          void refreshHistory();
        });
      },
    });
    runnerRef.current = runner;
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __learnRunner: ModeRunner }).__learnRunner = runner;
    return runner;
  }, [song, timeline, section, notes, mode, loops, metronome, followMe, refreshHistory, masteryRules, lesson, instrument]);

  // a fresh idle runner whenever the selection changes, so the stage shows the right section
  useEffect(() => {
    buildRunner();
    setUi(null);
    setLastResult(null);
  }, [buildRunner]);

  const start = useCallback(async () => {
    const r = buildRunner();
    setLastResult(null);
    if (song && section) track({ type: 'step_started', songId: song.id, unit: section.key, mode, tempo });
    await r?.start();
  }, [buildRunner, song, section, mode, tempo]);

  const stop = useCallback(() => {
    runnerRef.current?.stop();
    buildRunner();
    setUi(null);
  }, [buildRunner]);

  // ------------------------------------------------------------------ input (MIDI, virtual, QWERTY)
  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;
  const onPress = useCallback((raw: number, hostTime: number, velocity = 100, kind: InputKind = 'screen') => {
    // an e-kit's snare may send 38 or 40, its hi-hat 42 or 44: score the drum, not the note number
    const pitch = instrumentRef.current === 'drums' ? normaliseDrumPitch(raw) : raw;
    calibTap.current?.(kind, hostTime);
    // the calibrated delay of this kind of input is taken off before scoring
    runnerRef.current?.press(pitch, hostTime - offsetsRef.current[kind], velocity);
    if (!chainRef.current?.sampler.loaded) setSilentPress(true);
    setHeld((m) => new Map(m).set(pitch, true));
  }, []);
  const onRelease = useCallback((raw: number) => {
    const pitch = instrumentRef.current === 'drums' ? normaliseDrumPitch(raw) : raw;
    runnerRef.current?.release(pitch);
    setHeld((m) => {
      const n = new Map(m);
      n.delete(pitch);
      return n;
    });
  }, []);

  useEffect(() => {
    const adapter = new WebMidiAdapter();
    const listener = (e: InputEvent) => (e.kind === 'on' ? onPress(e.pitch, e.hostTime, e.velocity, 'midi') : onRelease(e.pitch));
    adapter.addListener(listener);
    const offDevices = adapter.onDevicesChanged((list) => setMidiDevices(list.map((d) => d.name)));
    void adapter.init().then((ok) =>
      setMidiStatus(
        ok ? 'MIDI ready' : window.isSecureContext ? 'No MIDI access (allow MIDI for this site, or use the on-screen piano / keys A–K)' : 'MIDI needs https or localhost; use the on-screen piano / keys A–K',
      ),
    );
    return () => {
      adapter.removeListener(listener);
      offDevices();
    };
  }, [onPress, onRelease]);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (runnerRef.current?.running) stop();
        else void start();
        return;
      }
      const off = QWERTY[e.key.toLowerCase()];
      if (off !== undefined) onPress(range.lo + off, performance.now());
      // rhythm mode: any other letter or digit is a tap too
      else if (modeRef.current === 'rhythm' && /^[a-z0-9]$/i.test(e.key)) onPress(range.lo, performance.now());
    };
    const up = (e: KeyboardEvent) => {
      const off = QWERTY[e.key.toLowerCase()];
      if (off !== undefined) onRelease(range.lo + off);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [onPress, onRelease, range.lo, start, stop]);

  // ------------------------------------------------------------------ rendering helpers
  /** song time of the last rendered frame (the karaoke line reads it; frame() itself advances the session) */
  const frameTime = useRef(0);
  const getFrame = useCallback((now: number): Frame => {
    const r = runnerRef.current;
    const f: Frame = r ? r.frame(now) : { t: section?.start ?? 0, live: null };
    frameTime.current = f.t;
    return f;
  }, [section]);

  const stateOf = useCallback(
    (n: TimelineNote): SheetNoteState => {
      if (!ui) return 'upcoming';
      if (ui.mode === 'test' || ui.mode === 'rhythm') {
        const o = ui.outcomes?.get(n.id);
        if (o === 'correct') return 'correct';
        if (o === 'early' || o === 'late') return 'close';
        if (o === 'missed') return 'missed';
        return Math.abs(n.start - ui.time) < 0.25 && ui.state === 'running' ? 'current' : 'upcoming';
      }
      if (ui.mode === 'practise') {
        if (n.start < ui.time - 1e-3) return 'correct';
        if (ui.awaiting.includes(n.pitch) && Math.abs(n.start - ui.time) < 0.05) return 'current';
        return 'upcoming';
      }
      return n.start <= ui.time && ui.state === 'running' ? 'correct' : 'upcoming';
    },
    [ui],
  );

  const pianoHighlights = useMemo(() => {
    const m = new Map<number, KeyHighlightState>();
    for (const p of ui?.awaiting ?? []) m.set(p, 'expected');
    for (const [p, ok] of held) m.set(p, ok ? 'correct' : 'wrong');
    const fb = ui?.lastFeedback;
    if (fb && !fb.ok && performance.now() - fb.at < 400) m.set(fb.pitch, 'wrong');
    return m;
  }, [ui, held]);

  // badges and history follow the notes (range key), so they survive a change of section size
  const best = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of history) if (r.mode === 'test' && r.accuracy !== undefined) m.set(keyOf(r), Math.max(m.get(keyOf(r)) ?? 0, r.accuracy));
    return m;
  }, [history]);
  const practised = useMemo(() => new Set(history.filter((r) => r.mode === 'practise').map(keyOf)), [history]);
  const byKey = useMemo(() => {
    const m = new Map<string, LearnResult[]>();
    for (const r of history) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    return m;
  }, [history]);
  const progressOf = useCallback((key: string): Progress => stageFor(byKey.get(key) ?? [], masteryRules), [byKey, masteryRules]);
  const unitKeys = useMemo(
    () => (sections.length ? (prefs.plan === 'bracket' ? plan.map((p) => rangeKey(sections, p.from, p.to)) : sections.map((x) => x.key)) : []),
    [sections, plan, prefs.plan],
  );
  const masteredCount = unitKeys.filter((k) => progressOf(k).stage === 'mastered').length;
  // metrics (§14): a unit or the whole song newly mastered (not what was already mastered on load)
  const masteredSeen = useRef<{ song: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (!song || !unitKeys.length) return;
    const now = new Set(unitKeys.filter((k) => progressOf(k).stage === 'mastered'));
    const seen = masteredSeen.current;
    if (!seen || seen.song !== song.id) {
      masteredSeen.current = { song: song.id, keys: now };
      return;
    }
    for (const k of now) if (!seen.keys.has(k)) track({ type: 'segment_mastered', songId: song.id, unit: k });
    if (now.size === unitKeys.length && seen.keys.size < unitKeys.length) track({ type: 'song_completed', songId: song.id });
    seen.keys = now;
  }, [song, unitKeys, progressOf]);
  const progress = progressOf(section?.key ?? '');
  const sectionHistory = history.filter((r) => keyOf(r) === section?.key).slice(-6).reverse();
  const hasNext = prefs.plan === 'bracket' ? stepIdx < plan.length - 1 : !!section && section.index < sections.length - 1;
  const goNext = () => (prefs.plan === 'bracket' ? setStepIdx((i) => Math.min(plan.length - 1, i + 1)) : section && setSectionIdx(section.index + 1));
  const badges = (key: string) => {
    const st = progressOf(key).stage;
    return (
      <span className="sec-badges">
        {st === 'mastered' ? (
          <em className="badge star" title="Mastered">★</em>
        ) : st === 'passed' ? (
          <em className="badge ok" title="Passed a test">✓✓</em>
        ) : (
          practised.has(key) && <em className="badge ok" title="Practised">✓</em>
        )}
        {best.has(key) && <em className="badge">{pctLabel(best.get(key))}</em>}
      </span>
    );
  };
  const unitAttempts = byKey.get(section?.key ?? '') ?? [];
  const canShrink = SIZE_ORDER.indexOf(prefs.size as SectionSize) > 0;
  // Sutra coach (P5.4): evidence from every attempt on the song, declarative rules, explanations
  const prevSection = prefs.plan === 'single' && section && section.index > 0 ? sections[section.index - 1] : undefined;
  const coachOut = useMemo(
    () =>
      section
        ? coach({
            unit: { key: section.key, name: section.name },
            previous: prevSection ? { key: prevSection.key, name: prevSection.name } : undefined,
            attempts: history.map((r) => ({ ...r, unit: keyOf(r) })),
            tempo,
            now: Date.now(),
            hasNext,
            canShrink,
            canSplit: !lesson && prefs.plan === 'single' && section.noteCount >= 4,
            mastery: masteryRules,
          })
        : null,
    [section, prevSection, history, tempo, hasNext, canShrink, prefs.plan, lesson, masteryRules],
  );
  const recommendations = useMemo(
    () => (section && coachOut ? coachOut.suggestions.filter((x) => !dismissed.has(`${section.key}:${unitAttempts.length}:${x.id}`)) : []),
    [section, coachOut, unitAttempts.length, dismissed],
  );
  const shownRec = useRef('');
  useEffect(() => {
    const top = recommendations[0] as CoachSuggestion | undefined;
    const sig = top && section ? `${section.key}|${top.rule ?? top.id}|${unitAttempts.length}` : '';
    if (sig && sig !== shownRec.current && song) track({ type: 'recommendation_shown', songId: song.id, rule: top!.rule ?? top!.id });
    shownRec.current = sig;
  }, [recommendations, section, unitAttempts.length, song]);
  const logChoice = (rec: Recommendation, accepted: boolean) => {
    if (!song || !section) return;
    const c = rec as CoachSuggestion;
    track({ type: 'recommendation_accepted', songId: song.id, rule: c.rule ?? rec.id, accepted });
    void libraryRef.current?.logEvent({
      songId: song.id,
      at: Date.now(),
      kind: rec.action.kind === 'tempo' ? 'tempoSuggestion' : 'coach',
      accepted,
      detail: { id: rec.id, rule: c.rule, confidence: c.confidence, evidence: c.evidence, unit: section.key, tempo, to: rec.action.kind === 'tempo' ? rec.action.to : undefined },
    });
  };
  const actOn = (rec: Recommendation) => {
    logChoice(rec, true);
    const a = rec.action;
    if (a.kind === 'mode') setMode(a.mode === 'learn' || a.mode === 'practise' || a.mode === 'test' || a.mode === 'rhythm' ? a.mode : 'test');
    else if (a.kind === 'tempo') setTempo(a.to);
    else if (a.kind === 'next') goNext();
    else if (a.kind === 'review') setMode('test');
    else if (a.kind === 'split' && timeline && section) saveEdits(splitSectionEdit(timeline, sections, section.index, edits));
    else if (a.kind === 'previous' && section && section.index > 0) {
      setSectionIdx(section.index - 1);
      setMode('test');
    } else if (a.kind === 'combine' && section && section.index > 0) {
      saveEdits(mergeSectionEdit(sections, section.index - 1, edits));
      setSectionIdx(section.index - 1);
    } else if (a.kind === 'break') stop();
    else if (a.kind === 'smaller' && canShrink) {
      updatePrefs({ size: SIZE_ORDER[SIZE_ORDER.indexOf(prefs.size as SectionSize) - 1] });
      setSectionIdx(0);
      setStepIdx(0);
    }
  };
  const dismiss = (rec: Recommendation) => {
    logChoice(rec, false);
    if (section) setDismissed((d) => new Set(d).add(`${section.key}:${unitAttempts.length}:${rec.id}`));
  };

  // remember where the learner is, for "continue where you left off"
  useEffect(() => {
    if (!song || !sections.length || restoring.current) return;
    void libraryRef.current?.setPosition({
      songId: song.id,
      songTitle: song.title,
      plan: prefs.plan,
      size: prefs.size,
      sectionIndex: sectionIdx,
      stepIndex: stepIdx,
      mode,
      tempo,
      mastered: masteredCount,
      total: unitKeys.length,
      at: Date.now(),
    });
  }, [song, sections.length, prefs.plan, prefs.size, sectionIdx, stepIdx, mode, tempo, masteredCount, unitKeys.length]);
  const running = ui?.state === 'running' || ui?.state === 'countIn';
  const modeInfo = MODES.find((m) => m.id === mode)!;

  return (
    <div className="learn">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/" className="ghost">← Studio</Link>
          <Link href="/library" className="ghost">Library</Link>
          <Link href={lesson ? `/lessons?lesson=${encodeURIComponent(lesson.id)}` : '/lessons'} className="ghost">
            Lessons
          </Link>
          <Link href="/media" className="ghost">
            Recordings
          </Link>
          <Link href={song ? `/compose?song=${encodeURIComponent(song.id)}` : '/compose'} className="ghost">
            Compose
          </Link>
          <SyncBadge />
          {song && (
            <Link href={`/results?song=${encodeURIComponent(song.id)}`} className="ghost">
              Results
            </Link>
          )}
          {song && (
            <Link href={`/debug/timeline?song=${encodeURIComponent(song.id)}`} className="ghost" title="Timeline inspector">
              Inspect
            </Link>
          )}
          <Link href="/lab" className="ghost" title="Hardware test bench">
            Lab
          </Link>
        </nav>
        <div className="learn-title">
          <strong>{song?.title ?? 'KeySutra Learn'}</strong>
          {song && (
            <span>
              {song.timeline.meta.noteCount} notes · {Math.round(timeline?.meta.bpm ?? song.timeline.meta.bpm)} BPM{prefs.tempoMode === 'simplifiedFixed' ? ' (steady)' : ''} · {sections.length} sections{edited ? ' (edited)' : ''}
              {prefs.plan === 'bracket' ? ` · ${plan.length} steps` : ''}
            </span>
          )}
        </div>
        <select value={song?.id ?? ''} onChange={(e) => void openSong(e.target.value)} aria-label="Choose a song">
          {!song && <option value="">Loading…</option>}
          {examples.length > 0 && (
            <optgroup label="Examples">
              {examples.map((n) => (
                <option key={n} value={`example:${n}`}>
                  {n}
                </option>
              ))}
            </optgroup>
          )}
          {savedSongs.length > 0 && (
            <optgroup label="Imported on this device">
              {savedSongs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <label className="upload small" title={IMPORT_RIGHTS_NOTE}>
          <input type="file" accept=".mid,.midi" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          <span>Upload MIDI</span>
        </label>
      </header>
      {error && <div className="toast error">{error}</div>}
      {piano !== 'ready' && (
        <div className={`piano-status ${piano}`} role="status" data-testid="piano-status">
          {piano === 'loading' ? (
            <>
              <span className="spinner" aria-hidden /> Loading piano sounds…{' '}
              {silentPress ? 'Your key presses are being scored; you will hear them as soon as the piano is ready.' : 'You can start now; the sound joins in when ready.'}
            </>
          ) : (
            'Piano sounds could not be downloaded (offline?). Scoring still works, without sound.'
          )}
        </div>
      )}

      <div className="learn-body">
        <aside className="learn-sections" aria-label="Sections">
          <div className="seg plan-toggle" role="tablist" aria-label="Practice plan">
            <button role="tab" aria-selected={prefs.plan === 'single'} className={prefs.plan === 'single' ? 'on' : ''} onClick={() => updatePrefs({ plan: 'single' })} disabled={running}>
              Sections
            </button>
            <button role="tab" aria-selected={prefs.plan === 'bracket'} className={prefs.plan === 'bracket' ? 'on' : ''} onClick={() => updatePrefs({ plan: 'bracket' })} disabled={running}>
              Bracketed
            </button>
          </div>
          <label className="row size-pick">
            Section size
            <select
              value={prefs.size}
              aria-label="Section size"
              disabled={running || byTrack}
              onChange={(e) => {
                updatePrefs({ size: e.target.value as SizeChoice });
                setSectionIdx(0);
                setStepIdx(0);
              }}
            >
              {(Object.keys(SECTION_SIZES) as SectionSize[]).map((k) => (
                <option key={k} value={k}>
                  {SECTION_SIZES[k].label}
                </option>
              ))}
              <option value="form" disabled={!songForm}>
                {songForm ? `Song form (${songForm.map((f) => f.label).join(' ')})` : 'Song form (review the analysis first)'}
              </option>
            </select>
          </label>
          {byTrack && <p className="hint" data-testid="sections-by-track">One section per MIDI track: this song keeps each phrase on its own track.</p>}
          {prefs.size === 'form' && !songForm && <p className="hint">Song form needs reviewed sections: open the timeline inspector, analyse, and accept or edit the sections. Using medium sections for now.</p>}
          {prefs.plan === 'single' && (
            <div className="edit-row">
              <button className={editing ? 'ghost on' : 'ghost'} onClick={() => setEditing((v) => !v)} disabled={running} aria-pressed={editing}>
                {editing ? 'Done editing' : 'Edit sections'}
              </button>
              {edited && (
                <button className="ghost" onClick={() => saveEdits(NO_EDITS)} disabled={running}>
                  Reset to automatic
                </button>
              )}
            </div>
          )}
          {prefs.plan === 'single' ? (
            <ol>
              {sections.map((s) => (
                <li key={s.key}>
                  <button className={s.index === section?.index && s.toIndex === section?.toIndex ? 'on' : ''} onClick={() => setSectionIdx(s.index)} disabled={running}>
                    <span className="sec-name">{s.name}</span>
                    <span className="sec-meta">
                      Bars {s.startBar}–{s.endBar} · {s.noteCount} notes
                      {s.repeatOf !== undefined && <span className="sec-repeat" title="The same melody as an earlier section (it may start on another note)"> · = Section {s.repeatOf + 1}</span>}
                    </span>
                    {badges(s.key)}
                  </button>
                  {editing && timeline && (
                    <div className="sec-edit" aria-label={`Edit ${s.name}`}>
                      <button title="Start this section one note earlier" disabled={s.index === 0} onClick={() => saveEdits(moveBoundaryEdit(timeline, sections, s.index, -1, edits))}>
                        ◀
                      </button>
                      <button title="Start this section one note later" disabled={s.index === 0} onClick={() => saveEdits(moveBoundaryEdit(timeline, sections, s.index, 1, edits))}>
                        ▶
                      </button>
                      <button title="Split in two at the longest gap" disabled={s.noteCount < 2} onClick={() => saveEdits(splitSectionEdit(timeline, sections, s.index, edits))}>
                        Split
                      </button>
                      <button title="Join with the next section" disabled={s.index >= sections.length - 1} onClick={() => saveEdits(mergeSectionEdit(sections, s.index, edits))}>
                        Join next
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <>
              <p className="hint plan-hint">Learn each new section, then join it to what you already know. Every step works in Learn, Practise and Test.</p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={prefs.joinPrevious}
                  disabled={running}
                  onChange={(e) => {
                    updatePrefs({ joinPrevious: e.target.checked });
                    setStepIdx(0);
                  }}
                />{' '}
                Join each new section to the one before
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={prefs.fromStart}
                  disabled={running}
                  onChange={(e) => {
                    updatePrefs({ fromStart: e.target.checked });
                    setStepIdx(0);
                  }}
                />{' '}
                Always build up from section 1
              </label>
              <ol className="steps" aria-label="Bracketed steps">
                {plan.map((p, i) => (
                  <li key={`${i}-${p.from}-${p.to}`}>
                    <button className={`${i === stepIdx ? 'on' : ''} step-${p.kind}`} onClick={() => setStepIdx(i)} disabled={running}>
                      <span className="sec-name">
                        <i className="step-no">{i + 1}</i> {bracketLabel(p)}
                      </span>
                      <span className="sec-meta">
                        Bars {sections[p.from].startBar}–{sections[p.to].endBar} · {sections.slice(p.from, p.to + 1).reduce((a, x) => a + x.noteCount, 0)} notes
                      </span>
                      {badges(rangeKey(sections, p.from, p.to))}
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </aside>

        <main className="learn-main">
          <div className="mode-tabs" role="tablist">
            {MODES.map((m) => (
              <button key={m.id} role="tab" aria-selected={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)} disabled={running}>
                {m.label}
              </button>
            ))}
          </div>
          <p className="mode-hint">{modeInfo.hint}</p>

          <div className="learn-controls">
            <button className="play" onClick={() => (running ? stop() : void start())} disabled={!section} aria-label={running ? 'Stop' : 'Start'}>
              {running ? '■' : '▶'}
            </button>
            {!timed(mode) && (
              <div className="seg" aria-label="Repeat count">
                {LOOPS.map((l) => (
                  <button key={String(l)} className={loops === l ? 'on' : ''} onClick={() => setLoops(l)} disabled={running}>
                    {l === 'infinite' ? '∞ loop' : `${l}×`}
                  </button>
                ))}
              </div>
            )}
            <label className="tempo">
              Tempo {Math.round(tempo * 100)}%
              <input type="range" min={0.25} max={1.25} step={0.05} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} onPointerUp={(e) => song && track({ type: 'tempo_changed', songId: song.id, from: tempoAtGrab.current, to: Number((e.target as HTMLInputElement).value) })} onPointerDown={() => (tempoAtGrab.current = tempo)} disabled={running && !(mode === 'learn' || mode === 'practise')} title={running && !(mode === 'learn' || mode === 'practise') ? 'A test is scored at the tempo it started with' : undefined} data-testid="tempo-slider" />
              <small>
                {Math.round((timeline?.meta.bpm ?? 120) * tempo)} BPM{prefs.tempoMode === 'simplifiedFixed' ? ' · steady' : ''}
              </small>
            </label>
            {hands && (
              <label className="tempo-mode">
                <select value={handChoice} onChange={(e) => updatePrefs({ hands: e.target.value as HandChoice })} disabled={running} aria-label="Hands">
                  <option value="R">Right hand ({hands.right})</option>
                  <option value="L">Left hand ({hands.left})</option>
                  <option value="both">Both hands</option>
                </select>
              </label>
            )}
            {hands && handChoice !== 'both' && mode === 'learn' && (
              <label className="check">
                <input type="checkbox" checked={prefs.hearOtherHand} onChange={(e) => updatePrefs({ hearOtherHand: e.target.checked })} disabled={running} /> Hear the other hand
              </label>
            )}
            {hands?.estimated && <span className="steady-badge" title="This song keeps both hands on one track; notes below middle C are treated as the left hand">Hands estimated (split at middle C)</span>}
            <label className="tempo-mode">
              <select value={prefs.tempoMode} onChange={(e) => updatePrefs({ tempoMode: e.target.value as TempoMode })} disabled={running} aria-label="Tempo mode">
                <option value="original">Song's own tempo</option>
                <option value="simplifiedFixed">Steady tempo (simplified)</option>
              </select>
            </label>
            {prefs.tempoMode === 'simplifiedFixed' && (
              <span className="steady-badge" data-testid="steady-badge" title="Every beat has the same length; the song's own tempo changes are smoothed out">
                Simplified: steady {Math.round(medianBpm(song?.timeline ?? timeline!))} BPM{tempoVaries ? ' (the original speeds up and slows down)' : ''}
              </span>
            )}
            {timed(mode) && !(mode === 'test' && followMe) && (
              <label className="check">
                <input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} disabled={running} /> Metronome
              </label>
            )}
            {mode === 'test' && (
              <label className="check" title="No guide lights and no fixed tempo: the music waits for you; your rhythm is judged at your own speed. Not counted for mastery.">
                <input type="checkbox" checked={followMe} onChange={(e) => setFollowMe(e.target.checked)} disabled={running} /> Follow me (the music waits for you)
              </label>
            )}
            <span className="pass">
              {ui && !timed(ui.mode) && (ui.state === 'running' || ui.state === 'finished') ? `Pass ${ui.pass}${ui.passes ? ` of ${ui.passes}` : ''}` : ''}
            </span>
          </div>

          {lesson && section && (
            <div className="lesson-card" data-testid="lesson-card">
              <strong>
                {lesson.title}
                {lesson.author ? ` · by ${lesson.author}` : ''} · {lesson.difficulty} · aim for {Math.round(lesson.tempo.target * 100)}% tempo
              </strong>
              {(() => {
                const st = stepForSection(lesson, section);
                return st?.instructions ? <p data-testid="lesson-instructions">{st.instructions}</p> : <p className="hint">No instructions for this step.</p>;
              })()}
            </div>
          )}

          <div className="stage-tools">
            <div className="seg" role="tablist" aria-label="Instrument" data-testid="instrument-choice">
              {(['piano', 'guitar', 'drums'] as ViewInstrument[]).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={instrument === v}
                  className={instrument === v ? 'on' : ''}
                  disabled={!views.includes(v)}
                  title={views.includes(v) ? `Learn the ${v} part` : 'This song has no drum part'}
                  onClick={() => setInstrument(v)}
                >
                  {INSTRUMENT_LABELS[v]}
                </button>
              ))}
            </div>
            {instrument !== 'drums' && (
              <button
                className={`ghost notation-toggle${prefs.notation !== 'none' ? ' on' : ''}`}
                aria-pressed={prefs.notation !== 'none'}
                data-testid="notation-toggle"
                title="Traditional sheet music under the stage (also under Look → Sheet music)"
                onClick={() => updatePrefs({ notation: prefs.notation === 'none' ? 'standard' : 'none' })}
              >
                {prefs.notation === 'none' ? '𝄞 Show sheet music' : '𝄞 Hide sheet music'}
              </button>
            )}
            {instrument === 'piano' && (
            <>
            <div className="seg" role="tablist" aria-label="View">
              {VIEW_CHOICES.map((v) => (
                <button key={v.id} role="tab" aria-selected={prefs.view === v.id} className={prefs.view === v.id ? 'on' : ''} title={v.title} onClick={() => updatePrefs({ view: v.id })}>
                  {v.label}
                </button>
              ))}
            </div>
            <label className="row framing">
              Keyboard
              <select value={prefs.framing} onChange={(e) => updatePrefs({ framing: e.target.value as KeyboardFraming })} aria-label="Keyboard shown">
                <option value="full">All 88 keys</option>
                <option value="song">Whole song range</option>
                <option value="follow">Follow the notes (zooms)</option>
              </select>
            </label>
            </>
            )}
            {lyrics && (
              <label className="check">
                <input type="checkbox" checked={prefs.lyrics} onChange={(e) => updatePrefs({ lyrics: e.target.checked })} /> Lyrics
              </label>
            )}
          </div>

          <div className="stage-box">
            {instrument !== 'piano' ? (
              <InstrumentStage timeline={onInstrument ? timeline : null} instrument={instrument} getFrame={getFrame} />
            ) : (
              <LearnStage timeline={timeline} theme={theme} view={prefs.view} framing={prefs.framing} noteLabels={timed(mode) ? 'none' : noteLabels} keyLabels={keyLabels} guides={GUIDES[mode]} getFrame={getFrame} />
            )}
            {lyrics && prefs.lyrics && timeline && <Karaoke track={lyrics} timeline={timeline} getTime={() => frameTime.current} />}
            {ui?.callout && <div className={`callout ${ui.state === 'countIn' ? 'count' : ''}`}>{ui.callout}</div>}
            {ui?.followMe && ui.practise && (
              <div className="live-score" aria-live="polite" data-testid="followme-score">
                <b className="ok">{ui.practise.groupsDone}</b> of {ui.practise.groupsTotal} notes · <b className="ok">{ui.practise.cleanGroups}</b> first try · <b className="bad">{ui.practise.wrongPresses}</b> wrong
              </div>
            )}
            {mode === 'test' && ui?.test && (
              <div className="live-score" aria-live="polite">
                <b className="ok">{ui.test.correct + ui.test.early + ui.test.late}</b> right · <b className="bad">{ui.test.wrong}</b> wrong · <b className="bad">{ui.test.missed}</b> missed
              </div>
            )}
            {mode === 'rhythm' && ui?.rhythm && (
              <div className="live-score" aria-live="polite">
                <b className="ok">{ui.rhythm.correct}</b> on beat · <b>{ui.rhythm.early + ui.rhythm.late}</b> early/late · <b className="bad">{ui.rhythm.missed}</b> missed · <b className="bad">{ui.rhythm.extra}</b> extra
              </div>
            )}
            {ui?.lastHit && ui.state === 'running' && performance.now() - ui.lastHit.at < 700 && (
              <div key={ui.lastHit.at} className={`hit-marker ${ui.lastHit.kind}`} data-testid="hit-marker">
                {ui.lastHit.kind === 'correct' ? 'On time' : `${Math.abs(Math.round(ui.lastHit.offsetMs))} ms ${ui.lastHit.kind}`}
              </div>
            )}
          </div>
          {mode === 'rhythm' && (
            <button
              className="tap-pad"
              data-testid="tap-pad"
              onPointerDown={(e) => {
                e.preventDefault();
                onPress(range.lo, performance.now());
              }}
              onPointerUp={() => onRelease(range.lo)}
            >
              Tap in time · any key works
              {ui?.rhythm && ui.meanOffsetMs !== undefined && (ui.rhythm.correct + ui.rhythm.early + ui.rhythm.late) > 0 && (
                <small>
                  {Math.abs(Math.round(ui.meanOffsetMs)) < 15 ? 'Right in the pocket' : ui.meanOffsetMs < 0 ? `Rushing by ${Math.round(-ui.meanOffsetMs)} ms` : `Dragging by ${Math.round(ui.meanOffsetMs)} ms`}
                </small>
              )}
            </button>
          )}

          {instrument === 'drums' || prefs.notation === 'none' ? null : timeline && prefs.notation === 'standard' ? (
            <RhythmSheet
              timeline={timeline}
              notes={notes}
              time={ui?.time ?? section?.start ?? 0}
              stateOf={stateOf}
              wrongPresses={mode === 'test' ? ui?.wrongPresses : []}
              showNames={noteLabels !== 'none'}
              nameOf={(p) => (noteLabels === 'sargam' ? SARGAM[(((p - tonicPc) % 12) + 12) % 12] : noteName(p, tonicPc).replace(/-?\d+$/, ''))}
            />
          ) : (
            <SheetStrip notes={notes} time={ui?.time ?? section?.start ?? 0} tonicPc={tonicPc} stateOf={stateOf} wrongPresses={mode === 'test' ? ui?.wrongPresses : []} showNames={noteLabels !== 'none'} />
          )}
          {mode !== 'learn' && <ProgressTimeline notes={notes} time={ui?.time ?? section?.start ?? 0} stateOf={stateOf} wrongPresses={mode === 'test' ? ui?.wrongPresses : []} />}

          <div className="piano-row">
            {instrument === 'drums' && timeline ? (
              <DrumPads lanes={[...drumLanes(drumNotes(timeline)), 'kick' as DrumLane]} held={new Set(held.keys())} onHit={(p) => onPress(p, performance.now(), 100)} onRelease={onRelease} />
            ) : (
            <VirtualPiano
              pitchMin={range.lo}
              pitchMax={range.hi}
              activePitches={new Set(held.keys())}
              highlightedPitches={pianoHighlights}
              labelMode={keyLabels === 'finger' ? 'none' : keyLabels}
              tonicPc={tonicPc}
              onNoteOn={(p, v) => onPress(p, performance.now(), v)}
              onNoteOff={onRelease}
            />
            )}
            <p className="input-hint" data-testid="input-hint">
              {midiStatus}
              {midiDevices.length ? `: ${midiDevices.join(', ')}` : midiStatus === 'MIDI ready' ? ' (no keyboard connected)' : ''} · Computer keys: <kbd>A</kbd>–<kbd>K</kbd> = white keys from {noteName(range.lo, tonicPc)}, <kbd>W E T Y U</kbd> = black keys ·{' '}
              <kbd>Space</kbd> start/stop
            </p>
          </div>
        </main>

        <aside className="learn-side">
          {section && <CoachPanel unitName={section.name} progress={progress} recommendations={recommendations} encouragement={coachOut?.encouragement ?? []} rules={masteryRules} disabled={running} onAct={actOn} onDismiss={dismiss} />}
          <section>
            <h3>{mode === 'test' ? 'Score' : mode === 'rhythm' ? 'Rhythm' : mode === 'practise' ? 'Practice' : 'Playback'}</h3>
            {mode === 'rhythm' && (
              <dl className="stats">
                <dt>Hit</dt>
                <dd>{pctLabel(ui?.accuracy)}</dd>
                <dt>On beat</dt>
                <dd>{pctLabel(ui?.timing)}</dd>
                <dt>Early / late</dt>
                <dd>
                  {ui?.rhythm?.early ?? 0} / {ui?.rhythm?.late ?? 0}
                </dd>
                <dt>Missed / extra</dt>
                <dd>
                  {ui?.rhythm?.missed ?? 0} / {ui?.rhythm?.extra ?? 0}
                </dd>
              </dl>
            )}
            {mode === 'test' && (
              <dl className="stats">
                <dt>Accuracy</dt>
                <dd>{pctLabel(ui?.accuracy)}</dd>
                <dt>On time</dt>
                <dd>{pctLabel(ui?.timing)}</dd>
                <dt>Right</dt>
                <dd>{ui?.test ? ui.test.correct + ui.test.early + ui.test.late : 0} / {ui?.test?.total ?? notes.length}</dd>
                <dt>Early / late</dt>
                <dd>
                  {ui?.test?.early ?? 0} / {ui?.test?.late ?? 0}
                </dd>
                <dt>Wrong keys</dt>
                <dd>{ui?.test?.wrong ?? 0}</dd>
                <dt>Missed</dt>
                <dd>{ui?.test?.missed ?? 0}</dd>
              </dl>
            )}
            {mode === 'practise' && (
              <dl className="stats">
                <dt>Notes done</dt>
                <dd>
                  {ui?.practise?.groupsDone ?? 0} / {ui?.practise?.groupsTotal ?? '–'}
                </dd>
                <dt>First try</dt>
                <dd>{ui?.practise?.cleanGroups ?? 0}</dd>
                <dt>Wrong keys</dt>
                <dd>{ui?.practise?.wrongPresses ?? 0}</dd>
                <dt>Next</dt>
                <dd>{ui?.awaiting.length ? ui.awaiting.map((p) => noteName(p, tonicPc)).join(' + ') : '–'}</dd>
              </dl>
            )}
            {mode === 'learn' && (
              <dl className="stats">
                <dt>Practising</dt>
                <dd>{section ? `${section.name}: ${section.noteCount} notes, bars ${section.startBar}–${section.endBar}` : '–'}</dd>
                <dt>Repeats</dt>
                <dd>{loops === 'infinite' ? 'until you stop' : `${loops}×`}</dd>
              </dl>
            )}
            {lastResult && (
              <div className="result-card">
                <strong>{lastResult.variant === 'followMe' ? `Follow me: ${pctLabel(lastResult.accuracy)} right first try, ${pctLabel(lastResult.timing)} steady rhythm at ${pctLabel(lastResult.tempoRatio)} speed` : lastResult.mode === 'test' ? `Test: ${pctLabel(lastResult.accuracy)}` : lastResult.mode === 'rhythm' ? `Rhythm: ${pctLabel(lastResult.accuracy)} hit, ${pctLabel(lastResult.timing)} on beat` : lastResult.mode === 'practise' ? `Practised ${lastResult.cleanGroups}/${lastResult.groupsTotal} first try` : `Watched ${lastResult.loops}×`}</strong>
                <span>Saved on this device.</span>
                {hasNext && (
                  <button className="primary" onClick={goNext}>
                    {prefs.plan === 'bracket' ? `Next step: ${bracketLabel(plan[stepIdx + 1])} →` : 'Next section →'}
                  </button>
                )}
              </div>
            )}
          </section>

          <section>
            <h3>History · {section?.name}</h3>
            {sectionHistory.length === 0 ? (
              <p className="hint">No attempts yet.</p>
            ) : (
              <ul className="history">
                {sectionHistory.map((r) => (
                  <li key={r.id}>
                    <span>{r.mode}</span>
                    <span>{timed(r.mode) ? pctLabel(r.accuracy) : r.mode === 'practise' ? `${r.cleanGroups}/${r.groupsTotal}` : `${r.loops}×`}</span>
                    <span>{Math.round(r.tempo * 100)}%</span>
                    <time>{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Calibration offsets={offsets} onChange={setOffsets} register={(fn) => (calibTap.current = fn)} />

          <section>
            <h3>Look</h3>
            <label className="row">
              View
              <select value={prefs.view} onChange={(e) => updatePrefs({ view: e.target.value as ViewMode })}>
                {VIEW_CHOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="row">
              Theme
              <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)}>
                <option value="aurora">Aurora</option>
                <option value="royal-gold">Royal Gold</option>
                <option value="tiranga">Tiranga</option>
                <option value="synthwave">Synthwave</option>
                <option value="mono">Mono</option>
              </select>
            </label>
            <label className="row">
              Sheet music
              <select value={prefs.notation} onChange={(e) => updatePrefs({ notation: e.target.value as SheetStyle })} aria-label="Sheet music style">
                <option value="none">Hidden</option>
                <option value="standard">Standard notation</option>
                <option value="strip">Time strip</option>
              </select>
            </label>
            <label className="row">
              Key names
              <select value={keyLabels} onChange={(e) => setKeyLabels(e.target.value as LabelMode)}>
                <option value="western">Western</option>
                <option value="sargam">Sargam</option>
                <option value="none">None</option>
              </select>
            </label>
            <label className="row">
              Note names
              <select value={noteLabels} onChange={(e) => setNoteLabels(e.target.value as LabelMode)}>
                <option value="western">Western</option>
                <option value="sargam">Sargam</option>
                <option value="finger">Fingers</option>
                <option value="none">None</option>
              </select>
            </label>
          </section>
        </aside>
      </div>
    </div>
  );
}
