import { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellRing, Download, FileText, Heart, MessageSquare, Pin, ThumbsDown, ThumbsUp, Upload } from 'lucide-react';
import { exportData, importData, notesMarkdown, saveText } from '../lib/tubeData';
import { toast, useStore } from '../lib/store';
import { isQuestion, momentsIn, noise, ranked, topicsOf } from '../lib/commentSense';
import { forget, SB_KINDS, setPrefs } from '../lib/tube';
import { comments, count, dislikes, languageName, toggleBlock, toggleLike, toggleSub, tube, type Comment, type CommentPage, type QualityPref, type Sub, type TubeVideo } from '../lib/tube';
import { Spinner, useAsync } from './ui';

/* eslint-disable react-refresh/only-export-components */

/** Like a video. It is kept on this device (in Liked, under History); YouTube isn't told, so its count stays as it is. */
export function LikeButton({ v, likes, stacked }: { v: TubeVideo; /** YouTube's count, when known. */ likes?: number; /** As on a Short: the icon over the number. */ stacked?: boolean }) {
  const on = useStore(tube, (t) => t.likes.some((x) => x.id === v.id));
  const press = () => toast(toggleLike(v) ? 'Liked. It is kept in Liked, on this device.' : 'Taken out of Liked', 'ok', 2400);
  const n = likes ? count(likes + (on ? 1 : 0)) : on ? 'Liked' : 'Like';
  if (stacked)
    return (
      <button onClick={press} aria-pressed={on} aria-label={on ? 'Unlike' : 'Like'} className="tube-rail-btn">
        <span data-on={on}>
          <ThumbsUp className="h-6 w-6" fill={on ? 'currentColor' : 'none'} />
        </span>
        {n}
      </button>
    );
  return (
    <button onClick={press} aria-pressed={on} aria-label={on ? 'Unlike this video' : 'Like this video'} title="Kept on this device: nobody is told" className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[14px] font-bold transition ${on ? 'bg-accent text-white' : 'glass-soft hover:bg-white/[0.14]'}`}>
      <ThumbsUp className="h-4 w-4" fill={on ? 'currentColor' : 'none'} /> {n}
    </button>
  );
}
/**
 * Like and dislike, in one pill. The like is yours, kept on this device. The dislike count is the one YouTube
 * stopped showing, as Return YouTube Dislike estimates it from its users: a video most people turned down is
 * worth knowing about before it is watched.
 */
export function Rating({ v, likes }: { v: TubeVideo; likes: number }) {
  const on = useStore(tube, (t) => t.likes.some((x) => x.id === v.id));
  const { data } = useAsync(() => dislikes(v.id), [v.id]);
  const up = (data?.likes || likes) + (on ? 1 : 0);
  const share = data && up + data.dislikes > 0 ? data.dislikes / (up + data.dislikes) : null;
  return (
    <span className="tube-glass flex h-11 shrink-0 items-stretch rounded-full" role="group" aria-label="Rating" data-disliked={share === null ? '' : Math.round(share * 100)}>
      <button onClick={() => toast(toggleLike(v) ? 'Liked. It is kept in Liked, on this device.' : 'Taken out of Liked', 'ok', 2400)} aria-pressed={on} aria-label={on ? 'Unlike this video' : 'Like this video'} title="Kept on this device: nobody is told" className={`flex items-center gap-1.5 rounded-l-full pl-4 pr-3 text-[13px] font-bold ${on ? 'text-accent' : ''}`}>
        <ThumbsUp className="h-[18px] w-[18px]" fill={on ? 'currentColor' : 'none'} /> <span className="max-[430px]:sr-only">{up ? count(up) : ''}</span>
      </button>
      <span className="my-2.5 w-px bg-white/25" aria-hidden />
      <span className={`flex items-center gap-1.5 rounded-r-full pl-3 pr-4 text-[13px] font-bold ${share !== null && share > 0.25 ? 'text-amber' : 'text-dim'}`} title={data ? `About ${data.dislikes.toLocaleString()} dislikes (${Math.round((share || 0) * 100)}% of ratings), a community estimate` : 'The dislike count couldn’t be had'}>
        <ThumbsDown className="h-[18px] w-[18px]" /> <span className={share !== null && share > 0.25 ? '' : 'max-[430px]:sr-only'}>{data ? count(data.dislikes) : ''}</span>
      </span>
    </span>
  );
}
/** Subscribe to a channel, with no account: the list is kept on this device and its newest videos are under Subs. */
export function SubButton({ c, compact, glass, subs }: { c: Sub; compact?: boolean; /** As on the watch page: a glass pill with a bell. */ glass?: boolean; subs?: number }) {
  const on = useStore(tube, (t) => t.subs.some((x) => x.id === c.id));
  if (!c.id) return null;
  const press = () => toast(toggleSub(c) ? `Subscribed to ${c.name}. Its new videos are under Subs.` : `Unsubscribed from ${c.name}`, 'ok', 2600);
  if (glass)
    return (
      <button onClick={press} aria-pressed={on} aria-label={on ? `Subscribed to ${c.name}. Press to unsubscribe` : `Subscribe to ${c.name}`} className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-extrabold transition active:scale-105 ${on ? 'tube-glass' : 'bg-fg text-ink'}`}>
        {on ? <BellRing className="h-[18px] w-[18px]" /> : <Bell className="h-[18px] w-[18px]" />}
        <span className="max-[430px]:sr-only">{on ? 'Subscribed' : 'Subscribe'}</span>
        {!!subs && <span className={`hidden font-semibold sm:inline ${on ? 'text-dim' : 'opacity-60'}`}>{count(subs)}</span>}
      </button>
    );
  return (
    <button onClick={press} aria-pressed={on} className={`flex shrink-0 items-center gap-2 rounded-full font-extrabold transition ${compact ? 'h-9 px-3.5 text-[13px]' : 'h-11 px-5 text-[14px]'} ${on ? 'bg-white/12 text-fg hover:bg-white/20' : 'bg-fg text-ink'}`}>
      {on ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />} {on ? 'Subscribed' : 'Subscribe'}
    </button>
  );
}

