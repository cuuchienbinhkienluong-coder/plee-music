import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize, MessageSquare, Minimize, Pause, Play, Plus, Share2, X } from 'lucide-react';
import { LikeButton } from '../components/TubeSocial';
import AppSwitch from '../components/AppSwitch';
import { Empty, Spinner, useAsync } from '../components/ui';
import { engine } from '../lib/engine';
import { share } from '../lib/share';
import { eff, settings, toast, useStore } from '../lib/store';
import { moreShorts } from '../lib/tube';
import { count, known, recap, shorts, streams, toggleSub, topics, tube, warm, type Recap, type Sub, type TubeVideo } from '../lib/tube';
import { Embed, Player } from '../components/TubePlayer';
import { ShortsMark, Source, TubeBar } from './Tube';

/* ------------------------------------------------ Shorts ------------------------------------------------ */

/** One Short in the feed. Only the one on the screen is played; the others are their pictures. */
function Short({ v, on }: { v: TubeVideo; on: boolean }) {
  const [state, setState] = useState<{ s: Awaited<ReturnType<typeof streams>> | null; failed: boolean }>({ s: null, failed: false });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    setState({ s: null, failed: false });
    streams(v.id).then(
      (s) => alive && setState({ s, failed: false }),
      () => alive && setState({ s: null, failed: true }),
    );
    return () => {
      alive = false;
    };
  }, [on, v.id]);
  return (
    <div className="tube-short-frame" data-on={on}>
      {v.thumb && <img src={v.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      {on && (state.s ? <Player key={v.id} s={{ ...state.s, title: state.s.title || v.title }} short /> : state.failed ? <Embed id={v.id} title={v.title} loop /> : <span className="absolute inset-0 grid place-items-center bg-black/30"><Spinner className="h-9 w-9 text-white" /></span>)}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 pt-16 text-white">
        <p className="line-clamp-2 text-[15px] font-bold leading-snug">{v.title}</p>
        <p className="pointer-events-auto mt-1 flex items-center gap-2 text-[13px] text-white/80">
          {v.channelId ? (
            <Link to={`/tube/channel/${v.channelId}`} className="truncate font-bold hover:underline">
              {v.channel}
            </Link>
          ) : (
            <span className="truncate font-bold">{v.channel}</span>
          )}
          {v.views > 0 && <span className="shrink-0">· {count(v.views)} views</span>}
        </p>
      </div>
      <div className="tube-rail">
        <LikeButton v={{ ...v, short: true }} stacked />
        <Link to={`/tube/watch?v=${v.id}`} className="tube-rail-btn" aria-label="Comments, on the video’s page">
          <span>
            <MessageSquare className="h-6 w-6" />
          </span>
          Comments
        </Link>
        <button onClick={() => void share({ title: v.title, url: `${window.location.origin}${window.location.pathname}#/tube/shorts?v=${v.id}` })} className="tube-rail-btn" aria-label="Share this Short">
          <span>
            <Share2 className="h-6 w-6" />
          </span>
          Share
        </button>
        {v.channelId && <RailSub c={{ id: v.channelId, name: v.channel, avatar: v.avatar }} />}
      </div>
    </div>
  );
}

function RailSub({ c }: { c: Sub }) {
  const on = useStore(tube, (t) => t.subs.some((x) => x.id === c.id));
  return (
    <button onClick={() => toast(toggleSub(c) ? `Subscribed to ${c.name}` : `Unsubscribed from ${c.name}`, 'ok', 2200)} aria-pressed={on} aria-label={on ? `Unsubscribe from ${c.name}` : `Subscribe to ${c.name}`} className="tube-rail-btn">
      <span data-on={on}>{c.avatar ? <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full rounded-full object-cover" /> : <Plus className="h-6 w-6" />}</span>
      {on ? 'Subscribed' : 'Subscribe'}
    </button>
  );
}

export function TubeShorts() {
  const [sp, setSp] = useSearchParams();
  const region = useStore(tube, (t) => t.region);
  const topic = (sp.get('t') || '').slice(0, 40);
  const start = /^[\w-]{11}$/.test(sp.get('v') || '') ? sp.get('v')! : '';
  const { data: chips } = useAsync(topics, []);
  const feed = useAsync(() => shorts(region, topic), [region, topic]);
  // The Short that was picked comes first, with the feed after it.
  const first = useRef(start ? known(start) : null);
  // The feed doesn't end: more are asked for as the end comes near.
  const key = `${region}.${topic}`;
  const [more, setMore] = useState<{ of: string; list: TubeVideo[]; busy: boolean; dry: number }>({ of: key, list: [], busy: false, dry: 0 });
  const extra = more.of === key ? more.list : [];
  const list = [...(first.current ? [{ ...first.current, short: true }] : []), ...[...(feed.data || []), ...extra].filter((v) => v.id !== first.current?.id)];
  const [at, setAt] = useState(0);
  useEffect(() => setMore({ of: key, list: [], busy: false, dry: 0 }), [key]);
  useEffect(() => {
    if (!feed.data || more.busy || more.dry >= 3 || more.of !== key || at < list.length - 4) return;
    setMore((m) => ({ ...m, busy: true }));
    moreShorts(topic, list.map((v) => v.id)).then(
      (got) => setMore((m) => (m.of === key ? { of: key, list: [...m.list, ...got], busy: false, dry: got.length ? 0 : m.dry + 1 } : m)),
      () => setMore((m) => ({ ...m, busy: false, dry: m.dry + 1 })),
    );
  }, [at, list.length, feed.data, more.busy, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setAt(0), [topic]);
  useEffect(() => {
    if (engine.getState().playing) engine.pause();
  }, []);
  // Which one is on the screen: the one most of the way into the box.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting && e.intersectionRatio >= 0.6) setAt(Number((e.target as HTMLElement).dataset.i));
      },
      { root: el, threshold: [0.6] },
    );
    el.querySelectorAll('[data-i]').forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [list.length]);
  // The next one's streams are asked for while this one plays.
  useEffect(() => {
    const next = list[at + 1];
    if (next) warm(next.id);
  }, [at, list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (d: number) => box.current?.querySelector(`[data-i="${Math.max(0, Math.min(list.length - 1, at + d))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const nav = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    const on = () => setWhole(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const fullscreen = () => (document.fullscreenElement ? void document.exitFullscreen().catch(() => {}) : void root.current?.requestFullscreen?.().catch(() => toast('This browser doesn’t let a page take the whole screen', 'info')));
  const round = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65 disabled:opacity-40';
  // Shorts have the whole screen, over the dock and everything else, as they do in the apps people know.
  return createPortal(
    <div ref={root} className="tube-shorts" role="dialog" aria-label="Shorts">
      <header className="tube-shorts-top">
        <button onClick={() => nav('/tube')} aria-label="Leave Shorts" className={round}>
          <X className="h-5 w-5" />
        </button>
        <h1 className="flex min-w-0 flex-1 items-center gap-1.5 font-display text-xl font-extrabold tracking-tight text-white">
          <span className="text-accent">
            <ShortsMark className="h-6 w-6" />
          </span>
          Shorts
          {list.length > 0 && (
            <span className="ml-1 text-[12px] font-semibold text-white/60" role="status">
              {at + 1}
            </span>
          )}
        </h1>
        <button onClick={fullscreen} aria-label={whole ? 'Leave full screen' : 'Full screen'} aria-pressed={whole} className={round}>
          {whole ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
        </button>
        <AppSwitch />
      </header>
      {!!chips?.length && (
        <div className="tube-shorts-chips no-scrollbar" role="toolbar" aria-label="Shorts about">
          {[{ label: '' }, ...chips].map((c) => (
            <button key={c.label} aria-pressed={topic === c.label} onClick={() => setSp(c.label && topic !== c.label ? { t: c.label } : {}, { replace: true })} className={`h-8 shrink-0 rounded-full px-3 text-[12px] font-bold backdrop-blur ${topic === c.label ? 'bg-white text-black' : 'bg-black/45 text-white'}`}>
              {c.label || 'For everyone'}
            </button>
          ))}
        </div>
      )}
      {!list.length && feed.loading ? (
        <div className="tube-feed">
          <div className="tube-short">
            <div className="tube-short-frame skeleton" aria-busy="true" aria-label="Loading Shorts" />
          </div>
        </div>
      ) : !list.length ? (
        <div className="grid h-full place-items-center p-8 text-center text-white">
          <div>
            <p className="text-[17px] font-bold">{feed.error ? 'Shorts couldn’t be fetched' : 'No Shorts came back'}</p>
            <p className="mt-1 max-w-sm text-[14px] text-white/70">{feed.error || `None came back${topic ? ` about ${topic}` : ''} just now. Try another topic.`}</p>
            <button onClick={feed.reload} className="mt-4 h-10 rounded-full bg-white px-5 text-[14px] font-extrabold text-black">
              Try again
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={box}
            className="tube-feed"
            tabIndex={0}
            aria-label="Shorts: scroll, or use the arrow keys"
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              go(e.key === 'ArrowDown' ? 1 : -1);
            }}
          >
            {list.map((v, i) => (
              <div key={v.id} data-i={i} className="tube-short">
                {/* Only this one and its neighbours are drawn in full. */}
                {Math.abs(i - at) <= 2 ? <Short v={v} on={i === at} /> : <div className="tube-short-frame" />}
              </div>
            ))}
          </div>
          <div className="absolute right-4 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-3 lg:flex">
            <button onClick={() => go(-1)} disabled={at === 0} aria-label="The Short before" className={round}>
              <ChevronUp className="h-5 w-5" />
            </button>
            <button onClick={() => go(1)} disabled={at >= list.length - 1} aria-label="The next Short" className={round}>
              <ChevronDown className="h-5 w-5" />
            </button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

/* ------------------------------------------------ the recap ------------------------------------------------ */

const pct = (x: number) => `${Math.round(x * 100)}%`;
const BG = [
  'linear-gradient(160deg, #ff1f44, #7a0f6b 60%, #1b0b3a)',
  'linear-gradient(160deg, #2b5cff, #5b21b6 60%, #12092e)',
  'linear-gradient(160deg, #ff7a18, #c2185b 62%, #2a0a2e)',
  'linear-gradient(160deg, #00b894, #0b6e8a 60%, #071a2e)',
  'linear-gradient(160deg, #8e2de2, #4a00e0 60%, #0d0630)',
  'linear-gradient(160deg, #f9d423, #ff4e50 55%, #3a0a22)',
  'linear-gradient(160deg, #111, #2a2a33 60%, #000)',
];
const Kicker = ({ children }: { children: ReactNode }) => <p className="mb-3 text-[12px] font-extrabold uppercase tracking-[0.18em] text-white/70">{children}</p>;
const Big = ({ children }: { children: ReactNode }) => <p className="font-display text-[2.6rem] font-extrabold leading-[1.02] tracking-tight">{children}</p>;

function cards(r: Recap, onShare: () => void): { name: string; body: ReactNode }[] {
  const top = r.channels[0];
  const peak = Math.max(1, ...r.byHour);
  return [
    {
      name: 'Your year',
      body: (
        <>
          <Kicker>Pleetube Recap</Kicker>
          <Big>Your {r.year}, in videos</Big>
          <dl className="mt-8 grid grid-cols-2 gap-x-4 gap-y-5">
            {(
              [
                [String(r.plays), 'plays'],
                [String(r.videos), 'different videos'],
                [r.minutes ? r.minutes.toLocaleString() : '–', 'minutes watched'],
                [String(r.days), r.days === 1 ? 'day you watched' : 'days you watched'],
              ] as [string, string][]
            ).map(([n, what]) => (
              <div key={what}>
                <dt className="font-display text-4xl font-extrabold leading-none tabular-nums">{n}</dt>
                <dd className="mt-1 text-[13px] font-semibold text-white/75">{what}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-[12px] leading-snug text-white/60">Counted on this device since {new Date(r.since).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}. Minutes are counted while a video plays.</p>
        </>
      ),
    },
    {
      name: 'Top channels',
      body: (
        <>
          <Kicker>Your top channels</Kicker>
          {top && <Big>{top.name}</Big>}
          <ol className="mt-6 space-y-3">
            {r.channels.map((c, i) => (
              <li key={c.id || c.name} className="flex items-center gap-3">
                <span className="w-5 text-center font-display text-lg font-extrabold tabular-nums text-white/70">{i + 1}</span>
                {c.avatar ? <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="h-11 w-11 shrink-0 rounded-full bg-white/20 object-cover" /> : <span className="h-11 w-11 shrink-0 rounded-full bg-white/20" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-extrabold">{c.name}</span>
                  <span className="block text-[12px] text-white/70">
                    {c.plays} {c.plays === 1 ? 'play' : 'plays'}
                    {c.minutes > 0 ? ` · ${c.minutes} min` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    },
    {
      name: 'On repeat',
      body: (
        <>
          <Kicker>On repeat</Kicker>
          <Big>
            {r.replayed[0].plays > 1 ? (
              <>
                Played {r.replayed[0].plays} times
              </>
            ) : (
              'Never the same thing twice'
            )}
          </Big>
          <ol className="mt-6 space-y-3">
            {r.replayed.map((v) => (
              <li key={v.id} className="flex items-center gap-3">
                {v.thumb ? <img src={v.thumb} alt="" referrerPolicy="no-referrer" className="aspect-video w-24 shrink-0 rounded-xl bg-white/20 object-cover" /> : <span className="aspect-video w-24 shrink-0 rounded-xl bg-white/20" />}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[14px] font-bold leading-snug">{v.title}</span>
                  <span className="block truncate text-[12px] text-white/70">
                    {v.channel} · ×{v.plays}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    },
    {
      name: 'Interests',
      body: (
        <>
          <Kicker>What you watch</Kicker>
          <Big>{r.interests[0].name === 'Everything else' ? 'A bit of everything' : r.interests[0].name}</Big>
          <ul className="mt-7 space-y-3.5">
            {r.interests.map((t) => (
              <li key={t.name}>
                <span className="mb-1 flex justify-between text-[14px] font-bold">
                  <span>{t.name}</span>
                  <span className="tabular-nums text-white/80">{pct(t.share)}</span>
                </span>
                <span className="block h-2.5 overflow-hidden rounded-full bg-white/20">
                  <span className="block h-full rounded-full bg-white" style={{ width: pct(t.share) }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-[12px] leading-snug text-white/60">Going by the words in the titles, which is a rough guide.</p>
        </>
      ),
    },
    {
      name: 'Habits',
      body: (
        <>
          <Kicker>When you watch</Kicker>
          <Big>{r.hours.label}</Big>
          <p className="mt-2 text-[14px] font-semibold text-white/80">{pct(r.hours.share)} of your plays began in those four hours.</p>
          <div className="mt-6 flex h-24 items-end gap-[3px]" role="img" aria-label="Plays in each hour of the day">
            {r.byHour.map((n, h) => (
              <span key={h} className="flex-1 rounded-t bg-white" style={{ height: `${Math.max(4, (n / peak) * 100)}%`, opacity: n ? 1 : 0.25 }} />
            ))}
          </div>
          <p className="mt-1 flex justify-between text-[11px] font-semibold tabular-nums text-white/60">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>23</span>
          </p>
          <p className="mt-5 text-[14px] font-semibold text-white/85">
            {r.shortsShare > 0 ? `Shorts were ${pct(r.shortsShare)} of your plays.` : 'No Shorts at all: only full videos.'}
            {r.busiest && r.busiest.plays > 1 ? ` Your busiest day was ${r.busiest.day}, with ${r.busiest.plays}.` : ''}
          </p>
        </>
      ),
    },
    {
      name: 'Your type',
      body: (
        <>
          <Kicker>The kind of viewer you are</Kicker>
          <Big>{r.persona.name}</Big>
          <p className="mt-4 text-[17px] font-semibold leading-snug text-white/90">{r.persona.why}</p>
        </>
      ),
    },
    {
      name: 'The end',
      body: (
        <>
          <Kicker>That was {r.year}</Kicker>
          <Big>
            {r.plays} plays. {r.channels.length} favourite {r.channels.length === 1 ? 'channel' : 'channels'}. One {r.persona.name.replace(/^The /, '')}.
          </Big>
          <div className="pointer-events-auto mt-8 flex flex-wrap gap-2.5">
            <button onClick={onShare} className="flex h-12 items-center gap-2 rounded-full bg-white px-5 text-[15px] font-extrabold text-black">
              <Share2 className="h-4 w-4" /> Share
            </button>
            <Link to="/tube" className="flex h-12 items-center rounded-full bg-white/20 px-5 text-[15px] font-bold">
              Back to Pleetube
            </Link>
          </div>
        </>
      ),
    },
  ];
}

export function TubeRecap() {
  const log = useStore(tube, (t) => t.log);
  const calm = useStore(settings, (s) => eff(s).reduceMotion);
  const nav = useNavigate();
  const r = recap(log);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const year = new Date().getFullYear();
  const onShare = () =>
    r &&
    void share({
      title: `My Pleetube Recap ${r.year}`,
      text: `My ${r.year} on Pleetube: ${r.plays} plays, top channel ${r.channels[0]?.name || '–'}, and I’m ${r.persona.name}.`,
      url: `${window.location.origin}${window.location.pathname}#/tube/recap`,
    });
  const list = r ? cards(r, onShare) : [];
  const n = list.length;
  // Each card stays seven seconds, then the next comes; the last one stays.
  useEffect(() => {
    if (!n || paused || calm || i >= n - 1) return;
    const t = window.setTimeout(() => setI((x) => Math.min(n - 1, x + 1)), 7000);
    return () => clearTimeout(t);
  }, [i, n, paused, calm]);
  const step = (d: number) => setI((x) => Math.max(0, Math.min(n - 1, x + d)));
  return (
    <>
      <TubeBar />
      {!r ? (
        <Empty icon={<Play className="h-6 w-6" />} title={`Your Recap ${year} isn’t ready yet`}>
          It is counted from what you watch in Pleetube on this device, and so far that is {log.filter((w) => new Date(w.at).getFullYear() === year).length} of the three plays it needs.{' '}
          <Link to="/tube" className="font-bold text-fg underline underline-offset-4">
            Find something to watch
          </Link>
          .
        </Empty>
      ) : (
        <section
          className="tube-story"
          data-paused={paused || calm}
          aria-roledescription="carousel"
          aria-label={`Your Pleetube Recap ${r.year}`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') step(1);
            if (e.key === 'ArrowLeft') step(-1);
            if (e.key === ' ') {
              e.preventDefault();
              setPaused((p) => !p);
            }
          }}
          style={{ background: BG[i % BG.length], transition: 'background 0.6s' }}
        >
          <div className="tube-story-bars" aria-hidden>
            {list.map((c, k) => (
              <i key={c.name} data-s={k < i ? 'done' : k === i ? (i === n - 1 || calm ? 'done' : 'now') : 'todo'}>
                <b key={`${k}-${i}`} />
              </i>
            ))}
          </div>
          <div className="absolute inset-x-3 top-6 z-30 flex items-center justify-between">
            <span className="rounded-full bg-black/25 px-3 py-1 text-[12px] font-bold" aria-live="polite">
              {i + 1} / {n} · {list[i].name}
            </span>
            <span className="flex gap-2">
              {!calm && (
                <button onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Carry on' : 'Pause'} className="grid h-9 w-9 place-items-center rounded-full bg-black/25">
                  {paused ? <Play className="h-4 w-4" fill="currentColor" strokeWidth={0} /> : <Pause className="h-4 w-4" fill="currentColor" strokeWidth={0} />}
                </button>
              )}
              <button onClick={() => nav('/tube')} aria-label="Close the recap" className="grid h-9 w-9 place-items-center rounded-full bg-black/25">
                <X className="h-4 w-4" />
              </button>
            </span>
          </div>
          {/* A tap on the left half goes back, on the right half goes on. */}
          <button onClick={() => step(-1)} aria-label="The card before" className="absolute inset-y-0 left-0 z-10 w-1/3" disabled={i === 0} />
          <button onClick={() => step(1)} aria-label="The next card" className="absolute inset-y-0 right-0 z-10 w-2/3" disabled={i === n - 1} />
          <div key={i} className="tube-story-card pointer-events-none z-20" aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${list[i].name}`}>
            {list[i].body}
          </div>
          <div className="absolute inset-x-0 bottom-4 z-30 flex justify-center gap-3">
            <button onClick={() => step(-1)} disabled={i === 0} aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full bg-black/25 disabled:opacity-30">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button onClick={() => step(1)} disabled={i === n - 1} aria-label="Next" className="grid h-10 w-10 place-items-center rounded-full bg-black/25 disabled:opacity-30">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </section>
      )}
      <Source />
    </>
  );
}
