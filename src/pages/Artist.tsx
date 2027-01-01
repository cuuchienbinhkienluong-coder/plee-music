import { getArtistLoop } from '../lib/canvas';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, Crown, Disc3, ExternalLink, Play, Shuffle, Swords, UserCheck, UserPlus } from 'lucide-react';
import { follows, toggleFollow } from '../lib/follows';
import { cat } from '../lib/api';
import { getSignature, type Signature } from '../lib/signature';
import { sizedThumb, type Item, type Shelf, type Track } from '../lib/types';
import { eff, settings, toast, useStore } from '../lib/store';
import { engine } from '../lib/engine';
import { toTrack } from '../lib/types';
import { ShelfHeader, ShelfRow, TrackRow } from '../components/Cards';
import { ErrorBox, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';
import { SourceLogo } from '../components/SourcePicker';

/** The artist's name as Apple Music draws it: their logo when they have one, plain type when they don't. */
function ArtistMark({ name }: { name: string }) {
  // undefined: still asking. null: no logo, or it didn't load.
  const [logo, setLogo] = useState<Signature | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setLogo(undefined);
    // Don't hold the name back for long on a slow connection.
    const giveUp = window.setTimeout(() => alive && setLogo((l) => (l === undefined ? null : l)), 1800);
    getSignature(name).then(
      (r) => alive && setLogo(r?.kind === 'logo' ? r : null),
      () => alive && setLogo(null),
    );
    return () => {
      alive = false;
      clearTimeout(giveUp);
    };
  }, [name]);
  return (
    <div className="artist-mark">
      {logo ? (
        <>
          <h1 className="sr-only">{name}</h1>
          <img referrerPolicy="no-referrer" src={logo.url} alt="" draggable={false} title={`${name}’s logo, from ${logo.source}`} onError={() => setLogo(null)} />
        </>
      ) : logo === null ? (
        <h1 className="text-center font-display text-5xl font-extrabold leading-[0.95] tracking-tighter sm:text-7xl">{name}</h1>
      ) : (
        <h1 className="sr-only">{name}</h1>
      )}
    </div>
  );
}

const yearOf = (i: Item) => Number(/\b(19|20)\d{2}\b/.exec(i.subtitle || '')?.[0]) || 0;

