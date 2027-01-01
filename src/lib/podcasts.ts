import { api, qs } from './api';
import { engine } from './engine';
import { isPodcast } from './sources';
import { createStore, settings } from './store';
import type { Track } from './types';

/**
 * Podcast mode, after AntennaPod (github.com/AntennaPod/AntennaPod), the open-source podcast player for Android.
 * AntennaPod itself is an Android app and can't run in a web page. This does what it does, the way it does it:
 * podcasts are found in Apple's public directory or added by their RSS address, their feeds are read for episodes,
 * and episodes are played from the address the feed gives. As there: subscriptions, a place kept in every episode,
 * episodes marked as played when they finish, a speed of their own, and rewind and fast-forward buttons.
 * Everything is kept on this device. (See api/_podcast.js for the reading of feeds.)
 */
export interface Show {
  /** Apple's number for the podcast, when it was found there ('' for one added by its address). */
  id: string;
  feed: string;
  title: string;
  author: string;
  image: string;
}
export interface Episode {
  id: string;
  url: string;
  title: string;
  date: string | null;
  duration: number;
  about: string;
  image: string;
}
export interface Feed extends Show {
  about: string;
  link: string;
  episodes: Episode[];
}
export interface Listed {
  id: string;
  title: string;
  author: string;
  image: string;
  genre?: string;
}
interface PodState {
  subs: Show[];
  /** Seconds reached in each episode that was left part-way. */
  pos: Record<string, number>;
  /** Episodes that were heard to the end (or marked so), and when. */
  played: Record<string, number>;
  /** The episodes last listened to, newest first, with the podcast each belongs to. */
  recent: { track: Track; show: Show }[];
  speed: number;
  /** The speed music was playing at before an episode started, to go back to afterwards. */
  music: { speed: number; vinyl: boolean } | null;
}
const KEY = 'plee.podcasts';
const DEFAULTS: PodState = { subs: [], pos: {}, played: {}, recent: [], speed: 1, music: null };
function read(): PodState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
export const podcasts = createStore<PodState>(read());
podcasts.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(podcasts.get()));
  } catch {
    /* kept for this visit only */
  }
});

/** AntennaPod's own defaults: back ten seconds, on thirty. */
export const REWIND = 10;
export const FORWARD = 30;
export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];

export const topPodcasts = (country: string) => api<{ country: string; podcasts: Listed[] }>(`/api/sources?${qs({ action: 'podcast', op: 'top', country })}`);
export const searchPodcasts = (q: string) => api<{ podcasts: Listed[] }>(`/api/sources?${qs({ action: 'podcast', op: 'search', q })}`);
export const loadFeed = (by: { id?: string; url?: string }) => api<Feed>(`/api/sources?${qs({ action: 'podcast', op: 'feed', id: by.url ? undefined : by.id, url: by.url })}`);
/** The page of a podcast: by Apple's number when it has one, otherwise by its feed's address. */
export const showHref = (s: { id?: string; feed?: string }) => `/podcast?${s.id ? `id=${s.id}` : `feed=${encodeURIComponent(s.feed || '')}`}`;

export const episodeTrack = (e: Episode, show: Show & { link?: string }): Track => ({ videoId: e.id, title: e.title, artist: show.title, album: { name: show.title }, thumb: e.image || show.image, duration: e.duration, url: show.link || undefined });
export const isSubscribed = (feed: string) => podcasts.get().subs.some((s) => s.feed === feed);
export function toggleSubscribe(show: Show) {
  const { subs } = podcasts.get();
  const has = subs.some((s) => s.feed === show.feed);
  podcasts.set({ subs: has ? subs.filter((s) => s.feed !== show.feed) : [{ id: show.id, feed: show.feed, title: show.title, author: show.author, image: show.image }, ...subs] });
  return !has;
}
export function setPlayed(id: string, played: boolean) {
  const s = podcasts.get();
  const next = { ...s.played };
  const pos = { ...s.pos };
  if (played) {
    next[id] = Date.now();
    delete pos[id];
  } else delete next[id];
  podcasts.set({ played: next, pos });
}
/** Play an episode from where it was left. The podcast it belongs to is remembered for "Continue listening". */
export function playEpisode(e: Episode, show: Show & { link?: string }) {
  const track = episodeTrack(e, show);
  const s = podcasts.get();
  podcasts.set({ recent: [{ track, show: { id: show.id, feed: show.feed, title: show.title, author: show.author, image: show.image } }, ...s.recent.filter((r) => r.track.videoId !== e.id)].slice(0, 12) });
  engine.playQueue([track], 0);
}
export function setPodcastSpeed(speed: number) {
  podcasts.set({ speed });
  const cur = engine.getState().current;
  if (cur && isPodcast(cur.videoId)) settings.set({ speed });
}

