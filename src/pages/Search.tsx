import { forgetSearch, more, rememberSearch, searches } from '../lib/moreStore';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { mentions, parseQuery } from '../lib/smart';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpLeft, BookOpen, ExternalLink, Globe, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import { cat } from '../lib/api';
import { searchSource, sourceInfo, sourcePrefs, sourcesOn, useSources, webFind, type SearchBy } from '../lib/sources';
import { findArticles } from '../lib/wiki';
import { settings, useStore } from '../lib/store';
import { SourceLogo, useChooseSource } from '../components/SourcePicker';
import { toTrack, type Item, type Shelf } from '../lib/types';
import { ItemCard, Scroller, ShelfHeader, TrackRow, hrefFor, playFrom } from '../components/Cards';
import { Chip, Empty, ErrorBox, TopBar, useAsync, useDebounced } from '../components/ui';

const FILTERS = [
  ['', 'All'],
  ['songs', 'Songs'],
  ['videos', 'Videos'],
  ['albums', 'Albums'],
  ['artists', 'Artists'],
  ['playlists', 'Playlists'],
] as const;

/** What to match the words against. Lyric lines and playlists are matched through the main catalogue. */
const BY: [SearchBy, string, string][] = [
  ['', 'All', 'Songs, artists, albums, playlists'],
  ['songs', 'Title', 'A song title'],
  ['artists', 'Artist', 'An artist’s name'],
  ['albums', 'Album', 'An album title'],
  ['genre', 'Genre', 'A genre, like afrobeats, r&b or lo-fi'],
  ['lyrics', 'Lyrics', 'A line you remember from the song'],
  ['playlists', 'Playlists', 'A playlist'],
];

