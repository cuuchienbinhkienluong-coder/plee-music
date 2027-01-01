import MusicVideo from './MusicVideo';
import { StylesPicker } from './PlayerStyles';
import ExtChips from './ExtChips';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject, Suspense } from 'react';
import { flushSync } from 'react-dom';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { FastForward, Home, LayoutGrid, Library, Pause, Play, Radio, Search, EyeOff, History, Zap, Bookmark, Tv } from 'lucide-react';
import { engine, KIND_LABEL, useEngine, usePosition } from '../lib/engine';
import { eff, settings, ui, useStore, toast } from '../lib/store';
import CoverArt, { CoverFxDefs } from './CoverArt';
import DeckHost from './DeckHost';
import EdgeLight from './EdgeLight';
import NowPlaying from './NowPlaying';
import SettingsSheet from './SettingsSheet';
import AddToPlaylist from './AddToPlaylist';
import Toasts from './Toasts';
import { Spinner } from './ui';
import { more, nowLine } from '../lib/moreStore';
import { SIDES, sideOf } from '../lib/sides';
import { tube } from '../lib/tube';
import TubeIntro from './TubeIntro';

const TABS = [
  { to: '/', label: 'Home', icon: Home, fill: true },
  { to: '/explore', label: 'Explore', icon: LayoutGrid, fill: true },
  { to: '/radio', label: 'Radio', icon: Radio, fill: false },
  { to: '/library', label: 'Library', icon: Library, fill: false },
  { to: '/search', label: 'Search', icon: Search, fill: false },
];
/** Pleetube has tabs of its own: while one of its pages is open, the dock shows these instead. */
const TUBE_TABS: typeof TABS = [
  { to: '/tube', label: 'Home', icon: Home, fill: true },
  { to: '/tube/shorts', label: 'Shorts', icon: Zap, fill: false },
  { to: '/tube/search', label: 'Search', icon: Search, fill: false },
  { to: '/tube/subs', label: 'Subs', icon: Tv, fill: false },
  { to: '/tube/history', label: 'Library', icon: History, fill: false },
];
const PIN_TABS: typeof TABS = [
  { to: '/pins', label: 'For you', icon: Home, fill: true },
  { to: '/pins/search', label: 'Search', icon: Search, fill: false },
  { to: '/pins/saved', label: 'Saved', icon: Bookmark, fill: false },
];
const SIDE_TABS = { plee: TABS, tube: TUBE_TABS, pins: PIN_TABS };
/** (Pleetube's Shorts tab goes when Shorts are hidden in its options.) */
const tabsFor = (path: string) => (sideOf(path) === 'tube' && tube.get().prefs.hideShorts ? TUBE_TABS.filter((t) => t.to !== '/tube/shorts') : SIDE_TABS[sideOf(path)]);
/** A tab that is the root of its side is only "here" on that exact page; the others cover the pages under them. */
const isRoot = (to: string) => to === '/' || to === '/tube' || to === '/pins';

function MiniProgress() {
  const pos = usePosition(2);
  const duration = useEngine((s) => s.duration);
  const pct = duration ? Math.min(100, (pos / duration) * 100) : 0;
  return (
    <span className="pointer-events-none absolute inset-x-8 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/10">
      <span className="block h-full bg-white/80" style={{ width: `${pct}%` }} />
    </span>
  );
}

