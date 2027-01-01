import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Download, ListPlus, Mic, Pause, Play, Plus, Rss, Search, Upload } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { episodeTrack, exportOpml, importOpml, keepUp, loadFeed, newEpisodes, playEpisode, podcasts, searchPodcasts, setPlayed, showHref, toggleSubscribe, topPodcasts, type Episode, type Feed, type Listed, type Show } from '../lib/podcasts';
import { toast, useStore } from '../lib/store';
import { fmtTime } from '../lib/types';
import { Empty, ErrorBox, Menu, Spinner, TopBar, useAsync } from '../components/ui';

const country = () => (/-([A-Za-z]{2})\b/.exec(navigator.language || '')?.[1] || 'us').toLowerCase();
const btn = 'flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition disabled:opacity-60';

function ShowCard({ show }: { show: Listed | Show }) {
  return (
    <Link to={showHref(show)} className="group block min-w-0">
      <span className="grid aspect-square place-items-center overflow-hidden rounded-2xl bg-white/[0.07]">
        {show.image ? <img src={show.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition group-hover:scale-[1.03]" /> : <Mic className="h-7 w-7 text-faint" />}
      </span>
      <span className="mt-2 block truncate text-[14px] font-bold leading-tight">{show.title}</span>
      <span className="block truncate text-[12px] text-dim">{show.author}</span>
    </Link>
  );
}
const grid = 'grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6';

/** Podcast mode: the podcasts you follow, the episodes you were in the middle of, and a place to find more. */
export default function PodcastsPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const [text, setText] = useState(q);
  const [error, setError] = useState('');
  const subs = useStore(podcasts, (p) => p.subs);
  const recent = useStore(podcasts, (p) => p.recent);
  const pos = useStore(podcasts, (p) => p.pos);
  const played = useStore(podcasts, (p) => p.played);
  const playing = useEngine((s) => (s.playing ? s.current?.videoId : ''));
  const cc = country();
  const found = useAsync<{ podcasts: Listed[] }>(() => (q ? searchPodcasts(q) : topPodcasts(cc)), [q]);
  // The inbox is read again whenever the list of podcasts followed changes.
  const feeds = subs.map((s) => s.id || s.feed).join('|');
  const inbox = useAsync(() => (subs.length ? newEpisodes(subs) : Promise.resolve({ list: [], failed: 0 })), [feeds.length ? subs.length : 0]);
  const opml = useRef<HTMLInputElement>(null);
  const onOpml = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('That file is larger than an OPML file ever is.');
      const r = importOpml(await file.text());
      toast(`${r.added ? `Now following ${r.added} more ${r.added === 1 ? 'podcast' : 'podcasts'}` : 'Nothing new in that file'}${r.already ? ` (${r.already} you followed already)` : ''}`, 'ok');
    } catch (err) {
      toast((err as Error).message, 'error', 8000);
    } finally {
      if (opml.current) opml.current.value = '';
    }
  };
  useEffect(() => setText(q), [q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return setError('Type a podcast’s name, or paste the address of its RSS feed.');
    setError('');
    // An address is taken to be a feed; anything else is looked for by name.
    if (/^https?:\/\/\S+\.\S+/i.test(v)) return nav(showHref({ feed: v }));
    setParams({ q: v });
  };
  const going = recent.filter((r) => !played[r.track.videoId]).slice(0, 6);

  return (
    <>
      <TopBar kicker="Library" title="Podcasts" />
      <p className="mb-4 max-w-3xl text-[14px] leading-relaxed text-dim">
        Podcast mode, modelled on{' '}
        <a href="https://github.com/AntennaPod/AntennaPod" target="_blank" rel="noopener noreferrer" className="font-bold text-fg underline-offset-2 hover:underline">
          AntennaPod
        </a>
        : find a podcast or add one by its RSS address, follow it, and pick an episode up where you left it. Your podcasts and your place in them are kept on this device.
      </p>
      <form onSubmit={submit} role="search" noValidate className="mb-6">
        <div className="flex gap-2">
          <label className="glass-soft flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full px-4">
            <Search className="h-[18px] w-[18px] shrink-0 text-dim" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="A podcast’s name, or its RSS address" aria-label="Find a podcast, or paste an RSS address" aria-invalid={!!error} aria-describedby={error ? 'pod-err' : undefined} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={400} className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:text-faint" />
          </label>
          <button type="submit" className={`${btn} !h-12 bg-accent text-white`}>
            Find
          </button>
        </div>
        {error && (
          <p id="pod-err" role="alert" className="mt-1.5 px-2 text-[13px] font-semibold text-amber">
            {error}
          </p>
        )}
      </form>

      {!q && going.length > 0 && (
        <section className="mb-8" aria-labelledby="pod-going">
          <h2 id="pod-going" className="mb-3 font-display text-xl font-extrabold">
            Continue listening
          </h2>
          <div className="grid gap-2 lg:grid-cols-2">
            {going.map(({ track, show }) => {
              const at = pos[track.videoId] || 0;
              const on = playing === track.videoId;
              return (
                <div key={track.videoId} className="glass-soft flex items-center gap-3 rounded-2xl p-2.5">
                  <button onClick={() => (engine.getState().current?.videoId === track.videoId ? engine.toggle() : playEpisode({ id: track.videoId, url: track.videoId.slice(3), title: track.title, date: null, duration: track.duration, about: '', image: track.thumb }, show))} aria-label={on ? `Pause ${track.title}` : `Play ${track.title}`} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white/10">
                    {track.thumb && <img src={track.thumb} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
                    <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">{on ? <Pause className="h-5 w-5" fill="currentColor" strokeWidth={0} /> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />}</span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold leading-tight">{track.title}</p>
                    <Link to={showHref(show)} className="block truncate text-[12px] text-dim hover:underline">
                      {show.title}
                    </Link>
                    <p className="mt-0.5 text-[12px] font-semibold text-faint">{track.duration && at ? `${fmtTime(Math.max(0, track.duration - at))} left` : at ? `At ${fmtTime(at)}` : 'Not started'}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!q && subs.length > 0 && (inbox.loading || !!inbox.data?.list.length) && (
        <section className="mb-8" aria-labelledby="pod-new">
          <h2 id="pod-new" className="mb-3 font-display text-xl font-extrabold">
            New episodes <span className="text-[13px] font-bold text-faint">from the last two weeks</span>
          </h2>
          {inbox.loading ? (
            <div className="flex items-center gap-3 py-3 text-[14px] text-dim" role="status">
              <Spinner className="h-5 w-5" /> Reading the feeds of the podcasts you follow…
            </div>
          ) : (
            <ul className="grid gap-2 lg:grid-cols-2">
              {inbox.data!.list.map(({ episode, show }) => {
                const on = playing === episode.id;
                return (
                  <li key={episode.id} className="glass-soft flex items-center gap-3 rounded-2xl p-2.5">
                    <button onClick={() => (engine.getState().current?.videoId === episode.id ? engine.toggle() : playEpisode(episode, show))} aria-label={on ? `Pause ${episode.title}` : `Play ${episode.title}`} className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/10">
                      {(episode.image || show.image) && <img src={episode.image || show.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />}
                      <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">{on ? <Pause className="h-5 w-5" fill="currentColor" strokeWidth={0} /> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />}</span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-bold leading-tight">{episode.title}</p>
                      <Link to={showHref(show)} className="block truncate text-[12px] text-dim hover:underline">
                        {show.title}
                      </Link>
                      <p className="mt-0.5 text-[12px] font-semibold text-faint">
                        {new Date(episode.date!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                        {episode.duration ? ` · ${fmtTime(episode.duration)}` : ''}
                      </p>
                    </div>
                    <button onClick={() => setPlayed(episode.id, true)} aria-label={`Mark ${episode.title} as played`} title="Mark as played" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-dim transition hover:bg-white/10 hover:text-fg">
                      <Check className="h-[18px] w-[18px]" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!inbox.loading && !!inbox.data?.failed && <p className="mt-2 text-[12px] text-faint">{inbox.data.failed} of your podcasts couldn’t be read just now.</p>}
        </section>
      )}

      {!q && (
        <section className="mb-8" aria-labelledby="pod-subs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="pod-subs" className="font-display text-xl font-extrabold">
              Subscriptions
            </h2>
            <div className="flex gap-2">
              <input ref={opml} type="file" accept=".opml,.xml,text/xml,application/xml,text/x-opml" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onOpml(e.target.files?.[0])} />
              <button onClick={() => opml.current?.click()} className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
                <Upload className="h-4 w-4" /> Import OPML
              </button>
              {subs.length > 0 && (
                <button onClick={() => toast(`Saved your ${exportOpml()} podcasts as an OPML file`, 'ok')} className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
                  <Download className="h-4 w-4" /> Export
                </button>
              )}
            </div>
          </div>
          {subs.length ? (
            <div className={grid}>
              {subs.map((s) => (
                <ShowCard key={s.feed} show={s} />
              ))}
            </div>
          ) : (
            <p className="glass-soft flex items-center gap-3 rounded-2xl p-4 text-[14px] text-dim">
              <Rss className="h-5 w-5 shrink-0" /> You don’t follow any podcast yet. Open one below and press Subscribe, or bring your list from another podcast app with Import OPML.
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="pod-found">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="pod-found" className="font-display text-xl font-extrabold">
            {q ? `Podcasts for “${q}”` : `Popular now (${cc.toUpperCase()})`}
          </h2>
          {q && (
            <button onClick={() => setParams({})} className="rounded-full bg-white/10 px-3.5 py-2 text-[13px] font-bold hover:bg-white/20">
              Clear
            </button>
          )}
        </div>
        {found.loading ? (
          <div className="grid place-items-center py-14" role="status" aria-label="Loading podcasts">
            <Spinner className="h-7 w-7" />
          </div>
        ) : found.error ? (
          <ErrorBox message={`The podcast directory couldn’t be read: ${found.error}`} onRetry={found.reload} />
        ) : found.data?.podcasts.length ? (
          <div className={grid}>
            {found.data.podcasts.map((p) => (
              <ShowCard key={p.id} show={p} />
            ))}
          </div>
        ) : (
          <Empty icon={<Mic className="h-6 w-6" />} title="No podcast by that name">
            Try fewer words, or paste the address of the podcast’s RSS feed.
          </Empty>
        )}
        <p className="mt-6 text-[12px] leading-snug text-faint">The directory is Apple’s public list of podcasts, the one AntennaPod searches by default. Episodes come from each podcast’s own feed.</p>
      </section>
    </>
  );
}

function EpisodeRow({ e, feed }: { e: Episode; feed: Feed }) {
  const at = useStore(podcasts, (p) => p.pos[e.id] || 0);
  const done = useStore(podcasts, (p) => !!p.played[e.id]);
  const current = useEngine((s) => s.current?.videoId === e.id);
  const playing = useEngine((s) => s.playing && s.current?.videoId === e.id);
  const [open, setOpen] = useState(false);
  const date = e.date ? new Date(e.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const state = done ? 'Played' : at && e.duration ? `${fmtTime(Math.max(0, e.duration - at))} left` : at ? `At ${fmtTime(at)}` : e.duration ? fmtTime(e.duration) : '';
  return (
    <li className={`flex items-start gap-3 rounded-2xl p-2.5 transition ${current ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'}`}>
      <button onClick={() => (current ? engine.toggle() : playEpisode(e, feed))} aria-label={playing ? `Pause ${e.title}` : at && !done ? `Resume ${e.title}` : `Play ${e.title}`} className={`mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-full transition active:scale-95 ${current ? 'bg-accent text-white' : 'bg-white/10 hover:bg-white/20'}`}>
        {playing ? <Pause className="h-5 w-5" fill="currentColor" strokeWidth={0} /> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-[15px] font-bold leading-snug ${done ? 'text-dim' : ''}`}>{e.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] font-semibold text-faint">
          {date && <span>{date}</span>}
          {state && (
            <span className={`flex items-center gap-1 ${done ? 'text-lime' : at ? 'text-fg' : ''}`}>
              {done && <Check className="h-3.5 w-3.5" />} {state}
            </span>
          )}
        </p>
        {!!at && !done && !!e.duration && (
          <span className="mt-1.5 block h-1 max-w-[14rem] overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label="How far you are in this episode" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((at / e.duration) * 100)}>
            <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (at / e.duration) * 100)}%` }} />
          </span>
        )}
        {e.about && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} className={`mt-1 block w-full whitespace-pre-line text-left text-[13px] leading-snug text-dim ${open ? '' : 'line-clamp-2'}`}>
            {e.about}
          </button>
        )}
      </div>
      <Menu
        label={`More for ${e.title}`}
        items={[
          {
            label: 'Add to queue',
            icon: <ListPlus />,
            onSelect: () => {
              engine.addToQueue([episodeTrack(e, feed)]);
              toast('Added to the queue', 'ok');
            },
          },
          { label: done ? 'Mark as not played' : 'Mark as played', icon: <Check />, onSelect: () => setPlayed(e.id, !done) },
        ]}
      >
        <span className="grid h-10 w-10 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg">⋯</span>
      </Menu>
    </li>
  );
}

/** One podcast: what it is, a button to follow it, and its episodes, newest first. */
export function PodcastPage() {
  const [params] = useSearchParams();
  const id = params.get('id') || '';
  const url = params.get('feed') || '';
  const { data, error, loading, reload } = useAsync<Feed>(() => loadFeed({ id, url }), [id, url]);
  const subscribed = useStore(podcasts, (p) => !!data && p.subs.some((s) => s.feed === data.feed));
  useEffect(() => {
    if (!data) return;
    const sub = podcasts.get().subs.find((s) => s.feed === data.feed || (!!url && s.feed === url.replace(/^http:/i, 'https:')) || (!!id && s.id === id));
    if (sub) keepUp(sub, data);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const played = useStore(podcasts, (p) => p.played);
  const [shown, setShown] = useState(30);
  const [whole, setWhole] = useState(false);
  useEffect(() => setShown(30), [id, url]);

  if (loading)
    return (
      <>
        <TopBar kicker="Podcast" title="Loading…" />
        <div className="grid place-items-center py-20" role="status" aria-label="Loading the podcast">
          <Spinner className="h-7 w-7" />
        </div>
      </>
    );
  if (error || !data)
    return (
      <>
        <TopBar kicker="Podcast" title="Podcast" />
        <ErrorBox message={`This podcast couldn’t be opened: ${error || 'nothing came back'}`} onRetry={reload} />
        <Link to="/podcasts" className="mt-4 inline-flex h-11 items-center rounded-full bg-white/10 px-5 text-sm font-bold hover:bg-white/20">
          Back to Podcasts
        </Link>
      </>
    );
  const next = data.episodes.find((e) => !played[e.id]);
  return (
    <>
      <TopBar kicker="Podcast" title={data.title} />
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="h-40 w-40 shrink-0 overflow-hidden rounded-3xl bg-white/[0.07] shadow-xl sm:h-48 sm:w-48">{data.image && <img src={data.image} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}</div>
        <div className="min-w-0 flex-1">
          {data.author && <p className="text-[14px] font-bold text-dim">{data.author}</p>}
          {data.about && (
            <button onClick={() => setWhole(!whole)} aria-expanded={whole} className={`mt-1 block max-w-3xl whitespace-pre-line text-left text-[14px] leading-relaxed text-dim ${whole ? '' : 'line-clamp-3'}`}>
              {data.about}
            </button>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => next && playEpisode(next, data)} disabled={!next} className={`${btn} bg-accent text-white`}>
              <Play className="h-4 w-4" fill="currentColor" strokeWidth={0} /> {next === data.episodes[0] ? 'Play the latest' : 'Play the next unplayed'}
            </button>
            <button
              onClick={() => {
                const on = toggleSubscribe(data);
                toast(on ? `You now follow “${data.title}”` : `Unsubscribed from “${data.title}”`, 'ok');
              }}
              aria-pressed={subscribed}
              className={`${btn} ${subscribed ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
            >
              {subscribed ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {subscribed ? 'Subscribed' : 'Subscribe'}
            </button>
          </div>
        </div>
      </header>
      <h2 className="mb-2 font-display text-xl font-extrabold">
        Episodes <span className="text-[14px] font-bold text-faint">{data.episodes.length}{data.episodes.length >= 200 ? ' most recent' : ''}</span>
      </h2>
      {data.episodes.length ? (
        <ul className="grid gap-0.5">
          {data.episodes.slice(0, shown).map((e) => (
            <EpisodeRow key={e.id} e={e} feed={data} />
          ))}
        </ul>
      ) : (
        <Empty icon={<Mic className="h-6 w-6" />} title="No episodes to play">
          This feed has no audio episodes. Video podcasts aren’t played here.
        </Empty>
      )}
      {shown < data.episodes.length && (
        <button onClick={() => setShown(shown + 40)} className="mx-auto mt-4 flex h-11 items-center rounded-full bg-white/10 px-5 text-sm font-bold hover:bg-white/20">
          Show older episodes
        </button>
      )}
      <p className="mt-6 break-all text-[12px] text-faint">
        Feed: {data.feed}
      </p>
    </>
  );
}
