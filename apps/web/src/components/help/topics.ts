/**
 * Help: the tasks a learner asks about, each with search words and the steps to do it.
 * One list for the help page (/help) and the floating help button, built into the app (works offline).
 *
 * Each step points at a control by its `data-help` mark (e.g. `data-help="loop"`); the on-screen
 * guide spotlights that control. A step without a target is just a message.
 * tests/help-topics.test.ts checks every target still exists in the Play page's code.
 */

export interface HelpStep {
  /** the control's data-help mark; '' = no control, only the text */
  target: string;
  text: string;
}

export type HelpGroup = 'Getting started' | 'Learn' | 'Practise' | 'Your progress' | 'Settings';

export interface HelpTopic {
  id: string;
  title: string;
  group: HelpGroup;
  /** other words people use for this task (search) */
  words: string[];
  steps: HelpStep[];
}

export const GROUPS: HelpGroup[] = ['Getting started', 'Learn', 'Practise', 'Your progress', 'Settings'];

const OPEN_SONG: HelpStep = { target: 'song', text: 'Tap a song to open it.' };

export const TOPICS: HelpTopic[] = [
  {
    id: 'open-song',
    title: 'Open a song',
    group: 'Getting started',
    words: ['start', 'choose', 'pick', 'song list', 'begin'],
    steps: [
      OPEN_SONG,
      { target: 'mode', text: 'Learn shows you how the section is played. Practise waits for you to press each note.' },
      { target: 'back', text: 'This arrow takes you back to the list of songs.' },
    ],
  },
  {
    id: 'watch',
    title: 'Watch how a section is played',
    group: 'Learn',
    words: ['learn', 'watch', 'video', 'listen', 'demo', 'play'],
    steps: [
      OPEN_SONG,
      { target: 'mode-learn', text: 'Tap Learn.' },
      { target: 'sections', text: 'Each song is split into short sections. Tap one to choose it.' },
      { target: 'play', text: 'Tap Play to watch and hear the section. The falling notes show the finger to use.' },
    ],
  },
  {
    id: 'loop',
    title: 'Loop a section',
    group: 'Learn',
    words: ['repeat', 'again', 'loop', 'replay', 'over and over'],
    steps: [
      OPEN_SONG,
      { target: 'mode-learn', text: 'Tap Learn.' },
      { target: 'sections', text: 'Choose the section to repeat.' },
      { target: 'loop', text: 'Tap Loop. When it is lit, the section plays again and again.' },
      { target: 'play', text: 'Tap Play to start it.' },
    ],
  },
  {
    id: 'slow',
    title: 'Slow a song down',
    group: 'Learn',
    words: ['slow', 'speed', 'tempo', 'faster', 'slower', 'half speed'],
    steps: [OPEN_SONG, { target: 'speed', text: 'Choose 50% or 75% to play slower. 100% is the normal speed. It works in Learn and in Practise.' }],
  },
  {
    id: 'practise',
    title: 'Practise a section',
    group: 'Practise',
    words: ['practice', 'practise', 'play along', 'test', 'press', 'keys'],
    steps: [
      OPEN_SONG,
      { target: 'mode-practise', text: 'Tap Practise.' },
      { target: 'sections', text: 'Choose the section to practise.' },
      { target: 'start', text: 'Tap Start. The video waits at each note until you press it.' },
      { target: 'keys', text: 'Press the lit key. The number on it is the finger to use (1 is the thumb).' },
    ],
  },
  {
    id: 'midi',
    title: 'Connect a MIDI keyboard',
    group: 'Practise',
    words: ['midi', 'keyboard', 'usb', 'bluetooth', 'piano', 'digital piano', 'cable', 'otg'],
    steps: [
      { target: '', text: 'Connect the keyboard to the tablet with a USB cable (a USB-C OTG adapter), or pair it in the tablet’s Bluetooth settings. Then come back here.' },
      OPEN_SONG,
      { target: 'mode-practise', text: 'Tap Practise, then Start.' },
      { target: 'keys', text: 'Play the lit note on your keyboard. Keys you press there count the same as keys on the screen.' },
    ],
  },
  {
    id: 'fingers',
    title: 'Show or hide finger numbers',
    group: 'Settings',
    words: ['finger', 'fingering', 'numbers', 'thumb', 'which finger', 'hand'],
    steps: [
      OPEN_SONG,
      { target: 'settings', text: 'Tap ⚙ to open the settings.' },
      { target: 'fingers', text: 'Tick this to show which finger plays each note: 1 is the thumb, 5 the little finger. The video always shows them.' },
    ],
  },
  {
    id: 'mic',
    title: 'Practise with the microphone',
    group: 'Practise',
    words: ['microphone', 'mic', 'listen', 'hear', 'real piano', 'acoustic', 'my piano', 'no keyboard', 'sound'],
    steps: [
      OPEN_SONG,
      { target: 'settings', text: 'The first time, tap ⚙ to set up the microphone for your piano.' },
      { target: 'mic-setup', text: 'Tap Set up, stay quiet, then play middle C and G4 when asked. Close the settings after.' },
      { target: 'mode-practise', text: 'Tap Practise.' },
      { target: 'mic', text: 'Tap 🎤 Mic and allow the microphone. The app goes quiet so it only hears your piano.' },
      { target: 'start', text: 'Tap Start, then play each lit note on your piano. The video waits for every note.' },
    ],
  },
  {
    id: 'letters',
    title: 'Switch to letters',
    group: 'Settings',
    words: ['letters', 'notes', 'names', 'sargam', 'text', 'notation', 'hide video', 'c d e'],
    steps: [
      OPEN_SONG,
      { target: 'settings', text: 'Tap ⚙ to open the settings.' },
      { target: 'view', text: 'Choose Letters to see the section as note letters (C D E …), or Both for letters under the video.' },
    ],
  },
  {
    id: 'progress',
    title: 'See my progress',
    group: 'Your progress',
    words: ['progress', 'learned', 'percent', 'score', 'how much', 'done', 'tick'],
    steps: [
      { target: 'song', text: 'Each song in the list shows how much of it you have learned.' },
      { target: 'progress', text: 'A section counts as learned when you finish it in Practise with at least 80% right.' },
      { target: 'sections', text: 'Learned sections have a ✓.' },
    ],
  },
  {
    id: 'continue',
    title: 'Continue where I stopped',
    group: 'Your progress',
    words: ['continue', 'resume', 'last', 'where', 'stopped', 'restart', 'again later'],
    steps: [{ target: 'continue', text: 'Tap Continue to open the song you played last, at the same section, mode and speed. This works after closing the app or restarting the tablet.' }],
  },
  {
    id: 'reset',
    title: 'Start a song again from zero',
    group: 'Your progress',
    words: ['reset', 'forget', 'clear', 'zero', 'start over'],
    steps: [
      OPEN_SONG,
      { target: 'settings', text: 'Tap ⚙ to open the settings.' },
      { target: 'reset', text: 'Tap Reset progress. It appears once you have practised a section.' },
    ],
  },
  {
    id: 'help',
    title: 'Find help',
    group: 'Getting started',
    words: ['help', 'how', 'guide', 'question'],
    steps: [{ target: 'help-button', text: 'Tap ? at any time, type what you want to do, and choose a topic. Show me points at each control in turn.' }],
  },
];

const norm = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ');

/** topics matching every word of the query, best first (title hits before word hits before step text) */
export function searchTopics(query: string, topics: HelpTopic[] = TOPICS): HelpTopic[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return topics;
  const scored = topics.map((t) => {
    const title = norm(t.title);
    const tags = norm(t.words.join(' '));
    const body = norm(t.steps.map((s) => s.text).join(' '));
    let score = 0;
    for (const word of words) {
      // plurals find the singular too: "fingers" finds "finger", "sections" finds "section"
      const w = word.length > 3 ? word.replace(/(es|s)$/, '') : word;
      if (title.split(' ').some((x) => x.startsWith(w))) score += 3;
      else if (tags.split(' ').some((x) => x.startsWith(w))) score += 2;
      else if (body.includes(w)) score += 1;
      else return { t, score: 0 };
    }
    return { t, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t);
}

export const topicById = (id: string) => TOPICS.find((t) => t.id === id) ?? null;
