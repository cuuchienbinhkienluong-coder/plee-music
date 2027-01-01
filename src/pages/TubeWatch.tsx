import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BadgeCheck, Coffee, ExternalLink, ListOrdered, MoreHorizontal, NotebookPen, Share2, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import { Embed, Player, type PlayerHandle } from '../components/TubePlayer';
import { Comments, Rating, SubButton, TubeOptions } from '../components/TubeSocial';
import { AskCard, Card, DubCard, LiveSubs, TranscriptCard } from '../components/TubeSmart';
import { ErrorBox, Menu, Spinner, useAsync } from '../components/ui';
import { extractPalette, DEFAULT_PALETTE } from '../lib/palette';
import { share } from '../lib/share';
import { toast, useStore } from '../lib/store';
import { hub } from '../lib/hub';
import { addNote, ago, chaptersOf, clock, count, dropNote, inPlaylist, known, newPlaylist, queueAdd, queueTake, songOf, streak, streams, titleOf, toggleBlock, topics, tube, type TubeStream, type TubeVideo } from '../lib/tube';
import { Source, TubeBar, VideoCard } from './Tube';

/**
 * The page a video is watched on, laid out as people know a video page: the video in a glass frame with a red line under it,
 * the title, one line of what there is to know, a row of glass buttons, the comments as a card that opens, and
 * what to watch next. The colours behind it all are taken from the video's own picture.
 *
 * Under the sparkle are the player's tools. Notes, the transcript and the sources the video cites are cards of
 * their own. "Focus" leaves nothing on the page but the video.
 */

/** Nothing could be learned about the video (the lists it was in are all that is known): it is played all the same, behind the veil. */
function Fallback({ id, why, retry }: { id: string; why: string; retry: () => void }) {
  const v = known(id);
  return (
    <div className="mx-auto max-w-5xl" data-fallback>
      <Embed id={id} title={v?.title || 'The video'} />
      <div className="tube-glass mt-3 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3" role="status">
        <p className="min-w-0 flex-1 text-[13px] leading-snug text-dim">
          <span className="font-bold text-fg">The video plays, but what goes with it couldn’t be fetched.</span> {why}
        </p>
        <button onClick={retry} className="h-9 shrink-0 rounded-full bg-white px-4 text-[13px] font-extrabold text-black">
          Try again
        </button>
      </div>
      {v && (
        <>
          <h1 className="mt-5 font-display text-[1.45rem] font-extrabold leading-tight tracking-tight sm:text-3xl">{titleOf(v)}</h1>
          <p className="mt-1.5 text-[13px] text-dim">{[v.channel, v.views ? `${count(v.views)} views` : '', v.when].filter(Boolean).join(' · ')}</p>
        </>
      )}
    </div>
  );
}