/* ---- the inbox: what is new from the podcasts you follow (AntennaPod's Inbox) ---- */

export interface Fresh {
  episode: Episode;
  show: Show;
}
/**
 * Episodes from the last two weeks that haven't been played, newest first: the feeds of the podcasts followed are
 * read (the fifteen followed most recently), three at a time. A feed that can't be read is counted, not fatal.
 */
export async function newEpisodes(subs: Show[]): Promise<{ list: Fresh[]; failed: number }> {
  const since = Date.now() - 14 * 86400000;
  const { played } = podcasts.get();
  const out: Fresh[] = [];
  let failed = 0;
  const todo = subs.slice(0, 15);
  for (let i = 0; i < todo.length; i += 3) {
    const got = await Promise.allSettled(todo.slice(i, i + 3).map((s) => loadFeed(s.id ? { id: s.id } : { url: s.feed })));
    got.forEach((r, n) => {
      const sub = todo[i + n];
      if (r.status !== 'fulfilled') return void failed++;
      const feed = r.value;
      keepUp(sub, feed);
      const show = { id: sub.id, feed: feed.feed, title: feed.title, author: feed.author, image: feed.image };
      out.push(...feed.episodes.filter((e) => e.date && Date.parse(e.date) > since && !played[e.id]).slice(0, 3).map((episode) => ({ episode, show })));
    });
  }
  return { list: out.sort((a, b) => Date.parse(b.episode.date!) - Date.parse(a.episode.date!)).slice(0, 12), failed };
}
/** A podcast added from an OPML file has only a name and an address: its picture and its real address are filled in once its feed has been read. */
export function keepUp(sub: Show, feed: Feed) {
  if (sub.feed === feed.feed && sub.image === feed.image && sub.title === feed.title) return;
  podcasts.set((p) => ({ subs: p.subs.map((s) => (s.feed === sub.feed ? { ...s, feed: feed.feed, title: feed.title || s.title, author: feed.author || s.author, image: feed.image || s.image } : s)).filter((s, i, all) => all.findIndex((x) => x.feed === s.feed) === i) }));
}

/* ---- OPML: the file podcast apps use to hand a list of subscriptions to one another ---- */

