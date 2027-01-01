import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BadgeCheck, ExternalLink, History, ListPlus, Music2, Play, Search, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import AppSwitch, { TubeMark } from '../components/AppSwitch';
import { MixSliders, SubButton, TubeOptions } from '../components/TubeSocial';
import { Chip, Empty, ErrorBox, Spinner, useAsync } from '../components/ui';
import { useGrow } from '../lib/grow';
import { toast, ui, useStore } from '../lib/store';
import { bridge, check } from '../lib/bridge';
import { channel, channelFacts, channelMore, channelShorts, clock, count, dropPlaylist, feed, forYou, linksIn, pictureOf, queueAdd, REGIONS, search, shorts, titleOf, top100, topics, topResult, tube, warm, type TubeFilter, type TubeVideo } from '../lib/tube';
import { searchSaid } from '../lib/tubeData';

/* eslint-disable react-refresh/only-export-components */

/**
 * Pleetube: the video half of the app. Trending, search, a watch page and channel pages, all from one source (see lib/tube).
 * The switch at the top goes back to Plee, and comes here again where you left off.
 */

/* ------------------------------------------------ the parts every page has ------------------------------------------------ */

export function TubeBar({ q = '' }: { q?: string }) {
  const nav = useNavigate();
  const [text, setText] = useState(q);
  const [error, setError] = useState('');
  useEffect(() => setText(q), [q]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const words = text.trim();
    if (words.length < 2) return setError('Type what you are looking for: a song, a channel, anything.');
    setError('');
    nav(`/tube/search?${new URLSearchParams({ q: words })}`);
  };
  return (
    <header className="mb-6">
      <div className="flex items-center gap-3">
        <Link to="/tube" className="flex min-w-0 flex-1 items-center gap-2.5" aria-label="Pleetube: trending">
          <span className="text-accent">
            <TubeMark className="h-9 w-9" />
          </span>
          <span className="truncate font-display text-[1.7rem] font-extrabold leading-none tracking-tight sm:text-3xl">Pleetube</span>
        </Link>
        <AppSwitch />
        <button onClick={() => ui.set({ settingsOpen: true })} aria-label="Playback settings" className="glass-soft grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14]">
          <SlidersHorizontal className="h-[18px] w-[18px]" />
        </button>
      </div>
      <form onSubmit={submit} role="search" noValidate className="relative mt-4">
        <label htmlFor="tube-q" className="sr-only">
          Search Pleetube
        </label>
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input
          id="tube-q"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search videos and channels"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={120}
          aria-invalid={!!error}
          aria-describedby={error ? 'tube-q-error' : undefined}
          className="glass-soft h-13 w-full rounded-full py-3.5 pl-14 pr-5 text-[16px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]"
        />
      </form>
      {error && (
        <p id="tube-q-error" role="alert" className="mt-2 px-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
    </header>
  );
}

/** How videos are being played here: in Pleetube's own player (the Plee Bridge is installed), or behind the veil; and the way to the Bridge. */
export function Source() {
  const b = useStore(bridge, (x) => x);
  useEffect(() => void check(), []);
  return (
    <p className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] leading-relaxed text-faint" data-bridge={b.on}>
      <span className="min-w-0 flex-1">
        {b.on ? (
          <>
            <span className="font-bold text-dim">Plee Bridge {b.version} is on.</span> Videos are asked for from your own browser and play in Pleetube’s own player, with every tool.
          </>
        ) : (
          <>Videos play behind Pleetube’s own controls. With the Plee Bridge extension they play in Pleetube’s own player: 4K, sound only, dubbing, frame by frame, zoom and VR.</>
        )}
      </span>
      {!b.on && (
        <Link to="/addons" className="glass-soft flex h-10 shrink-0 items-center rounded-full px-4 text-[13px] font-bold text-fg transition hover:bg-white/[0.14]">
          Get the Plee Bridge
        </Link>
      )}
    </p>
  );
}

const watchPath = (v: TubeVideo) => (v.short ? `/tube/shorts?v=${v.id}` : `/tube/watch?v=${v.id}`);
export function VideoCard({ v, row, rank }: { v: TubeVideo; row?: boolean; /** Its place in the Top 100. */ rank?: number }) {
  const prefs = useStore(tube, (t) => t.prefs);
  const meta = [v.views ? `${count(v.views)} views` : '', v.when].filter(Boolean).join(' · ');
  const to = watchPath(v);
  const title = titleOf(v, prefs);
  const pic = pictureOf(v, prefs);
  // A pointer that rests on a card for a moment: what its page needs is asked for now. (Not on touch: a scroll
  // touches every card it passes.)
  const rest = useRef(0);
  return (
    <article
      className={`tube-card ${row ? 'flex items-center gap-3' : ''}`}
      data-vid={v.id}
      data-secs={v.duration || undefined}
      data-channel={v.channelId || undefined}
      data-at={v.at || undefined}
      onPointerEnter={(e) => e.pointerType === 'mouse' && !v.short && (rest.current = window.setTimeout(() => warm(v.id), 220))}
      onPointerLeave={() => window.clearTimeout(rest.current)}
    >
      {rank !== undefined && <span className={`tube-rank ${rank <= 3 ? 'text-accent' : 'text-dim'}`}>{rank}</span>}
      <Link to={to} className={`group relative block shrink-0 overflow-hidden rounded-2xl bg-raise ${row ? 'w-36 sm:w-44' : 'w-full'}`} aria-label={`Watch ${title}`}>
        <span className="block aspect-video">{pic && <img src={pic} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" onError={(e) => e.currentTarget.src !== v.thumb && (e.currentTarget.src = v.thumb)} />}</span>
        {(v.live || v.duration > 0) && <span className={`absolute bottom-1.5 right-1.5 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${v.live ? 'bg-accent text-white' : 'bg-black/80 text-white'}`}>{v.live ? 'LIVE' : clock(v.duration)}</span>}
      </Link>
      <div className={`flex min-w-0 gap-3 ${row ? 'flex-1' : 'mt-3'}`}>
        {!row && (v.avatar ? <img src={v.avatar} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-9 w-9 shrink-0 rounded-full bg-raise object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-full bg-raise" />)}
        <div className="min-w-0 flex-1">
          <Link to={to} className={`line-clamp-2 font-bold leading-snug ${row ? 'text-[14px]' : 'text-[15px]'}`} title={v.title}>
            {title}
          </Link>
          {v.channelId ? (
            <Link to={`/tube/channel/${v.channelId}`} className="mt-0.5 block truncate text-[13px] text-dim hover:text-fg">
              {v.channel}
            </Link>
          ) : (
            <p className="mt-0.5 truncate text-[13px] text-dim">{v.channel}</p>
          )}
          {meta && <p className="truncate text-[12px] text-faint">{meta}</p>}
          {v.why && <p className="mt-1 inline-block max-w-full truncate rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-dim" data-why>{v.why}</p>}
        </div>
        {!v.short && (
          <button onClick={() => toast(queueAdd(v) ? 'Added to the queue' : 'It is already in the queue', 'ok', 1800)} aria-label={`Add ${title} to the queue`} title="Add to the queue" className="grid h-8 w-8 shrink-0 place-items-center self-start rounded-full text-dim hover:bg-white/10 hover:text-fg">
            <ListPlus className="h-4 w-4" />
          </button>
        )}
      </div>
    </article>
  );
}
/** A Short: an upright card. */
export function ShortCard({ v, wide }: { v: TubeVideo; wide?: boolean }) {
  return (
    <Link to={`/tube/shorts?v=${v.id}`} className={`group relative block shrink-0 overflow-hidden rounded-2xl bg-raise ${wide ? 'w-full' : 'w-36 sm:w-40'}`} aria-label={`Watch the Short ${v.title}`}>
      <span className="block aspect-[9/16]">{v.thumb && <img src={v.thumb} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.05]" />}</span>
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-10 text-white">
        <span className="line-clamp-2 text-[13px] font-bold leading-tight">{v.title}</span>
        {v.views > 0 && <span className="mt-0.5 block text-[11px] text-white/70">{count(v.views)} views</span>}
      </span>
    </Link>
  );
}
export function ShortsRow({ list, title = 'Shorts', more }: { list: TubeVideo[]; title?: string; more?: string }) {
  if (!list.length) return null;
  return (
    <section className="mb-9" aria-label={title}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
          <span className="text-accent">
            <ShortsMark />
          </span>
          {title}
        </h2>
        {more && (
          <Link to={more} className="shrink-0 text-[14px] font-bold text-dim hover:text-fg">
            Watch all
          </Link>
        )}
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        {list.slice(0, 14).map((v) => (
          <div key={v.id} className="snap-start">
            <ShortCard v={v} />
          </div>
        ))}
      </div>
    </section>
  );
}
export const ShortsMark = ({ className = 'h-6 w-6' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <rect x="6" y="2" width="12" height="20" rx="4" fill="currentColor" />
    <path d="M10.4 9v6a.5.5 0 0 0 .77.42l4.6-3a.5.5 0 0 0 0-.84l-4.6-3A.5.5 0 0 0 10.4 9Z" fill="var(--tube-cut, #000)" />
  </svg>
);
const Grid = ({ list }: { list: TubeVideo[] }) => (
  <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
    {list.map((v) => (
      <VideoCard key={v.id} v={v} />
    ))}
  </div>
);
const GridSkeleton = () => (
  <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Loading videos">
    {Array.from({ length: 8 }, (_, i) => (
      <div key={i}>
        <div className="skeleton aspect-video rounded-2xl" />
        <div className="skeleton mt-3 h-4 w-4/5 rounded" />
        <div className="skeleton mt-2 h-3 w-2/5 rounded" />
      </div>
    ))}
  </div>
);
const RowsSkeleton = ({ n = 8 }: { n?: number }) => (
  <div className="grid gap-x-8 gap-y-3 md:grid-cols-2 2xl:grid-cols-3" aria-busy="true" aria-label="Loading the list">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="flex items-center gap-3">
        <div className="skeleton h-5 w-7 rounded" />
        <div className="skeleton aspect-video w-36 rounded-2xl sm:w-44" />
        <div className="min-w-0 flex-1">
          <div className="skeleton h-4 w-4/5 rounded" />
          <div className="skeleton mt-2 h-3 w-2/5 rounded" />
        </div>
      </div>
    ))}
  </div>
);

/* ------------------------------------------------ trending: the Top 100 ------------------------------------------------ */

/**
 * For you: the row of suggestions. It is three piles mixed in shares you set, and each video says which pile it
 * is from; "What is this made of?" opens the sliders.
 */
function ForYou() {
  const mix = useStore(tube, (t) => t.prefs.mix);
  const subs = useStore(tube, (t) => t.subs.length);
  const blocked = useStore(tube, (t) => t.blocked.length);
  const [open, setOpen] = useState(false);
  const { data, loading } = useAsync(() => forYou(mix).catch(() => []), [mix.join(), subs, blocked]);
  return (
    <section className="mb-9" aria-labelledby="tube-foryou">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="tube-foryou" className="font-display text-2xl font-extrabold tracking-tight">
          For you
        </h2>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex shrink-0 items-center gap-1.5 text-[13px] font-bold text-dim hover:text-fg">
          <SlidersHorizontal className="h-4 w-4" /> {mix[0]} · {mix[1]} · {mix[2]}
        </button>
      </div>
      {open && (
        <div className="tube-glass mb-4 rounded-3xl p-4">
          <p className="mb-3 text-[13px] leading-snug text-dim">This row is these three piles and nothing else: the newest from the channels you subscribe to (or, with none, the ones you watch most); what is doing well under the topics you watch least; and the most watched videos of all time on the subject you watch most, a year old or more. Each video says which it is.</p>
          <MixSliders />
        </div>
      )}
      {loading ? (
        <div className="flex gap-4 overflow-hidden" aria-busy="true" aria-label="Loading suggestions">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-64 shrink-0">
              <div className="skeleton aspect-video rounded-2xl" />
              <div className="skeleton mt-3 h-4 w-4/5 rounded" />
            </div>
          ))}
        </div>
      ) : data?.length ? (
        <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
          {data.map((v) => (
            <div key={v.id} className="w-64 shrink-0 snap-start">
              <VideoCard v={v} />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[14px] text-dim">Nothing could be gathered for this mix just now. Subscribe to a channel or watch a few videos, and it fills in.</p>
      )}
    </section>
  );
}

function useTop100(region: string) {
  const [state, setState] = useState<{ of: string; list: TubeVideo[]; done: boolean; error: string }>({ of: '', list: [], done: false, error: '' });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ of: region, list: [], done: false, error: '' });
    top100(region, (list, done) => alive && setState({ of: region, list, done, error: '' })).catch((e: Error) => alive && setState((s) => ({ ...s, of: region, done: true, error: e.message })));
    return () => {
      alive = false;
    };
  }, [region, n]);
  const now = state.of === region ? state : { list: [] as TubeVideo[], done: false, error: '' };
  return { list: now.list, done: now.done, error: now.error, reload: () => setN((x) => x + 1) };
}