/** The colours behind the page: from the video's picture where the page may read it, else from the video's id. */
function useAmbient(id: string, thumb: string) {
  const [c, setC] = useState<string[]>([]);
  useEffect(() => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const own = [`hsl(${h} 55% 34%)`, `hsl(${(h + 40) % 360} 50% 22%)`, `hsl(${(h + 320) % 360} 45% 26%)`];
    setC(own);
    let alive = true;
    if (thumb) void extractPalette(thumb).then((p) => alive && p !== DEFAULT_PALETTE && p.join() !== DEFAULT_PALETTE.join() && setC(p));
    return () => {
      alive = false;
    };
  }, [id, thumb]);
  return c;
}
/** Notes on moments of the video: written at the moment the video is at, and a press goes back there. */
function Notes({ s, handle }: { s: TubeStream; handle: { current: PlayerHandle | null } }) {
  const notes = useStore(tube, (t) => t.notes).filter((n) => n.video === s.id).sort((a, b) => a.t - b.t);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return setError('Write the note first.');
    addNote({ video: s.id, title: s.title, channel: s.channel, t: Math.floor(handle.current?.time() ?? 0), text });
    setText('');
    setError('');
  };
  return (
    <Card title="Notes" icon={<NotebookPen className="h-4 w-4" />} note={notes.length ? String(notes.length) : 'at this moment of the video'} open={notes.length > 0}>
      <form onSubmit={add} noValidate className="flex gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">A note on this moment</span>
          <input value={text} onChange={(e) => (setText(e.target.value), setError(''))} maxLength={2000} placeholder="A note on the moment the video is at" aria-invalid={!!error} aria-describedby={error ? 'tube-note-error' : undefined} className="h-11 w-full rounded-full bg-white/10 px-4 text-[14px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]" />
        </label>
        <button className="h-11 shrink-0 rounded-full bg-fg px-5 text-[14px] font-extrabold text-ink">Add</button>
      </form>
      {error && (
        <p id="tube-note-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
      {notes.length > 0 && (
        <ul className="mt-3 space-y-1.5" aria-label="Your notes on this video">
          {notes.map((n) => (
            <li key={n.at} className="flex items-start gap-2">
              <button onClick={() => handle.current?.seek(n.t)} className="shrink-0 rounded-full bg-accent px-2.5 py-1 font-mono text-[12px] font-bold text-white" aria-label={`Go to ${clock(n.t)}`}>
                {clock(n.t)}
              </button>
              <p className="min-w-0 flex-1 whitespace-pre-line break-words py-0.5 text-[14px] leading-snug">{n.text}</p>
              <button onClick={() => dropNote(n.at)} aria-label={`Delete the note at ${clock(n.t)}`} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[12px] text-faint">Kept on this device. All your notes can be saved as Markdown (for Notion, Obsidian and the like) under Pleetube options → Your data.</p>
    </Card>
  );
}

const KINDS: [RegExp, string][] = [
  [/doi\.org|arxiv\.org|nature\.com|sciencedirect|pubmed|ncbi\.nlm|jstor\.org|springer|acm\.org|ieee\.org|ssrn\.com/, 'Paper'],
  [/\.gov(\.|\/|$)|\.edu(\.|\/|$)|who\.int|europa\.eu|un\.org|oecd\.org/, 'Official'],
  [/wikipedia\.org|britannica\.com/, 'Reference'],
  [/reuters\.|apnews\.|bbc\.|nytimes\.|theguardian\.|washingtonpost\.|bloomberg\.|npr\.org|aljazeera\.|ft\.com|economist\.com/, 'News'],
  [/github\.com|gitlab\.com|stackoverflow\.com|developer\.|\/docs|docs\./, 'Code and docs'],
];
const NOT_SOURCES = /youtube\.com|youtu\.be|instagram\.|twitter\.com|\/\/x\.com|tiktok\.|facebook\.|patreon\.|discord\.|twitch\.|spotify\.|music\.apple|linktr\.ee|lnk\.to|smarturl|amzn\.|amazon\.|bit\.ly|merch|shop|store|snapchat|threads\.net|soundcloud/i;
/** The pages a video's description points to as its sources, with what kind each is. */
function Sources({ s }: { s: TubeStream }) {
  const links = [...new Set(s.description.match(/https?:\/\/[^\s<>"')\]]+/g) || [])].filter((l) => !NOT_SOURCES.test(l)).slice(0, 24);
  const kinded = links.map((l) => ({ l, kind: KINDS.find(([re]) => re.test(l))?.[1] || '' })).sort((a, b) => Number(!a.kind) - Number(!b.kind));
  const refs = kinded.filter((k) => k.kind).length;
  return (
    <Card title="Sources" icon={<ExternalLink className="h-4 w-4" />} note={links.length ? `${links.length} cited${refs ? `, ${refs} of them reference works` : ''}` : 'none cited'}>
      {links.length ? (
        <ul className="space-y-1.5" aria-label="Sources the description cites">
          {kinded.map(({ l, kind }) => (
            <li key={l} className="flex items-center gap-2">
              {kind && <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide">{kind}</span>}
              <a href={l} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 truncate text-[13px] font-bold underline-offset-2 hover:underline">
                {l.replace(/^https?:\/\/(www\.)?/, '')}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-dim">The description cites no sources: only the uploader’s own pages, or nothing.</p>
      )}
      <p className="mt-3 text-[12px] leading-snug text-faint">These are the links the uploader put in the description, with papers, official pages, reference works and news marked. They are not checked. Community notes aren’t available here, so they can’t be shown.</p>
    </Card>
  );
}

/** Too many in a row on one thing: said plainly, with something else to go to. */
function RabbitHole({ pause }: { pause: () => void }) {
  const limit = useStore(tube, (t) => t.prefs.rabbit);
  const log = useStore(tube, (t) => t.log);
  const nav = useNavigate();
  const { n, about } = streak(log);
  const [seenAt, setSeenAt] = useState(() => Number(sessionStorage.getItem('plee.tube.rabbit') || 0));
  const { data: all } = useAsync(topics, []);
  if (!limit || n < limit || n < seenAt + limit) return null;
  const done = () => {
    sessionStorage.setItem('plee.tube.rabbit', String(n));
    setSeenAt(n);
  };
  const other = (all || []).filter((t) => t.label !== about);
  const pick = other.length ? other[n % other.length] : null;
  return (
    <aside className="tube-glass mt-4 rounded-3xl p-4" role="status" aria-label="A lot of one thing" data-rabbit={n}>
      <p className="text-[15px] font-extrabold">
        That is {n} in a row: {about.startsWith('videos from') ? about : `${about} videos`}.
      </p>
      <p className="mt-0.5 text-[13px] text-dim">You asked to be told after {limit}. Nothing is stopped: it is yours to decide.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {pick && (
          <button onClick={() => (done(), nav(`/tube/search?${new URLSearchParams({ q: pick.query })}`))} className="flex h-10 items-center gap-2 rounded-full bg-fg px-4 text-[13px] font-extrabold text-ink">
            <Shuffle className="h-4 w-4" /> Something else: {pick.label}
          </button>
        )}
        <button onClick={() => (pause(), done(), toast('Paused. It will be here when you are back.', 'ok'))} className="flex h-10 items-center gap-2 rounded-full bg-white/12 px-4 text-[13px] font-bold hover:bg-white/20">
          <Coffee className="h-4 w-4" /> Take a break
        </button>
        <button onClick={done} className="h-10 rounded-full px-4 text-[13px] font-bold text-dim hover:text-fg">
          Keep going
        </button>
      </div>
    </aside>
  );
}

export default function TubeWatch() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const id = /^[\w-]{11}$/.test(sp.get('v') || '') ? sp.get('v')! : '';
  const at = Number(sp.get('t')) > 0 ? Number(sp.get('t')) : undefined;
  const { data: s, loading, error, reload } = useAsync(() => (id ? streams(id) : Promise.reject(new Error('This link has no video in it.'))), [id]);
  const prefs = useStore(tube, (t) => t.prefs);
  const lists = useStore(tube, (t) => t.playlists);
  const queue = useStore(tube, (t) => t.queue);
  const noteTimes = useStore(tube, (t) => t.notes).filter((n) => n.video === id).map((n) => n.t);
  const [more, setMore] = useState(false);
  const [skip, setSkip] = useState(false);
  const [tools, setTools] = useState(false);
  const [focus, setFocus] = useState(false);
  const [naming, setNaming] = useState('');
  const handle = useRef<PlayerHandle | null>(null);
  useEffect(() => {
    setMore(false);
    setSkip(false);
    setNaming('');
    window.scrollTo(0, 0);
  }, [id]);
  // What the list it was picked from already said of it: shown at once, while the rest is asked for.
  const v = id ? known(id) : null;
  const amb = useAmbient(id, s?.thumb || v?.thumb || '');
  const me: TubeVideo | null = s ? { id: s.id, title: s.title, thumb: s.thumb, channel: s.channel, channelId: s.channelId, avatar: s.avatar, duration: s.duration, views: s.views, when: s.date, live: s.live, short: false } : null;
  const chapters = s ? chaptersOf(s.description, s.duration) : [];
  useEffect(() => {
    if (s) hub.emit('tube:info', { id: s.id, title: s.title, channel: s.channel, channelId: s.channelId, date: s.date, duration: s.duration, chapters, related: s.related.map((r) => ({ id: r.id, title: r.title, channelId: r.channelId })) });
  }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ended = () => {
    if (!prefs.autoplay) return;
    const next = queueTake() || (prefs.showRelated ? s?.related.find((r) => !r.short) : null);
    if (next) nav(`/tube/watch?v=${next.id}`);
  };
  const round = 'tube-glass grid h-11 w-11 shrink-0 place-items-center rounded-full transition active:scale-110';
  const style = { ['--amb-1' as string]: amb[0], ['--amb-2' as string]: amb[1], ['--amb-3' as string]: amb[2] } as CSSProperties;
  return (
    <div className="tube-watch" data-focus={focus} style={style}>
      <div className="tube-ambient" aria-hidden />
      {!focus && <TubeBar />}
      {skip && id && !s ? (
        <Fallback id={id} why="You chose not to wait." retry={() => (setSkip(false), reload())} />
      ) : loading ? (
        <div className="mx-auto max-w-5xl" aria-busy="true" aria-label="Loading the video">
          <div className="tube-player">
            {v?.thumb && <img src={v.thumb} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover opacity-60" />}
            <span className="absolute inset-0 grid place-items-center">
              <Spinner className="h-10 w-10" />
            </span>
          </div>
          {v ? (
            <>
              <h1 className="mt-5 text-[1.3rem] font-extrabold leading-tight tracking-tight sm:text-2xl">{titleOf(v)}</h1>
              <p className="mt-1.5 text-[13px] text-dim">{[v.channel, v.views ? `${count(v.views)} views` : '', v.when].filter(Boolean).join(' · ')}</p>
            </>
          ) : (
            <>
              <div className="skeleton mt-5 h-6 w-2/3 rounded" />
              <div className="skeleton mt-3 h-4 w-1/3 rounded" />
            </>
          )}
          {id && (
            <button onClick={() => setSkip(true)} className="tube-glass mt-4 flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-bold">
              <ExternalLink className="h-4 w-4" /> Don’t wait: play it now
            </button>
          )}
        </div>
      ) : !id ? (
        <ErrorBox message="This link has no video in it." />
      ) : error || !s || !me ? (
        <Fallback id={id} why={error || 'Nothing came back for this video.'} retry={reload} />
      ) : (
        <div className={focus ? 'mx-auto max-w-6xl' : 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem]'}>
          <div className="min-w-0">
            <Player key={s.id} s={s} start={at} tools={tools && !focus} handle={handle} marks={[...noteTimes, ...chapters.map((c) => c[0]).filter((t) => t > 0)]} onEnded={ended} />
            <LiveSubs s={s} handle={handle} />
            {focus ? (
              <button onClick={() => setFocus(false)} className="tube-glass mx-auto mt-4 flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-bold">
                <X className="h-4 w-4" /> Leave focus
              </button>
            ) : (
              <>
                <h1 className="mt-4 text-[1.3rem] font-extrabold leading-tight tracking-tight sm:text-2xl" title={s.title}>
                  {titleOf(s, prefs)}
                </h1>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-dim">
                  {s.channelId ? (
                    <Link to={`/tube/channel/${s.channelId}`} className="flex items-center gap-1 font-bold text-fg">
                      {s.channel} <BadgeCheck className="h-3.5 w-3.5 text-dim" aria-hidden />
                    </Link>
                  ) : (
                    <span className="font-bold text-fg">{s.channel}</span>
                  )}
                  {s.views > 0 && <span>{count(s.views)} views</span>}
                  {s.likes > 0 && <span>{count(s.likes)} likes</span>}
                  {s.date && <span title={s.date}>{ago(Date.parse(s.date))}</span>}
                  {s.description && (
                    <button onClick={() => setMore((m) => !m)} aria-expanded={more} className="font-bold text-fg">
                      {more ? 'Less' : 'More'}
                    </button>
                  )}
                </p>
                {more && <p className="tube-glass mt-3 whitespace-pre-line break-words rounded-3xl p-4 text-[14px] leading-relaxed text-dim">{s.description}</p>}
                <div className="mt-3.5 flex items-center gap-1.5 sm:gap-2" role="toolbar" aria-label="This video">
                  <Link to={s.channelId ? `/tube/channel/${s.channelId}` : '#'} aria-label={`${s.channel}’s channel`} className="shrink-0">
                    {s.avatar ? <img src={s.avatar} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full bg-raise object-cover" /> : <span className="block h-10 w-10 rounded-full bg-white/15" />}
                  </Link>
                  <SubButton c={{ id: s.channelId, name: s.channel, avatar: s.avatar }} glass subs={s.subs} />
                  <span className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
                    <Rating v={me} likes={s.likes} />
                    <button onClick={() => void share({ title: s.title, url: `${window.location.origin}${window.location.pathname}#/tube/watch?v=${s.id}` })} aria-label="Share" className={round}>
                      <Share2 className="h-[18px] w-[18px]" />
                    </button>
                    <button onClick={() => setTools((t) => !t)} aria-pressed={tools} aria-label="The player’s tools" title="Quality, speed, audio only, zoom, sleep timer and more" className={`${round} ${tools ? '!bg-fg !text-ink' : ''}`}>
                      <Sparkles className="h-[18px] w-[18px]" />
                    </button>
                  </span>
                  <Menu
                    label="More to do with this video"
                    triggerClass={round}
                    items={[
                      { label: 'Add to the queue', onSelect: () => toast(queueAdd(me) ? 'Added to the queue' : 'It is already in the queue', 'ok') },
                      ...lists.map((l) => ({ label: `Playlist: ${l.name}`, checked: l.videos.some((x) => x.id === s.id), onSelect: () => toast(inPlaylist(l.id, me) ? `Added to ${l.name}` : `Taken out of ${l.name}`, 'ok') })),
                      { label: 'New playlist with this…', onSelect: () => setNaming(' ') },
                      { label: 'Focus: only the video', onSelect: () => setFocus(true) },
                      { label: 'Find the song in Plee', onSelect: () => nav(`/search?${new URLSearchParams({ q: songOf(s.title) || s.title })}`) },
                      { label: 'Pictures in Pleeterest', onSelect: () => nav(`/pins/search?${new URLSearchParams({ q: songOf(s.title) || s.title })}`) },
                      ...(s.whole[0] ? [{ label: `Open the file (${s.whole[0].label}) to save it`, onSelect: () => void window.open(s.whole[0].url, '_blank', 'noopener') }] : []),
                      ...(s.channelId ? [{ label: `Block ${s.channel}`, onSelect: () => toast(toggleBlock({ id: s.channelId, name: s.channel, avatar: s.avatar }) ? `${s.channel} is blocked: its videos are left out of every list. Undo it under Pleetube options.` : `${s.channel} is shown again`, 'ok') }] : []),
                    ]}
                  >
                    <MoreHorizontal className="h-[18px] w-[18px]" />
                  </Menu>
                </div>
                {naming && (
                  <form
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!naming.trim()) return;
                      newPlaylist(naming, me);
                      toast(`Made “${naming.trim()}” with this video in it. Playlists are under Library.`, 'ok');
                      setNaming('');
                    }}
                    className="mt-3 flex gap-2"
                  >
                    <label className="min-w-0 flex-1">
                      <span className="sr-only">The new playlist’s name</span>
                      <input autoFocus value={naming.trimStart()} onChange={(e) => setNaming(e.target.value || ' ')} maxLength={80} placeholder="Name the playlist" className="h-11 w-full rounded-full bg-white/10 px-4 text-[14px] font-semibold outline-none placeholder:text-faint" />
                    </label>
                    <button disabled={!naming.trim()} className="h-11 rounded-full bg-fg px-5 text-[14px] font-extrabold text-ink disabled:opacity-40">
                      Make
                    </button>
                    <button type="button" onClick={() => setNaming('')} aria-label="Never mind" className={round}>
                      <X className="h-4 w-4" />
                    </button>
                  </form>
                )}
                <RabbitHole pause={() => handle.current?.pause()} />
                {chapters.length > 0 && (
                  <Card title="Chapters" icon={<ListOrdered className="h-4 w-4" />} note={String(chapters.length)}>
                    <ol className="space-y-0.5" aria-label="Chapters">
                      {chapters.map(([t, name]) => (
                        <li key={t}>
                          <button onClick={() => handle.current?.seek(t)} className="flex w-full gap-2.5 rounded-xl px-2 py-1.5 text-left text-[14px] leading-snug hover:bg-white/10">
                            <span className="shrink-0 font-mono text-[12px] font-bold text-accent">{clock(t)}</span>
                            <span className="min-w-0 flex-1">{name}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </Card>
                )}
                {prefs.showComments && <Comments id={s.id} onSeek={(t) => handle.current?.seek(t)} />}
                <Notes s={s} handle={handle} />
                <TranscriptCard key={s.id} s={s} handle={handle} />
                <AskCard key={`ask${s.id}`} s={s} handle={handle} />
                <DubCard key={`dub${s.id}`} s={s} handle={handle} />
                <Sources s={s} />
                <TubeOptions />
              </>
            )}
          </div>
          {!focus && (queue.length > 0 || prefs.showRelated) && (
            <aside className="min-w-0">
              {queue.length > 0 && (
                <section aria-label="Your queue" className="mb-6">
                  <h2 className="mb-3 flex items-center justify-between text-[17px] font-extrabold">
                    Queue · {queue.length}
                    <button onClick={() => tube.set({ queue: [] })} className="text-[13px] font-bold text-dim hover:text-fg">
                      Clear
                    </button>
                  </h2>
                  <div className="space-y-3.5">
                    {queue.slice(0, 8).map((q) => (
                      <VideoCard key={q.id} v={q} row />
                    ))}
                  </div>
                </section>
              )}
              {prefs.showRelated && (
                <section aria-label="Suggested">
                  <h2 className="mb-1 text-[17px] font-extrabold">Suggested</h2>
                  <p className="mb-3 text-[12px] text-faint">What is listed as related to this video, in that order.{prefs.autoplay ? ' The first plays next.' : ''}</p>
                  <div className="space-y-3.5">
                    {s.related.slice(0, 18).map((r) => (
                      <VideoCard key={r.id} v={r} row />
                    ))}
                    {!s.related.length && <p className="text-[14px] text-dim">No related videos came back for this one.</p>}
                  </div>
                </section>
              )}
            </aside>
          )}
        </div>
      )}
      {!focus && <Source />}
    </div>
  );
}
