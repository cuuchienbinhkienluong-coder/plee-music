import { emblemSrc } from './Logo';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Dices, Play } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { mostPlayed, plus } from '../lib/plus';
import { eff, settings, useStore } from '../lib/store';
import { sizedThumb, type Track } from '../lib/types';
import { Sheet } from './ui';

/**
 * The top of the Home page: a picture across the whole width that changes by itself every few seconds, with the
 * page's own header laid over it. Four things take turns: the song to carry on with, the speed dial (the songs
 * played most on this device, a touch away), a song to hear again, and a throw of the dice.
 * It can be dragged left and right, and the dots under it choose one. With "reduce motion" on it stays where it is.
 */
interface Slide {
  id: string;
  kicker: string;
  title: string;
  action: ReactNode;
  run: () => void;
  art: ReactNode;
}
const img = (t: Track | undefined, size: number) => (t?.thumb ? sizedThumb(t.thumb, size) : '');
const uniq = (list: Track[]) => list.filter((t, i) => t && t.videoId && list.findIndex((x) => x.videoId === t.videoId) === i);

export default function HomeHero({ history, picks, children }: { history: Track[]; /** Songs from the catalogue, for someone who has played nothing yet. */ picks: Track[]; children: ReactNode }) {
  const current = useEngine((s) => s.current);
  const playing = useEngine((s) => s.playing);
  const calm = useStore(settings, (s) => eff(s).reduceMotion);
  const logged = useStore(plus, (p) => p.log.length);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [dial, setDial] = useState(false);
  const drag = useRef<{ x: number; y: number; on: boolean } | null>(null);

  // What there is to draw on: what was played (here, and on the account), then the catalogue's own picks.
  const pool = useMemo(() => uniq([...history, ...picks]), [history, picks]);
  const most = useMemo(() => uniq([...mostPlayed(9).map((m) => m.track), ...pool]).slice(0, 9), [logged, pool]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = current || pool[0];
  // A song from further back: not the one to carry on with, and the same one for the whole visit.
  const again = useMemo(() => {
    const rest = pool.filter((t) => t.videoId !== last?.videoId);
    return rest.length ? rest[Math.min(rest.length - 1, 2 + Math.floor(Math.random() * Math.max(1, Math.min(10, rest.length - 2))))] : undefined;
  }, [pool.length, last?.videoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const play = (t: Track) => (current?.videoId === t.videoId ? !playing && engine.toggle() : engine.playQueue([t, ...pool.filter((x) => x.videoId !== t.videoId).slice(0, 30)], 0));
  const lucky = () => {
    const list = [...pool];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    engine.playQueue(list.slice(0, 40), 0);
  };
  const cover = (t: Track | undefined) => (t?.thumb ? <img src={img(t, 900)} alt="" referrerPolicy="no-referrer" className="hero-cover" /> : null);
  const slides: Slide[] = [];
  if (last) slides.push({ id: 'continue', kicker: current ? (playing ? 'Playing now' : 'Continue') : 'Continue', title: `${last.title} – ${last.artist}`, action: <><Play className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} /> {current && playing ? 'Playing' : 'Play'}</>, run: () => play(last), art: cover(last) });
  if (most.length >= 4)
    slides.push({
      id: 'dial',
      kicker: '',
      title: 'Summon speed dial',
      action: <>Summon <ArrowRight className="h-3.5 w-3.5" /></>,
      run: () => setDial(true),
      art: (
        <div className="hero-wall" aria-hidden>
          {[...most, ...most].slice(0, 12).map((t, i) => (
            <span key={i}>{t.thumb && <img src={img(t, 300)} alt="" referrerPolicy="no-referrer" />}</span>
          ))}
        </div>
      ),
    });
  if (again) slides.push({ id: 'again', kicker: 'Listen again', title: `${again.title} – ${again.artist}`, action: <><Play className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} /> Play</>, run: () => play(again), art: cover(again) });
  if (pool.length >= 3)
    slides.push({
      id: 'lucky',
      kicker: 'Feeling lucky?',
      title: 'Play at random',
      action: <><Dices className="h-3.5 w-3.5" /> Spin!</>,
      run: lucky,
      art: (
        <div className="hero-lucky" aria-hidden>
          <Play className="hero-lucky-play" fill="currentColor" strokeWidth={0} />
          {pool.slice(1, 4).map((t, i) => (
            <span key={t.videoId} data-n={i}>
              {t.thumb && <img src={img(t, 300)} alt="" referrerPolicy="no-referrer" />}
            </span>
          ))}
        </div>
      ),
    });
  const n = slides.length;
  const now = n ? at % n : 0;

  // It moves on by itself every five seconds, unless it is held, out of sight, or the listener asked for less motion.
  useEffect(() => {
    if (calm || held || dial || n < 2) return;
    const t = window.setInterval(() => !document.hidden && setAt((a) => (a + 1) % n), 5200);
    return () => clearInterval(t);
  }, [calm, held, dial, n]);

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    drag.current = { x: e.clientX, y: e.clientY, on: false };
    setHeld(true);
  };
  const up = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    setHeld(false);
    if (!d || n < 2) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(e.clientY - d.y) * 1.3) setAt((a) => (a + (dx < 0 ? 1 : n - 1)) % n);
  };

  return (
    // data-noslide: a drag here turns the picture, not the page.
    <section className="home-hero dark-scope" data-noslide="" aria-roledescription="carousel" aria-label="For you" onPointerDown={down} onPointerUp={up} onPointerCancel={() => ((drag.current = null), setHeld(false))} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {slides.map((s, i) => (
        <div key={s.id} className="hero-slide" data-on={i === now} data-side={i < now ? 'before' : 'after'} aria-hidden={i !== now}>
          <div className="hero-art">{s.art}</div>
          <div className="hero-shade" />
          <div className="hero-text" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${s.title}`}>
            {s.kicker && <p className="hero-kicker">{s.kicker}</p>}
            <p className="hero-title">{s.title}</p>
            <button onClick={s.run} tabIndex={i === now ? 0 : -1} className="hero-btn">
              {s.action}
            </button>
          </div>
        </div>
      ))}
      {!n && <div className="hero-slide" data-on="true" />}
      <div className="hero-head">{children}</div>
      {n > 1 && (
        <div className="hero-dots">
          {slides.map((s, i) => (
            <button key={s.id} onClick={() => setAt(i)} aria-label={`Show ${s.title}`} aria-current={i === now} data-on={i === now} />
          ))}
        </div>
      )}
      <Sheet open={dial} onClose={() => setDial(false)} title="Speed dial">
        <p className="mb-4 text-[13px] leading-snug text-dim">{logged ? 'The songs this device has played most, one touch away.' : 'The songs you played last, one touch away. Once this device has counted some plays, the ones you play most are here.'}</p>
        <div className="grid grid-cols-3 gap-3">
          {most.map((t, i) => (
            <button
              key={t.videoId}
              onClick={() => {
                engine.playQueue(most, i);
                setDial(false);
              }}
              className="group min-w-0 text-left"
              aria-label={`Play ${t.title} by ${t.artist}`}
            >
              <span className="block aspect-square overflow-hidden rounded-2xl bg-white/[0.07]">{t.thumb && <img src={img(t, 300)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition group-hover:scale-105" />}</span>
              <span className="mt-1.5 block truncate text-[13px] font-bold">{t.title}</span>
              <span className="block truncate text-[12px] text-dim">{t.artist}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </section>
  );
}

/**
 * The way the app opens, once a visit: the emblem alone on black, then it draws back into its place at the top of
 * the page as the page comes up behind it. Not shown when less motion is asked for.
 */
let introShown = false;
export function HomeIntro() {
  const calm = useStore(settings, (s) => eff(s).reduceMotion);
  const [on, setOn] = useState(() => {
    if (introShown || calm) return false;
    try {
      if (sessionStorage.getItem('plee.intro')) return false;
      sessionStorage.setItem('plee.intro', '1');
    } catch {
      /* private mode: shown once a page load */
    }
    return true;
  });
  const root = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLImageElement>(null);
  useEffect(() => {
    introShown = true;
    if (!on) return;
    const end = () => setOn(false);
    const el = mark.current;
    const veil = root.current;
    // Where the emblem in the header is: that is where this one goes.
    const home = document.querySelector<HTMLElement>('.home-hero .logo-emblem, main .logo-emblem')?.getBoundingClientRect();
    if (!el || !veil) return end();
    const size = 104;
    const to = home ? `translate(${home.left + home.width / 2 - window.innerWidth / 2}px, ${home.top + home.height / 2 - window.innerHeight / 2}px) scale(${home.width / size})` : 'scale(0.4)';
    const move = el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1)', offset: 0.42 }, { transform: to }], { duration: 1150, easing: 'cubic-bezier(0.6, 0, 0.2, 1)', fill: 'forwards' });
    veil.animate([{ backgroundColor: 'rgb(0 0 0 / 1)' }, { backgroundColor: 'rgb(0 0 0 / 1)', offset: 0.42 }, { backgroundColor: 'rgb(0 0 0 / 0)' }], { duration: 1150, easing: 'ease-out', fill: 'forwards' });
    move.onfinish = end;
    const safety = window.setTimeout(end, 1600);
    return () => clearTimeout(safety);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return null;
  // Drawn on the page's own body, over everything, wherever this is put.
  return createPortal(
    <div ref={root} className="home-intro" aria-hidden>
      <img ref={mark} src={emblemSrc()} alt="" width={104} height={104} />
    </div>,
    document.body,
  );
}
