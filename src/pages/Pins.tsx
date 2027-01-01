import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, LayoutGrid, Download, ExternalLink, Heart, Music2, Search, Share2, SlidersHorizontal } from 'lucide-react';
import AppSwitch, { PinMark, TubeMark } from '../components/AppSwitch';
import { Chip, Empty, ErrorBox, Spinner, useAsync } from '../components/ui';
import { dropBoard, toBoard } from '../lib/pins';
import { Menu } from '../components/ui';
import { alike, bigOf, board, byTopic, count, download, feed, forgetTaste, known, looked, pin as getPin, pinStore, profile, search, suggest, toggleLike, toggleSave, type Board, type Pin, type Profile } from '../lib/pins';
import { useGrow } from '../lib/grow';
import { hub } from '../lib/hub';
import { share } from '../lib/share';
import { toast, ui, useStore } from '../lib/store';

/**
 * Pleeterest: pictures, in columns, from Pinterest's public profiles and boards. A feed with topics, a search,
 * a page for each pin, profile and board; like, save and download. The switch at the top goes to Plee and to
 * Pleetube, and comes back here where you left off.
 */

/* ------------------------------------------------ the parts every page has ------------------------------------------------ */

function PinsBar({ q = '' }: { q?: string }) {
  const nav = useNavigate();
  const [text, setText] = useState(q);
  const [error, setError] = useState('');
  useEffect(() => setText(q), [q]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const words = text.trim();
    if (words.length < 2) return setError('Type what you are looking for: a room, a recipe, a tattoo.');
    setError('');
    nav(`/pins/search?${new URLSearchParams({ q: words })}`);
  };
  return (
    <header className="mb-5">
      <div className="flex items-center gap-2 sm:gap-3">
        <Link to="/pins" className="flex min-w-0 flex-1 items-center gap-2" aria-label="Pleeterest: for you">
          <span className="text-accent">
            <PinMark className="h-9 w-9" />
          </span>
          <span className="truncate font-display text-[1.6rem] font-extrabold leading-none tracking-tight sm:text-3xl">Pleeterest</span>
        </Link>
        <AppSwitch />
        <button onClick={() => ui.set({ settingsOpen: true })} aria-label="Playback settings" className="glass-soft grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14]">
          <SlidersHorizontal className="h-[18px] w-[18px]" />
        </button>
      </div>
      <form onSubmit={submit} role="search" noValidate className="relative mt-4">
        <label htmlFor="pins-q" className="sr-only">
          Search Pleeterest
        </label>
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input
          id="pins-q"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search for ideas"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={120}
          aria-invalid={!!error}
          aria-describedby={error ? 'pins-q-error' : undefined}
          className="glass-soft h-13 w-full rounded-full py-3.5 pl-14 pr-5 text-[16px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]"
        />
      </form>
      {error && (
        <p id="pins-q-error" role="alert" className="mt-2 px-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
    </header>
  );
}
const Source = () => (
  <p className="mt-9 max-w-3xl text-[13px] leading-relaxed text-faint">
    Pleeterest’s source is{' '}
    <a href="https://www.pinterest.com/" target="_blank" rel="noopener noreferrer" className="font-bold text-dim underline-offset-2 hover:underline">
      Pinterest
    </a>
    : the public pins of the profiles and boards it reads, through the addresses Pinterest’s own embed widgets use. Likes and saves are kept on this device; Pinterest isn’t told. The pictures belong to whoever made them.
  </p>
);

/** The three things to do with a pin. */
function Actions({ p, big }: { p: Pin; big?: boolean }) {
  const liked = useStore(pinStore, (s) => s.likes.some((x) => x.id === p.id));
  const saved = useStore(pinStore, (s) => s.saves.some((x) => x.id === p.id));
  const [busy, setBusy] = useState(false);
  const like = () => toast(toggleLike(p) ? 'Liked' : 'Like taken back', 'ok', 1800);
  const save = () => toast(toggleSave(p) ? 'Saved. It is under Saved, on this device.' : 'Taken out of Saved', 'ok', 2200);
  const get = () => {
    setBusy(true);
    void download(p).finally(() => setBusy(false));
  };
  if (big)
    return (
      <div className="flex flex-wrap gap-2.5" role="toolbar" aria-label="This pin">
        <button onClick={save} aria-pressed={saved} className={`flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-extrabold transition active:scale-105 ${saved ? 'bg-fg text-ink' : 'bg-accent text-white'}`}>
          <Bookmark className="h-[18px] w-[18px]" fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Saved' : 'Save'}
        </button>
        <button onClick={like} aria-pressed={liked} className={`flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-bold transition active:scale-105 ${liked ? 'bg-accent-soft text-accent' : 'glass-soft hover:bg-white/[0.14]'}`}>
          <Heart className="h-[18px] w-[18px]" fill={liked ? 'currentColor' : 'none'} /> {liked ? 'Liked' : 'Like'}
        </button>
        <button onClick={get} disabled={busy} className="glass-soft flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-bold transition hover:bg-white/[0.14] active:scale-105 disabled:opacity-60">
          {busy ? <Spinner className="h-[18px] w-[18px]" /> : <Download className="h-[18px] w-[18px]" />} Download
        </button>
        <button onClick={() => void share({ title: p.title || 'A pin on Pleeterest', url: `${window.location.origin}${window.location.pathname}#/pins/pin/${p.id}` })} className="glass-soft flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-bold transition hover:bg-white/[0.14]">
          <Share2 className="h-[18px] w-[18px]" /> Share
        </button>
        <BoardMenu p={p} />
      </div>
    );
  const dot = 'grid h-9 w-9 place-items-center rounded-full backdrop-blur transition active:scale-110';
  return (
    <div className="pin-actions" role="toolbar" aria-label={`Like, save or download ${p.title || 'this pin'}`}>
      <button onClick={like} aria-pressed={liked} aria-label={liked ? 'Take the like back' : 'Like'} className={`${dot} ${liked ? 'bg-accent text-white' : 'bg-black/50 text-white'}`}>
        <Heart className="h-4 w-4" fill={liked ? 'currentColor' : 'none'} />
      </button>
      <button onClick={get} disabled={busy} aria-label="Download" className={`${dot} bg-black/50 text-white`}>
        {busy ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}
      </button>
      <button onClick={save} aria-pressed={saved} aria-label={saved ? 'Take out of Saved' : 'Save'} className={`${dot} ml-auto ${saved ? 'bg-fg text-ink' : 'bg-accent text-white'}`}>
        <Bookmark className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
}

/** Put a pin on one of your boards, or on a new one. */
function BoardMenu({ p }: { p: Pin }) {
  const boards = useStore(pinStore, (s) => s.boards);
  const put = (name: string) => toast(toBoard(name, p) ? `On your board “${name}”` : `Taken off “${name}”`, 'ok', 2200);
  return (
    <Menu
      label="Put on a board"
      align="left"
      triggerClass="glass-soft flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-bold transition hover:bg-white/[0.14]"
      items={[
        ...boards.map((b) => ({ label: b.name, checked: b.pins.some((x) => x.id === p.id), onSelect: () => put(b.name) })),
        {
          label: 'A new board…',
          onSelect: () => {
            const name = window.prompt('Name the board')?.trim();
            if (name) put(name);
          },
        },
      ]}
    >
      <LayoutGrid className="h-[18px] w-[18px]" /> Board
    </Menu>
  );
}
/** Your own boards: saved pins, gathered under names. */
export function PinsBoards() {
  const boards = useStore(pinStore, (s) => s.boards);
  return (
    <>
      <PinsBar />
      <div className="mb-5 flex items-center gap-2">
        <h1 className="min-w-0 flex-1 font-display text-3xl font-extrabold tracking-tight">Your boards</h1>
        <Link to="/pins/saved" className="glass-soft flex h-10 items-center rounded-full px-4 text-[13px] font-bold">
          Saved and liked
        </Link>
      </div>
      {boards.length ? (
        boards.map((b) => (
          <section key={b.id} className="mb-9" aria-label={b.name} data-board={b.name}>
            <div className="mb-4 flex items-center gap-3">
              <h2 className="min-w-0 flex-1 truncate font-display text-2xl font-extrabold tracking-tight">
                {b.name} <span className="text-[14px] font-semibold text-dim">· {b.pins.length}</span>
              </h2>
              <button onClick={() => window.confirm(`Delete the board “${b.name}”? The pictures stay in Saved.`) && (dropBoard(b.id), toast(`“${b.name}” is deleted`, 'ok'))} className="glass-soft h-9 rounded-full px-3.5 text-[13px] font-bold" aria-label={`Delete the board ${b.name}`}>
                Delete
              </button>
            </div>
            {b.pins.length ? <Wall list={b.pins} /> : <p className="text-[14px] text-dim">Nothing on it yet.</p>}
          </section>
        ))
      ) : (
        <Empty icon={<LayoutGrid className="h-6 w-6" />} title="No boards yet">
          On a picture’s page, “Board” puts it on a board of yours, or makes a new one. Boards are kept on this device.
        </Empty>
      )}
      <Source />
    </>
  );
}

function PinCard({ p }: { p: Pin }) {
  return (
    <article className="pin-card" data-pin={p.id} data-color={p.color} data-shape={p.h > p.w * 1.15 ? 'tall' : p.w > p.h * 1.15 ? 'wide' : 'square'} data-user={p.user}>
      <div className="pin-pic" data-domain={p.domain || undefined} data-saves={p.saves > 0 ? count(p.saves) : undefined} style={{ aspectRatio: `${p.w} / ${Math.min(p.h, p.w * 2.4)}`, background: p.color }}>
        <Link to={`/pins/pin/${p.id}`} aria-label={p.title || `A pin by ${p.by}`}>
          <img src={p.small} alt={p.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        </Link>
        <Actions p={p} />
      </div>
      {p.title && (
        <Link to={`/pins/pin/${p.id}`} className="mt-2 block px-1 text-[14px] font-bold leading-snug line-clamp-2">
          {p.title}
        </Link>
      )}
      {p.by && (
        <Link to={p.user ? `/pins/user/${p.user}` : `/pins/pin/${p.id}`} className="mt-0.5 flex items-center gap-1.5 px-1 text-[12px] text-dim hover:text-fg">
          {p.avatar && <img src={p.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-5 w-5 rounded-full bg-raise object-cover" />}
          <span className="truncate">{p.by}</span>
        </Link>
      )}
    </article>
  );
}
/** Pictures in columns, each as tall as it is. A long wall is drawn a part at a time, as it is scrolled to; `onEnd` is called when its end is reached. */
function Wall({ list, onEnd }: { list: Pin[]; onEnd?: () => void }) {
  const [n, more] = useGrow(list.length, 24, list[0]?.id);
  const end = useRef(onEnd);
  end.current = onEnd;
  const drawn = n >= list.length;
  useEffect(() => {
    const el = more.current;
    if (!el || !drawn || !end.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && end.current?.(), { rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [drawn, list.length, more]);
  return (
    <>
      <div className="pin-wall">
        {list.slice(0, n).map((p) => (
          <PinCard key={p.id} p={p} />
        ))}
      </div>
      <div ref={more} aria-hidden />
    </>
  );
}
/**
 * The pages after the first, for a wall that doesn't end at fifty: `load` is asked for the next page each time
 * the end of the wall is reached, until there is no next. `key` is what the wall is of (a search, a topic).
 */
function useMore(key: string, first: { pins: Pin[]; next?: string | null } | null | undefined, load: (next: string) => Promise<{ pins: Pin[]; next?: string | null }>) {
  const [st, setSt] = useState<{ of: string; pins: Pin[]; next: string | null | undefined; busy: boolean; pages: number }>({ of: key, pins: [], next: undefined, busy: false, pages: 1 });
  useEffect(() => setSt({ of: key, pins: [], next: undefined, busy: false, pages: 1 }), [key]);
  const mine = st.of === key ? st : { of: key, pins: [], next: undefined, busy: false, pages: 1 };
  const next = mine.next !== undefined ? mine.next : (first?.next ?? null);
  const seenIds = new Set((first?.pins || []).map((p) => p.id));
  const list = [...(first?.pins || []), ...mine.pins.filter((p) => !seenIds.has(p.id) && seenIds.add(p.id))];
  const onEnd = () => {
    if (!next || mine.busy || !first) return;
    setSt((x) => ({ ...x, of: key, busy: true }));
    load(next).then(
      (got) => setSt((x) => (x.of === key ? { of: key, pins: [...x.pins, ...got.pins], next: got.next ?? null, busy: false, pages: x.pages + 1 } : x)),
      () => setSt((x) => ({ ...x, busy: false, next: null })),
    );
  };
  return { list, onEnd: next ? onEnd : undefined, busy: mine.busy, done: !!first && !next, pages: mine.pages };
}
const MoreLine = ({ busy, done, n }: { busy: boolean; done: boolean; n: number }) => (
  <p className="mt-6 flex items-center justify-center gap-2 text-[13px] text-dim" role="status" data-more={busy ? 'loading' : done ? 'end' : 'more'}>
    {busy ? (
      <>
        <Spinner className="h-4 w-4" /> Fetching more…
      </>
    ) : done ? (
      `That is all of it: ${n} pictures.`
    ) : (
      `${n} pictures so far. More come as you scroll.`
    )}
  </p>
);
const WallSkeleton = () => (
  <div className="pin-wall" aria-busy="true" aria-label="Loading pictures">
    {[1.5, 1, 1.3, 0.8, 1.6, 1.2, 1, 1.4, 0.9, 1.3].map((r, i) => (
      <div key={i} className="pin-card">
        <div className="skeleton rounded-2xl" style={{ aspectRatio: `1 / ${r}` }} />
      </div>
    ))}
  </div>
);

/* ------------------------------------------------ for you ------------------------------------------------ */

export function PinsHome() {
  const [sp, setSp] = useSearchParams();
  const topic = (sp.get('t') || '').slice(0, 60);
  // The topics come with the whole feed; a topic's own feed is asked for when one is picked.
  const all = useAsync(() => feed(), []);
  const one = useAsync(() => (topic ? feed(topic) : Promise.resolve(null)), [topic]);
  const now = topic ? one : all;
  const deep = useMore(`t:${topic}`, topic ? one.data : null, (next) => feed(topic, Number(next)));
  const topics = all.data?.topics || one.data?.topics || [];
  const taste = useStore(pinStore, (s) => s.taste);
  // Sorted by topic (a section for each, the ones you look at most first), or everything dealt into one wall.
  const [mixed, setMixed] = useState(() => localStorage.getItem('plee.pins.view') === 'mixed');
  const view = (m: boolean) => {
    setMixed(m);
    localStorage.setItem('plee.pins.view', m ? 'mixed' : 'topics');
  };
  const pool = all.data?.pins || [];
  const sug = topic ? null : suggest(pool, 10, taste);
  const groups = byTopic(pool, taste);
  return (
    <>
      <PinsBar />
      {topics.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="toolbar" aria-label="Topics">
          <Chip active={!topic} onClick={() => setSp({}, { replace: true })}>
            For you
          </Chip>
          {topics.map((t) => (
            <Chip key={t} active={topic === t} onClick={() => setSp(topic === t ? {} : { t }, { replace: true })}>
              {t}
            </Chip>
          ))}
        </div>
      )}
      {now.loading ? (
        <WallSkeleton />
      ) : now.error ? (
        <ErrorBox message={now.error} onRetry={now.reload} />
      ) : !now.data?.pins.length ? (
        <Empty icon={<PinMark className="h-6 w-6" />} title="No pictures came back">
          Pinterest sent nothing for {topic || 'the feed'} just now.
        </Empty>
      ) : (
        <>
          {!topic && (
            <div className="mb-5 flex items-center gap-2" role="radiogroup" aria-label="How the pictures are laid out">
              {(
                [
                  [false, 'By topic'],
                  [true, 'Mixed'],
                ] as const
              ).map(([m, name]) => (
                <button key={name} role="radio" aria-checked={mixed === m} onClick={() => view(m)} className={`h-9 rounded-full px-3.5 text-[13px] font-bold ${mixed === m ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
                  {name}
                </button>
              ))}
            </div>
          )}
          {sug && sug.pins.length > 0 && (
            <section className="mb-9" aria-labelledby="pins-suggested">
              <h2 id="pins-suggested" className="mb-1 font-display text-2xl font-extrabold tracking-tight">
                Suggested for you
              </h2>
              <p className="mb-4 text-[13px] text-dim">
                Because you looked at {sug.because}. Worked out on this device, from the pictures you opened, liked and saved.{' '}
                <button onClick={() => (forgetTaste(), toast('Forgotten: suggestions start again from nothing', 'ok'))} className="font-bold text-fg underline underline-offset-2">
                  Forget what I looked at
                </button>
              </p>
              <Wall list={sug.pins} />
            </section>
          )}
          {topic ? (
            <>
              <Wall list={deep.list} onEnd={deep.onEnd} />
              <MoreLine busy={deep.busy} done={deep.done} n={deep.list.length} />
            </>
          ) : mixed ? (
            <Wall list={now.data.pins} />
          ) : (
            groups.map(([name, list]) => (
              <section key={name} className="mb-9" aria-label={name} data-topic={name}>
                <div className="mb-4 flex items-end justify-between gap-3">
                  <h2 className="font-display text-2xl font-extrabold tracking-tight">{name}</h2>
                  <button onClick={() => (setSp({ t: name }), window.scrollTo(0, 0))} className="shrink-0 text-[14px] font-bold text-dim hover:text-fg">
                    See all
                  </button>
                </div>
                <Wall list={list.slice(0, 10)} />
              </section>
            ))
          )}
          <p className="mt-8 text-[13px] text-dim">
            {now.data.pins.length} pins, from{' '}
            {now.data.from.map((s, i) => (
              <span key={s.path}>
                {i > 0 && ', '}
                <Link to={s.kind === 'user' ? `/pins/user/${s.path}` : `/pins/board/${s.path}`} className="font-bold text-fg hover:underline">
                  {s.name}
                </Link>
              </span>
            ))}
            .
          </p>
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ search ------------------------------------------------ */

export function PinsSearch() {
  const [sp] = useSearchParams();
  const q = (sp.get('q') || '').trim().slice(0, 120);
  const { data, loading, error, reload } = useAsync(() => (q ? search(q) : Promise.resolve(null)), [q]);
  const more = useMore(`s:${q}`, data, (next) => search(q, next));
  return (
    <>
      <PinsBar q={q} />
      {!q ? (
        <Empty icon={<Search className="h-6 w-6" />} title="Search Pleeterest">
          Rooms, recipes, outfits, tattoos, places: whatever you are collecting ideas for.
        </Empty>
      ) : loading ? (
        <WallSkeleton />
      ) : error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !data?.pins.length ? (
        <Empty icon={<Search className="h-6 w-6" />} title="Nothing matched">
          Nothing was found for “{q}”. Check the spelling, or try a broader word.
        </Empty>
      ) : (
        <>
          <p className="mb-4 rounded-2xl bg-white/[0.06] px-4 py-3 text-[13px] leading-snug text-dim" role="status" data-all={data.all}>
            {data.all ? (
              <>
                <span className="font-bold text-fg">Pinterest’s own search</span>, asked from your browser through the Plee Bridge: it goes on for as long as Pinterest has pictures.
              </>
            ) : (
              <>
                <span className="font-bold text-fg">Pinterest’s own search didn’t answer</span>, as it often doesn’t without an account. These are from the profiles Pleeterest reads{data.from.length ? ` that are about this (${data.from.map((s) => s.name).join(', ')})` : ''}: the pins whose own words match come first.{' '}
                <a href={`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(q)}`} target="_blank" rel="noopener noreferrer" className="font-bold text-fg underline underline-offset-2">
                  Search on Pinterest itself
                </a>
              </>
            )}
          </p>
          <Wall list={more.list} onEnd={more.onEnd} />
          <MoreLine busy={more.busy} done={more.done} n={more.list.length} />
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ one pin ------------------------------------------------ */

export function PinPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const had = known(id);
  const { data, loading, error, reload } = useAsync(() => (had ? Promise.resolve(had) : getPin(id)), [id]);
  const p = data || had;
  // More to look at: the rest of the board the pin is on, or failing that of the profile it is from.
  const more = useAsync(async () => {
    if (!p) return null;
    if (p.boardPath) {
      const b = await board(p.boardPath).catch(() => null);
      if (b?.pins.length) return { title: `More from ${b.name}`, to: `/pins/board/${b.path}`, pins: b.pins };
    }
    if (p.user) {
      const u = await profile(p.user).catch(() => null);
      if (u?.pins.length) return { title: `More from ${u.name}`, to: `/pins/user/${u.user}`, pins: u.pins };
    }
    return null;
  }, [p?.id]);
  const [zoom, setZoom] = useState(false);
  useEffect(() => setZoom(false), [id]);
  // Looking at a pin is what suggestions are made from.
  useEffect(() => {
    if (!p) return;
    looked(p);
    hub.emit('pin:open', { id: p.id, title: p.title, topic: p.topic || '', w: p.w, h: p.h, image: bigOf(p) });
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pictures like this one, from everything Pleeterest reads: of its topic, sharing its words.
  const pool = useAsync(() => feed().then((f) => f.pins, () => [] as Pin[]), []);
  const like = p && pool.data ? alike(p, pool.data, 20) : [];
  return (
    <>
      <PinsBar />
      <button onClick={() => (window.history.length > 1 ? nav(-1) : nav('/pins'))} className="glass-soft mb-4 flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      {!p && loading ? (
        <div className="grid gap-6 md:grid-cols-2" aria-busy="true" aria-label="Loading the pin">
          <div className="skeleton aspect-[3/4] rounded-3xl" />
          <div>
            <div className="skeleton h-8 w-2/3 rounded" />
            <div className="skeleton mt-3 h-4 w-full rounded" />
          </div>
        </div>
      ) : !p ? (
        <ErrorBox message={error || 'The pin couldn’t be opened.'} onRetry={reload} />
      ) : (
        <>
          <article className="glass-soft grid gap-6 rounded-[2rem] p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:p-5">
            <button onClick={() => setZoom(true)} className="block overflow-hidden rounded-3xl" style={{ background: p.color }} aria-label="See the picture larger">
              <img src={p.large.replace(/\/\d+x(\d+)?\//, '/originals/')} alt={p.title} referrerPolicy="no-referrer" className="w-full" style={{ aspectRatio: `${p.w} / ${p.h}` }} data-quality="original" onError={(e) => {
                const el = e.currentTarget;
                // The original isn't always given: then the largest size Pinterest makes, then the one the wall had.
                const step = el.dataset.quality === 'original' ? ['large', bigOf(p)] : el.dataset.quality === 'large' ? ['wall', p.large] : null;
                if (step) [el.dataset.quality, el.src] = step;
              }} />
            </button>
            <div className="min-w-0 px-2 pb-3 md:py-3">
              <Actions p={p} big />
              {p.title && <h1 className="mt-6 font-display text-[1.7rem] font-extrabold leading-tight tracking-tight sm:text-4xl">{p.title}</h1>}
              {p.description && p.description !== p.title && <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-relaxed text-dim">{p.description}</p>}
              {p.by && (
                <Link to={p.user ? `/pins/user/${p.user}` : '#'} className="mt-6 flex items-center gap-3">
                  {p.avatar ? <img src={p.avatar} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full bg-raise object-cover" /> : <span className="h-12 w-12 rounded-full bg-raise" />}
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-extrabold">{p.by}</span>
                    {p.board && <span className="block truncate text-[13px] text-dim">on {p.board}</span>}
                  </span>
                </Link>
              )}
              <p className="mt-5 text-[13px] text-dim">{[p.saves > 0 ? `${count(p.saves)} ${p.saves === 1 ? 'save' : 'saves'} on Pinterest` : '', `${p.w} × ${p.h}`].filter(Boolean).join(' · ')}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {p.link && (
                  <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="glass-soft flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
                    <ExternalLink className="h-4 w-4" /> {p.domain || 'Where it is from'}
                  </a>
                )}
                <a href={`https://www.pinterest.com/pin/${p.id}/`} target="_blank" rel="noopener noreferrer" className="glass-soft flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
                  <ExternalLink className="h-4 w-4" /> On Pinterest
                </a>
                {p.title && (
                  <>
                    <Link to={`/tube/search?${new URLSearchParams({ q: p.title.slice(0, 60) })}`} className="glass-soft flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
                      <TubeMark className="h-4 w-4" /> Videos on Pleetube
                    </Link>
                    <Link to={`/search?${new URLSearchParams({ q: p.title.slice(0, 60) })}`} className="glass-soft flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition hover:bg-white/[0.14]">
                      <Music2 className="h-4 w-4" /> In Plee
                    </Link>
                  </>
                )}
              </div>
            </div>
          </article>
          {like.length > 0 && (
            <section className="mt-9" aria-labelledby="pin-like">
              <h2 id="pin-like" className="mb-1 font-display text-2xl font-extrabold tracking-tight">
                More like this
              </h2>
              <p className="mb-4 text-[13px] text-dim">{p.topic ? `From ${p.topic}, and pictures that share its words.` : 'Pictures that share its words.'}</p>
              <Wall list={like} />
            </section>
          )}
          {more.data && (
            <section className="mt-9" aria-labelledby="pin-more">
              <div className="mb-4 flex items-end justify-between gap-3">
                <h2 id="pin-more" className="font-display text-2xl font-extrabold tracking-tight">
                  {more.data.title}
                </h2>
                <Link to={more.data.to} className="shrink-0 text-[14px] font-bold text-dim hover:text-fg">
                  See all
                </Link>
              </div>
              <Wall list={more.data.pins.filter((x) => x.id !== p.id).slice(0, 30)} />
            </section>
          )}
          {zoom && (
            <div className="pin-zoom" role="dialog" aria-label="The picture, large" onClick={() => setZoom(false)}>
              <img src={bigOf(p)} alt={p.title} referrerPolicy="no-referrer" />
              <button aria-label="Close" className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-2xl text-white">
                ×
              </button>
            </div>
          )}
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ a profile, a board ------------------------------------------------ */

export function PinsProfile() {
  const { name = '', board: boardName } = useParams();
  const path = boardName ? `${name}/${boardName}` : '';
  const { data, loading, error, reload } = useAsync<Profile | Board>(() => (path ? board(path) : profile(name)), [name, path]);
  const u = data && 'user' in data ? data : null;
  const b = data && 'path' in data ? data : null;
  return (
    <>
      <PinsBar />
      {loading ? (
        <>
          <div className="skeleton mb-6 h-24 rounded-3xl" />
          <WallSkeleton />
        </>
      ) : error || !data ? (
        <ErrorBox message={error || 'That couldn’t be opened.'} onRetry={reload} />
      ) : (
        <>
          <div className="mb-6 flex items-center gap-4">
            {u &&
              (u.avatar ? <img src={u.avatar} alt="" referrerPolicy="no-referrer" className="h-20 w-20 shrink-0 rounded-full bg-raise object-cover" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-raise text-accent"><PinMark className="h-8 w-8" /></span>)}
            <div className="min-w-0">
              <h1 className="truncate font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{data.name}</h1>
              <p className="text-[14px] font-semibold text-dim">
                {[b ? 'Board' : 'Profile', data.followers > 0 ? `${count(data.followers)} followers` : '', data.pinCount > 0 ? `${count(data.pinCount)} pins` : ''].filter(Boolean).join(' · ')}
                {b && (
                  <>
                    {' · by '}
                    <Link to={`/pins/user/${b.owner}`} className="font-bold text-fg hover:underline">
                      {b.owner}
                    </Link>
                  </>
                )}
              </p>
              {data.about && <p className="mt-1 line-clamp-2 max-w-2xl text-[13px] leading-snug text-dim">{data.about}</p>}
              <a href={`https://www.pinterest.com/${b ? b.path : u?.user}/`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
                <ExternalLink className="h-4 w-4" /> On Pinterest
              </a>
            </div>
          </div>
          {data.pins.length ? <Wall list={data.pins} /> : <p className="text-[15px] text-dim">Pinterest sent no pins for this one.</p>}
          <p className="mt-6 text-[12px] text-faint">These are its newest pins: Pinterest’s widgets give the latest fifty or so, not everything.</p>
        </>
      )}
      <Source />
    </>
  );
}

/* ------------------------------------------------ saved and liked ------------------------------------------------ */

export function PinsSaved() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'liked' ? 'liked' : 'saved';
  const saves = useStore(pinStore, (s) => s.saves);
  const likes = useStore(pinStore, (s) => s.likes);
  const list = tab === 'liked' ? likes : saves;
  return (
    <>
      <PinsBar />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Your pins">
        {(
          [
            ['saved', `Saved · ${saves.length}`],
            ['liked', `Liked · ${likes.length}`],
          ] as const
        ).map(([t, name]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setSp(t === 'liked' ? { tab: 'liked' } : {}, { replace: true })} className={`h-10 rounded-full px-4 text-[14px] font-bold ${tab === t ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
            {name}
          </button>
        ))}
        <Link to="/pins/boards" className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-[14px] font-bold hover:bg-white/20">
          <LayoutGrid className="h-4 w-4" /> Boards
        </Link>
      </div>
      {list.length ? (
        <Wall list={list} />
      ) : (
        <Empty icon={tab === 'liked' ? <Heart className="h-6 w-6" /> : <Bookmark className="h-6 w-6" />} title={tab === 'liked' ? 'Nothing liked yet' : 'Nothing saved yet'}>
          {tab === 'liked' ? 'Press the heart on a picture and it is kept here.' : 'Press Save on a picture and it is kept here.'} On this device only: Pinterest isn’t told.{' '}
          <Link to="/pins" className="font-bold text-fg underline underline-offset-4">
            Look around
          </Link>
        </Empty>
      )}
      <Source />
    </>
  );
}
