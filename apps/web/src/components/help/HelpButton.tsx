'use client';

/**
 * The floating help button (a small translucent ?) and the on-screen guide it starts.
 * Tap ? → search the help topics → choose one → the screen dims and the control for each step is
 * spotlighted with a short bubble (Back / Next / Close). Tapping the spotlighted control also moves
 * on. A step whose control is not on screen is skipped when a later step's control already is (the
 * song is already open, say); otherwise its text shows without a spotlight.
 * Opening /play?guide=<topic> starts that topic's guide (the help page's "Show me").
 */
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { searchTopics, topicById, type HelpTopic } from './topics';

const find = (mark: string): HTMLElement | null => {
  if (!mark) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-help="${mark}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
};

export default function HelpButton({ dim = false }: { dim?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<HelpTopic | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('guide');
    const t = id ? topicById(id) : null;
    if (t) setTopic(t);
  }, []);

  const results = searchTopics(query);
  return (
    <>
      {!topic && (
        <button className={`help-fab ${dim ? 'dim' : ''}`} onClick={() => setOpen(true)} aria-label="Help" data-testid="help-button" data-help="help-button">
          ?
        </button>
      )}
      {open && (
        <div className="sheet-back" onClick={() => setOpen(false)}>
          <section className="sheet help-sheet" role="dialog" aria-label="Help" data-testid="help-sheet" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>What do you want to do?</h2>
              <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </header>
            <input className="help-search" type="search" placeholder="e.g. loop, slow, fingers" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus data-testid="help-search" />
            <ul className="help-results">
              {results.map((t) => (
                <li key={t.id}>
                  <button
                    onClick={() => {
                      setOpen(false);
                      setQuery('');
                      setTopic(t);
                    }}
                    data-testid="help-topic"
                  >
                    {t.title}
                    <small>{t.group}</small>
                  </button>
                </li>
              ))}
              {!results.length && <li className="hint">Nothing found. Try another word, or see all help.</li>}
            </ul>
            <Link href="/help" className="link">
              All help topics
            </Link>
          </section>
        </div>
      )}
      {topic && <Guide topic={topic} onClose={() => setTopic(null)} />}
    </>
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Guide({ topic, onClose }: { topic: HelpTopic; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [bubblePos, setBubblePos] = useState<{ left: number; top: number } | null>(null);
  const step = topic.steps[i];
  const last = i === topic.steps.length - 1;

  const next = useCallback(() => (last ? onClose() : setI((k) => Math.min(k + 1, topic.steps.length - 1))), [last, onClose, topic.steps.length]);

  // follow the target: it may appear later (a page opens), move or scroll
  useEffect(() => {
    let scrolled = false;
    const look = () => {
      const el = find(step.target);
      if (!el && step.target) {
        // already past this step? (e.g. the song is open, so there is no song list to tap)
        const later = topic.steps.findIndex((s, k) => k > i && find(s.target));
        if (later > i) return setI(later);
      }
      if (!el) return setBox(null);
      if (!scrolled) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scrolled = true;
      }
      const r = el.getBoundingClientRect();
      setBox((b) => (b && b.x === r.left && b.y === r.top && b.w === r.width && b.h === r.height ? b : { x: r.left, y: r.top, w: r.width, h: r.height }));
    };
    look();
    const t = setInterval(look, 250);
    return () => clearInterval(t);
  }, [i, step.target, topic.steps]);

  // tapping the spotlighted control does what it does, then the guide moves on
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = find(step.target);
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
      // only from this step: the page may already have moved the guide on by itself
      if (last) setTimeout(onClose, 350);
      else setTimeout(() => setI((k) => (k === i ? k + 1 : k)), 350);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [step.target, i, last, onClose]);

  // the bubble sits below the control, or above it when there is no room
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b) return;
    const bw = b.offsetWidth;
    const bh = b.offsetHeight;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (!box) return setBubblePos({ left: (W - bw) / 2, top: (H - bh) / 2 });
    const left = Math.min(Math.max(12, box.x + box.w / 2 - bw / 2), W - bw - 12);
    const below = box.y + box.h + 14;
    const top = below + bh < H - 12 ? below : Math.max(12, box.y - bh - 14);
    setBubblePos({ left, top });
  }, [box, i]);

  return (
    <div className="guide" data-testid="guide" data-step={i} data-target={step.target}>
      {box ? <div className="guide-hole" style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12 }} /> : <div className="guide-dim" />}
      <div className="guide-bubble" ref={bubble} style={bubblePos ? { left: bubblePos.left, top: bubblePos.top } : { visibility: 'hidden' }} role="dialog" aria-live="polite" aria-label={topic.title}>
        <small>
          {topic.title} · {i + 1} of {topic.steps.length}
        </small>
        <p data-testid="guide-text">{step.text}</p>
        <div className="guide-buttons">
          <button className="ghost" onClick={onClose} data-testid="guide-close">
            Close
          </button>
          {i > 0 && (
            <button className="ghost" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button className="primary" onClick={next} data-testid="guide-next">
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
