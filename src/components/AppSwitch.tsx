import { Music2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { leftAt, ROOT, SIDES, sideOf, type Side } from '../lib/sides';

/** Pleetube's mark: a screen with a play sign on it. */
export function TubeMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="5" width="20" height="14" rx="4.5" fill="currentColor" />
      <path d="M10 9.2v5.6a.6.6 0 0 0 .92.5l4.4-2.8a.6.6 0 0 0 0-1l-4.4-2.8a.6.6 0 0 0-.92.5Z" fill="var(--tube-cut, #000)" />
    </svg>
  );
}

/** Pleeterest's mark: a pin. */
export function PinMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M12 2.2a7.3 7.3 0 0 0-2.9 14l-1.2 5.2a.5.5 0 0 0 .86.44L12 18.2l3.24 3.64a.5.5 0 0 0 .86-.44l-1.2-5.2A7.3 7.3 0 0 0 12 2.2Z" fill="currentColor" />
      <circle cx="12" cy="9.5" r="2.6" fill="var(--tube-cut, #000)" />
    </svg>
  );
}

/**
 * The way between the three halves of the app: Plee (music), Pleetube (video) and Pleeterest (pictures). It sits
 * at the top of every page. Each side is opened where it was left (the Shell remembers), and the page slides
 * across as you go: from the right going along the switch, from the left coming back.
 */
export default function AppSwitch() {
  const loc = useLocation();
  const nav = useNavigate();
  const here = sideOf(loc.pathname);
  // The side you are on: pressed again, it goes to its first page.
  const go = (to: Side) => nav(to === here ? ROOT[to] : leftAt(to));
  return (
    <div className="app-switch glass-soft" data-app={here} style={{ ['--at' as string]: SIDES.indexOf(here) }} role="group" aria-label="Plee Music, Pleetube or Pleeterest">
      <i className="app-switch-lens" aria-hidden />
      <button onClick={() => go('plee')} aria-pressed={here === 'plee'} aria-label="Plee Music" title="Plee Music">
        <Music2 className="h-[18px] w-[18px]" strokeWidth={2.4} />
      </button>
      <button onClick={() => go('tube')} aria-pressed={here === 'tube'} aria-label="Pleetube" title="Pleetube: videos">
        <TubeMark className="h-[21px] w-[21px]" />
      </button>
      <button onClick={() => go('pins')} aria-pressed={here === 'pins'} aria-label="Pleeterest" title="Pleeterest: pictures, from Pinterest">
        <PinMark className="h-[20px] w-[20px]" />
      </button>
    </div>
  );
}
