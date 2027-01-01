import { useMemo, useState } from 'react';
import HomeHero, { HomeIntro } from '../components/HomeHero';
import { NewsShelf } from './News';
import Logo from '../components/Logo';
import { Link, useNavigate } from 'react-router-dom';
import { Play, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api, cat } from '../lib/api';
import { library, type PlaylistSummary } from '../lib/library';
import { useStore } from '../lib/store';
import { follows, newReleases } from '../lib/follows';
import { plus } from '../lib/plus';
import { sizedThumb, toTrack, type Item, type Shelf } from '../lib/types';
import { seeds } from '../lib/recs';
import { ago, isLive, type PlayedRow } from './Profile';
import { Scroller, ShelfHeader, ShelfRow } from '../components/Cards';
import PlaylistCover from '../components/PlaylistCover';
import { ErrorBox, ShelfSkeleton, TopBar, useAsync } from '../components/ui';

const TINTS = ['#2f6df6', '#8e3bd9', '#0f9d8a', '#e2572b', '#c2338a'];

interface Pick {
  key: string;
  to: string;
  label: string;
  title: string;
  sub: string;
  image: string;
  /** Artist cards: the photo sits in a circle on a colour field. */
  round?: boolean;
  tint?: string;
}

function PickCard({ p }: { p: Pick }) {
  return (
    <Link
      to={p.to}
      className="dark-scope group relative flex aspect-[3/4] w-[60vw] max-w-[19rem] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-[28px] bg-raise p-5 ring-1 ring-white/10"
      style={p.tint ? { background: `linear-gradient(180deg, ${p.tint}, color-mix(in srgb, ${p.tint} 78%, #000))` } : undefined}
    >
      {p.image &&
        (p.round ? (
          <span className="absolute left-1/2 top-[9%] aspect-square w-[74%] -translate-x-1/2 overflow-hidden rounded-full shadow-2xl">
            <img referrerPolicy="no-referrer" src={sizedThumb(p.image, 500)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
          </span>
        ) : (
          <img referrerPolicy="no-referrer" src={sizedThumb(p.image, 600)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />
        ))}
      {!p.round && <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />}
      <span className="relative truncate text-[15px] text-white/75">{p.label}</span>
      <span className="relative line-clamp-2 font-display text-[1.35rem] font-semibold leading-tight tracking-tight">{p.title}</span>
      <span className="relative truncate text-[15px] text-white/75">{p.sub}</span>
    </Link>
  );
}

/** The tall cards at the top: your mix, new releases and popular artists, taken in turn. */
function TopPicks({ artists }: { artists: Item[] }) {
  useStore(library, (s) => s.history);
  const from = seeds(3);
  const fresh = useAsync(() => cat.explore(), []);
  const albums = (fresh.data?.shelves.find((s) => s.items.some((i) => i.type === 'album'))?.items || []).filter((i) => i.type === 'album');
  const cards: Pick[] = [];
  if (from.length) cards.push({ key: 'mix', to: '/mix/daily', label: 'Made for you', title: 'Your mix', sub: `Built around ${from.map((t) => t.artist.split(',')[0]).join(', ')}`, image: from[0].thumb });
  for (let i = 0; i < 4; i++) {
    const al = albums[i];
    if (al) cards.push({ key: al.id, to: `/album/${al.id}`, label: `New from ${al.artists?.[0]?.name || al.subtitle || 'the catalogue'}`, title: al.title, sub: 'New release', image: al.thumb });
    const ar = artists[i];
    if (ar) cards.push({ key: `artist-${ar.id}`, to: `/artist/${ar.id}`, label: 'Popular now', title: ar.title, sub: 'Artist', image: ar.thumb, round: true, tint: TINTS[i % TINTS.length] });
  }
  if (!cards.length) return fresh.loading ? <ShelfSkeleton /> : null;
  return (
    <section className="rise">
      <h2 className="mb-4 font-display text-[1.6rem] font-semibold tracking-tight">Top Picks for You</h2>
      <Scroller>
        {cards.map((p) => (
          <PickCard key={p.key} p={p} />
        ))}
      </Scroller>
    </section>
  );
}

function Moods({ chips }: { chips: { title: string; params: string }[] }) {
  return (
    <section className="rise">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className="font-display text-[1.6rem] font-semibold tracking-tight">Browse by Genre</h2>
        <Link to="/explore" className="shrink-0 text-[15px] text-white/60 transition hover:text-white">
          See all
        </Link>
      </div>
      <Scroller className="!gap-3">
        {chips.map((c, i) => {
          const h = (i * 47 + 205) % 360;
          return (
            <Link
              key={c.params}
              to={`/mood/${encodeURIComponent(c.params)}`}
              className="dark-scope flex h-24 w-40 shrink-0 snap-start items-end rounded-3xl p-4 text-[17px] font-semibold transition hover:brightness-110"
              style={{ background: `linear-gradient(135deg, hsl(${h} 68% 44%), hsl(${(h + 38) % 360} 70% 24%))` }}
            >
              <span className="line-clamp-2 leading-tight">{c.title}</span>
            </Link>
          );
        })}
      </Scroller>
    </section>
  );
}

/** Moods, each a colour with a drawing on it. A mood opens the playlist generator with words for it already typed. */
const MOODS: { name: string; prompt: string; color: string; art: string }[] = [
  { name: 'Energy', prompt: 'high energy workout hype', color: '#22c55e', art: 'M58 14 30 54h20l-8 32 30-42H52z' },
  { name: 'Relax', prompt: 'relaxing chill calm', color: '#38a9f0', art: 'M50 24a12 6 0 1 0 .1 0zM50 40a19 9 0 1 0 .1 0zM50 60a28 12 0 1 0 .1 0z' },
  { name: 'Feel good', prompt: 'feel good happy upbeat', color: '#3b46d6', art: 'M50 16a34 34 0 1 0 .1 0zM34 56q16 18 32 0M38 40v6M62 40v6' },
  { name: 'Focus', prompt: 'focus study instrumental lofi', color: '#8b5cf6', art: 'M50 14a36 36 0 1 0 .1 0zM50 30a20 20 0 1 0 .1 0zM50 45a5 5 0 1 0 .1 0z' },
  { name: 'Party', prompt: 'party dance club bangers', color: '#f0437f', art: 'M50 18a24 24 0 1 0 .1 0zM27 36q23 10 46 0M27 50q23 10 46 0M50 18q-14 24 0 48M50 18q14 24 0 48M50 66v20' },
  { name: 'Feeling blue', prompt: 'sad songs heartbreak', color: '#2563a8', art: 'M14 34q12-14 24 0t24 0 24 0M14 52q12-14 24 0t24 0 24 0M14 70q12-14 24 0t24 0 24 0' },
  { name: 'Sleep', prompt: 'sleep ambient soft piano', color: '#1f2a5c', art: 'M64 18a34 34 0 1 0 20 52 28 28 0 0 1-20-52z' },
  { name: 'Romance', prompt: 'love songs romantic slow jams', color: '#e0453a', art: 'M50 80C22 60 16 44 24 32c8-11 22-8 26 4 4-12 18-15 26-4 8 12 2 28-26 48z' },
];

function FindYourMood() {
  return (
    <section className="rise">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className="font-display text-[1.6rem] font-semibold tracking-tight">Find Your Mood</h2>
        <Link to="/explore" className="shrink-0 text-[15px] text-white/60 transition hover:text-white">
          Show all
        </Link>
      </div>
      <Scroller className="!gap-3.5">
        {MOODS.map((m) => (
          <Link key={m.name} to={`/generate?${new URLSearchParams({ p: m.prompt, n: '500' })}`} className="group w-[42vw] max-w-[12rem] shrink-0 snap-start" aria-label={`${m.name}: make a playlist for this mood`}>
            <span className="dark-scope relative block aspect-square overflow-hidden rounded-[22px] transition duration-300 group-hover:brightness-110" style={{ background: m.color }}>
              <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" fill="none" stroke="rgb(255 255 255 / 0.8)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={m.art} />
              </svg>
              <Logo className="absolute right-2.5 top-2.5 h-3.5 !bg-white/80" />
            </span>
            <span className="mt-2.5 block truncate text-[17px] font-medium">{m.name}</span>
          </Link>
        ))}
      </Scroller>
    </section>
  );
}

/** A one-line way into the playlist generator. */
function GeneratorBox() {
  const nav = useNavigate();
  const [text, setText] = useState('');
  return (
    <form
      className="rise glass-soft flex flex-col gap-3 rounded-[28px] p-4 sm:flex-row sm:items-center"
      onSubmit={(e) => {
        e.preventDefault();
        nav(text.trim() ? `/generate?${new URLSearchParams({ p: text.trim(), n: '500' })}` : '/generate');
      }}
    >
      <label htmlFor="home-gen" className="flex shrink-0 items-center gap-2 text-[15px] font-extrabold">
        <Sparkles className="h-5 w-5 text-art" /> Playlist generator
      </label>
      <input
        id="home-gen"
        value={text}
        maxLength={300}
        onChange={(e) => setText(e.target.value)}
        placeholder="Describe 500 to 1,000 songs: late night drive, synthwave and city pop"
        className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]"
      />
      <button type="submit" className="shrink-0 rounded-full bg-accent px-6 py-3 text-sm font-extrabold text-white transition hover:brightness-110">
        Generate
      </button>
    </form>
  );
}

/** Playlists generated on the spot: from what you play, from one song, or from a mood. */
function MadeForYou({ chips }: { chips: { title: string; params: string }[] }) {
  // Subscribing to both lists keeps the cards current as songs are played and liked.
  useStore(library, (s) => s.history);
  useStore(library, (s) => s.likes);
  const from = seeds(3);
  const link = (kind: string, o: Record<string, string>) => `/mix/${kind}?${new URLSearchParams(o)}`;
  const cards = [
    ...(from.length ? [{ to: '/mix/daily', title: 'Your mix', sub: `Built around ${from.map((t) => t.artist.split(',')[0]).join(', ')}`, thumbs: from.map((t) => t.thumb) }] : []),
    ...from.slice(0, 2).map((t) => ({ to: link('song', { s: t.videoId, t: t.title, a: t.artist }), title: `Because you played ${t.title}`, sub: 'Song radio', thumbs: [t.thumb] })),
    ...chips.slice(0, 6).map((c) => ({ to: link('mood', { s: c.params, t: c.title }), title: `${c.title} mix`, sub: 'From this genre’s charts', thumbs: [] as string[] })),
  ];
  if (!cards.length) return null;
  return (
    <section className="rise">
      <ShelfHeader title="Made for you" strapline={from.length ? 'From what you play' : 'Play a few songs and a mix built around them appears here'} />
      <Scroller>
        {cards.map((c, i) => (
          <Link key={c.to} to={c.to} className="dark-scope group relative flex aspect-[5/4] w-[58vw] max-w-[15rem] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-[26px] p-4" style={{ background: `linear-gradient(${140 + i * 37}deg, color-mix(in srgb, var(--art-${(i % 3) + 1}) 62%, #000), color-mix(in srgb, var(--art-${((i + 1) % 3) + 1}) 22%, #0b0b0d))` }}>
            {c.thumbs.filter(Boolean).length > 0 && (
              <span className="absolute inset-0 flex">
                {c.thumbs.filter(Boolean).map((t) => (
                  <img referrerPolicy="no-referrer" key={t} src={t} alt="" loading="lazy" className="h-full min-w-0 flex-1 object-cover transition duration-700 group-hover:scale-105" />
                ))}
              </span>
            )}
            <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
            <Sparkles className="absolute right-4 top-4 h-5 w-5 text-white/80" />
            <span className="relative line-clamp-2 font-display text-xl font-extrabold leading-tight tracking-tight">{c.title}</span>
            <span className="relative truncate text-[13px] font-semibold text-white/75">{c.sub}</span>
          </Link>
        ))}
      </Scroller>
    </section>
  );
}

/** What the people you follow are playing, for those who share it. */
function Friends() {
  const { data } = useAsync(() => api<{ friends: { id: string; name: string; sharing: boolean; last: PlayedRow | null }[] }>('/api/social?action=me'), []);
  if (!data?.friends.length) return null;
  return (
    <section className="rise">
      <ShelfHeader title="Friends" strapline="What they’re playing" />
      <Scroller>
        {data.friends.map((f) => (
          <Link key={f.id} to={`/u/${f.id}`} className="glass-soft flex w-[78vw] max-w-[20rem] shrink-0 snap-start items-center gap-3 rounded-3xl p-3 transition hover:bg-white/[0.12]">
            {f.last?.thumb ? (
              <img referrerPolicy="no-referrer" src={f.last.thumb} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
            ) : (
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-accent font-display text-xl font-extrabold text-white">{f.name.slice(0, 1).toUpperCase()}</span>
            )}
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[15px] font-bold">
                <span className="truncate">{f.name}</span>
                {f.last && isLive(f.last) && <span className="shrink-0 rounded-full bg-lime px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-black">Now</span>}
              </span>
              <span className="block truncate text-[13px] text-dim">{!f.sharing ? 'Not sharing right now' : f.last ? `${f.last.title} · ${f.last.artist}` : 'Nothing played yet'}</span>
              {f.last && !isLive(f.last) && <span className="block text-xs text-faint">{ago(f.last.played_at)}</span>}
            </span>
          </Link>
        ))}
      </Scroller>
    </section>
  );
}

function Community() {
  const { data, loading, error, reload } = useAsync(() => api<PlaylistSummary[]>('/api/playlists?scope=community'), []);
  if (loading) return <ShelfSkeleton />;
  if (error) return <ErrorBox message={`Community playlists couldn’t be loaded: ${error}`} onRetry={reload} />;
  if (!data?.length) return null;
  return (
    <section className="rise">
      <ShelfHeader title="From the community" strapline="Playlists made here" />
      <Scroller>
        {data.map((p) => (
          <Link key={p.id} to={`/library/playlist/${p.id}`} className="group block w-40 shrink-0 snap-start sm:w-48">
            <PlaylistCover cover={p.cover_url} thumbs={p.thumbs} className="transition duration-500 group-hover:brightness-110" />
            <p className="mt-3 line-clamp-2 text-[15px] font-bold leading-snug">{p.title}</p>
            <p className="mt-0.5 truncate text-[13px] text-dim">
              {p.owner_name || 'Listener'} · {p.track_count} songs
            </p>
          </Link>
        ))}
      </Scroller>
    </section>
  );
}

/** What the artists you follow have brought out this year and last (see lib/follows). */
function FollowShelf() {
  const list = useStore(follows, (s) => s.list);
  const { data } = useAsync(() => (list.length ? newReleases(list) : Promise.resolve([])), [list.map((a) => a.id).join('|')]);
  if (!data?.length) return null;
  return <ShelfRow shelf={{ title: 'New from artists you follow', strapline: 'Following', items: data }} />;
}

/** More like the last song this device played: the catalogue's own "goes with this" list for it. */
function BecauseShelf() {
  // The song is taken once, when the page is opened, so the row doesn't change under a finger as songs go by.
  const [seed] = useState(() => plus.get().log.find((p) => /^(ak|sc):/.test(p.id)) || null);
  const { data } = useAsync(() => (seed ? cat.next({ videoId: seed.id, title: seed.title, artist: seed.artist }) : Promise.resolve(null)), [seed?.id]);
  const items = (data?.tracks ?? []).filter((t) => t.videoId !== seed?.id).slice(0, 16).map((t) => ({ ...t, type: 'song' as const, id: t.videoId }));
  if (!seed || items.length < 4) return null;
  return <ShelfRow shelf={{ title: `Because you played ${seed.title}`, strapline: 'More like it', items }} />;
}

export default function Home() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => cat.home(), []);
  const history = useStore(library, (s) => s.history);

  const shelves = data?.shelves ?? [];
  const songsAt = shelves.findIndex((s) => s.items.length > 4 && s.items.every((i) => i.type === 'song'));
  const lead = songsAt >= 0 ? shelves[songsAt] : null;
  const artists = shelves.find((s) => s.items.length > 0 && s.items.every((i) => i.type === 'artist'))?.items ?? [];
  const rest = shelves.filter((_, i) => i !== songsAt);
  // What you played last leads the page; until there is any, the catalogue's quick picks stand in.
  const recent: Shelf | null = history.length ? { title: 'Recents', items: history.slice(0, 16).map((t) => ({ ...t, type: 'song' as const, id: t.videoId })) } : null;
  const year = String(new Date().getFullYear()).slice(2);
  // For the picture at the top of the page: the catalogue's own songs, for someone who has played nothing yet.
  const picks = useMemo(() => (lead?.items || []).filter((i) => i.type === 'song' && i.videoId).slice(0, 24).map(toTrack), [lead]);

  return (
    <>
      <HomeIntro />
      <HomeHero history={history} picks={picks}>
        <TopBar
          title="Home"
          lead={
            <>
              <Logo mark />
              <Link to="/replay" aria-label={`Replay ’${year}`} className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#2aa39b] px-3.5 py-1.5 text-[15px] font-extrabold tracking-wide text-white transition hover:brightness-110 max-[430px]:px-2.5">
                {/* On a narrow phone the year alone: the switch to Pleetube shares this row. */}
                <span className="max-[430px]:hidden">REPLAY</span>’{year} <Play className="h-3.5 w-3.5 max-[400px]:hidden" fill="currentColor" />
              </Link>
            </>
          }
        />
      </HomeHero>

      <div className="space-y-11">
        <TopPicks artists={artists} />
        {recent ? <ShelfRow shelf={recent} index={1} rows /> : lead ? <ShelfRow shelf={{ ...lead, title: 'Quick picks' }} index={1} /> : null}
        <FindYourMood />
        {data?.chips.length ? <Moods chips={data.chips} /> : null}
        <MadeForYou chips={data?.chips ?? []} />
        <BecauseShelf />
        <FollowShelf />
        <GeneratorBox />
        <NewsShelf />
        {user && <Friends />}

        {loading ? (
          <ShelfSkeleton rows={3} />
        ) : error ? (
          <ErrorBox message={`The home feed couldn’t be loaded: ${error}`} onRetry={reload} />
        ) : (
          <>
            {recent && lead && <ShelfRow shelf={{ ...lead, title: 'Quick picks' }} index={2} />}
            <Community />
            {rest.map((s, i) => (
              <ShelfRow key={`${s.title}-${i}`} shelf={s} index={i + 3} />
            ))}
            {!shelves.length && <ErrorBox message="The catalogue returned nothing right now." onRetry={reload} />}
          </>
        )}
      </div>
    </>
  );
}
