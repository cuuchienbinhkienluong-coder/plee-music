import { useEffect, useRef, useState } from 'react';

/**
 * Long lists are drawn a part at a time: `step` to begin with, and `step` more whenever the mark at the end of
 * the list comes within a screen of being seen. Returns how many to draw, and the ref for that mark.
 * `reset` is anything that, when it changes, means the list is another list.
 */
export function useGrow(total: number, step: number, reset: unknown = ''): [number, React.RefObject<HTMLDivElement | null>] {
  const [n, setN] = useState(step);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => setN(step), [reset, step]);
  useEffect(() => {
    const el = mark.current;
    if (!el || n >= total) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setN((x) => Math.min(total, x + step)), { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [n, total, step]);
  return [Math.min(n, total), mark];
}
