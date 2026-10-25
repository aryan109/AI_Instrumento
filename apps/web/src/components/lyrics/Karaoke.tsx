'use client';

import { useEffect, useRef } from 'react';
import { karaokeAt, type LyricTrack } from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';

/** shown when lyrics are imported and when a video with lyrics is exported (C6.2, §7.4/§16) */
export const LYRICS_RIGHTS_NOTE =
  'Lyrics are usually protected by copyright. Practising with them privately is fine; publishing a video or sharing a file that contains them may need permission from the rights holder.';

/**
 * The karaoke line over the stage (C6.2): the current lyric line with the sung part lit, and the
 * next line underneath. Updated in its own animation loop straight into the DOM, so the page does
 * not re-render 60 times a second.
 */
export default function Karaoke({ track, timeline, getTime }: { track: LyricTrack; timeline: Timeline; getTime: () => number }) {
  const lineRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLDivElement>(null);
  const getTimeRef = useRef(getTime);
  getTimeRef.current = getTime;

  useEffect(() => {
    let raf = 0;
    let shown = '';
    const loop = () => {
      const k = karaokeAt(track, timeline, getTimeRef.current());
      const el = lineRef.current;
      const nx = nextRef.current;
      if (el && nx) {
        const key = `${k.line?.id ?? ''}|${k.word}|${k.line ? Math.round(k.progress * 40) : -1}`;
        if (key !== shown) {
          shown = key;
          el.replaceChildren();
          if (k.line) {
            if (k.line.words?.length) {
              k.line.words.forEach((w, i) => {
                const s = document.createElement('span');
                s.textContent = w.text + ' ';
                if (i <= k.word) s.className = 'sung';
                el.appendChild(s);
              });
            } else {
              // no word timings: light the line progressively, by characters
              const cut = Math.round(k.line.text.length * Math.min(1, k.progress * 1.6));
              const a = document.createElement('span');
              a.className = 'sung';
              a.textContent = k.line.text.slice(0, cut);
              const b = document.createElement('span');
              b.textContent = k.line.text.slice(cut);
              el.append(a, b);
            }
          }
          nx.textContent = k.next?.text ?? '';
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [track, timeline]);

  return (
    <div className="karaoke" aria-live="off" data-testid="karaoke">
      <div ref={lineRef} className="k-line" data-testid="karaoke-line" />
      <div ref={nextRef} className="k-next" />
    </div>
  );
}