function CommentRow({ c, videoId, reply, onSeek }: { c: Comment; videoId: string; reply?: boolean; onSeek?: (t: number) => void }) {
  const at = onSeek ? momentsIn(c.text).slice(0, 4) : [];
  const [state, setState] = useState<{ open: boolean; busy: boolean; list: Comment[]; next: string | null; error: string }>({ open: false, busy: false, list: [], next: c.repliesPage, error: '' });
  const [whole, setWhole] = useState(false);
  const more = () => {
    if (!state.next) return setState((s) => ({ ...s, open: !s.open }));
    setState((s) => ({ ...s, open: true, busy: true, error: '' }));
    comments(videoId, state.next).then(
      (p) => setState((s) => ({ open: true, busy: false, list: [...s.list, ...p.comments.filter((x) => !s.list.some((y) => y.id === x.id))], next: p.next, error: '' })),
      (e: Error) => setState((s) => ({ ...s, busy: false, error: e.message })),
    );
  };
  const long = c.text.length > 320;
  return (
    <li className="flex gap-3">
      {c.avatar ? <img src={c.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className={`shrink-0 rounded-full bg-raise object-cover ${reply ? 'h-7 w-7' : 'h-9 w-9'}`} /> : <span className={`grid shrink-0 place-items-center rounded-full bg-raise text-[12px] font-extrabold uppercase text-dim ${reply ? 'h-7 w-7' : 'h-9 w-9'}`}>{c.author.replace(/^@/, '').slice(0, 1)}</span>}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-dim">
          {c.channelId ? (
            <Link to={`/tube/channel/${c.channelId}`} className={`font-bold hover:text-fg ${c.owner ? 'rounded-full bg-white/15 px-2 py-0.5 text-fg' : ''}`}>
              {c.author}
            </Link>
          ) : (
            <span className="font-bold">{c.author}</span>
          )}
          <span>{c.when}</span>
          {c.pinned && (
            <span className="flex items-center gap-1 font-bold text-fg">
              <Pin className="h-3 w-3" /> Pinned
            </span>
          )}
        </p>
        <p className={`mt-0.5 whitespace-pre-line break-words text-[14px] leading-relaxed ${long && !whole ? 'line-clamp-4' : ''}`}>{c.text}</p>
        {long && (
          <button onClick={() => setWhole((w) => !w)} className="text-[12px] font-bold text-dim hover:text-fg">
            {whole ? 'Show less' : 'Read more'}
          </button>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-dim">
          {c.likes > 0 && (
            <span className="flex items-center gap-1">
              <ThumbsUp className="h-3.5 w-3.5" /> {count(c.likes)}
            </span>
          )}
          {at.map((t) => (
            <button key={t} onClick={() => onSeek?.(t)} className="rounded-full bg-accent px-2 py-0.5 font-mono text-[11px] font-bold text-white" aria-label={`Go to ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`}>
              ▶ {Math.floor(t / 60)}:{String(t % 60).padStart(2, '0')}
            </button>
          ))}
          {c.hearted && (
            <span className="flex items-center gap-1 text-accent" title="The channel gave this a heart">
              <Heart className="h-3.5 w-3.5" fill="currentColor" /> from the channel
            </span>
          )}
          {!reply && c.replies > 0 && (
            <button onClick={more} aria-expanded={state.open} className="font-bold text-fg hover:underline">
              {state.open && !state.next ? 'Hide replies' : `${count(c.replies)} ${c.replies === 1 ? 'reply' : 'replies'}`}
            </button>
          )}
        </p>
        {state.open && (
          <>
            <ul className="mt-3 space-y-3.5">
              {state.list.map((r) => (
                <CommentRow key={r.id} c={r} videoId={videoId} reply />
              ))}
            </ul>
            {state.busy && <Spinner className="mt-2 h-4 w-4" />}
            {state.error && (
              <p role="alert" className="mt-2 text-[12px] font-semibold text-amber">
                The replies couldn’t be fetched: {state.error}
              </p>
            )}
            {state.next && !state.busy && state.list.length > 0 && (
              <button onClick={more} className="mt-2 text-[12px] font-bold text-fg hover:underline">
                More replies
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
/** The comments under a video, in the order they are ranked. They can be read here, not written. */
type View = 'ranked' | 'best' | 'topics' | 'questions' | 'moments';
const VIEWS: [View, string][] = [
  ['ranked', 'As ranked'],
  ['best', 'Best'],
  ['topics', 'Topics'],
  ['questions', 'Questions'],
  ['moments', 'Moments'],
];
export function Comments({ id, onSeek }: { id: string; /** Go to a moment of the video (for comments that name one). */ onSeek?: (t: number) => void }) {
  const [view, setView] = useState<View>('ranked');
  const [topic, setTopic] = useState('');
  const [clean, setClean] = useState(true);
  useEffect(() => (setView('ranked'), setTopic('')), [id]);
  const first = useAsync(() => comments(id), [id]);
  // Shut, it is a card with the first comment on it, as YouTube shows it; opened, it is all of them.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [id]);
  const [more, setMore] = useState<{ of: string; page: CommentPage | null; list: Comment[]; busy: boolean; error: string }>({ of: '', page: null, list: [], busy: false, error: '' });
  useEffect(() => setMore({ of: id, page: null, list: [], busy: false, error: '' }), [id]);
  const extra = more.of === id ? more : null;
  const list = [...(first.data?.comments || []), ...(extra?.list || [])];
  const next = extra?.page ? extra.page.next : first.data?.next || null;
  const load = () => {
    if (!next) return;
    setMore((m) => ({ ...m, of: id, busy: true, error: '' }));
    comments(id, next).then(
      (p) => setMore((m) => (m.of === id ? { of: id, page: p, list: [...m.list, ...p.comments.filter((x) => !list.some((y) => y.id === x.id))], busy: false, error: '' } : m)),
      (e: Error) => setMore((m) => ({ ...m, busy: false, error: e.message })),
    );
  };
  // Sorting needs enough to sort: up to three more pages are read, one after another, once a sorted view is open.
  const pages = useRef(0);
  useEffect(() => void (pages.current = 0), [id]);
  useEffect(() => {
    if (view === 'ranked' || !next || extra?.busy || pages.current >= 3) return;
    pages.current++;
    load();
  }, [view, next, extra?.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = list.map((c) => ({ c, why: noise(c) }));
  const hidden = set.filter((x) => x.why).length;
  const kept = view !== 'ranked' && clean ? set.filter((x) => !x.why).map((x) => x.c) : list;
  const topics = view === 'topics' || view === 'best' ? topicsOf(kept) : [];
  const shown = view === 'ranked' ? list : view === 'best' ? ranked(kept) : view === 'questions' ? ranked(kept.filter(isQuestion)) : view === 'moments' ? ranked(kept.filter((c) => momentsIn(c.text).length)) : topics.find((t) => t.term === topic)?.list || [];
  if (!open) {
    const top = first.data?.comments[0];
    return (
      <button onClick={() => setOpen(true)} className="tube-glass mt-5 block w-full rounded-3xl p-3.5 text-left" aria-expanded={false} aria-label="Open the comments" data-comments="shut">
        <span className="flex items-baseline gap-2 text-[15px] font-bold">
          Comments {!!first.data?.total && <span className="text-[13px] font-semibold text-dim">{count(first.data.total)}</span>}
        </span>
        <span className="mt-2 flex items-center gap-2.5 text-[14px]">
          {first.loading ? (
            <span className="skeleton h-4 w-2/3 rounded" />
          ) : top ? (
            <>
              <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-white/15 text-[11px] font-extrabold uppercase">{top.avatar ? <img src={top.avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : top.author.replace(/^@/, '').slice(0, 2)}</span>
              <span className="min-w-0 flex-1 truncate">{top.text.split('\n')[0]}</span>
            </>
          ) : (
            <span className="text-dim">{first.error ? 'The comments couldn’t be fetched. Press to try again.' : first.data?.disabled ? 'Comments are turned off for this video.' : 'No comments yet.'}</span>
          )}
        </span>
      </button>
    );
  }
  return (
    <section className="tube-glass mt-5 rounded-3xl p-4" aria-labelledby="tube-comments" data-comments="open">
      <h2 id="tube-comments" className="mb-1 flex items-center gap-2 font-display text-xl font-extrabold tracking-tight">
        <MessageSquare className="h-5 w-5" /> Comments {!!first.data?.total && <span className="text-[14px] font-semibold text-dim">{count(first.data.total)}</span>}
        <button onClick={() => setOpen(false)} className="ml-auto text-[13px] font-bold text-dim hover:text-fg">
          Close
        </button>
      </h2>
      <p className="mb-4 text-[12px] text-faint">In the order they are ranked. They can be read here, not written: Pleetube has no account to write them from.</p>
      {first.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading the comments">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <div className="skeleton h-9 w-9 rounded-full" />
              <div className="flex-1">
                <div className="skeleton h-3 w-1/4 rounded" />
                <div className="skeleton mt-2 h-4 w-4/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : first.error ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.06] px-4 py-3" role="alert">
          <p className="min-w-0 flex-1 text-[13px] text-dim">The comments couldn’t be fetched: {first.error}</p>
          <button onClick={first.reload} className="h-9 rounded-full bg-white px-4 text-[13px] font-extrabold text-black">
            Try again
          </button>
        </div>
      ) : first.data?.disabled ? (
        <p className="text-[14px] text-dim">Comments are turned off for this video.</p>
      ) : !list.length ? (
        <p className="text-[14px] text-dim">No comments yet.</p>
      ) : (
        <>
          <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="How the comments are shown">
            {VIEWS.map(([v, name]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold ${view === v ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`}>
                {name}
              </button>
            ))}
          </div>
          {view !== 'ranked' && (
            <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-dim" role="status" data-sorted={list.length} data-hidden={hidden}>
              <span>
                {list.length} comments read{extra?.busy ? ', reading more…' : ''}.{' '}
                {view === 'best' ? 'Best first: by likes, with small counts held back (a Wilson lower bound), then replies.' : view === 'topics' ? 'Grouped by the words they share and the others don’t.' : view === 'questions' ? 'The ones that ask something.' : 'The ones that point at a moment.'}
              </span>
              {hidden > 0 && (
                <button onClick={() => setClean((c) => !c)} aria-pressed={clean} className="font-bold text-fg underline underline-offset-2">
                  {clean ? `${hidden} set aside as spam or hostile: show them` : 'Set spam and hostile ones aside'}
                </button>
              )}
            </p>
          )}
          {view === 'best' && topics.length > 0 && (
            <div className="mb-4 rounded-2xl bg-white/[0.06] p-3.5" data-summary>
              <p className="mb-1.5 text-[12px] font-extrabold uppercase tracking-wide text-dim">What people are talking about</p>
              <ul className="space-y-1.5">
                {topics.slice(0, 3).map((t) => (
                  <li key={t.term} className="text-[13px] leading-snug">
                    <button onClick={() => (setView('topics'), setTopic(t.term))} className="font-extrabold capitalize underline-offset-2 hover:underline">
                      {t.term}
                    </button>{' '}
                    <span className="text-dim">
                      · {t.list.length} comments · “{t.list[0].text.split('\n')[0].slice(0, 110)}
                      {t.list[0].text.length > 110 ? '…' : ''}”
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {view === 'topics' && (
            <div className="mb-4 flex flex-wrap gap-1.5" role="toolbar" aria-label="Topics">
              {topics.map((t) => (
                <button key={t.term} aria-pressed={topic === t.term} onClick={() => setTopic(t.term)} className={`h-9 rounded-full px-3.5 text-[13px] font-bold capitalize ${topic === t.term ? 'bg-accent text-white' : 'bg-white/10 hover:bg-white/20'}`}>
                  {t.term} · {t.list.length}
                </button>
              ))}
              {!topics.length && <p className="text-[14px] text-dim">{extra?.busy ? 'Reading the comments…' : 'There aren’t enough comments that share words to make topics of.'}</p>}
              {topics.length > 0 && !topic && <p className="w-full text-[13px] text-dim">Pick a topic to read what is said about it.</p>}
            </div>
          )}
          <ul className="space-y-5" data-view={view}>
            {shown.map((c) => (
              <CommentRow key={c.id} c={c} videoId={id} onSeek={onSeek} />
            ))}
          </ul>
          {view !== 'ranked' && view !== 'topics' && !shown.length && !extra?.busy && <p className="text-[14px] text-dim">{view === 'questions' ? 'Nobody has asked anything in the comments read so far.' : view === 'moments' ? 'No comment read so far points at a moment.' : 'Nothing to show.'}</p>}
          {extra?.error && (
            <p role="alert" className="mt-4 text-[13px] font-semibold text-amber">
              More comments couldn’t be fetched: {extra.error}
            </p>
          )}
          {next && (
            <button onClick={load} disabled={extra?.busy} className="glass-soft mt-6 flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-bold transition hover:bg-white/[0.14] disabled:opacity-60">
              {extra?.busy && <Spinner className="h-4 w-4" />} More comments
            </button>
          )}
        </>
      )}
    </section>
  );
}

const QUALITY: [QualityPref, string][] = [
  ['auto', 'Auto'],
  ['best', 'Best there is'],
  [2160, '4K'],
  [1440, '1440p'],
  [1080, '1080p'],
  [720, '720p'],
  [480, '480p'],
  [360, '360p'],
];
const DUBS = ['', 'en', 'vi', 'es', 'pt', 'fr', 'de', 'it', 'id', 'hi', 'ja', 'ko', 'ar', 'ru', 'tr', 'pl', 'th'];
/** What each of these was taken from, said plainly. */
const FROM: [string, string, string][] = [
  ['FreeTube', 'https://github.com/FreeTubeApp/FreeTube', 'Subscriptions, likes, playlists and history with no account, kept on this device; SponsorBlock.'],
  ['Flow', 'https://github.com/Flow-Tube/Flow', 'The dislike estimate, carrying on where a video was left, audio only, the pop-up player, and recommendations worked out on the device and shown for what they are.'],
  ['OpenTubeX', 'https://opentubex.org/', 'A–B repeat, blocking a channel, and data you can take with you in an encrypted file.'],
  ['Pure Tuber and GreenTuber', 'https://play.google.com/store/search?q=pure%20tuber&c=apps', 'The floating pop-up player, listening with the picture off, and video with no advertisements in it.'],
  ['DeArrow', 'https://dearrow.ajay.app/', 'The idea of a frame from the video in place of a thumbnail made to be clicked. (Its community titles aren’t used: titles are only tidied here.)'],
];
const MIX = ['Subscriptions', 'New topics', 'The archive'];
/** The three sliders of the For you row. Moving one shares what is left between the other two as they stood. */
export function MixSliders() {
  const mix = useStore(tube, (t) => t.prefs.mix);
  const set = (i: number, v: number) => {
    const m = [...mix] as [number, number, number];
    const [a, b] = [0, 1, 2].filter((x) => x !== i);
    const sum = m[a] + m[b];
    m[i] = v;
    m[a] = sum ? Math.round(((100 - v) * m[a]) / sum / 5) * 5 : Math.round((100 - v) / 10) * 5;
    m[b] = 100 - v - m[a];
    setPrefs({ mix: m });
  };
  return (
    <div className="grid gap-x-5 gap-y-3 sm:grid-cols-3" role="group" aria-label="What For you is made of">
      {MIX.map((name, i) => (
        <label key={name} className="block min-w-0">
          <span className="mb-1 flex items-baseline justify-between text-[13px] font-bold">
            {name} <span className="font-mono text-dim">{mix[i]}%</span>
          </span>
          <input type="range" className="bar thumb w-full" aria-label={`${name}: share of For you`} min={0} max={100} step={5} value={mix[i]} style={{ ['--fill' as string]: `${mix[i]}%` }} onChange={(e) => set(i, Number(e.target.value))} />
        </label>
      ))}
    </div>
  );
}
function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint: string }) {
  return (
    <div className="flex items-center gap-4 py-3">
      <p className="min-w-0 flex-1 text-[14px] font-bold">
        {label}
        <span className="block text-[12px] font-normal leading-snug text-dim">{hint}</span>
      </p>
      <button role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[26px]' : 'left-1'}`} />
      </button>
    </div>
  );
}
/** Your data, as a file you hold: saved (plain, or encrypted with a passphrase) and read back in. */
function DataFiles() {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const notes = useStore(tube, (t) => t.notes);
  const day = new Date().toISOString().slice(0, 10);
  const out = async () => {
    setBusy(true);
    try {
      saveText(await exportData(pass), `pleetube-${day}${pass ? '.encrypted' : ''}.json`);
      toast(pass ? 'Saved, encrypted with your passphrase. Without it the file can’t be read: there is no way to get it back.' : 'Saved as a plain JSON file', 'ok', 5000);
    } catch {
      toast('This browser couldn’t make the file', 'error');
    } finally {
      setBusy(false);
    }
  };
  const read = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    try {
      toast(`Brought in: ${await importData(await f.text(), pass)}`, 'ok', 6000);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const btn = 'flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-[13px] font-bold transition hover:bg-white/20 disabled:opacity-50';
  return (
    <div className="py-3">
      <p className="text-[14px] font-bold">Your data</p>
      <p className="mb-3 text-[12px] leading-snug text-dim">History, likes, subscriptions, playlists, notes and these settings are kept in this browser and nowhere else. Save them as a file to move them to another device. With a passphrase the file is encrypted here before it is saved: keep it in a folder that Syncthing or a WebDAV drive copies between your devices. Pleetube doesn’t do the copying itself.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-[12rem] flex-1">
          <span className="sr-only">Passphrase</span>
          <input type="password" value={pass} onChange={(e) => (setPass(e.target.value), setError(''))} placeholder="Passphrase (leave empty for a plain file)" autoComplete="new-password" aria-invalid={!!error} aria-describedby={error ? 'tube-data-error' : undefined} className="h-10 w-full rounded-full bg-white/10 px-4 text-[13px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]" />
        </label>
        <button onClick={() => void out()} disabled={busy} className={btn}>
          <Download className="h-4 w-4" /> {pass ? 'Save encrypted' : 'Save as JSON'}
        </button>
        <label className={`${btn} cursor-pointer`}>
          <Upload className="h-4 w-4" /> Bring a file in
          <input type="file" accept="application/json,.json" hidden aria-label="Bring a Pleetube data file in" onChange={(e) => (void read(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        <button onClick={() => saveText(notesMarkdown(notes, `${window.location.origin}${window.location.pathname}`), `pleetube-notes-${day}.md`, 'text/markdown')} disabled={!notes.length} className={btn} title="Markdown: Notion, Obsidian and most note apps take it as it is">
          <FileText className="h-4 w-4" /> Notes as Markdown ({notes.length})
        </button>
      </div>
      {error && (
        <p id="tube-data-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
    </div>
  );
}
/** Pleetube's options: nothing here is decided for you, and everything says what it does. */
export function TubeOptions({ open }: { open?: boolean }) {
  const t = useStore(tube, (x) => x);
  const p = t.prefs;
  const row = 'flex flex-wrap items-center gap-x-4 gap-y-2 py-3';
  const chip = (on: boolean) => `h-9 rounded-full px-3 text-[13px] font-bold ${on ? 'bg-fg text-ink' : 'bg-white/10 hover:bg-white/20'}`;
  return (
    <details className="tube-glass mt-5 rounded-3xl px-4" open={open}>
      <summary className="cursor-pointer list-none py-3.5 text-[14px] font-extrabold [&::-webkit-details-marker]:hidden">Pleetube options</summary>
      <div className="divide-y divide-white/10 pb-2">
        <div className="py-3">
          <p className="text-[14px] font-bold">What For you is made of</p>
          <p className="mb-3 text-[12px] leading-snug text-dim">Three piles, mixed in the shares you set. Every video in the row says which pile it came from. Nothing else decides what you are shown.</p>
          <MixSliders />
        </div>
        <div className={row}>
          <p className="min-w-0 flex-1 text-[14px] font-bold">
            Stop the rabbit hole
            <span className="block text-[12px] font-normal leading-snug text-dim">After this many videos in a row on one subject, Pleetube says so and offers something else, or a break.</span>
          </p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Videos in a row before Pleetube says so">
            {[0, 3, 5, 8].map((n) => (
              <button key={n} role="radio" aria-checked={p.rabbit === n} onClick={() => setPrefs({ rabbit: n })} className={chip(p.rabbit === n)}>
                {n || 'Never'}
              </button>
            ))}
          </div>
        </div>
        <Toggle on={p.hideShorts} set={(v) => (setPrefs({ hideShorts: v }), forget())} label="Hide Shorts" hint="The Shorts tab, the rows of Shorts, and Shorts in lists and searches all go." />
        <Toggle on={p.frames} set={(v) => setPrefs({ frames: v })} label="A frame instead of the thumbnail" hint="Shows one of the frames taken from the video itself (picked by the video, so it stays the same) in place of the thumbnail its uploader made to be clicked." />
        <Toggle on={p.calmTitles} set={(v) => setPrefs({ calmTitles: v })} label="Calm titles" hint="TITLES IN CAPITALS are written as sentences, and rows of !!! become one. Nothing else in a title is changed." />
        <div className="py-3">
          <p className="text-[14px] font-bold">Skip these parts</p>
          <p className="mb-2 text-[12px] leading-snug text-dim">Parts that SponsorBlock’s users have marked are jumped over, and Pleetube says so each time. They are shown on the line under the video. (SponsorBlock has no mark for silence, so silent stretches aren’t skipped.)</p>
          <p className="mb-2 text-[12px] font-bold text-fg" data-skipped={t.skipped.n}>
            {t.skipped.n ? `Saved so far: ${t.skipped.n} ${t.skipped.n === 1 ? 'part' : 'parts'} skipped, ${t.skipped.secs >= 60 ? `${Math.floor(t.skipped.secs / 60)} min ${t.skipped.secs % 60} s` : `${t.skipped.secs} s`}.` : 'Nothing has been skipped yet.'}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Parts to skip">
            {SB_KINDS.map(([id, name]) => (
              <button key={id} aria-pressed={p.sb.includes(id)} onClick={() => setPrefs({ sb: p.sb.includes(id) ? p.sb.filter((k) => k !== id) : [...p.sb, id] })} className={chip(p.sb.includes(id))}>
                {name}
              </button>
            ))}
            <button onClick={() => setPrefs({ sb: p.sb.length === SB_KINDS.length ? [] : SB_KINDS.map(([id]) => id) })} className="h-9 rounded-full px-3 text-[13px] font-bold text-dim underline underline-offset-2 hover:text-fg">
              {p.sb.length === SB_KINDS.length ? 'None' : 'All of them'}
            </button>
          </div>
        </div>
        <div className={row}>
          <p className="min-w-0 flex-1 text-[14px] font-bold">
            Start videos at
            <span className="block text-[12px] font-normal text-dim">The best the video has at or under this (with the Plee Bridge; without it the quality is chosen for you).</span>
          </p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Start videos at">
            {QUALITY.map(([q, name]) => (
              <button key={q} role="radio" aria-checked={t.quality === q} onClick={() => tube.set({ quality: q })} className={chip(t.quality === q)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <label className={row}>
          <span className="min-w-0 flex-1 text-[14px] font-bold">
            Auto-dubbing
            <span className="block text-[12px] font-normal text-dim">When a video has a dubbed sound track in this language, it is played instead of the original (this needs the Plee Bridge). The tracks are the video’s own; most videos have none.</span>
          </span>
          <select value={t.dub} onChange={(e) => tube.set({ dub: e.target.value })} aria-label="Auto-dubbing language" className="h-10 rounded-full bg-white/10 px-3.5 text-[13px] font-bold outline-none">
            {DUBS.map((l) => (
              <option key={l} value={l} className="bg-raise">
                {l ? languageName(l) : 'Off: the original'}
              </option>
            ))}
          </select>
        </label>
        <Toggle on={p.autoplay} set={(v) => setPrefs({ autoplay: v })} label="Play the next one by itself" hint="When a video ends: the next in your queue, or with nothing queued the first suggestion. Off, a video ends and that is that." />
        <Toggle on={p.showProgress} set={(v) => setPrefs({ showProgress: v })} label="The line under the video" hint="Where the video is, with skipped parts and your notes marked on it." />
        <Toggle on={p.showComments} set={(v) => setPrefs({ showComments: v })} label="Comments" hint="Off, they aren’t fetched at all." />
        <Toggle on={p.showRelated} set={(v) => setPrefs({ showRelated: v })} label="Suggestions beside a video" hint="The videos listed as related. Off, the page ends with the video." />
        <DataFiles />
        {t.blocked.length > 0 && (
          <div className="py-3">
            <p className="mb-2 text-[14px] font-bold">Blocked channels</p>
            <ul className="flex flex-wrap gap-2">
              {t.blocked.map((c) => (
                <li key={c.id}>
                  <button onClick={() => (toggleBlock(c), toast(`${c.name} is shown again`, 'ok'))} className="h-9 rounded-full bg-white/10 px-3.5 text-[13px] font-bold hover:bg-white/20" aria-label={`Unblock ${c.name}`}>
                    {c.name} ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="py-3">
          <p className="mb-2 text-[14px] font-bold">Where these came from</p>
          <ul className="space-y-2 text-[13px] leading-snug text-dim">
            {FROM.map(([name, href, what]) => (
              <li key={name}>
                <a href={href} target="_blank" rel="noopener noreferrer" className="font-bold text-fg underline-offset-2 hover:underline">
                  {name}
                </a>
                : {what}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] leading-snug text-faint">They are apps of their own; none of their code is here. Pleetube sends no usage data anywhere: what it fetches is what you ask to see.</p>
        </div>
      </div>
    </details>
  );
}
