import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { eff, settings, useStore } from '../lib/store';

/**
 * Pleetube's opening, the first time it is gone to in a visit: as YouTube's app opens. The red mark springs in,
 * its play sign after it, the name is uncovered from the left, a red line runs along the foot, and it all lifts
 * away. A second and a half; a tap ends it sooner. Not shown when motion is turned down.
 */
const KEY = 'plee.tube.intro';
export default function TubeIntro() {
  const calm = useStore(settings, (s) => eff(s).reduceMotion);
  const [on, setOn] = useState(() => {
    try {
      return !sessionStorage.getItem(KEY);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!on) return;
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* shown again next time, which does no harm */
    }
    const t = window.setTimeout(() => setOn(false), calm ? 0 : 1750);
    return () => clearTimeout(t);
  }, [on, calm]);
  if (!on || calm) return null;
  return createPortal(
    <div className="tube-intro" role="presentation" onPointerDown={() => setOn(false)}>
      <div className="tube-intro-logo">
        <svg viewBox="0 0 120 84" className="tube-intro-mark" aria-hidden>
          <rect width="120" height="84" rx="24" fill="#ff1f44" />
          <path d="M48 24v36a3 3 0 0 0 4.6 2.5l28-18a3 3 0 0 0 0-5l-28-18A3 3 0 0 0 48 24Z" fill="#fff" />
        </svg>
        <span className="tube-intro-name">Pleetube</span>
      </div>
      <i className="tube-intro-bar" />
    </div>,
    document.body,
  );
}