function MiniPlayer({ compact = false }: { compact?: boolean }) {
  const track = useEngine((s) => s.current);
  const playing = useEngine((s) => s.playing);
  const buffering = useEngine((s) => s.buffering);
  const blocked = useEngine((s) => s.blocked);
  const lineNow = useStore(nowLine, (s) => s);
  const showLine = useStore(more, (s) => s.lyricMini);
  const error = useEngine((s) => s.error);
  const transition = useEngine((s) => s.transition);
  const animate = useStore(settings, (s) => eff(s).miniCoverFx);
  if (!track) return null;
  // Lyrics everywhere: while a line is being sung, it takes the artist's place.
  const sung = showLine && lineNow.id === track.videoId ? lineNow.line : '';
  const sub = error
    ? error
    : blocked
      ? 'Tap play to start'
      : transition
        ? `${KIND_LABEL[transition.kind]} · mixing from ${transition.from.title}`
        : sung || track.artist;
  // The small form, beside the tab that is open and the search button, while the page is being read.
  if (compact)
    return (
      <div className="dock-mini dock-glass pointer-events-auto relative flex h-[54px] min-w-0 flex-1 items-center rounded-full pl-2 pr-1">
        <button onClick={() => ui.set({ np: true })} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-label={`Open player: ${track.title} by ${track.artist}`}>
          <CoverArt src={track.thumb} className="h-[38px] w-[38px] shrink-0" radius="rounded-[11px]" still={!animate} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold leading-tight">{track.title}</span>
            <span className={`block truncate text-[13px] leading-tight ${error ? 'text-amber' : 'text-white/60'}`}>{sub}</span>
          </span>
        </button>
        <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-fg transition hover:bg-white/10">
          {buffering && playing ? <Spinner /> : playing ? <Pause className="h-6 w-6" fill="currentColor" strokeWidth={0} /> : <Play className="h-6 w-6 translate-x-[1px]" fill="currentColor" />}
        </button>
        <MiniProgress />
      </div>
    );
  return (
    <div className="dock-mini dock-glass pointer-events-auto relative flex h-16 min-w-0 items-center gap-1 rounded-full pl-2.5 pr-2 lg:flex-1">
      <button onClick={() => ui.set({ np: true })} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Open player: ${track.title} by ${track.artist}`}>
        <CoverArt src={track.thumb} className="h-[46px] w-[46px] shrink-0" radius="rounded-[13px]" still={!animate} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold leading-tight">{track.title}</span>
          <span className={`block truncate text-[15px] leading-tight ${error ? 'text-amber' : 'text-white/60'}`}>{sub}</span>
        </span>
      </button>
      <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-fg transition hover:bg-white/10">
        {buffering && playing ? <Spinner /> : playing ? <Pause className="h-7 w-7" fill="currentColor" strokeWidth={0} /> : <Play className="h-7 w-7 translate-x-[1px]" fill="currentColor" />}
      </button>
      <button onClick={() => engine.next()} aria-label="Next" className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-fg transition hover:bg-white/10">
        <FastForward className="h-7 w-7" fill="currentColor" />
      </button>
      <MiniProgress />
    </div>
  );
}

/**
 * Whether the dock is in its small form. On a phone it folds down to one row as the page is scrolled down (the open
 * tab, what is playing, and search), and opens out again on scrolling back up, at the top of a page and on a new page.
 */
function useFolded(path: string) {
  const [folded, setFolded] = useState(false);
  const last = useRef({ y: 0, turn: 0, dir: 0 });
  useEffect(() => {
    setFolded(false);
    last.current = { y: window.scrollY, turn: window.scrollY, dir: 0 };
  }, [path]);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const l = last.current;
      const dir = y > l.y ? 1 : y < l.y ? -1 : l.dir;
      if (dir !== l.dir) l.turn = l.y; // where the scroll turned round
      l.dir = dir;
      l.y = y;
      // A wide screen has room for everything; the page that can't scroll keeps the whole bar.
      if (window.innerWidth >= 1024 || y < 48) return setFolded(false);
      if (dir > 0 && y - l.turn > 28) setFolded(true);
      else if (dir < 0 && l.turn - y > 44) setFolded(false);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return [folded, setFolded] as const;
}

function Dock() {
  const loc = useLocation();
  const [folded, setFolded] = useFolded(loc.pathname);
  useStore(tube, (t) => t.prefs.hideShorts);
  // The tab the page belongs to. A page reached from a tab (an artist, an album) stays under it.
  const tabs = tabsFor(loc.pathname);
  const here = tabs.find((t) => (isRoot(t.to) ? loc.pathname === t.to : loc.pathname.startsWith(t.to)));
  const tab = useRef(tabs[0]);
  if (here) tab.current = here;
  else if (!tabs.includes(tab.current)) tab.current = tabs[0];
  const searchAt = { plee: '/search', tube: '/tube/search', pins: '/pins/search' }[sideOf(loc.pathname)];
  const Now = tab.current.icon;
  return (
    <div className="dock-wrap pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-12">
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
      <ExtChips />
      {folded ? (
        <div className="dock-fold relative mx-auto flex max-w-xl items-center gap-2">
          <button onClick={() => setFolded(false)} aria-label={`Show the tabs. You are in ${tab.current.label}`} aria-expanded={false} className="dock-glass pointer-events-auto grid h-[54px] w-[54px] shrink-0 place-items-center rounded-full text-white">
            <Now className="h-[24px] w-[24px]" fill={tab.current.fill ? 'currentColor' : 'none'} strokeWidth={tab.current.fill ? 1.5 : 2.3} />
          </button>
          <MiniPlayer compact />
          {/* Search has its own button, except on the search page, where the circle on the left already is it. */}
          {tab.current.to !== searchAt && (
            <Link to={searchAt} aria-label="Search" className="dock-glass pointer-events-auto ml-auto grid h-[54px] w-[54px] shrink-0 place-items-center rounded-full text-white">
              <Search className="h-[24px] w-[24px]" strokeWidth={2.3} />
            </Link>
          )}
        </div>
      ) : (
        <div className="dock-fold relative mx-auto flex max-w-xl flex-col gap-2 lg:max-w-5xl lg:flex-row lg:items-center lg:justify-center lg:gap-3">
          <MiniPlayer />
          <nav aria-label="Main" className="dock-nav dock-glass pointer-events-auto flex h-[70px] items-stretch gap-0.5 rounded-full p-1.5 lg:w-[30rem] lg:shrink-0">
            {tabs.map(({ to, label, icon: Icon, fill }) => (
              <NavLink
                key={to}
                to={to}
                end={isRoot(to)}
                className={({ isActive }) => `relative isolate flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[12px] font-medium transition ${isActive ? 'text-white' : 'text-white/55 hover:text-white'}`}
              >
                {({ isActive }) => (
                  <>
                    {/* One mark for all the tabs: it glides to the tab you go to. */}
                    {isActive && <motion.span layoutId="dock-pill" className="dock-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                    <Icon className="h-[25px] w-[25px]" fill={fill ? 'currentColor' : 'none'} strokeWidth={fill ? 1.5 : 2.3} />
                    <span className="truncate">{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      )}
    </div>
  );
}

/**
 * The main pages slide. Drag a page left or right and it goes with the finger; let go far enough (or flick) and the
 * tab beside it slides in from that side. A tap on a tab slides its page in from the side that tab is on. Only the
 * five main pages do this, and a drag that starts on something that scrolls sideways itself (a row of covers, a
 * slider, a text box) is left to that thing.
 */
function usePageSlide(page: RefObject<HTMLElement | null>, calm: boolean) {
  const loc = useLocation();
  const nav = useNavigate();
  // Where this page is among the tabs. Pleetube's tabs count from ten, so that going over to it comes in from the
  // right and coming back to Plee from the left, like a tab further along.
  const tabs = tabsFor(loc.pathname);
  const idx = tabs.findIndex((t) => t.to === loc.pathname);
  const tube = SIDES.indexOf(sideOf(loc.pathname));
  const at = idx < 0 ? -1 : idx + tube * 10;
  const here = useRef(at);
  const side = useRef(tube);
  const slid = useRef(false);
  // A page arrived at from another main page comes in from the side its tab is on (unless a drag already brought it).
  useLayoutEffect(() => {
    const from = here.current;
    here.current = at;
    const el = page.current;
    // Crossing between Plee, Pleetube and Pleeterest: the whole page comes in from the side the other one is on
    // in the switch, whatever page it is.
    const crossed = side.current !== tube;
    const right = tube > side.current;
    side.current = tube;
    if (el && !calm && crossed && !slid.current) {
      el.animate([{ transform: `translateX(${right ? 38 : -38}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
      return;
    }
    if (!el || calm || from < 0 || at < 0 || from === at || slid.current) return void (slid.current = false);
    el.animate([{ transform: `translateX(${at > from ? 56 : -56}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [at, tube]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = page.current;
    if (!el || idx < 0) return;
    let d: { x: number; y: number; t: number; on: boolean; id: number } | null = null;
    const sideways = (n: HTMLElement | null) => {
      for (; n && n !== el; n = n.parentElement) {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable || n.dataset.noslide !== undefined) return true;
        if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
      }
      return false;
    };
    const set = (x: number) => {
      el.style.transform = x ? `translateX(${x}px)` : '';
      el.style.opacity = x ? String(Math.max(0.35, 1 - Math.abs(x) / (window.innerWidth * 1.4))) : '';
    };
    const down = (e: PointerEvent) => {
      if ((e.pointerType === 'mouse' && e.button !== 0) || sideways(e.target as HTMLElement)) return;
      d = { x: e.clientX, y: e.clientY, t: performance.now(), on: false, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) return void (d = null); // a scroll, not a slide
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        d.on = true;
        el.dataset.sliding = '';
        window.getSelection()?.removeAllRanges();
      }
      // At the first and last page there is nothing beyond: the page gives a little and no more.
      const to = idx + (dx < 0 ? 1 : -1);
      set(to < 0 || to >= tabs.length ? dx * 0.22 : dx);
    };
    const up = (e: PointerEvent) => {
      const g = d;
      d = null;
      if (!g || !g.on) return;
      delete el.dataset.sliding;
      // The tap that ends a drag isn't a tap on whatever was under it.
      const stop = (c: Event) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener('click', stop, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 60);
      const dx = e.clientX - g.x;
      const speed = (Math.abs(dx) / Math.max(1, performance.now() - g.t)) * 1000;
      const to = idx + (dx < 0 ? 1 : -1);
      const go = to >= 0 && to < tabs.length && e.type !== 'pointercancel' && (Math.abs(dx) > Math.min(140, window.innerWidth * 0.28) || (Math.abs(dx) > 40 && speed > 350));
      const w = window.innerWidth;
      const from = el.style.transform || 'none';
      const fade = el.style.opacity || '1';
      set(0);
      if (!go) return void (calm || el.animate([{ transform: from, opacity: fade }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }));
      if (calm) return nav(tabs[to].to);
      // The page goes off the way it was dragged; the next one comes in from the other side.
      const out = el.animate([{ transform: from, opacity: fade }, { transform: `translateX(${dx < 0 ? -w : w}px)`, opacity: 0.2 }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
      out.onfinish = () => {
        slid.current = true;
        flushSync(() => nav(tabs[to].to));
        out.cancel();
        window.scrollTo(0, 0);
        el.animate([{ transform: `translateX(${dx < 0 ? w * 0.6 : -w * 0.6}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      };
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      delete el.dataset.sliding;
      set(0);
    };
  }, [at, calm]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function Shell() {
  const loc = useLocation();
  const np = useStore(ui, (s) => s.np);
  const calm = useStore(settings, (s) => eff(s).reduceMotion);
  const incognito = useStore(settings, (s) => s.incognito);
  const page = useRef<HTMLElement>(null);
  usePageSlide(page, calm);
  // Which of the three is open (Plee, Pleetube, Pleeterest): the stylesheet takes its accent from it, and where
  // each was left is remembered, so that going over and coming back lands where you were.
  const side = sideOf(loc.pathname);
  useEffect(() => {
    document.documentElement.dataset.app = side;
    try {
      sessionStorage.setItem(`plee.at.${side}`, loc.pathname + loc.search);
    } catch {
      /* a visit without storage: each side opens on its first page */
    }
  }, [side, loc.pathname, loc.search]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  // Space toggles playback, arrows seek, unless the user is typing or on a control.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        engine.toggle();
      } else if (e.key === 'ArrowRight') engine.seek(engine.now() + 5);
      else if (e.key === 'ArrowLeft') engine.seek(engine.now() - 5);
      else if (e.key === 'Escape') ui.set({ np: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = np ? 'hidden' : '';
  }, [np]);

  return (
    <div className="page-glow relative min-h-dvh">
      <CoverFxDefs />
      <main ref={page} className="page-slide relative z-10 mx-auto w-full max-w-7xl px-4 pb-56 pt-5 sm:px-6 lg:px-10 lg:pb-36">
        {incognito && (
          <div className="glass-soft mb-4 flex items-center gap-3 rounded-2xl px-4 py-2.5" role="status">
            <EyeOff className="h-[18px] w-[18px] shrink-0" />
            <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug">
              <span className="font-extrabold">Incognito is on.</span> What you play isn’t added to your history, play counts, Replay or scrobbles.
            </p>
            <button
              onClick={() => {
                settings.set({ incognito: false });
                toast('Incognito is off: what you play is remembered again');
              }}
              className="shrink-0 rounded-full bg-white/15 px-3.5 py-2 text-[13px] font-extrabold transition hover:bg-white/25"
            >
              Turn off
            </button>
          </div>
        )}
        <Suspense fallback={<div className="grid min-h-[50vh] place-items-center" aria-busy="true" aria-label="Loading the page"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/20 border-t-white" /></div>}>
          <Outlet />
        </Suspense>
      </main>
      <Dock />
      <MotionConfig reducedMotion={calm ? 'always' : 'user'}>
        <AnimatePresence>{np && <NowPlaying key="np" />}</AnimatePresence>
      </MotionConfig>
      <DeckHost />
      <EdgeLight />
      <SettingsSheet />
      <AddToPlaylist />
      <MusicVideo />
      <StylesPicker />
      {side === 'tube' && <TubeIntro />}
      <Toasts />
    </div>
  );
}