function TopResult({ item, siblings }: { item: Item; siblings: Item[] }) {
  const href = hrefFor(item);
  const body = (
    <>
      <img referrerPolicy="no-referrer" src={item.thumb} alt="" className={`h-28 w-28 shrink-0 object-cover sm:h-36 sm:w-36 ${item.type === 'artist' ? 'rounded-full' : 'rounded-2xl'}`} />
      <span className="min-w-0">
        <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-accent">Top result · {item.type}</span>
        <span className="mt-1 line-clamp-2 block font-display text-3xl font-extrabold leading-none tracking-tight sm:text-4xl">{item.title}</span>
        <span className="mt-2 block truncate text-[15px] font-semibold text-dim">{item.videoId ? item.artist : item.subtitle}</span>
      </span>
    </>
  );
  const cls = 'glass-soft flex w-full items-center gap-5 rounded-[28px] p-4 text-left transition hover:bg-white/[0.11] sm:p-5';
  return href ? (
    <Link to={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button onClick={() => playFrom(siblings, item)} className={cls}>
      {body}
    </button>
  );
}

function Results({ sections, filter, onFilter, full, onSource }: { sections: Shelf[]; filter: string; onFilter: (f: string) => void; full?: boolean; onSource?: (name: string) => void }) {
  if (!sections.some((s) => s.items.length)) {
    return (
      <Empty icon={<SearchIcon className="h-6 w-6" />} title="Nothing matched">
        Check the spelling, or try the artist’s name with the song title.
      </Empty>
    );
  }
  return (
    <div className="space-y-10">
      {sections.map((s, si) => {
        const playable = s.items.filter((i) => i.videoId);
        const tracks = playable.map(toTrack);
        if (s.title === 'Top result' && s.items[0]) {
          const rest = s.items.slice(1).filter((i) => i.videoId);
          const all = [s.items[0], ...rest].filter((i) => i.videoId);
          const q = all.map(toTrack);
          return (
            <section key={si} className="rise grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
              <TopResult item={s.items[0]} siblings={all} />
              <div>
                {rest.map((i) => (
                  <TrackRow key={i.id} track={toTrack(i)} queue={q} showAlbum />
                ))}
              </div>
            </section>
          );
        }
        const listLike = playable.length === s.items.length;
        const filterId = s.title.toLowerCase();
        // `full`: a single source, where each section is already the whole answer.
        const shown = filter || full ? s.items : s.items.slice(0, listLike ? 5 : 20);
        return (
          <section key={si} className="rise" style={{ ['--i' as string]: si }}>
            {!filter && (
              <ShelfHeader
                title={s.title}
                strapline={s.strapline}
                action={
                  !full && FILTERS.some(([id]) => id === filterId) ? (
                    <button onClick={() => onFilter(filterId)} className="glass-soft shrink-0 rounded-full px-4 py-2 text-sm font-bold transition hover:bg-white/[0.14]">
                      Show all
                    </button>
                  ) : onSource && sourcesOn().some((x) => x.name === s.title) ? (
                    <button onClick={() => onSource(s.title)} className="glass-soft shrink-0 rounded-full px-4 py-2 text-sm font-bold transition hover:bg-white/[0.14]">
                      Show all
                    </button>
                  ) : undefined
                }
              />
            )}
            {listLike ? (
              <div className={filter || full ? 'grid gap-x-6 lg:grid-cols-2' : ''}>
                {shown.map((i) => (
                  <TrackRow key={i.id} track={toTrack(i)} queue={tracks} showAlbum />
                ))}
              </div>
            ) : filter ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 [&>*]:!w-full">
                {shown.map((i) => (
                  <ItemCard key={i.id} item={i} siblings={s.items} />
                ))}
              </div>
            ) : (
              <Scroller>
                {shown.map((i) => (
                  <ItemCard key={i.id} item={i} siblings={s.items} />
                ))}
              </Scroller>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * Around the web: for what was searched for, the song it names with links to where that song plays whole outside
 * this app, and what Wikipedia has written about it. Each half is left out when there is nothing for it.
 */
function AroundTheWeb({ q }: { q: string }) {
  const web = useAsync(() => webFind(q), [q]);
  const read = useAsync(() => findArticles(q).catch(() => []), [q]);
  const song = web.data?.song;
  const links = web.data?.links ?? [];
  const exact = links.filter((l) => l.exact);
  const articles = read.data ?? [];
  if (web.loading && read.loading)
    return (
      <section className="mt-12" aria-busy="true" aria-label="Looking around the web">
        <div className="skeleton mb-4 h-7 w-48 rounded-lg" />
        <div className="skeleton h-28 rounded-3xl" />
      </section>
    );
  if (!links.length && !articles.length) return null;
  const pill = 'flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition';
  return (
    <section className="rise mt-12">
      <ShelfHeader title="Around the web" strapline="Outside the app" />
      {links.length > 0 && (
        <div className="glass-soft rounded-[28px] p-4 sm:p-5">
          <div className="flex items-center gap-4">
            {song?.thumb ? <img referrerPolicy="no-referrer" src={song.thumb} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover" /> : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/10"><Globe className="h-6 w-6 text-dim" /></span>}
            <div className="min-w-0">
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-dim">{exact.length ? 'Plays whole, outside the app' : 'Look for it outside the app'}</p>
              <p className="truncate text-[17px] font-extrabold leading-snug">{song ? song.title : `“${q}”`}</p>
              {song && <p className="truncate text-[14px] text-dim">{song.artist}{song.album ? ` · ${song.album}` : ''}</p>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {links.map((l) => (
              <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className={`${pill} ${l.exact ? 'bg-white text-black hover:bg-white/85' : 'bg-white/10 hover:bg-white/20'}`} title={l.exact ? `Opens this song on ${l.name}` : `Opens ${l.name}’s own search for it`}>
                {l.exact ? <ExternalLink className="h-4 w-4" /> : <SearchIcon className="h-4 w-4" />}
                {l.exact ? l.name : `Search ${l.name}`}
              </a>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-faint">
            {song
              ? exact.length
                ? 'The white buttons open this very recording, matched by title, artist and length, on services that play whole songs to anyone. '
                : 'This recording wasn’t found on the services that play whole songs to anyone, so these open their own searches for it. '
              : 'No one song matches these words, so these open each service’s own search. '}
            Services that only give visitors a 30-second sample (Spotify, Apple Music, Deezer, Amazon Music, Tidal) are left out. Found by searching and matching, not by an AI model.
          </p>
        </div>
      )}
      {articles.length > 0 && (
        <ul className={`grid gap-3 lg:grid-cols-3 ${links.length ? 'mt-4' : ''}`}>
          {articles.map((a) => (
            <li key={a.url}>
              <a href={a.url} target="_blank" rel="noopener noreferrer" className="glass-soft flex h-full gap-3 rounded-3xl p-4 transition hover:bg-white/[0.12]">
                {a.thumb ? <img referrerPolicy="no-referrer" src={a.thumb} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-white/10"><BookOpen className="h-5 w-5 text-dim" /></span>}
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-extrabold">{a.title}</span>
                  {a.description && <span className="block truncate text-xs font-semibold text-dim">{a.description.charAt(0).toUpperCase() + a.description.slice(1)}</span>}
                  <span className="mt-1 line-clamp-3 block text-[13px] leading-snug text-dim">{a.extract}</span>
                  <span className="mt-1.5 flex items-center gap-1 text-xs font-bold text-fg">
                    <BookOpen className="h-3.5 w-3.5" /> Wikipedia
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Search() {
  const feelLab = useStore(settings, (x) => x.labs.feel);
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '';
  const filter = (BY.some(([id]) => id === sp.get('f')) ? sp.get('f') : '') as SearchBy;
  const [text, setText] = useState(q);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const typed = useDebounced(text.trim(), 180);

  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (!q) input.current?.focus();
  }, [q]);

  const source = useStore(sourcePrefs, (s) => s.search);
  const choose = useChooseSource();
  // Lyric lines are matched through the main catalogue, whichever source is chosen; playlists only exist there.
  const from = filter === 'lyrics' || filter === 'playlists' ? 'ak' : source;
  const by: SearchBy = (BY.some(([id]) => id === filter) ? filter : '') as SearchBy;
  const ytType = from === 'ak' && by !== 'genre' && by !== 'lyrics' ? by : '';
  // "hip hop NOT drake" or "hip hop -drake": the words after NOT (or a minus) are left out of what comes back.
  const asked = parseQuery(q);
  const results = useAsync(
    () =>
      q
        ? searchSource(from, asked.text || q, by).then((r) => (asked.not.length ? { ...r, sections: r.sections.map((sec) => ({ ...sec, items: sec.items.filter((i) => !mentions(i, asked.not)) })).filter((sec) => sec.items.length) } : r))
        : Promise.resolve(null),
    [q, by, from],
  );
  const sources = useSources();
  const recent = useStore(searches, (x) => x.list);
  const keepHistory = useStore(more, (x) => x.searchHistory);
  const where = from === 'auto' ? 'every source' : sourceInfo(from).name;
  const hint = BY.find(([id]) => id === by)![2];
  const suggest = useAsync(
    () => (typed.length >= 2 && typed !== q && (from === 'ak' || from === 'auto') && by !== 'genre' && by !== 'lyrics' ? cat.suggest(typed) : Promise.resolve({ suggestions: [] as string[] })),
    [typed, q, from, by],
  );
  const moods = useAsync(() => cat.explore(), []);

  // The chosen "search by" lives in the address, which React updates a beat later; this keeps a quick tap-then-Enter from using the old one.
  const chosen = useRef<string>(filter);
  useEffect(() => {
    chosen.current = filter;
  }, [filter]);
  const go = (query: string, f: string = chosen.current) => {
    chosen.current = f;
    const v = query.trim();
    if (!v) return setSp(f ? { f } : {});
    rememberSearch(v);
    setSp(f ? { q: v, f } : { q: v });
    setFocused(false);
    input.current?.blur();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(text);
  };
  const showSuggest = focused && !!suggest.data?.suggestions.length && typed !== q;

  return (
    <>
      <TopBar kicker={`Searching ${where}${by ? ` by ${BY.find(([id]) => id === by)![1].toLowerCase()}` : ''}`} title="Search" />
      <form onSubmit={submit} role="search" className="relative mb-5">
        <label htmlFor="q" className="sr-only">
          Search songs, artists, albums and playlists
        </label>
        <SearchIcon className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input
          id="q"
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          placeholder={hint}
          autoComplete="off"
          enterKeyHint="search"
          className="glass-soft h-14 w-full rounded-full pl-14 pr-14 text-[17px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText('');
              setSp(filter ? { f: filter } : {});
              input.current?.focus();
            }}
            className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg"
          >
            <X className="h-5 w-5" />
          </button>
        )}
        {showSuggest && (
          <ul className="glass absolute inset-x-0 top-[calc(100%+0.5rem)] z-30 overflow-hidden rounded-3xl p-1.5" role="listbox" aria-label="Suggestions">
            {suggest.data!.suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setText(s);
                    go(s);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-[15px] font-semibold transition hover:bg-white/10"
                >
                  <SearchIcon className="h-4 w-4 shrink-0 text-dim" />
                  <span className="min-w-0 flex-1 truncate">{s}</span>
                  <ArrowUpLeft className="h-4 w-4 shrink-0 text-faint" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="toolbar" aria-label="Source">
        {sources.map((x) => (
          <Chip key={x.id} active={source === x.id} onClick={() => choose(x.id)}>
            <span className="flex items-center gap-2">
              <SourceLogo id={x.id} className="h-[18px] w-[18px]" />
              {x.name}
            </span>
          </Chip>
        ))}
        <Chip active={source === 'auto'} onClick={() => choose('auto')}>
          All
        </Chip>
      </div>

      <div className="no-scrollbar -mx-4 mb-6 flex items-center gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="toolbar" aria-label="Search by">
        {feelLab && (
          <Link to={`/feel${(text || q).trim() ? `?${new URLSearchParams({ q: (text || q).trim() })}` : ''}`} className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-bold text-white">
            <Sparkles className="h-4 w-4" /> By feel
          </Link>
        )}
        <span className="shrink-0 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Search by</span>
        {BY.map(([id, label]) => (
          <Chip key={id} active={filter === id} onClick={() => go(text || q, id)}>
            {label}
          </Chip>
        ))}
      </div>
      {(filter === 'lyrics' || filter === 'playlists') && (source !== 'ak' && source !== 'auto') && <p className="-mt-3 mb-5 text-[13px] font-semibold text-dim">{filter === 'lyrics' ? 'Lyric lines' : 'Playlists'} are matched through the main catalogue, Audiomack, whichever source is chosen.</p>}

      {q && asked.not.length > 0 && (
        <p className="-mt-2 mb-5 text-[13px] font-semibold text-dim" role="status">
          Leaving out anything that mentions {asked.not.map((w) => `“${w}”`).join(' or ')}.
        </p>
      )}
      {!q && <p className="-mt-2 mb-5 text-[13px] text-dim">To leave something out, add NOT or a minus before it: “hip hop NOT drake”, or “jazz -"kenny g"”.</p>}
      {q ? (
        <>
          {results.loading ? (
            <div className="space-y-2" aria-busy="true" aria-label="Searching">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-2 py-2">
                  <div className="skeleton h-12 w-12 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton h-4 w-2/5 rounded" />
                    <div className="skeleton h-3 w-1/4 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : results.error ? (
            <ErrorBox message={from === 'auto' || from === 'ak' ? `Search failed: ${results.error}` : results.error} onRetry={results.reload} />
          ) : (
            <>
              {!!results.data?.failed.length && (
                <p className="mb-5 rounded-2xl bg-amber/10 px-4 py-3 text-[13px] font-semibold text-amber" role="status">
                  Couldn’t search {results.data.failed.map((f) => `${sourceInfo(f.source).name} (${f.message})`).join(', ')}.
                </p>
              )}
              <Results sections={results.data?.sections || []} filter={ytType} onFilter={(f) => go(q, f)} full={(from !== 'ak' && from !== 'auto') || by === 'genre' || by === 'lyrics'} onSource={from === 'auto' ? (name) => choose(sourcesOn().find((x) => name === x.name || name === `Artists on ${x.name}`)?.id ?? 'auto') : undefined} />
            </>
          )}
          {/* Searching by genre or by a line of lyrics names no one song to look for. */}
          {by !== 'genre' && by !== 'lyrics' && <AroundTheWeb q={asked.text || q} />}
        </>
      ) : from !== 'ak' && from !== 'auto' ? (
        <Empty icon={<SearchIcon className="h-6 w-6" />} title={`Search ${where}`}>
          {sourceInfo(from).about}.
        </Empty>
      ) : (
        <section>
          {keepHistory && recent.length > 0 && (
            <div className="mb-7">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-2xl font-extrabold tracking-tight">Recent searches</h2>
                <button onClick={() => forgetSearch()} className="rounded-full px-3 py-1.5 text-[13px] font-bold text-dim hover:bg-white/10">
                  Clear
                </button>
              </div>
              <ul className="flex flex-wrap gap-2" aria-label="Recent searches">
                {recent.map((r) => (
                  <li key={r} className="flex items-center overflow-hidden rounded-full bg-white/[0.08]">
                    <button onClick={() => go(r)} className="max-w-[14rem] truncate py-2 pl-4 pr-2 text-[14px] font-semibold hover:text-white">
                      {r}
                    </button>
                    <button onClick={() => forgetSearch(r)} aria-label={`Forget “${r}”`} className="py-2 pl-1 pr-3 text-dim hover:text-white">
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight">Browse by genre</h2>
          {moods.loading ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="skeleton h-14 rounded-2xl" />
              ))}
            </div>
          ) : moods.error ? (
            <ErrorBox message={`The genres couldn’t be loaded: ${moods.error}`} onRetry={moods.reload} />
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {moods.data?.moods.slice(0, 25).map((m) => (
                <Link
                  key={m.params}
                  to={`/mood/${encodeURIComponent(m.params)}`}
                  className="glass-soft relative overflow-hidden rounded-2xl py-4 pl-5 pr-3 text-[15px] font-extrabold transition hover:bg-white/[0.13]"
                >
                  <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: m.color || 'var(--color-accent)' }} />
                  {m.title}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