/** The newest album or single, as a card under the controls. */
function LatestRelease({ item, kind }: { item: Item; kind: string }) {
  const [busy, setBusy] = useState(false);
  const play = async () => {
    setBusy(true);
    try {
      const album = await cat.collection(item.id);
      if (album.tracks.length) engine.playQueue(album.tracks.map(toTrack), 0);
      else toast('Nothing on this release can be played');
    } catch (err) {
      toast(`Couldn’t play it: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  const year = yearOf(item);
  return (
    <section className="rise glass-soft relative flex items-center gap-4 rounded-[28px] p-3.5 pr-4">
      <Link to={`/album/${item.id}`} className="flex min-w-0 flex-1 items-center gap-4 after:absolute after:inset-0 after:rounded-[28px]">
        <img referrerPolicy="no-referrer" src={sizedThumb(item.thumb, 300)} alt="" loading="lazy" className="h-[5.25rem] w-[5.25rem] shrink-0 rounded-2xl object-cover" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] text-dim">
            {kind}
            {year ? ` • ${year}` : ''}
          </span>
          <span className="block truncate text-[1.15rem] font-bold leading-snug">{item.title}</span>
          <span className="block truncate text-[15px] text-dim">Latest release</span>
        </span>
      </Link>
      <button onClick={() => void play()} disabled={busy} aria-label={`Play ${item.title}`} className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/[0.12] transition hover:bg-white/20 disabled:opacity-60">
        <Play className="h-[18px] w-[18px] translate-x-px" fill="currentColor" />
      </button>
    </section>
  );
}

/**
 * The artist's looping video, over the photo at the top of the page: muted, playing round and round. It fades in once
 * it is really playing, and rests while the page is out of sight. Nothing shows when the artist has none.
 */
function ArtistLoop({ name }: { name: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const on = useStore(settings, (s) => eff(s).canvas && !eff(s).reduceMotion);
  const [loop, setLoop] = useState<{ url: string; of: 'artist' | 'album'; album?: string } | null>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoop(null);
    setLive(false);
    if (on) void getArtistLoop(name).then((l) => alive && setLoop(l));
    return () => {
      alive = false;
    };
  }, [name, on]);
  useEffect(() => {
    const v = ref.current;
    if (!v || !loop) return;
    let gone = false;
    let teardown = () => {};
    // The clip is an HLS stream: hls.js plays it wherever the browser can; Safari on iPhone plays HLS by itself.
    void import('hls.js').then(({ default: Hls }) => {
      if (gone) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ maxBufferLength: 10, maxMaxBufferLength: 20 });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          hls.destroy();
          setLive(false);
        });
        hls.loadSource(loop.url);
        hls.attachMedia(v);
        teardown = () => hls.destroy();
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = loop.url;
    });
    const sync = () => (document.hidden ? v.pause() : void v.play().catch(() => {}));
    v.addEventListener('canplay', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      gone = true;
      teardown();
      v.removeEventListener('canplay', sync);
      document.removeEventListener('visibilitychange', sync);
      v.removeAttribute('src');
      v.load();
    };
  }, [loop]);
  if (!loop) return null;
  return (
    <video
      ref={ref}
      className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ${live ? 'opacity-100' : 'opacity-0'}`}
      muted
      loop
      autoPlay
      playsInline
      disablePictureInPicture
      preload="auto"
      tabIndex={-1}
      aria-label={loop.of === 'artist' ? `A looping video of ${name}` : `The moving cover of ${loop.album || 'an album'} by ${name}`}
      onPlaying={() => setLive(true)}
      onError={() => setLive(false)}
      onEmptied={() => setLive(false)}
    />
  );
}

export default function ArtistPage() {
  const bsidesLab = useStore(settings, (x) => x.labs.bsides);
  const { id = '' } = useParams();
  const following = useStore(follows, (s) => s.list.some((a) => a.id === id));
  const { data, loading, error, reload } = useAsync(() => cat.artist(id), [id]);
  const [more, setMore] = useState(false);

  if (loading)
    return (
      <>
        <div className="skeleton mb-8 h-64 rounded-[32px] sm:h-80" />
        <ShelfSkeleton rows={2} />
      </>
    );
  if (error || !data)
    return (
      <>
        <TopBar title="Artist" />
        <ErrorBox message={`This artist couldn’t be loaded: ${error}`} onRetry={reload} />
      </>
    );

  const songs = data.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'song'));
  const tracks = (songs?.items || []).filter((i) => i.videoId).map(toTrack);
  const others = data.shelves.filter((s) => s !== songs);
  // Albums and singles both come newest first; the latest release is whichever of the two leads.
  const firstOf = (title: string) => data.shelves.find((s) => s.title === title)?.items.find((i) => i.type === 'album');
  const album = firstOf('Albums');
  const single = firstOf('Singles & EPs');
  const latest = album && single ? (yearOf(single) > yearOf(album) ? single : album) : album || single;
  const round = 'glass grid h-[3.4rem] w-[3.4rem] place-items-center rounded-full transition hover:bg-white/15 disabled:opacity-50';

  return (
    <>
      {/* Words and logo sit on the photo, so this block keeps the dark palette in the light theme too. */}
      <header className="dark-scope relative -mx-4 -mt-5 mb-6 overflow-hidden rounded-b-[36px] bg-black sm:-mx-6 lg:mx-0 lg:mt-0 lg:rounded-[36px]">
        <div className="artist-hero">
          {data.thumb && <img referrerPolicy="no-referrer" src={data.thumb} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />}
          <ArtistLoop name={data.name} />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/5" />
          <div className="absolute inset-x-5 bottom-7 sm:inset-x-8">
            <ArtistMark name={data.name} />
            {(data.subscribers || data.verified) && (
              <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[13px] font-semibold text-white/65">
                {data.verified && <BadgeCheck className="h-4 w-4 text-white/85" aria-label={`Verified on ${data.source}`} />}
                {data.subscribers ? `${data.subscribers} fans` : `Verified on ${data.source}`}
              </p>
            )}
            <div className="mt-5 flex items-center justify-center gap-7">
              <button
                onClick={() => {
                  if (!engine.getState().shuffle) engine.toggleShuffle();
                  engine.playQueue(tracks, Math.floor(Math.random() * tracks.length));
                }}
                disabled={!tracks.length}
                aria-label={`Shuffle ${data.name}`}
                title="Shuffle"
                className={round}
              >
                <Shuffle className="h-[22px] w-[22px]" />
              </button>
              <button
                onClick={() => engine.playQueue(tracks, 0)}
                disabled={!tracks.length}
                aria-label={`Play ${data.name}`}
                title="Play"
                className="grid h-[4.75rem] w-[4.75rem] place-items-center rounded-full bg-white text-black shadow-xl transition hover:scale-[1.04] active:scale-95 disabled:opacity-50"
              >
                <Play className="h-8 w-8 translate-x-0.5" fill="currentColor" />
              </button>
              <button
                onClick={() => toast(toggleFollow({ id, name: data.name, thumb: data.avatar || data.thumb }) ? `You follow ${data.name}: what they bring out shows on the Home page` : `You no longer follow ${data.name}`, 'ok')}
                aria-pressed={following}
                aria-label={following ? `Stop following ${data.name}` : `Follow ${data.name}`}
                title={following ? 'Following' : 'Follow'}
                className={`${round} ${following ? '!bg-white !text-black' : ''}`}
              >
                {following ? <UserCheck className="h-[22px] w-[22px]" /> : <UserPlus className="h-[22px] w-[22px]" />}
              </button>
              <Link to={`/versus?kind=artist&q=${encodeURIComponent(data.name)}`} aria-label={`Put ${data.name} in a Versus battle`} title="Versus" className={round}>
                <Swords className="h-[22px] w-[22px]" />
              </Link>
            </div>
            <div className="mt-4 flex justify-center">
              <Link to={`/guess?${new URLSearchParams({ fan: id || data.id, n: data.name })}`} className="glass flex items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-bold transition hover:bg-white/15">
                <Crown className="h-4 w-4" /> Are you a die-hard fan? Guess the Song
              </Link>
            </div>
          </div>
        </div>
      </header>

      <div className="space-y-11">
        {latest && <LatestRelease item={latest} kind={latest === single ? 'Single' : 'Album'} />}
        {tracks.length > 0 && (
          <section className="rise">
            <ShelfHeader title={songs?.title || 'Top songs'} />
            <div className="grid gap-x-6 lg:grid-cols-2">
              {tracks.map((t, i) => (
                <TrackRow key={t.videoId} track={t} queue={tracks} index={i} number={i + 1} showAlbum />
              ))}
            </div>
          </section>
        )}
        {bsidesLab && <BSides name={data.name} hits={tracks} shelves={data.shelves} />}
        {others.map((s, i) => (
          <ShelfRow key={`${s.title}-${i}`} shelf={s} index={i + 1} />
        ))}
        {(data.description || !!data.facts?.length) && (
          <section className="rise">
            <ShelfHeader title="About" />
            <div className="max-w-3xl">
            {data.source && (
              <p className="mb-3 flex items-center gap-2 text-[13px] font-bold text-dim">
                <SourceLogo id="ak" className="h-4 w-4" />
                From {data.name}’s {data.source} profile
                {data.verified && (
                  <span className="flex items-center gap-1 text-fg">
                    <BadgeCheck className="h-4 w-4" /> Verified
                  </span>
                )}
              </p>
            )}
            {!!data.facts?.length && (
              <dl className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {data.facts.map(([label, value]) => (
                  <div key={label} className="glass-soft rounded-2xl px-4 py-3">
                    <dt className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-dim">{label}</dt>
                    <dd className="mt-0.5 truncate text-[15px] font-bold" title={value}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {data.description && (
              <>
                <p className={`whitespace-pre-line break-words text-[15px] leading-relaxed text-dim ${more ? '' : 'line-clamp-4'}`}>{data.description}</p>
                {data.description.length > 220 && (
                  <button onClick={() => setMore((m) => !m)} className="mt-2 text-sm font-bold text-fg underline-offset-4 hover:underline">
                    {more ? 'Show less' : 'Read more'}
                  </button>
                )}
              </>
            )}
            {data.url && /^https:\/\//.test(data.url) && (
              <a href={data.url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
                <ExternalLink className="h-4 w-4" /> Open on {data.source}
              </a>
            )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

const plain = (v: string) => v.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * B-sides: the artist beyond the hits. Three lists, none of which repeats a song from "Top songs":
 * singles that are on none of the albums looked at, songs made with other artists, and album tracks.
 * It is worked out when asked for, from the artist's newest albums and singles and a search for their name.
 */
function BSides({ name, hits, shelves }: { name: string; hits: Track[]; shelves: Shelf[] }) {
  const [state, setState] = useState<{ open: boolean; busy: boolean; error: string; lists: { title: string; note: string; tracks: Track[] }[] }>({ open: false, busy: false, error: '', lists: [] });
  useEffect(() => setState({ open: false, busy: false, error: '', lists: [] }), [name]);
  const load = async () => {
    setState((v) => ({ ...v, open: true, busy: true, error: '' }));
    try {
      const of = (title: string, n: number) => (shelves.find((x) => x.title === title)?.items || []).filter((i) => i.type === 'album').slice(0, n);
      const get = (items: Item[]) => Promise.all(items.map((i) => cat.collection(i.id).then((c) => c.tracks as Track[], () => [] as Track[])));
      const [albums, singles, found] = await Promise.all([get(of('Albums', 4)), get(of('Singles & EPs', 8)), cat.search(name, 'songs').catch(() => null)]);
      const known = new Set(hits.map((t) => plain(t.title)));
      const onAlbums = new Set(albums.flat().map((t) => plain(t.title)));
      const seen = new Set<string>();
      const fresh = (list: Track[], keep: (t: Track) => boolean) =>
        list.filter((t) => {
          const k = plain(t.title);
          if (!t.videoId || !k || known.has(k) || seen.has(k) || !keep(t)) return false;
          seen.add(k);
          return true;
        });
      const me = plain(name);
      const searched = ((found?.sections || []).flatMap((x) => x.items).filter((i) => i.type === 'song' && i.videoId) as unknown as Track[]).filter((t) => plain(t.artist).includes(me));
      const withOthers = (t: Track) => plain(t.artist) !== me || /\b(feat|ft|with)\b/i.test(t.title);
      const lists = [
        { title: 'Singles outside the albums', note: 'From the newest singles and EPs; not on any of the albums looked at.', tracks: fresh(singles.flat(), (t) => !onAlbums.has(plain(t.title))).slice(0, 12) },
        { title: 'Collaborations', note: 'Songs credited to more than one artist.', tracks: fresh([...searched, ...singles.flat(), ...albums.flat()], withOthers).slice(0, 12) },
        { title: 'Deeper album tracks', note: 'From the newest albums; not among the top songs.', tracks: fresh(albums.flat(), () => true).slice(0, 14) },
      ].filter((l) => l.tracks.length);
      setState({ open: true, busy: false, error: '', lists });
    } catch (err) {
      setState({ open: true, busy: false, error: (err as Error).message, lists: [] });
    }
  };
  const every = state.lists.flatMap((l) => l.tracks);
  return (
    <section className="rise mb-10" aria-label="B-sides">
      <div className="glass-soft flex flex-wrap items-center gap-3 rounded-[28px] p-4">
        <Disc3 className="h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-extrabold tracking-tight">B-sides</h2>
          <p className="text-[13px] text-dim">Beyond the hits: lesser-known songs, collaborations and singles that aren’t on an album.</p>
        </div>
        {!state.open ? (
          <button onClick={() => void load()} className="h-11 shrink-0 rounded-full bg-accent px-5 text-sm font-extrabold text-white">
            Explore the B-sides
          </button>
        ) : (
          every.length > 0 && (
            <button onClick={() => engine.playQueue(every, 0)} className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-white">
              <Play className="h-4 w-4" fill="currentColor" /> Play all {every.length}
            </button>
          )
        )}
      </div>
      {state.busy && (
        <div className="flex items-center gap-3 px-2 py-6 text-sm font-semibold text-dim" role="status">
          <Spinner className="h-5 w-5" /> Going through the albums and singles…
        </div>
      )}
      {state.error && (
        <div className="mt-3">
          <ErrorBox message={`The B-sides couldn’t be gathered: ${state.error}`} onRetry={() => void load()} />
        </div>
      )}
      {state.open && !state.busy && !state.error && !every.length && <p className="px-2 py-5 text-[15px] text-dim">Nothing beyond the top songs was found for {name}: the catalogue lists no other albums or singles.</p>}
      {state.lists.map((l) => (
        <div key={l.title} className="mt-5">
          <h3 className="px-1 text-[17px] font-extrabold">{l.title}</h3>
          <p className="mb-1 px-1 text-[13px] text-dim">{l.note}</p>
          <div className="grid gap-x-6 lg:grid-cols-2">
            {l.tracks.map((t, i) => (
              <TrackRow key={t.videoId} track={t} queue={l.tracks} index={i} />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