export function TubeHome() {
  const region = useStore(tube, (t) => t.region);
  const history = useStore(tube, (t) => t.history);
  const plays = useStore(tube, (t) => t.log.length);
  const top = useTop100(region);
  const hideShorts = useStore(tube, (t) => t.prefs.hideShorts);
  const feed = useAsync(() => (hideShorts ? Promise.resolve([]) : shorts(region).catch(() => [])), [region, hideShorts]);
  const { data: chips } = useAsync(topics, []);
  const [topic, setTopic] = useState('');
  const all = topic ? top.list.filter((v) => v.topic === topic) : top.list;
  // Only what has been scrolled to is drawn: twenty rows, and twenty more each time the end comes near.
  const [n, more] = useGrow(all.length, 20, topic);
  const shown = all.slice(0, n);
  const year = new Date().getFullYear();
  return (
    <>
      <TubeBar />
      <Link to="/tube/recap" className="tube-recap-banner mb-8 flex items-center gap-4 rounded-3xl p-4 text-white sm:p-5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/20">
          <Sparkles className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">Your Recap {year}</span>
          <span className="block truncate text-[13px] text-white/80">{plays >= 3 ? 'Your top channels, your interests and what kind of viewer you are' : 'Watch a few videos and it fills in'}</span>
        </span>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-black">
          <Play className="h-4 w-4 translate-x-[1px]" fill="currentColor" strokeWidth={0} />
        </span>
      </Link>
      {history.length > 0 && (
        <section className="mb-9" aria-labelledby="tube-again">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="tube-again" className="font-display text-2xl font-extrabold tracking-tight">
              Watch again
            </h2>
            <Link to="/tube/history" className="shrink-0 text-[14px] font-bold text-dim hover:text-fg">
              History
            </Link>
          </div>
          <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
            {history.slice(0, 10).map((v) => (
              <div key={v.id} className="w-64 shrink-0 snap-start">
                <VideoCard v={v} />
              </div>
            ))}
          </div>
        </section>
      )}
      <ForYou />
      {!hideShorts && feed.data && <ShortsRow list={feed.data} more="/tube/shorts" />}
      <section aria-labelledby="tube-trending">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="tube-trending" className="whitespace-nowrap font-display text-[1.35rem] font-extrabold tracking-tight sm:text-2xl">
            Trending <span className="text-dim">· Top 100</span>
          </h2>
          <select value={region} onChange={(e) => tube.set({ region: e.target.value })} aria-label="Trending in" className="glass-soft h-10 min-w-0 max-w-[9rem] rounded-full px-3.5 text-[13px] font-bold outline-none">
            {REGIONS.map(([code, name]) => (
              <option key={code} value={code} className="bg-raise">
                {name}
              </option>
            ))}
          </select>
        </div>
        {!!chips?.length && (
          <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="toolbar" aria-label="Show only">
            <Chip active={!topic} onClick={() => setTopic('')}>
              All
            </Chip>
            {['Trending', ...chips.map((c) => c.label)].map((label) => (
              <Chip key={label} active={topic === label} onClick={() => setTopic(topic === label ? '' : label)}>
                {label}
              </Chip>
            ))}
          </div>
        )}
        {top.error && !top.list.length ? (
          <ErrorBox message={top.error} onRetry={top.reload} />
        ) : !top.list.length ? (
          <RowsSkeleton />
        ) : (
          <>
            <p className="mb-4 text-[13px] text-dim" role="status">
              {top.done ? `${all.length} videos${topic ? ` under ${topic}` : ''}.` : `Gathering: ${top.list.length} so far…`}
            </p>
            {shown.length ? (
              <ol className="grid gap-x-8 gap-y-3 md:grid-cols-2 2xl:grid-cols-3" aria-label="Top 100">
                {shown.map((v) => (
                  <li key={v.id}>
                    <VideoCard v={v} row rank={top.list.indexOf(v) + 1} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[15px] text-dim">None of the hundred are under {topic}.</p>
            )}
            <div ref={more} aria-hidden />
            <p className="mt-6 max-w-3xl text-[12px] leading-relaxed text-faint">How the list is made: the most watched videos of the week under each topic, for this country, ranked by views a day since they were uploaded. It is this app’s ranking, not a published chart.</p>
          </>
        )}
      </section>
      <Source />
    </>
  );
}

/* ------------------------------------------------ search ------------------------------------------------ */

const FILTERS: [TubeFilter, string][] = [
  ['all', 'All'],
  ['videos', 'Videos'],
  ['channels', 'Channels'],
];
/** What was said: the transcripts of the videos opened on this device, searched for the words. */
function SaidResults({ q }: { q: string }) {
  const { data, loading } = useAsync(() => searchSaid(q), [q]);
  if (loading) return <Spinner className="h-6 w-6" />;
  if (!data?.searched)
    return (
      <Empty icon={<Search className="h-6 w-6" />} title="No transcripts kept yet">
        Open the Transcript card under a video and what is said in it is kept on this device. After that, a search here finds the moment a phrase is said, across every video you have done that for.
      </Empty>
    );
  return (
    <>
      <p className="mb-4 text-[13px] text-dim" role="status">
        {q ? `${data.hits.reduce((a, h) => a + h.at.length, 0)} moments in ${data.hits.length} of the ${data.searched} videos whose transcripts are kept on this device.` : `${data.searched} transcripts are kept on this device. Type the words to look for.`}
      </p>
      <ul className="space-y-5" aria-label="Where it is said">
        {data.hits.map((h) => (
          <li key={h.id} className="tube-glass rounded-3xl p-3.5">
            <Link to={`/tube/watch?v=${h.id}`} className="flex items-center gap-3">
              {h.thumb && <img src={h.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-24 shrink-0 rounded-xl bg-raise object-cover" />}
              <span className="min-w-0">
                <span className="line-clamp-2 text-[14px] font-bold leading-snug">{h.title}</span>
                <span className="block truncate text-[12px] text-dim">{h.channel}</span>
              </span>
            </Link>
            <ol className="mt-2 space-y-0.5">
              {h.at.slice(0, 8).map(([t, text]) => (
                <li key={t}>
                  <Link to={`/tube/watch?v=${h.id}&t=${Math.floor(t)}`} className="flex gap-2.5 rounded-xl px-2 py-1.5 text-[14px] leading-snug hover:bg-white/10">
                    <span className="shrink-0 font-mono text-[12px] font-bold text-accent">{clock(t)}</span>
                    <span className="min-w-0 flex-1">{text}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </>
  );
}
export function TubeSearch() {
  const [sp, setSp] = useSearchParams();
  const q = (sp.get('q') || '').trim().slice(0, 120);
  const filter = (FILTERS.find(([id]) => id === sp.get('f'))?.[0] || 'all') as TubeFilter;
  const said = sp.get('f') === 'said';
  const first = useAsync(() => (q && !said ? search(q, filter) : Promise.resolve(null)), [q, filter, said]);
  const [more, setMore] = useState<{ of: string; videos: TubeVideo[]; next: string | null; busy: boolean; error: string }>({ of: '', videos: [], next: null, busy: false, error: '' });
  const key = `${q}|${filter}`;
  const extra = more.of === key ? more : null;
  const list = [...(first.data?.videos || []), ...(extra?.videos || [])];
  const next = extra ? extra.next : first.data?.next || null;
  // The one shown first and largest (not when only channels were asked for), and what it leaves for the lists below.
  const top = first.data && filter !== 'channels' ? topResult(q, first.data) : null;
  const used = new Set(top ? [...(top.kind === 'video' ? [top.video.id] : []), ...top.videos.map((v) => v.id)] : []);
  const short = list.filter((v) => v.short);
  const long = list.filter((v) => !v.short && !used.has(v.id));
  const channels = (first.data?.channels || []).filter((c) => !(top?.kind === 'channel' && top.channel.id === c.id));
  const load = () => {
    if (!next) return;
    setMore((m) => ({ of: key, videos: m.of === key ? m.videos : [], next, busy: true, error: '' }));
    search(q, filter, next).then(
      (p) => setMore((m) => (m.of === key ? { of: key, videos: [...m.videos, ...p.videos.filter((v) => !list.some((x) => x.id === v.id))], next: p.next, busy: false, error: '' } : m)),
      (e: Error) => setMore((m) => (m.of === key ? { ...m, busy: false, error: e.message } : m)),
    );
  };
  return (
    <>
      <TubeBar q={q} />
      {said ? (
        <>
          <div className="mb-5 flex gap-2" role="toolbar" aria-label="Show">
            <Chip onClick={() => setSp(q ? { q } : {}, { replace: true })}>Videos</Chip>
            <Chip active>What was said</Chip>
          </div>
          <SaidResults q={q} />
        </>
      ) : !q ? (
        <Empty icon={<Search className="h-6 w-6" />} title="Search Pleetube">
          Videos and channels.{' '}
          <Link to="/tube/search?f=said" className="font-bold text-fg underline underline-offset-4">
            Or search what was said
          </Link>{' '}
          in the videos you have opened.
        </Empty>
      ) : (
        <>
          <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="toolbar" aria-label="Show">
            {FILTERS.map(([id, name]) => (
              <Chip key={id} active={filter === id} onClick={() => setSp(id === 'all' ? { q } : { q, f: id }, { replace: true })}>
                {name}
              </Chip>
            ))}
            <Chip onClick={() => setSp({ q, f: 'said' }, { replace: true })}>What was said</Chip>
            <Link to={`/search?${new URLSearchParams({ q })}`} className="ml-auto flex h-10 shrink-0 items-center gap-2 rounded-full bg-white/10 px-4 text-[13px] font-bold transition hover:bg-white/20">
              <Music2 className="h-4 w-4" /> In Plee
            </Link>
          </div>
          {first.loading ? (
            <GridSkeleton />
          ) : first.error ? (
            <ErrorBox message={first.error} onRetry={first.reload} />
          ) : !list.length && !first.data?.channels.length ? (
            <Empty icon={<Search className="h-6 w-6" />} title="Nothing matched">
              Nothing was found for “{q}”. Check the spelling, or try fewer words.
            </Empty>
          ) : (
            <>
              {top && (
                <section className="mb-9 grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]" aria-label="Top result">
                  <div>
                    <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">Top result</h2>
                    {top.kind === 'channel' ? (
                      <Link to={`/tube/channel/${top.channel.id}`} className="glass-soft flex h-[calc(100%-2.75rem)] min-h-44 flex-col justify-end rounded-3xl p-5 transition hover:bg-white/[0.12]" data-top="channel">
                        {top.channel.thumb ? <img src={top.channel.thumb} alt="" referrerPolicy="no-referrer" className="h-24 w-24 rounded-full bg-raise object-cover shadow-xl" /> : <span className="h-24 w-24 rounded-full bg-raise" />}
                        <span className="mt-4 block truncate font-display text-3xl font-extrabold leading-tight tracking-tight">{top.channel.name}</span>
                        <span className="mt-1 flex items-center gap-2 text-[13px] text-dim">
                          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-fg">Channel</span>
                          {top.channel.subs > 0 && `${count(top.channel.subs)} subscribers`}
                        </span>
                        {top.channel.about && <span className="mt-2 line-clamp-2 text-[13px] leading-snug text-dim">{top.channel.about}</span>}
                      </Link>
                    ) : (
                      <div className="glass-soft rounded-3xl p-3.5" data-top="video">
                        <Link to={`/tube/watch?v=${top.video.id}`} className="group relative block overflow-hidden rounded-2xl bg-raise" aria-label={`Watch ${top.video.title}`} onTouchStart={() => warm(top.video.id)} onPointerEnter={() => warm(top.video.id)}>
                          <span className="block aspect-video">{top.video.thumb && <img src={top.video.thumb} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />}</span>
                          <span className="absolute bottom-3 right-3 grid h-12 w-12 place-items-center rounded-full bg-accent text-white shadow-xl">
                            <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />
                          </span>
                          {top.video.duration > 0 && <span className="absolute bottom-3 left-3 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">{clock(top.video.duration)}</span>}
                        </Link>
                        <Link to={`/tube/watch?v=${top.video.id}`} className="mt-3 block px-1 font-display text-xl font-extrabold leading-snug tracking-tight line-clamp-2">
                          {top.video.title}
                        </Link>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 px-1 pb-1 text-[13px] text-dim">
                          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-fg">Video</span>
                          {top.video.channelId ? (
                            <Link to={`/tube/channel/${top.video.channelId}`} className="font-bold hover:text-fg">
                              {top.video.channel}
                            </Link>
                          ) : (
                            top.video.channel
                          )}
                          {top.video.views > 0 && <span>· {count(top.video.views)} views</span>}
                        </p>
                      </div>
                    )}
                  </div>
                  {top.videos.length > 0 && (
                    <div className="min-w-0">
                      <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">{top.kind === 'channel' ? `From ${top.channel.name}` : 'Also at the top'}</h2>
                      <div className="space-y-3.5">
                        {top.videos.map((v) => (
                          <VideoCard key={v.id} v={v} row />
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
              {channels.length > 0 && (
                <ul className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Channels">
                  {channels.slice(0, filter === 'channels' ? 30 : 3).map((c) => (
                    <li key={c.id}>
                      <Link to={`/tube/channel/${c.id}`} className="glass-soft flex items-center gap-3.5 rounded-3xl p-3.5 transition hover:bg-white/[0.12]">
                        {c.thumb ? <img src={c.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-14 w-14 shrink-0 rounded-full bg-raise object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-full bg-raise" />}
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold">{c.name}</span>
                          <span className="block truncate text-[13px] text-dim">{c.subs ? `${count(c.subs)} subscribers` : 'Channel'}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <ShortsRow list={short} />
              {long.length > 0 && top && <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight">Videos</h2>}
              <Grid list={long} />
              {extra?.error && (
                <p role="alert" className="mt-5 text-[13px] font-semibold text-amber">
                  More results couldn’t be fetched: {extra.error}
                </p>
              )}
              {next && (
                <button onClick={load} disabled={extra?.busy} className="glass-soft mx-auto mt-8 flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-60">
                  {extra?.busy && <Spinner className="h-4 w-4" />} Show more
                </button>
              )}
            </>
          )}
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ the player ------------------------------------------------ */

/* ------------------------------------------------ a channel ------------------------------------------------ */

const CH_TABS = [
  ['videos', 'Videos'],
  ['shorts', 'Shorts'],
  ['about', 'About'],
] as const;
export function TubeChannel() {
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const tab = CH_TABS.find(([t]) => t === sp.get('tab'))?.[0] || 'videos';
  const { data: c, loading, error, reload } = useAsync(() => channel(id), [id]);
  const short = useAsync(() => (c && tab === 'shorts' ? channelShorts(c) : Promise.resolve(null)), [c?.id, tab]);
  const [more, setMore] = useState<{ of: string; videos: TubeVideo[]; next: string | null; busy: boolean; error: string }>({ of: '', videos: [], next: null, busy: false, error: '' });
  const extra = more.of === id ? more : null;
  const list = [...(c?.videos || []), ...(extra?.videos || [])];
  const next = extra ? extra.next : c?.next || null;
  const load = () => {
    if (!next) return;
    setMore((m) => ({ of: id, videos: m.of === id ? m.videos : [], next, busy: true, error: '' }));
    channelMore(id, next).then(
      (p) => setMore((m) => (m.of === id ? { of: id, videos: [...m.videos, ...p.videos.filter((v) => !list.some((x) => x.id === v.id)).map((v) => ({ ...v, channel: v.channel || c?.name || '' }))], next: p.next, busy: false, error: '' } : m)),
      (e: Error) => setMore((m) => (m.of === id ? { ...m, busy: false, error: e.message } : m)),
    );
  };
  const facts = channelFacts(list);
  const links = c ? linksIn(c.about) : [];
  const fact = 'glass-soft rounded-3xl p-4';
  return (
    <>
      <TubeBar />
      {loading ? (
        <>
          <div className="skeleton mb-6 h-28 rounded-3xl sm:h-40" />
          <GridSkeleton />
        </>
      ) : error || !c ? (
        <ErrorBox message={error || 'The channel couldn’t be opened.'} onRetry={reload} />
      ) : (
        <>
          {c.banner && <img src={c.banner} alt="" referrerPolicy="no-referrer" className="mb-5 aspect-[6/1] w-full rounded-3xl bg-raise object-cover" />}
          <div className="mb-5 flex items-center gap-4">
            {c.avatar ? <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="h-20 w-20 shrink-0 rounded-full bg-raise object-cover sm:h-24 sm:w-24" /> : <span className="h-20 w-20 shrink-0 rounded-full bg-raise" />}
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                <span className="truncate">{c.name}</span>
                {c.verified && <BadgeCheck className="h-6 w-6 shrink-0 text-dim" aria-label="Verified" />}
              </h1>
              <p className="text-[14px] font-semibold text-dim">{[c.subs > 0 ? `${count(c.subs)} subscribers` : '', facts.latest ? `last upload ${facts.latest.when}` : ''].filter(Boolean).join(' · ')}</p>
              {c.about && (
                <button onClick={() => setSp({ tab: 'about' }, { replace: true })} className="mt-1 line-clamp-1 max-w-2xl text-left text-[13px] leading-snug text-dim hover:text-fg">
                  {c.about.split('\n')[0]} <span className="font-bold text-fg">more</span>
                </button>
              )}
            </div>
          </div>
          <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label={`${c.name}’s channel`}>
            {CH_TABS.filter(([t]) => t !== 'shorts' || c.shortsTab).map(([t, name]) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setSp(t === 'videos' ? {} : { tab: t }, { replace: true })} className={`h-10 rounded-full px-4 text-[14px] font-bold transition ${tab === t ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
                {name}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-2">
              <Link to={`/search?${new URLSearchParams({ q: c.name, f: 'artists' })}`} className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-[13px] font-bold transition hover:bg-white/20">
                <Music2 className="h-4 w-4" /> In Plee
              </Link>
              <SubButton c={{ id: c.id, name: c.name, avatar: c.avatar }} compact />
            </span>
          </div>

          {tab === 'about' ? (
            <section aria-label={`About ${c.name}`} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className={fact}>
                <h2 className="mb-2 font-display text-xl font-extrabold tracking-tight">About</h2>
                {c.about ? <p className="whitespace-pre-line break-words text-[14px] leading-relaxed text-dim">{c.about}</p> : <p className="text-[14px] text-dim">This channel has written nothing about itself.</p>}
                {links.length > 0 && (
                  <ul className="mt-4 space-y-1.5" aria-label="Links">
                    {links.map((l) => (
                      <li key={l}>
                        <a href={l} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2 break-all text-[13px] font-bold text-fg underline-offset-2 hover:underline">
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" /> {l.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <dl className="grid grid-cols-2 content-start gap-3 lg:grid-cols-1" aria-label="Channel facts">
                {(
                  [
                    ['Subscribers', c.subs > 0 ? c.subs.toLocaleString() : '', ''],
                    ['Verified', c.verified ? 'Yes' : 'No', ''],
                    ['Last upload', facts.latest?.when || '', facts.latest?.title || ''],
                    ['Uploads', facts.every > 0 ? (facts.every < 1.5 ? 'About daily' : `About every ${Math.round(facts.every)} days`) : '', facts.every > 0 ? `going by its latest ${facts.count} videos` : ''],
                    ['Typical length', facts.typical > 0 ? clock(facts.typical) : '', ''],
                    ['Most watched lately', facts.best ? `${count(facts.best.views)} views` : '', facts.best?.title || ''],
                  ] as [string, string, string][]
                )
                  .filter(([, value]) => value)
                  .map(([name, value, note]) => (
                    <div key={name} className={fact}>
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-dim">{name}</dt>
                      <dd className="mt-0.5 font-display text-xl font-extrabold leading-tight tracking-tight">{value}</dd>
                      {note && <dd className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-dim">{note}</dd>}
                    </div>
                  ))}
              </dl>
            </section>
          ) : tab === 'shorts' ? (
            short.loading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" aria-busy="true" aria-label="Loading the Shorts">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="skeleton aspect-[9/16] rounded-2xl" />
                ))}
              </div>
            ) : short.error ? (
              <ErrorBox message={short.error} onRetry={short.reload} />
            ) : short.data?.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {short.data.map((v) => (
                  <ShortCard key={v.id} v={v} wide />
                ))}
              </div>
            ) : (
              <p className="text-[15px] text-dim">No Shorts came back for this channel.</p>
            )
          ) : (
            <>
              {list.length ? <Grid list={list} /> : <p className="text-[15px] text-dim">No videos came back for this channel.</p>}
              {extra?.error && (
                <p role="alert" className="mt-5 text-[13px] font-semibold text-amber">
                  More videos couldn’t be fetched: {extra.error}
                </p>
              )}
              {next && (
                <button onClick={load} disabled={extra?.busy} className="glass-soft mx-auto mt-8 flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-60">
                  {extra?.busy && <Spinner className="h-4 w-4" />} Show more
                </button>
              )}
            </>
          )}
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ what was watched ------------------------------------------------ */

export function TubeHistory() {
  const history = useStore(tube, (t) => t.history);
  const likes = useStore(tube, (t) => t.likes);
  const [sp, setSp] = useSearchParams();
  const lists = useStore(tube, (t) => t.playlists);
  const tab = sp.get('tab') === 'liked' ? 'liked' : sp.get('tab') === 'lists' ? 'lists' : 'watched';
  const list = tab === 'liked' ? likes : history;
  return (
    <>
      <TubeBar />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto" role="tablist" aria-label="Your Pleetube library">
          {(
            [
              ['watched', `History · ${history.length}`],
              ['liked', `Liked · ${likes.length}`],
              ['lists', `Playlists · ${lists.length}`],
            ] as const
          ).map(([id, name]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setSp(id === 'watched' ? {} : { tab: id }, { replace: true })} className={`h-10 shrink-0 rounded-full px-4 text-[14px] font-bold ${tab === id ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
              {name}
            </button>
          ))}
        </div>
        <Link to="/tube/recap" className="flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[13px] font-extrabold text-white">
          <Sparkles className="h-4 w-4" /> Recap
        </Link>
        {tab === 'watched' && history.length > 0 && (
          <button onClick={() => (tube.set({ history: [], log: [], pos: {} }), toast('Your Pleetube history is cleared, and the recap with it', 'ok'))} className="glass-soft flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
            <Trash2 className="h-4 w-4" /> Clear
          </button>
        )}
      </div>
      {tab === 'lists' ? (
        lists.length ? (
          <div className="space-y-8">
            {lists.map((l) => (
              <section key={l.id} aria-label={l.name}>
                <div className="mb-3 flex items-center gap-3">
                  <h2 className="min-w-0 flex-1 truncate font-display text-xl font-extrabold tracking-tight">
                    {l.name} <span className="text-[14px] font-semibold text-dim">· {l.videos.length}</span>
                  </h2>
                  {l.videos.length > 0 && (
                    <button onClick={() => (tube.set({ queue: l.videos.slice(0, 100) }), toast(`${l.name} is the queue now. Open its first video to start.`, 'ok'))} className="glass-soft flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-bold">
                      <Play className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} /> Queue it
                    </button>
                  )}
                  <button onClick={() => (dropPlaylist(l.id), toast(`${l.name} is deleted`, 'ok'))} aria-label={`Delete the playlist ${l.name}`} className="glass-soft grid h-9 w-9 place-items-center rounded-full">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                {l.videos.length ? <Grid list={l.videos} /> : <p className="text-[14px] text-dim">Nothing in it yet.</p>}
              </section>
            ))}
          </div>
        ) : (
          <Empty icon={<History className="h-6 w-6" />} title="No playlists yet">
            Under a video, ⋯ → “New playlist with this…” makes one. They are kept on this device.
          </Empty>
        )
      ) : list.length ? (
        <Grid list={list} />
      ) : (
        <Empty icon={<History className="h-6 w-6" />} title={tab === 'liked' ? 'Nothing liked yet' : 'Nothing watched yet'}>
          {tab === 'liked' ? 'Videos you like are kept here, on this device only: nobody is told.' : 'Videos you start are listed here, on this device only.'}
        </Empty>
      )}
      <TubeOptions open />
    </>
  );
}

/* ------------------------------------------------ subscriptions ------------------------------------------------ */

export function TubeSubs() {
  const subs = useStore(tube, (t) => t.subs);
  const ids = subs.map((c) => c.id).join(',');
  const { data, loading, error, reload } = useAsync(() => feed(ids ? ids.split(',') : []), [ids]);
  return (
    <>
      <TubeBar />
      <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">Subscriptions</h2>
      {!subs.length ? (
        <Empty icon={<TubeMark className="h-6 w-6" />} title="No subscriptions yet">
          Press Subscribe on a channel or under a video. It needs no account: the list is kept on this device, and the newest videos of those channels are gathered here.
        </Empty>
      ) : (
        <>
          <ul className="no-scrollbar -mx-4 mb-7 flex gap-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10" aria-label="Channels you are subscribed to">
            {subs.map((c) => (
              <li key={c.id} className="w-[4.6rem] shrink-0 text-center">
                <Link to={`/tube/channel/${c.id}`}>
                  {c.avatar ? <img src={c.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className="mx-auto h-16 w-16 rounded-full bg-raise object-cover" /> : <span className="mx-auto block h-16 w-16 rounded-full bg-raise" />}
                  <span className="mt-1.5 block truncate text-[12px] font-semibold">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
          {loading ? <GridSkeleton /> : error ? <ErrorBox message={error} onRetry={reload} /> : data?.length ? <Grid list={data} /> : <p className="text-[15px] text-dim">No recent videos came back for these channels.</p>}
        </>
      )}
      <Source />
    </>
  );
}
