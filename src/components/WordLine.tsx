import { useEffect, useRef } from 'react';
import type { Line } from '../lib/lyrics';

/**
 * One line of the lyrics, sung word by word the way Apple Music shows it: the words still to come are faint, the
 * white comes across each word from its first letter to its last in the time the word is sung, and a word that has
 * been reached rises a touch and stays up.
 *
 * Made to be light. Nothing is written at every frame: the time is looked at, and a word is touched only at the
 * moment it changes (twice in its life). The sweep between is the browser's own, started once and timed to the word
 * (--d), so it runs smoothly however busy the page is. `clock` says where the song (or the video) is, in seconds.
 */
export default function WordLine({ line, clock, className = '' }: { line: Line; clock: () => number; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const at = useRef(clock);
  at.current = clock;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const spans = Array.from(el.querySelectorAll<HTMLElement>('.wbw-w'));
    const was: string[] = spans.map(() => '');
    let raf = 0;
    const look = () => {
      const t = at.current();
      for (let i = 0; i < spans.length; i++) {
        const w = line.words[i];
        if (!w) continue;
        // A word is "being sung" from its start to the start of the next one, so there is always one that is.
        const end = line.words[i + 1]?.t ?? w.t + Math.max(w.d, 0.12);
        const s = t >= end ? 'done' : t >= w.t ? 'now' : 'todo';
        if (s !== was[i]) {
          was[i] = s;
          spans[i].dataset.s = s;
        }
      }
      raf = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(raf);
  }, [line]);
  // (Hebrew, Arabic and the like are read from the right: the white comes from that side.)
  const rtl = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(line.text);
  return (
    <p ref={ref} className={`wbw ${className}`} data-rtl={rtl || undefined} aria-label={line.text}>
      {line.words.map((w, i) => (
        <span key={`${w.t}-${i}`} aria-hidden>
          {/* --d: how long the word is sung for, which is how long the white takes to cross it. */}
          <span className="wbw-w" data-s="todo" style={{ ['--d' as string]: `${Math.min(4, Math.max(0.1, w.d)).toFixed(2)}s` }}>
            {w.w}
          </span>
          {w.glue ? '' : ' '}
        </span>
      ))}
    </p>
  );
}