const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function exportOpml(): number {
  const { subs } = podcasts.get();
  const body = subs.map((s) => `      <outline type="rss" text="${xml(s.title)}" title="${xml(s.title)}" xmlUrl="${xml(s.feed)}" />`).join('\n');
  const file = `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>Plee Music podcasts</title>\n    <dateCreated>${new Date().toUTCString()}</dateCreated>\n  </head>\n  <body>\n    <outline text="Podcasts">\n${body}\n    </outline>\n  </body>\n</opml>\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([file], { type: 'text/x-opml' }));
  a.download = 'plee-music-podcasts.opml';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return subs.length;
}
/** Read an OPML file: every outline in it that names a feed is followed. Returns how many were new, and how many were there already. */
export function importOpml(text: string): { added: number; already: number } {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('opml')) throw new Error('That file isn’t an OPML file. Export one from your podcast app (in AntennaPod: Settings → Import/Export → OPML export).');
  const have = new Set(podcasts.get().subs.map((s) => s.feed.replace(/^http:/, 'https:')));
  const fresh: Show[] = [];
  let already = 0;
  for (const o of Array.from(doc.querySelectorAll('outline[xmlUrl]')).slice(0, 300)) {
    const raw = (o.getAttribute('xmlUrl') || '').trim();
    if (!/^https?:\/\/\S+\.\S+/i.test(raw) || raw.length > 500) continue;
    const feed = raw.replace(/^http:/i, 'https:');
    if (have.has(feed)) {
      already++;
      continue;
    }
    have.add(feed);
    fresh.push({ id: '', feed, title: (o.getAttribute('text') || o.getAttribute('title') || new URL(feed).hostname).slice(0, 200), author: '', image: '' });
  }
  if (!fresh.length && !already) throw new Error('That OPML file names no podcast feeds.');
  if (fresh.length) podcasts.set((p) => ({ subs: [...p.subs, ...fresh].slice(0, 400) }));
  return { added: fresh.length, already };
}

/* ---- what the player does differently while an episode is playing ---- */

let inEpisode = false;
let lastId = '';
let resume: { id: string; at: number } | null = null;
let unsaved = 0;
let speedDue = false;

function onChange() {
  const st = engine.getState();
  const cur = st.current;
  const id = cur?.videoId || '';
  // An episode picked up from the last visit is there before the player has settled its speed: the podcasts' own
  // speed is given to it again when it first plays.
  if (speedDue && st.playing && cur && isPodcast(id)) {
    speedDue = false;
    if (settings.get().speed !== podcasts.get().speed) settings.set({ speed: podcasts.get().speed });
  }
  if (id === lastId) return;
  lastId = id;
  speedDue = !!cur && isPodcast(id);
  const pod = !!cur && isPodcast(id);
  const s = podcasts.get();
  if (pod && !inEpisode) {
    // An episode starts: music's speed is put by, and the podcasts' own speed is used (the voice keeps its pitch).
    inEpisode = true;
    if (!s.music) podcasts.set({ music: { speed: settings.get().speed || 1, vinyl: st.djVinyl } });
    if (st.djVinyl) engine.setVinyl(false);
    if (settings.get().speed !== s.speed) settings.set({ speed: s.speed });
  } else if (!pod && (inEpisode || s.music)) {
    inEpisode = false;
    if (s.music) {
      if (cur) {
        settings.set({ speed: s.music.speed });
        if (s.music.vinyl) engine.setVinyl(true);
      }
      if (cur || !s.music) podcasts.set({ music: null });
    }
  }
  // The place the episode was left at is gone back to once it is really playing.
  const at = pod ? s.pos[id] || 0 : 0;
  resume = at > 15 ? { id, at } : null;
}
function tick() {
  const st = engine.getState();
  const cur = st.current;
  if (!cur || !isPodcast(cur.videoId) || !st.playing || st.buffering) return;
  const now = engine.now();
  const dur = st.duration || cur.duration || 0;
  if (resume && resume.id === cur.videoId && now > 0.3) {
    const to = resume.at;
    resume = null;
    if (now < to - 8 && (!dur || to < dur - 30)) return engine.seek(Math.max(0, to - 3));
  }
  if (resume) return;
  const s = podcasts.get();
  if (dur > 60 && now > dur - 25) {
    if (!s.played[cur.videoId]) setPlayed(cur.videoId, true);
    return;
  }
  // The place is written down every five seconds.
  if (now > 5 && ++unsaved >= 5) {
    unsaved = 0;
    podcasts.set({ pos: { ...s.pos, [cur.videoId]: Math.floor(now) } });
  }
}
let started = false;
export function initPodcasts() {
  if (started) return;
  started = true;
  engine.subscribe(onChange);
  window.setInterval(tick, 1000);
  // Leaving the page: the place is written down at once.
  window.addEventListener('pagehide', () => {
    const st = engine.getState();
    if (st.current && isPodcast(st.current.videoId) && engine.now() > 5 && !podcasts.get().played[st.current.videoId]) podcasts.set({ pos: { ...podcasts.get().pos, [st.current.videoId]: Math.floor(engine.now()) } });
  });
  onChange();
}
