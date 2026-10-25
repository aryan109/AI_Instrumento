'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

const KEY = 'keysutra.welcomed';

/** first run: what KeySutra does and where to start; shown until dismissed (kept on this device) */
export default function Welcome() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(!localStorage.getItem(KEY));
    } catch {
      setShow(false);
    }
  }, []);
  if (!show) return null;
  const done = () => {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* storage blocked: it shows again next time */
    }
    setShow(false);
  };
  return (
    <section className="welcome" aria-labelledby="welcome-title" data-testid="welcome">
      <h2 id="welcome-title" className="page-title">
        Welcome to KeySutra
      </h2>
      <ol>
        <li>
          <strong>Pick a song</strong> — start with the example below, or import any MIDI file.
        </li>
        <li>
          <strong>Learn → Practise → Test</strong>, one small section at a time. The app waits for you in Practise.
        </li>
        <li>
          <strong>Plug in your instrument</strong> — a MIDI keyboard, a MIDI guitar or an e-drum kit is found by itself. No instrument? The on-screen keys and your computer
          keyboard work too.
        </li>
        <li>
          <strong>Make something</strong> — chords, guitar and drums for your song on Compose, and videos of what you play.
        </li>
      </ol>
      <p className="hint">Everything stays on this device unless you turn on sync.</p>
      <div className="welcome-actions">
        <Link className="primary button" href={`/learn?song=${encodeURIComponent('example:jan gan man_piano_lead.mid')}`} onClick={done}>
          Start with the example
        </Link>
        <button className="ghost" onClick={done} data-testid="welcome-dismiss">
          Got it
        </button>
      </div>
    </section>
  );
}
