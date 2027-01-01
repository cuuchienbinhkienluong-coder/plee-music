import { ASK, PARSE, PLAYER, SP, WEB, body as itBody, parsePlayer } from '../../api/_tube.js';
import { bridge, bridgeAsk, bridgeText, check } from './bridge';
import { API_BASE } from './native';
import { createStore } from './store';

/**
 * Pleetube: a video client inside Plee Music.
 *
 * Its source is asked two ways (see api/_tube.js, which both ways share). With the Plee Bridge extension the
 * person's own browser does the asking, and a video comes as files that Pleetube's own player plays. Without it
 * the app's server does the asking, and a video plays in the service's embedded player, kept out of sight behind
 * Pleetube's own controls. Everything about the person watching (history, likes, subscriptions, playlists,
 * notes, the settings of the recommendations) is kept on this device: there is no account.
 */
export interface TubeVideo {
  id: string;
  title: string;
  thumb: string;
  channel: string;
  channelId: string;
  avatar: string;
  /** Seconds; 0 when it isn't known (a live stream). */
  duration: number;
  views: number;
  /** "3 days ago", as the service words it. */
  when: string;
  live: boolean;
  short: boolean;
  /** When it was uploaded (ms), where it is said. */
  at?: number;
  /** In the Top 100: the topic it was found under. */
  topic?: string;
  /** In the For you row: why it is there, said plainly. */
  why?: string;
}
export interface TubeChannelHit {
  id: string;
  name: string;
  thumb: string;
  about: string;
  subs: number;
}
export interface Rendition {
  url: string;
  /** "1080p", "2160p60"… */
  label: string;
  height: number;
  mime: string;
  /** Frames a second, where the server says (for stepping a frame at a time). */
  fps?: number;
}
export interface Caption {
  label: string;
  lang: string;
  /** Where its file is. */
  url: string;
}
export interface TubeStream {
  id: string;
  title: string;
  description: string;
  channel: string;
  channelId: string;
  avatar: string;
  subs: number;
  views: number;
  likes: number;
  date: string;
  duration: number;
  live: boolean;
  thumb: string;
  /** An adaptive (HLS) stream of the whole video, for a live video. */
  hls: string | null;
  /** Files with picture and sound together. Usually one, at 360p. */
  whole: Rendition[];
  /** Picture only, one for each resolution this browser can play: played beside `sound`, the two kept in step. */
  picture: Rendition[];
  sound: { url: string; mime: string } | null;
  /**
   * The sound in other languages, when the video has it: YouTube's own audio tracks (its automatic dubbing, or a
   * dub the channel uploaded), exactly as YouTube serves them. Nothing is translated or voiced by this app.
   */
  dubs: AudioTrack[];
  captions: Caption[];
  related: TubeVideo[];
  /** What to ask for the page's transcript, when it has one and there are no caption files. */
  transcriptParams: string | null;
  /** What to ask for the first page of comments. */
  commentsToken: string | null;
  commentCount: number;
}
export interface AudioTrack {
  id: string;
  /** As YouTube names it: "Spanish", "Vietnamese (auto-dubbed)"… */
  name: string;
  /** "es", "vi-VN"… */
  locale: string;
  kind: 'dubbed' | 'descriptive';
  url: string;
  mime: string;
}
export interface Sub {
  id: string;
  name: string;
  avatar: string;
}
export type QualityPref = 'auto' | 'best' | 2160 | 1440 | 1080 | 720 | 480 | 360;

/* ------------------------------------------------ what is kept on this device ------------------------------------------------ */

const KEY = 'plee.tube';
/** What the store is read from: also used when a file of someone's data is brought in. */
export const readKept = () => load();
/** A marked part was jumped: it is added to the tally. */
export const skippedPart = (secs: number) => tube.set((t) => ({ skipped: { n: t.skipped.n + 1, secs: Math.round(t.skipped.secs + secs) } }));
export const setPrefs = (p: Partial<Prefs>) => tube.set({ prefs: { ...tube.get().prefs, ...p } });
const LOG_MAX = 2500;
/** One sitting with one video: when it began, and for how long it was really played. */
export interface Watch {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  avatar: string;
  thumb: string;
  short: boolean;
  /** When it was started (ms). */
  at: number;
  /** Seconds it played for. */
  secs: number;
}
interface Kept {
  /** (No longer used: kept so that data saved by an older version still reads.) */
  instance: string;
  region: string;
  history: TubeVideo[];
  /** Every video started, newest first: what the recap is counted from. */
  log: Watch[];
  /** Videos liked here. They are kept on this device: YouTube isn't told. */
  likes: TubeVideo[];
  /** Channels subscribed to here, with no account (as FreeTube does it). */
  subs: Sub[];
  /** Channels whose videos are left out of every list (after OpenTubeX's channel blocking). */
  blocked: Sub[];
  /** The quality a video starts at. */
  quality: QualityPref;
  /** The language to hear a video in when YouTube has a dubbed track in it ("" for the original, always). */
  dub: string;
  /** Where videos were left, in seconds, to carry on from. */
  pos: Record<string, number>;
  prefs: Prefs;
  /** What SponsorBlock's marks have saved so far: how many parts were jumped, and how many seconds they were. */
  skipped: { n: number; secs: number };
  playlists: Playlist[];
  /** What plays next, in order. */
  queue: TubeVideo[];
  notes: Note[];
}
/** Everything about how Pleetube behaves that the person watching can set. Nothing here is decided for them. */
export interface Prefs {
  /** The For you row: how much of it comes from subscriptions, from topics not watched lately, and from the archive. They add up to 100. */
  mix: [number, number, number];
  /** How many videos on one subject in a row before Pleetube says so (0: never). */
  rabbit: number;
  hideShorts: boolean;
  /** A frame from the video in place of the thumbnail its uploader made. */
  frames: boolean;
  /** TITLES IN CAPITALS written as sentences. */
  calmTitles: boolean;
  /** The kinds of part SponsorBlock skips (none: nothing is skipped). */
  sb: string[];
  /** Even out the loudness between videos. */
  level: boolean;
  showComments: boolean;
  showRelated: boolean;
  showProgress: boolean;
  /** When a video ends, play the next of the queue (or, with nothing queued, the first suggestion). */
  autoplay: boolean;
  speed: number;
  /** The line being said, under the video, word by word. */
  subs: boolean;
  /** Read the translated subtitles aloud when a video has no dubbed track of its own in the language asked for. */
  speakDub: boolean;
  /** A model on this computer to put questions to (Ollama's name for it); empty for none. */
  ollama: string;
}
export interface Playlist {
  id: string;
  name: string;
  videos: TubeVideo[];
}
/** A note on a moment of a video. */
export interface Note {
  video: string;
  title: string;
  channel: string;
  /** Seconds into the video. */
  t: number;
  text: string;
  /** When it was written (ms). */
  at: number;
}
export const SB_KINDS: [string, string, string][] = [
  ['sponsor', 'Sponsors', 'a sponsor'],
  ['selfpromo', 'Self-promotion', 'self-promotion'],
  ['interaction', '“Like and subscribe” reminders', 'a reminder to subscribe'],
  ['intro', 'Intros', 'the intro'],
  ['outro', 'Outros and end cards', 'the end cards'],
  ['preview', 'Previews and recaps', 'a preview'],
  ['music_offtopic', 'Non-music parts of music videos', 'a part with no music'],
  ['filler', 'Filler and tangents', 'filler'],
];
export const DEFAULT_PREFS: Prefs = { mix: [70, 20, 10], rabbit: 5, hideShorts: false, frames: false, calmTitles: true, sb: ['sponsor', 'selfpromo', 'interaction'], level: false, showComments: true, showRelated: true, showProgress: true, autoplay: false, speed: 1, subs: false, speakDub: false, ollama: '' };
function prefsOf(r: Partial<Prefs> | undefined, old: { sponsor?: boolean }): Prefs {
  const d = DEFAULT_PREFS;
  const bool = (v: unknown, f: boolean) => (typeof v === 'boolean' ? v : f);
  const mix = Array.isArray(r?.mix) && r.mix.length === 3 && r.mix.every((n) => typeof n === 'number' && n >= 0) && r.mix[0] + r.mix[1] + r.mix[2] === 100 ? (r.mix as [number, number, number]) : d.mix;
  return {
    mix,
    rabbit: typeof r?.rabbit === 'number' && r.rabbit >= 0 && r.rabbit <= 20 ? Math.round(r.rabbit) : d.rabbit,
    hideShorts: bool(r?.hideShorts, d.hideShorts),
    frames: bool(r?.frames, d.frames),
    calmTitles: bool(r?.calmTitles, d.calmTitles),
    sb: Array.isArray(r?.sb) ? r.sb.filter((k) => SB_KINDS.some(([id]) => id === k)) : old.sponsor === false ? [] : d.sb,
    level: bool(r?.level, d.level),
    showComments: bool(r?.showComments, d.showComments),
    showRelated: bool(r?.showRelated, d.showRelated),
    showProgress: bool(r?.showProgress, d.showProgress),
    autoplay: bool(r?.autoplay, d.autoplay),
    speed: typeof r?.speed === 'number' && r.speed >= 0.25 && r.speed <= 3 ? Math.round(r.speed * 20) / 20 : 1,
    subs: bool(r?.subs, false),
    speakDub: bool(r?.speakDub, false),
    ollama: typeof r?.ollama === 'string' && /^[\w.:/-]{0,60}$/.test(r.ollama) ? r.ollama : '',
  };
}
const vids = (v: unknown, max: number): TubeVideo[] => (Array.isArray(v) ? v.filter((x: TubeVideo) => x && typeof x.id === 'string' && typeof x.title === 'string').slice(0, max) : []);
const QUALITIES: QualityPref[] = ['auto', 'best', 2160, 1440, 1080, 720, 480, 360];
const subsOf = (v: unknown): Sub[] => (Array.isArray(v) ? v.filter((c: Sub) => c && typeof c.id === 'string' && typeof c.name === 'string').slice(0, 300) : []);
function load(): Kept {
  const lang = (navigator.language || 'en-US').toUpperCase();
  const guess = /-([A-Z]{2})$/.exec(lang)?.[1] || ({ VI: 'VN', JA: 'JP', KO: 'KR', EN: 'US', PT: 'BR', HI: 'IN' } as Record<string, string>)[lang.slice(0, 2)] || 'US';
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      instance: typeof r.instance === 'string' ? r.instance : '',
      region: /^[A-Z]{2}$/.test(r.region) ? r.region : guess,
      history: Array.isArray(r.history) ? r.history.filter((v: TubeVideo) => v && typeof v.id === 'string' && typeof v.title === 'string').slice(0, 80) : [],
      log: Array.isArray(r.log) ? r.log.filter((w: Watch) => w && typeof w.id === 'string' && typeof w.at === 'number' && typeof w.secs === 'number').slice(0, LOG_MAX) : [],
      likes: Array.isArray(r.likes) ? r.likes.filter((v: TubeVideo) => v && typeof v.id === 'string' && typeof v.title === 'string').slice(0, 500) : [],
      subs: subsOf(r.subs),
      blocked: subsOf(r.blocked),
      quality: QUALITIES.includes(r.quality) ? r.quality : 'auto',
      dub: typeof r.dub === 'string' && /^[a-z]{0,3}$/.test(r.dub) ? r.dub : '',
      pos: r.pos && typeof r.pos === 'object' ? Object.fromEntries(Object.entries(r.pos as Record<string, number>).filter(([, n]) => typeof n === 'number').slice(-150)) : {},
      prefs: prefsOf(r.prefs, r),
      skipped: { n: Number(r.skipped?.n) || 0, secs: Number(r.skipped?.secs) || 0 },
      playlists: Array.isArray(r.playlists) ? r.playlists.filter((l: Playlist) => l && typeof l.id === 'string' && typeof l.name === 'string').slice(0, 60).map((l: Playlist) => ({ id: l.id, name: l.name.slice(0, 80), videos: vids(l.videos, 500) })) : [],
      queue: vids(r.queue, 100),
      notes: Array.isArray(r.notes) ? r.notes.filter((n: Note) => n && typeof n.video === 'string' && typeof n.t === 'number' && typeof n.text === 'string').slice(0, 2000) : [],
    };
  } catch {
    return { instance: '', region: guess, history: [], log: [], likes: [], subs: [], blocked: [], quality: 'auto', dub: '', pos: {}, prefs: DEFAULT_PREFS, skipped: { n: 0, secs: 0 }, playlists: [], queue: [], notes: [] };
  }
}
export const tube = createStore<Kept>(load());
tube.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(tube.get()));
  } catch {
    /* kept for this visit only */
  }
});
/** A video was started: it goes to the top of the history, and a new line is opened in the log. Returns that line's time, to add seconds to. */
export function remember(v: TubeVideo): number {
  const at = Date.now();
  const t = tube.get();
  tube.set({
    history: [v, ...t.history.filter((h) => h.id !== v.id)].slice(0, 80),
    log: [{ id: v.id, title: v.title, channel: v.channel, channelId: v.channelId, avatar: v.avatar, thumb: v.thumb, short: v.short, at, secs: 0 }, ...t.log].slice(0, LOG_MAX),
  });
  return at;
}
/** Seconds played since the last time this was called, added to the line that `remember` opened. */
export function watched(at: number, secs: number) {
  if (!at || secs <= 0) return;
  const log = tube.get().log;
  const i = log.findIndex((w) => w.at === at);
  if (i < 0) return;
  const next = log.slice();
  next[i] = { ...log[i], secs: Math.round((log[i].secs + secs) * 10) / 10 };
  tube.set({ log: next });
}

/* ------------------------------------------------ asking ------------------------------------------------ */

export interface Topic {
  label: string;
  query: string;
}
const SETUP_KEY = 'plee.tube.setup3';
let topicsP: Promise<Topic[]> | null = null;
/** The topics Pleetube's lists are gathered from: from the app's database; the copy kept on this device answers at once on later visits. */
export function topics(): Promise<Topic[]> {
  if (topicsP) return topicsP;
  let kept: Topic[] | null = null;
  try {
    const r = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null') as Topic[] | null;
    if (Array.isArray(r) && r.length) kept = r;
  } catch {
    /* nothing kept */
  }
  const fresh = fetch(`${API_BASE}/api/yt?action=tube&op=setup`)
    .then((r) => (r.ok ? (r.json() as Promise<{ topics: Topic[] }>) : Promise.reject(new Error(String(r.status)))))
    .then((r) => {
      const got = (r.topics || []).filter((t) => t && t.label && t.query);
      if (!got.length) throw new Error('empty');
      localStorage.setItem(SETUP_KEY, JSON.stringify(got));
      return got;
    });
  topicsP = kept ? Promise.resolve(kept) : fresh.catch(() => ((topicsP = null), [] as Topic[]));
  if (kept) fresh.catch(() => {});
  return topicsP;
}

type Op = 'search' | 'watch' | 'comments' | 'channel' | 'transcript';
type Args = Record<string, string | undefined>;
/** Answers are kept: in memory for this visit and in the tab's storage, so going back to a page is instant. */
const memo = new Map<string, { at: number; data: unknown }>();
const flying = new Map<string, Promise<unknown>>();
const STORE = 'plee.tube.y:';
function kept<T>(key: string, ttl: number): T | null {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  try {
    const r = JSON.parse(sessionStorage.getItem(STORE + key) || 'null') as { at: number; data: T } | null;
    if (r && Date.now() - r.at < ttl) {
      memo.set(key, r);
      return r.data;
    }
  } catch {
    /* nothing kept */
  }
  return null;
}
async function fromServer<T>(op: string, a: Args, cap: number): Promise<T> {
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), cap);
  try {
    const qs = new URLSearchParams({ action: 'tube', op, gl: tube.get().region });
    for (const k in a) if (a[k]) qs.set(k, a[k]!);
    const res = await fetch(`${API_BASE}/api/yt?${qs}`, { signal: stop.signal });
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !data) throw new Error(data?.error || `Pleetube’s server answered ${res.status}.`);
    return data;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw new Error('The videos didn’t come in time.');
    if ((err as Error).name === 'TypeError') throw new Error('You appear to be offline. Check your connection and try again.');
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}
/**
 * Ask for something. With the Plee Bridge the person's own browser asks and the answer is boiled down here;
 * when that fails, or without the Bridge, the app's server asks and boils it down, with the same code.
 */
async function ask<T>(op: Op | 'feed', a: Args, { ttl = 15 * 60 * 1000, cap = 12000 }: { ttl?: number; cap?: number } = {}): Promise<T> {
  const key = `${op}:${tube.get().region}:${JSON.stringify(a)}`;
  const hit = kept<T>(key, ttl);
  if (hit) return hit;
  const going = flying.get(key);
  if (going) return going as Promise<T>;
  const p = (async () => {
    let data: T | null = null;
    if (op !== 'feed' && (bridge.get().checked ? bridge.get().on : await check())) {
      try {
        const [endpoint, rest] = ASK[op](a as never) as [string, object];
        data = PARSE[op]((await bridgeAsk(endpoint, itBody(WEB, tube.get().region, rest))) as never, a as never) as T;
      } catch {
        data = null;
      }
    }
    data ??= await fromServer<T>(op, a, cap);
    const entry = { at: Date.now(), data };
    memo.set(key, entry);
    try {
      sessionStorage.setItem(STORE + key, JSON.stringify(entry));
    } catch {
      /* the storage is full: it is kept in memory only */
    }
    return data;
  })().finally(() => flying.delete(key));
  flying.set(key, p);
  return p;
}
/** A channel was blocked, or Shorts hidden: what is kept is dropped, so that the next answers are new. */
export function forget() {
  memo.clear();
  try {
    Object.keys(sessionStorage).filter((k) => k.startsWith(STORE) || k.startsWith('plee.tube.top:')).forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* nothing to drop */
  }
}

/* ------------------------------------------------ what comes back ------------------------------------------------ */

const str = (v: unknown) => (typeof v === 'string' ? v : '');
export function ago(ms: number): string {
  if (!ms) return '';
  const d = Math.max(0, Date.now() - ms) / 86400000;
  const say = (n: number, unit: string) => `${Math.round(n)} ${unit}${Math.round(n) === 1 ? '' : 's'} ago`;
  return d < 1 ? 'today' : d < 7 ? say(d, 'day') : d < 31 ? say(d / 7, 'week') : d < 365 ? say(d / 30.4, 'month') : say(d / 365, 'year');
}
/** A list as it is shown: blocked channels and (when hidden) Shorts left out, and every video noted for the watch page. */
function tidy(list: TubeVideo[] | undefined): TubeVideo[] {
  const t = tube.get();
  const out = new Set(t.blocked.map((c) => c.id));
  const got = (list || []).filter((v) => v && !out.has(v.channelId) && !(t.prefs.hideShorts && v.short)).map((v) => (v.when || !v.at ? v : { ...v, when: ago(v.at) }));
  got.forEach((v) => seen.set(v.id, v));
  return got;
}

/* ------------------------------------------------ how a video is shown ------------------------------------------------ */

/** A TITLE IN CAPITALS as a sentence; a title with a wall of !!! or ??? without it. Others are left as they are. */
export function calm(title: string): string {
  let t = title.replace(/([!?])\1{1,}/g, '$1').replace(/\s{2,}/g, ' ');
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 8 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.7)
    // Every word gets a capital and no more (names can't be told from other words), and the handful of short
    // words that are written in capitals stay so.
    t = t.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\b(4k|8k|hd|uhd|mv|dj|usa|uk|nba|nfl|ufc|ai|tv|pc|gta|diy|asmr)\b/gi, (m) => m.toUpperCase()).replace(/\b(Vs|Ft|Feat)\b/g, (m) => m.toLowerCase());
  return t.trim();
}
export const titleOf = (v: { title: string }, p: Prefs = tube.get().prefs) => (p.calmTitles ? calm(v.title) : v.title);
/**
 * The picture for a video. With "frames" on it is one of the three frames YouTube itself takes from the video
 * (a quarter, half and three quarters of the way through; which one is picked by the video's id, so it stays
 * the same), in place of the thumbnail the uploader made to be clicked.
 */
export function pictureOf(v: { id: string; thumb: string }, p: Prefs = tube.get().prefs): string {
  if (!p.frames || !v.thumb) return v.thumb;
  let h = 0;
  for (const c of v.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return v.thumb.replace(/\/vi(_webp)?\/([\w-]{11})\/[\w-]+\.(jpg|webp)(\?.*)?$/, (_m, _w, id: string) => `/vi/${id}/hq${(h % 3) + 1}.jpg`);
}

/** A card was pointed at: what its page needs is asked for now, so that the page opens with it. */
export const warm = (id: string) => void ask('watch', { id }, { ttl: 10 * 60 * 1000 }).catch(() => {});
/** What is known of a video from the lists it was seen in, to put on the watch page before the answer comes. */
const seen = new Map<string, TubeVideo>();
export const known = (id: string) => seen.get(id) || tube.get().history.find((v) => v.id === id) || null;

export interface SearchPage {
  videos: TubeVideo[];
  channels: TubeChannelHit[];
  next: string | null;
}
export type TubeFilter = 'all' | 'videos' | 'channels';
/** `next` is what the page before handed back. `sort`: the most watched of all time, of this month, or of this week. */
export async function search(q: string, filter: TubeFilter, next?: string, sort?: 'views' | 'month' | 'week'): Promise<SearchPage> {
  const sp = sort === 'views' ? SP.allTop : sort === 'month' ? SP.monthTop : sort === 'week' ? SP.weekTop : filter === 'videos' ? SP.videos : filter === 'channels' ? SP.channels : '';
  const p = await ask<SearchPage>('search', next ? { next } : { q, sp });
  return { videos: tidy(p.videos), channels: p.channels || [], next: p.next || null };
}

export interface ChannelPage {
  id: string;
  name: string;
  avatar: string;
  banner: string;
  about: string;
  subs: number;
  verified: boolean;
  videos: TubeVideo[];
  next: string | null;
  /** Set when the channel's Shorts can be asked for. */
  shortsTab: string | null;
}
export async function channel(id: string): Promise<ChannelPage> {
  const c = await ask<ChannelPage>('channel', { id, tab: 'videos' });
  if (!c.name) throw new Error('That channel couldn’t be opened. It may have been closed.');
  return { ...c, videos: tidy(c.videos), shortsTab: 'shorts' };
}
export async function channelMore(id: string, next: string): Promise<{ videos: TubeVideo[]; next: string | null }> {
  const c = await ask<ChannelPage>('channel', { id, next });
  return { videos: tidy(c.videos).map((v) => ({ ...v, channelId: v.channelId || id })), next: c.next || null };
}
/** A channel's Shorts. */
export async function channelShorts(c: ChannelPage): Promise<TubeVideo[]> {
  const got = await ask<ChannelPage>('channel', { id: c.id, tab: 'shorts' });
  return (got.videos || []).filter((v) => v.short || !v.duration || v.duration <= 62).map((v) => ({ ...v, short: true, channel: c.name, channelId: c.id, avatar: c.avatar }));
}
/** What can be said of a channel from the videos it shows: how often it uploads, how long they run, which did best. */
export function channelFacts(list: TubeVideo[]) {
  const dated = list.filter((v) => v.at).sort((a, b) => b.at! - a.at!);
  const span = dated.length > 2 ? (dated[0].at! - dated[dated.length - 1].at!) / 86400000 : 0;
  const lengths = list.filter((v) => v.duration > 0).map((v) => v.duration).sort((a, b) => a - b);
  const viewed = list.filter((v) => v.views > 0);
  return {
    count: list.length,
    latest: dated[0] || null,
    /** Days between uploads, going by the dated videos shown. */
    every: span > 0 ? span / (dated.length - 1) : 0,
    typical: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
    best: viewed.length ? viewed.reduce((a, b) => (b.views > a.views ? b : a)) : null,
    views: viewed.reduce((a, v) => a + v.views, 0),
  };
}
/** The web addresses written in a channel's description. */
export const linksIn = (text: string) => [...new Set(text.match(/https?:\/\/[^\s<>"')\]]+/g) || [])].slice(0, 8);

/* ------------------------------------------------ Shorts ------------------------------------------------ */

/**
 * A feed of Shorts. There is no Shorts feed to ask for, so it is gathered: the Shorts in the trending list, and
 * what a search for "#shorts" (with a topic, when one is chosen) brings back that is marked as a Short.
 */
const asShorts = (got: TubeVideo[], have: Set<string>) => got.filter((v) => (v.short || (v.duration > 0 && v.duration <= 62)) && !v.live && !have.has(v.id) && have.add(v.id)).map((v) => ({ ...v, short: true }));
/** Where the feed of Shorts has got to, for each topic: the pages still to ask for, and how far round the list of subjects it is. */
const shortsAt = new Map<string, { pages: [string, string][]; round: number }>();
/** Subjects the feed moves on to when the pages it had run out: it goes round them, and round again a page further in. */
const SUBJECTS = ['funny', 'animals', 'satisfying', 'food', 'sports', 'science', 'music', 'gaming', 'art', 'travel', 'diy', 'cars', 'dance', 'nature', 'comedy', 'football', 'cooking', 'space', 'tech', 'fitness', 'magic', 'cats', 'history', 'fashion'];
export async function shorts(_region: string, topic = ''): Promise<TubeVideo[]> {
  const [a, b] = await Promise.allSettled([search(`#shorts ${topic}`.trim(), 'all'), topic ? Promise.resolve(null) : search('shorts', 'all', undefined, 'week')]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  const pages: [string, string][] = [];
  if (a.status === 'fulfilled' && a.value.next) pages.push([`#shorts ${topic}`.trim(), a.value.next]);
  if (b.status === 'fulfilled' && b.value?.next) pages.push(['shorts', b.value.next]);
  shortsAt.set(topic, { pages, round: 0 });
  // (In a search for Shorts, anything of a minute or less is one, whether or not its title says so.)
  return asShorts([...(a.status === 'fulfilled' ? a.value.videos : []), ...(b.status === 'fulfilled' && b.value ? b.value.videos : [])], new Set());
}
/**
 * More Shorts, for a feed that doesn't end: the next page of what was asked before; and when the pages run out,
 * the next subject on the list (with the topic, when one is chosen). `have` is what the feed has already: none
 * of those comes back. Up to four questions are asked to find at least six new ones.
 */
export async function moreShorts(topic: string, have: string[]): Promise<TubeVideo[]> {
  const st = shortsAt.get(topic) || { pages: [], round: 0 };
  shortsAt.set(topic, st);
  const got = new Set(have);
  const out: TubeVideo[] = [];
  for (let tries = 0; tries < 4 && out.length < 6; tries++) {
    const page = st.pages.shift();
    const q = page ? page[0] : `#shorts ${topic} ${SUBJECTS[st.round++ % SUBJECTS.length]}`.replace(/\s+/g, ' ');
    const p = await search(q, 'all', page?.[1]).catch(() => null);
    if (!p) continue;
    if (p.next) st.pages.push([q, p.next]);
    out.push(...asShorts(p.videos, got));
  }
  return out;
}

/* ------------------------------------------------ the Top 100 ------------------------------------------------ */

/**
 * The hundred videos doing best right now, as far as can be told. YouTube's own trending list (short these
 * days, about ten videos) comes first, in its own order. Below it come the videos found under each topic, ranked
 * by views a day since they were uploaded, so that something new and fast outranks something old and big.
 * `onPart` is called as the list grows, so the page has something to show from the first answer.
 */
export async function top100(region: string, onPart: (list: TubeVideo[], done: boolean) => void): Promise<TubeVideo[]> {
  const key = `plee.tube.top:${region}`;
  try {
    const r = JSON.parse(sessionStorage.getItem(key) || 'null') as { at: number; list: TubeVideo[] } | null;
    if (r && Date.now() - r.at < 20 * 60 * 1000 && r.list.length) {
      onPart(r.list, true);
      return r.list;
    }
  } catch {
    /* nothing kept */
  }
  const head: TubeVideo[] = [];
  const pool = new Map<string, TubeVideo>();
  const perDay = (v: TubeVideo) => v.views / Math.max(0.5, (Date.now() - (v.at || 0)) / 86400000);
  const build = () => {
    const taken = new Set(head.map((v) => v.id));
    const rest = [...pool.values()].filter((v) => !taken.has(v.id)).sort((x, y) => perDay(y) - perDay(x));
    return [...head, ...rest].slice(0, 100);
  };
  const list = await topics();
  let failed = 0;
  const jobs: Promise<void>[] = [
    ...list.map((topic) =>
      search(topic.query, 'videos', undefined, 'week').then(
        async (p) => {
          const add = (vs: TubeVideo[]) => vs.filter((v) => !v.short && !v.live && v.views > 0 && v.at).forEach((v) => !pool.has(v.id) && pool.set(v.id, { ...v, topic: topic.label }));
          add(p.videos);
          onPart(build(), false);
          // A second page of each topic, so that there are well over a hundred to rank.
          if (p.next) {
            const more = await search(topic.query, 'videos', p.next).catch(() => null);
            if (more) {
              add(more.videos);
              onPart(build(), false);
            }
          }
        },
        () => void failed++,
      ),
    ),
  ];
  await Promise.all(jobs);
  const out = build();
  if (!out.length) throw new Error(failed ? 'The videos couldn’t be fetched for any of the topics.' : 'Nothing came back for this country.');
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), list: out }));
  } catch {
    /* kept in memory by the answers themselves */
  }
  onPart(out, true);
  return out;
}

/* ------------------------------------------------ the top result ------------------------------------------------ */

const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export type TopResult = { kind: 'channel'; channel: TubeChannelHit; videos: TubeVideo[] } | { kind: 'video'; video: TubeVideo; videos: TubeVideo[] };
/**
 * The one result to show first and largest. A channel, when the words are (or begin with) a channel's name; else
 * the video ranked first. Beside it go three more: the channel's own videos among the results, or the next ones.
 */
export function topResult(q: string, p: SearchPage): TopResult | null {
  const words = fold(q);
  const ch = p.channels.find((c) => {
    const name = fold(c.name);
    return !!name && (name === words || words.startsWith(`${name} `) || (name.startsWith(words) && words.length >= 4));
  });
  const longs = p.videos.filter((v) => !v.short);
  if (ch && fold(ch.name) === words) return { kind: 'channel', channel: ch, videos: longs.filter((v) => v.channelId === ch.id).slice(0, 3) };
  const first = longs[0];
  if (!first) return ch ? { kind: 'channel', channel: ch, videos: [] } : null;
  return { kind: 'video', video: first, videos: longs.slice(1, 4) };
}

const probe = typeof document === 'undefined' ? null : document.createElement('video');
const plays = (mime: string, codec: string) => !!probe && probe.canPlayType(codec ? `${mime}; codecs="${codec}"` : mime) !== '';
/** Which of two files of the same resolution to take: H.264 where there is one (every device decodes it easily), then VP9, then AV1. */
const rank = (codec: string) => (codec.startsWith('avc') ? 0 : codec.startsWith('vp') ? 1 : 2);
/** `video/webm; codecs="vp9"` as its two halves. */
const kindOf = (type: unknown) => {
  const m = /^([\w/-]+)(?:;\s*codecs="([^"]+)")?/.exec(str(type));
  return { mime: m?.[1] || '', codec: m?.[2] || '' };
};
interface Watch1 {
  title: string;
  description: string;
  channel: string;
  channelId: string;
  avatar: string;
  subs: number;
  views: number;
  likes: number;
  date: string;
  live: boolean;
  related: TubeVideo[];
  commentsToken: string | null;
  commentCount: number;
  transcript: string | null;
}
interface Format {
  url: string;
  type: string;
  qualityLabel: string;
  height: number;
  fps: number;
  bitrate: number;
  track: { name: string; id: string; original: boolean } | null;
}
/** A video's files, asked from the person's own browser through the Bridge. Null without it, or when the answer has none. */
async function files(id: string): Promise<ReturnType<typeof parsePlayer> | null> {
  if (!(bridge.get().checked ? bridge.get().on : await check())) return null;
  try {
    const p = parsePlayer((await bridgeAsk('player', itBody(PLAYER, tube.get().region, { videoId: id, contentCheckOk: true, racyCheckOk: true }))) as never);
    return p.ok && (p.hls || p.whole.length || p.adaptive.length) ? p : null;
  } catch {
    return null;
  }
}
/**
 * Everything the watch page needs. What there is to know of the video (and what to watch next) comes one way;
 * its files, when the Bridge is there, another; the two are asked for together. With no files the lists are
 * empty, and the page plays the video in the embedded player behind its own controls.
 */
export async function streams(id: string): Promise<TubeStream> {
  const [w, f] = await Promise.all([ask<Watch1>('watch', { id }, { ttl: 10 * 60 * 1000, cap: 9000 }).catch(() => null), files(id)]);
  const had = known(id);
  if (!w && !f && !had) throw new Error('Nothing could be learned about this video.');
  const fits = (x: Format) => plays(kindOf(x.type).mime, kindOf(x.type).codec);
  const rendition = (x: Format): Rendition => ({ url: x.url, label: x.qualityLabel || `${x.height}p`, height: x.height || parseInt(x.qualityLabel, 10) || 0, mime: kindOf(x.type).mime, fps: x.fps || undefined });
  const whole = ((f?.whole || []) as Format[]).filter(fits).map(rendition).sort((a, b) => b.height - a.height);
  const adaptive = ((f?.adaptive || []) as Format[]).filter(fits);
  const best = new Map<string, Format>();
  for (const x of adaptive.filter((y) => kindOf(y.type).mime.startsWith('video/'))) {
    const had2 = best.get(x.qualityLabel);
    if (x.qualityLabel && (!had2 || rank(kindOf(x.type).codec) < rank(kindOf(had2.type).codec))) best.set(x.qualityLabel, x);
  }
  const picture = [...best.values()].map(rendition).sort((a, b) => b.height - a.height || b.label.localeCompare(a.label));
  // The sound to go with a picture-only file: the original language, the best this browser plays.
  const as = adaptive.filter((x) => kindOf(x.type).mime.startsWith('audio/')).sort((a, b) => b.bitrate - a.bitrate);
  const pickOf = (list: Format[]) => list.find((x) => kindOf(x.type).mime.includes('mp4')) || list[0];
  const sound = pickOf(as.filter((x) => !x.track || x.track.original));
  // The other tracks kept for this video: its dubs (automatic or uploaded) and described audio.
  const others = new Map<string, Format[]>();
  for (const a of as) if (a.track && !a.track.original) others.set(a.track.id, [...(others.get(a.track.id) || []), a]);
  const dubs: AudioTrack[] = [...others.entries()]
    .map(([key, list]) => {
      const a = pickOf(list);
      const described = /descripti/i.test(a.track!.name);
      return { id: key, name: a.track!.name || languageName(key.split('.')[0]), locale: key.split('.')[0], kind: described ? ('descriptive' as const) : ('dubbed' as const), url: a.url, mime: kindOf(a.type).mime };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id,
    title: w?.title || f?.title || had?.title || '',
    description: w?.description || f?.description || '',
    channel: w?.channel || f?.channel || had?.channel || '',
    channelId: w?.channelId || f?.channelId || had?.channelId || '',
    avatar: w?.avatar || had?.avatar || '',
    subs: w?.subs || 0,
    views: w?.views || f?.views || had?.views || 0,
    likes: w?.likes || 0,
    date: w?.date || '',
    duration: f?.duration || had?.duration || 0,
    live: !!(w?.live || f?.live),
    thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    hls: f?.live && f.hls ? f.hls : null,
    whole,
    picture: sound ? picture : [],
    sound: sound ? { url: sound.url, mime: kindOf(sound.type).mime } : null,
    dubs: sound && picture.length ? dubs : [],
    captions: (f?.captions || []).filter((c: { url: string }) => c.url),
    related: tidy(w?.related),
    transcriptParams: w?.transcript || null,
    commentsToken: w?.commentsToken || null,
    commentCount: w?.commentCount || 0,
  };
}
/** Some text comes as HTML. It is shown as plain text: line breaks kept, everything else dropped. */
function plain(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  return (doc.body.textContent || '').trim();
}

/**
 * The chapters of a video, read from the times its description lists ("0:00 Intro", "1:10 The hook"...).
 * At least three, the first within the first few seconds, each later than the one before: otherwise none.
 */
export function chaptersOf(description: string, duration = 0): [number, string][] {
  const out: [number, string][] = [];
  for (const line of description.split('\n')) {
    const m = /^[^\w\d]{0,4}\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:|]?\s*(.{2,90})$/.exec(line.trim()) || /^(.{2,90}?)\s*[-–—:|]?\s*\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?$/.exec(line.trim());
    if (!m) continue;
    const [time, name] = /^\d/.test(m[1]) && m[1].includes(':') && /^[\d:]+$/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    const t = time.split(':').reduce((a, n) => a * 60 + Number(n), 0);
    if ((out.length && t <= out[out.length - 1][0]) || (duration && t >= duration)) continue;
    out.push([t, name.replace(/^[-–—:|\s]+|[-–—:|\s]+$/g, '')]);
  }
  return out.length >= 3 && out[0][0] <= 5 ? out : [];
}

/* ------------------------------------------------ what is said ------------------------------------------------ */

/** One line of a transcript: when it is said (seconds), and what. */
export type Cue = [number, string];
const stamp = (t: string) => t.split(':').reduce((a, n) => a * 60 + parseFloat(n), 0);
/** A caption file (WebVTT) as lines. YouTube's automatic captions repeat each line as it scrolls: repeats are dropped. */
export function cuesOf(vtt: string): Cue[] {
  const out: Cue[] = [];
  for (const block of vtt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const t = stamp(lines[at].split('-->')[0].trim().replace(',', '.'));
    const text = plain(lines.slice(at + 1).join(' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ');
    if (!text || !Number.isFinite(t)) continue;
    const last = out[out.length - 1];
    if (last && (last[1] === text || last[1].endsWith(text))) continue;
    out.push([Math.round(t * 10) / 10, last && text.startsWith(last[1]) ? text.slice(last[1].length).trim() || text : text]);
  }
  return out;
}
/** A cue's words, each with the second it is said at. */
export type Timed = [number, string][];
export interface Transcript {
  label: string;
  lang: string;
  cues: Cue[];
  /** The words of each cue with their times, where the captions carry them (the service's own word timing). */
  words: Timed[] | null;
}
/** A caption file in the service's own JSON form: every word of automatic captions has its own time. */
export function timedOf(json: string): { cues: Cue[]; words: Timed[] } | null {
  try {
    const events = (JSON.parse(json) as { events?: { tStartMs?: number; segs?: { utf8?: string; tOffsetMs?: number }[] }[] }).events || [];
    const cues: Cue[] = [];
    const words: Timed[] = [];
    let exact = false;
    for (const e of events) {
      const w: Timed = (e.segs || []).map((g) => [((e.tStartMs || 0) + (g.tOffsetMs || 0)) / 1000, (g.utf8 || '').replace(/\s+/g, ' ').trim()] as [number, string]).filter((x) => x[1]);
      if (!w.length) continue;
      if ((e.segs || []).some((g) => g.tOffsetMs)) exact = true;
      cues.push([Math.round((e.tStartMs || 0) / 100) / 10, w.map((x) => x[1]).join(' ')]);
      words.push(w);
    }
    return cues.length ? { cues, words: exact ? words : [] } : null;
  } catch {
    return null;
  }
}
/**
 * The words of one cue with their times. Where the captions carry them, those; otherwise worked out: the cue's
 * time is shared among its words by their length, up to the cue after it (six seconds at most).
 */
export function wordsOf(t: Transcript, i: number): Timed {
  const exact = t.words?.[i];
  if (exact && exact.length > 1) return exact;
  const [at, text] = t.cues[i];
  const list = text.split(/\s+/).filter(Boolean);
  const span = Math.min(6, Math.max(1, (t.cues[i + 1]?.[0] ?? at + 4) - at));
  const total = list.reduce((a, w) => a + w.length + 1, 0);
  let done = 0;
  return list.map((w) => {
    const when = at + (span * done) / total;
    done += w.length + 1;
    return [Math.round(when * 10) / 10, w];
  });
}
const pickCaption = (s: TubeStream, lang: string) => s.captions.find((c) => c.lang.toLowerCase().startsWith(lang) && !/auto/i.test(c.label)) || s.captions.find((c) => c.lang.toLowerCase().startsWith(lang));
/**
 * The transcript of a video. With the Bridge: its caption file, in the reader's language where there is one,
 * else English, else the first; automatic captions come with the time of every word. Without: the transcript
 * the video's own page shows, when it has one (lines only).
 */
export async function transcript(s: TubeStream): Promise<Transcript | null> {
  if (s.captions.length && bridge.get().on) {
    const mine = (navigator.language || 'en').slice(0, 2).toLowerCase();
    const pick = pickCaption(s, mine) || pickCaption(s, 'en') || s.captions[0];
    const timed = timedOf(await bridgeText(`${pick.url}&fmt=json3`).catch(() => ''));
    if (timed) return { label: pick.label, lang: pick.lang, cues: timed.cues, words: timed.words.length ? timed.words : null };
    const cues = cuesOf(await bridgeText(`${pick.url}&fmt=vtt`));
    if (cues.length) return { label: pick.label, lang: pick.lang, cues, words: null };
  }
  if (!s.transcriptParams) return null;
  const got = await ask<{ cues: Cue[] }>('transcript', { params: s.transcriptParams }, { ttl: 60 * 60 * 1000 });
  return got.cues?.length ? { label: 'The page’s transcript', lang: '', cues: got.cues, words: null } : null;
}
/**
 * The captions in another language, for the spoken dub. With the Bridge the service translates them itself.
 * Without it, the browser's own translator does (Chrome has one built in), where there is one. Null when
 * neither can be had; the same lines when they are in that language already.
 */
export async function translated(s: TubeStream, t: Transcript, lang: string): Promise<{ cues: Cue[]; by: string } | null> {
  if (t.lang && t.lang.toLowerCase().startsWith(lang)) return { cues: t.cues, by: 'the captions, which are in that language already' };
  if (s.captions.length && bridge.get().on) {
    const own = pickCaption(s, lang);
    const from = own || pickCaption(s, 'en') || s.captions[0];
    const cues = cuesOf(await bridgeText(`${from.url}&fmt=vtt${own ? '' : `&tlang=${lang}`}`).catch(() => ''));
    if (cues.length) return { cues, by: own ? 'the video’s own captions in that language' : 'the service’s translation of the captions' };
  }
  const T = (globalThis as unknown as { Translator?: { availability?(o: object): Promise<string>; create(o: { sourceLanguage: string; targetLanguage: string }): Promise<{ translate(text: string): Promise<string> }> } }).Translator;
  if (!T) return null;
  const pair = { sourceLanguage: (t.lang || 'en').slice(0, 2), targetLanguage: lang };
  // The browser's translator may have to fetch the language first, or may not have it at all: twenty seconds is as long as it is waited for.
  const late = new Promise<null>((ok) => window.setTimeout(() => ok(null), 20000));
  const work = (async () => {
    if ((await T.availability?.(pair)) === 'unavailable') return null;
    const tr = await T.create(pair);
    // (Two hundred lines at most are translated at once: the rest of a long video stays as it is.)
    const cues: Cue[] = [];
    for (const [at, text] of t.cues.slice(0, 200)) cues.push([at, await tr.translate(text)]);
    return { cues, by: 'this browser’s own translator' };
  })().catch(() => null);
  return Promise.race([work, late]);
}

/** A language's own name for a locale code ("vi" gives "Tiếng Việt"). */
export function languageName(locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(locale) || locale;
  } catch {
    return locale;
  }
}

/* ------------------------------------------------ likes, subscriptions, blocking ------------------------------------------------ */

export const liked = (id: string) => tube.get().likes.some((v) => v.id === id);
export function toggleLike(v: TubeVideo): boolean {
  const on = !liked(v.id);
  tube.set({ likes: on ? [v, ...tube.get().likes].slice(0, 500) : tube.get().likes.filter((x) => x.id !== v.id) });
  return on;
}
export function toggleSub(c: Sub): boolean {
  const had = tube.get().subs.some((x) => x.id === c.id);
  tube.set({ subs: had ? tube.get().subs.filter((x) => x.id !== c.id) : [c, ...tube.get().subs].slice(0, 300) });
  return !had;
}
export function toggleBlock(c: Sub): boolean {
  const had = tube.get().blocked.some((x) => x.id === c.id);
  tube.set({ blocked: had ? tube.get().blocked.filter((x) => x.id !== c.id) : [c, ...tube.get().blocked].slice(0, 300) });
  forget();
  return !had;
}
/** The newest videos of some channels (twelve at most), newest first: read from the feed each channel publishes. */
export async function feed(ids: string[]): Promise<TubeVideo[]> {
  if (!ids.length) return [];
  return tidy(await ask<TubeVideo[]>('feed', { ids: ids.slice(0, 12).join(',') }, { ttl: 10 * 60 * 1000 }));
}
/** Channels watched most this year that aren't subscribed to: what "From channels you watch" is made from. */
export function watchedChannels(): string[] {
  const t = tube.get();
  const subbed = new Set(t.subs.map((c) => c.id));
  const n = new Map<string, number>();
  for (const w of t.log) if (/^UC[\w-]{20,24}$/.test(w.channelId) && !subbed.has(w.channelId)) n.set(w.channelId, (n.get(w.channelId) || 0) + 1 + w.secs / 120);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
}
/** Where a video was left, written down as it plays (the last 150 videos are remembered). */
export function leftAtSecs(id: string, secs: number, duration: number) {
  const pos = { ...tube.get().pos };
  delete pos[id];
  // Near the start or near the end there is nothing to carry on from.
  if (secs > 10 && (!duration || secs < duration * 0.95 - 5)) pos[id] = Math.round(secs);
  const keys = Object.keys(pos);
  for (const k of keys.slice(0, Math.max(0, keys.length - 150))) delete pos[k];
  tube.set({ pos });
}

/* ------------------------------------------------ playlists, the queue, notes ------------------------------------------------ */

export function newPlaylist(name: string, first?: TubeVideo): string {
  const id = `pl${Date.now().toString(36)}`;
  tube.set({ playlists: [{ id, name: name.trim().slice(0, 80) || 'Playlist', videos: first ? [first] : [] }, ...tube.get().playlists].slice(0, 60) });
  return id;
}
/** Put a video in a playlist, or take it out when it is there. Says which it did. */
export function inPlaylist(id: string, v: TubeVideo): boolean {
  let added = false;
  tube.set({
    playlists: tube.get().playlists.map((l) => {
      if (l.id !== id) return l;
      added = !l.videos.some((x) => x.id === v.id);
      return { ...l, videos: added ? [...l.videos, v].slice(0, 500) : l.videos.filter((x) => x.id !== v.id) };
    }),
  });
  return added;
}
export const dropPlaylist = (id: string) => tube.set({ playlists: tube.get().playlists.filter((l) => l.id !== id) });
export function queueAdd(v: TubeVideo, next = false): boolean {
  const q = tube.get().queue;
  if (q.some((x) => x.id === v.id)) return false;
  tube.set({ queue: (next ? [v, ...q] : [...q, v]).slice(0, 100) });
  return true;
}
/** The next of the queue, taken off it. */
export function queueTake(): TubeVideo | null {
  const [head, ...rest] = tube.get().queue;
  if (head) tube.set({ queue: rest });
  return head || null;
}
export function addNote(n: Omit<Note, 'at'>) {
  tube.set({ notes: [{ ...n, text: n.text.trim().slice(0, 2000), at: Date.now() }, ...tube.get().notes].slice(0, 2000) });
}
export const dropNote = (at: number) => tube.set({ notes: tube.get().notes.filter((n) => n.at !== at) });

/* ------------------------------------------------ what a video is about; too much of one thing ------------------------------------------------ */

/** The subject of a video, going by the words of its title: one of a handful, or "" when none fits. */
export const subjectOf = (title: string) => INTERESTS.find(([, re]) => re.test(title))?.[0] || '';
/**
 * How many videos in a row, up to now, were on one subject (or, where the titles say nothing, from one channel).
 * Only what was started in the last three hours counts: yesterday's run is over.
 */
export function streak(log: Watch[] = tube.get().log): { n: number; about: string } {
  const recent = log.filter((w) => !w.short && Date.now() - w.at < 3 * 3600 * 1000);
  const key = (w: Watch) => subjectOf(w.title) || `videos from ${w.channel}`;
  if (!recent.length) return { n: 0, about: '' };
  const about = key(recent[0]);
  let n = 0;
  // The same video opened twice is one video.
  const ids = new Set<string>();
  for (const w of recent) {
    if (key(w) !== about) break;
    if (!ids.has(w.id)) n++;
    ids.add(w.id);
  }
  return { n, about };
}

/* ------------------------------------------------ For you ------------------------------------------------ */

/**
 * The For you row. Nothing about it is hidden: it is three piles, mixed in the shares the person sets
 * (prefs.mix), and every video says which pile it came from.
 *  - Subscriptions: the newest of the channels subscribed to (with none, of the channels watched most).
 *  - New topics: what is doing well under the topics watched least.
 *  - The archive: the most watched videos of all time on the subject watched most, a year old or more.
 * What has been watched already is left out.
 */
export async function forYou(mix: [number, number, number], size = 30): Promise<TubeVideo[]> {
  const t = tube.get();
  const all = await topics();
  const tally = new Map<string, number>();
  for (const w of t.log) {
    const s = subjectOf(w.title);
    if (s) tally.set(s, (tally.get(s) || 0) + 1);
  }
  const byUse = [...all].sort((a, b) => (tally.get(a.label) || 0) - (tally.get(b.label) || 0));
  const fresh = byUse.slice(0, 3);
  const top = byUse[byUse.length - 1];
  const subbed = t.subs.length > 0;
  const ids = subbed ? t.subs.map((c) => c.id) : watchedChannels();
  const yearAgo = Date.now() - 365 * 86400000;
  const [a, b, c] = await Promise.all([
    mix[0] && ids.length ? feed(ids).then((l) => l.map((v) => ({ ...v, why: subbed ? 'A channel you subscribe to' : 'A channel you watch' })), () => []) : [],
    mix[1] ? Promise.all(fresh.map((tp) => search(tp.query, 'videos').then((p) => p.videos.map((v) => ({ ...v, why: `A topic you rarely watch: ${tp.label}` })), () => []))).then((lists) => deal(lists)) : [],
    mix[2] && top ? search(top.query.replace(/\b(19|20)\d\d\b|\b(today|this week)\b/gi, '').trim() || top.label, 'videos', undefined, 'views').then((p) => p.videos.filter((v) => !v.at || v.at < yearAgo).map((v) => ({ ...v, why: `From the archive: ${top.label}${v.at ? `, ${new Date(v.at).getFullYear()}` : ''}` })), () => []) : [],
  ]);
  const watchedIds = new Set(t.history.map((v) => v.id));
  const piles = [a, b, c].map((l) => l.filter((v) => !v.short && !v.live && !watchedIds.has(v.id)));
  // Shares of the row; a pile with too few gives its places to the others.
  const out: TubeVideo[] = [];
  const used = new Set<string>();
  const at = [0, 0, 0];
  const owed = [0, 0, 0];
  for (let k = 0; k < size * 3 && out.length < size; k++) {
    mix.forEach((w, i) => (owed[i] += w / 100));
    const i = [0, 1, 2].filter((x) => at[x] < piles[x].length).sort((x, y) => owed[y] - owed[x])[0];
    if (i === undefined) break;
    owed[i] -= 1;
    const v = piles[i][at[i]++];
    if (!used.has(v.id)) {
      used.add(v.id);
      out.push(v);
    }
  }
  return out;
}
/** Lists dealt into one like cards. */
function deal<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/* ------------------------------------------------ comments ------------------------------------------------ */

export interface Comment {
  id: string;
  author: string;
  avatar: string;
  channelId: string;
  text: string;
  when: string;
  likes: number;
  pinned: boolean;
  hearted: boolean;
  owner: boolean;
  replies: number;
  /** What to ask for the replies. */
  repliesPage: string | null;
}
export interface CommentPage {
  comments: Comment[];
  next: string | null;
  /** The channel has turned comments off. */
  disabled: boolean;
  /** How many comments the video has in all, where the server says. */
  total: number;
}
/** The comments under a video, in the order they are ranked; with `next`, the page after (or the replies to one comment). */
export async function comments(id: string, next?: string): Promise<CommentPage> {
  if (next) return ask<CommentPage>('comments', { next });
  const w = await ask<Watch1>('watch', { id }, { ttl: 10 * 60 * 1000 });
  if (!w.commentsToken) return { comments: [], next: null, disabled: true, total: 0 };
  const page = await ask<CommentPage>('comments', { next: w.commentsToken });
  return { ...page, total: page.total || w.commentCount };
}

/* ------------------------------------------------ SponsorBlock, Return YouTube Dislike ------------------------------------------------ */

export interface Segment {
  from: number;
  to: number;
  what: string;
}
const extra = new Map<string, Promise<unknown>>();
const once = <T,>(key: string, get: () => Promise<T>): Promise<T> => {
  if (!extra.has(key)) extra.set(key, get());
  return extra.get(key) as Promise<T>;
};
/** The parts of a video that SponsorBlock's users have marked, of the kinds asked for. None when nobody has marked any. */
export const segments = (id: string, kinds: string[]): Promise<Segment[]> =>
  !kinds.length
    ? Promise.resolve([])
    : once(`sb:${id}:${kinds.join()}`, async () => {
        try {
          const r = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${id}&categories=${encodeURIComponent(JSON.stringify(kinds))}`);
          if (!r.ok) return [];
          const d = (await r.json()) as { segment: [number, number]; category: string }[];
          return d.filter((x) => Array.isArray(x.segment) && x.segment[1] - x.segment[0] > 1).map((x) => ({ from: x.segment[0], to: x.segment[1], what: SB_KINDS.find(([k]) => k === x.category)?.[2] || 'a marked part' }));
        } catch {
          return [];
        }
      });
/** The dislikes YouTube stopped showing, as Return YouTube Dislike estimates them. Null when it can't be had. */
export const dislikes = (id: string): Promise<{ likes: number; dislikes: number } | null> =>
  once(`ryd:${id}`, async () => {
    try {
      const r = await fetch(`https://returnyoutubedislikeapi.com/votes?videoId=${id}`);
      const d = r.ok ? ((await r.json()) as { likes?: number; dislikes?: number }) : null;
      return typeof d?.dislikes === 'number' ? { likes: d.likes || 0, dislikes: d.dislikes } : null;
    } catch {
      return null;
    }
  });

/* ------------------------------------------------ small words ------------------------------------------------ */

export const count = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
export const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
/** A video's title with the things that aren't the song's name taken off: "(Official Video)", "[4K]", "| Lyrics". */
export const songOf = (title: string) =>
  title
    .replace(/[([][^)\]]*(official|video|audio|lyrics?|visuali[sz]er|4k|hd|remaster|mv|live)[^)\]]*[)\]]/gi, '')
    .replace(/\s*[|｜].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
export const REGIONS: [string, string][] = [
  ['US', 'United States'],
  ['GB', 'United Kingdom'],
  ['VN', 'Việt Nam'],
  ['IN', 'India'],
  ['BR', 'Brasil'],
  ['JP', '日本'],
  ['KR', '대한민국'],
  ['DE', 'Deutschland'],
  ['FR', 'France'],
  ['ES', 'España'],
  ['MX', 'México'],
  ['ID', 'Indonesia'],
  ['PH', 'Philippines'],
  ['CA', 'Canada'],
  ['AU', 'Australia'],
];

/* ------------------------------------------------ the recap ------------------------------------------------ */

const INTERESTS: [string, RegExp][] = [
  ['Music', /official (music )?video|lyrics?\b|\bft\.|feat\.|remix|\bmv\b|official audio|live performance|album|acoustic|karaoke/i],
  ['Gaming', /gameplay|minecraft|fortnite|roblox|\bgta\b|walkthrough|speedrun|let'?s play|valorant|league of legends|playthrough|\bfps\b/i],
  ['News', /\bnews\b|breaking|report|press conference|election|headline/i],
  ['Sports', /highlights|\bgoals?\b|\bvs\.?\b|\bnba\b|\bfifa\b|premier league|\bufc\b|\bf1\b|champions league|world cup|match/i],
  ['Tech', /review|unboxing|iphone|android|\bai\b|\bgpu\b|tutorial|coding|programming|laptop|benchmark/i],
  ['Film & TV', /trailer|episode|season \d|\bscene\b|movie|film|behind the scenes|anime/i],
  ['Comedy', /funny|prank|comedy|stand-?up|\bmeme|try not to laugh|sketch/i],
  ['Food', /recipe|cooking|mukbang|street food|\bchef\b|baking/i],
  ['Learning', /explained|documentary|history of|how to|lecture|course|science|why /i],
];
export interface Recap {
  year: number;
  /** The first day that was counted (ms). */
  since: number;
  plays: number;
  videos: number;
  minutes: number;
  days: number;
  channels: { id: string; name: string; avatar: string; plays: number; minutes: number }[];
  replayed: { id: string; title: string; channel: string; thumb: string; plays: number }[];
  interests: { name: string; share: number }[];
  shortsShare: number;
  /** The four hours of the day most watched in, as "22:00–02:00", and their share of all plays. */
  hours: { label: string; share: number };
  /** Plays in each hour of the day, 0 to 23. */
  byHour: number[];
  busiest: { day: string; plays: number } | null;
  persona: { name: string; why: string };
}
/** The year so far, counted from the log on this device. Null when there are fewer than three plays to count. */
export function recap(log: Watch[], now = new Date()): Recap | null {
  const year = now.getFullYear();
  const mine = log.filter((w) => new Date(w.at).getFullYear() === year);
  if (mine.length < 3) return null;
  const plays = mine.length;
  const tally = <K extends string>(key: (w: Watch) => K) => {
    const m = new Map<K, { w: Watch; plays: number; secs: number }>();
    for (const w of mine) {
      const k = key(w);
      if (!k) continue;
      const hit = m.get(k);
      if (hit) {
        hit.plays++;
        hit.secs += w.secs;
      } else m.set(k, { w, plays: 1, secs: w.secs });
    }
    return [...m.values()];
  };
  const byVideo = tally((w) => w.id);
  const byChannel = tally((w) => w.channelId || w.channel).sort((a, b) => b.secs - a.secs || b.plays - a.plays);
  const secs = mine.reduce((a, w) => a + w.secs, 0);
  const dayOf = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  const byDay = new Map<string, number>();
  mine.forEach((w) => byDay.set(dayOf(w.at), (byDay.get(dayOf(w.at)) || 0) + 1));
  const busiest = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const byHour = Array.from({ length: 24 }, () => 0);
  mine.forEach((w) => byHour[new Date(w.at).getHours()]++);
  let bestStart = 0;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    const sum = [0, 1, 2, 3].reduce((a, k) => a + byHour[(h + k) % 24], 0);
    if (sum > bestSum) {
      bestSum = sum;
      bestStart = h;
    }
  }
  const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
  const counts = new Map<string, number>();
  for (const { w, plays: n } of byVideo) {
    const name = INTERESTS.find(([, re]) => re.test(w.title))?.[0] || 'Everything else';
    counts.set(name, (counts.get(name) || 0) + n);
  }
  const interests = [...counts.entries()].map(([name, n]) => ({ name, share: n / plays })).sort((a, b) => (a.name === 'Everything else' ? 1 : b.name === 'Everything else' ? -1 : b.share - a.share));
  const shortsShare = mine.filter((w) => w.short).length / plays;
  const night = [22, 23, 0, 1, 2, 3].reduce((a, h) => a + byHour[h], 0) / plays;
  const morning = [5, 6, 7, 8].reduce((a, h) => a + byHour[h], 0) / plays;
  const top = byChannel[0];
  const most = [...byVideo].sort((a, b) => b.plays - a.plays)[0];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  // The first of these that fits is the one given.
  const persona =
    shortsShare >= 0.6
      ? { name: 'The Sprinter', why: `${pct(shortsShare)} of what you played were Shorts.` }
      : most.plays >= 5
        ? { name: 'The Replayer', why: `You played “${most.w.title}” ${most.plays} times.` }
        : top && top.plays / plays >= 0.35 && plays >= 6
          ? { name: 'The Loyalist', why: `${pct(top.plays / plays)} of your plays were ${top.w.channel}.` }
          : night >= 0.4
            ? { name: 'The Night Owl', why: `${pct(night)} of your plays began between ten at night and four in the morning.` }
            : morning >= 0.35
              ? { name: 'The Early Bird', why: `${pct(morning)} of your plays began between five and nine in the morning.` }
              : byChannel.length / plays >= 0.7 && plays >= 8
                ? { name: 'The Explorer', why: `${byChannel.length} different channels in ${plays} plays.` }
                : { name: 'The Regular', why: `A bit of everything: ${byChannel.length} channels, ${byDay.size} days.` };
  return {
    year,
    since: Math.min(...mine.map((w) => w.at)),
    plays,
    videos: byVideo.length,
    minutes: Math.round(secs / 60),
    days: byDay.size,
    channels: byChannel.slice(0, 5).map((c) => ({ id: c.w.channelId, name: c.w.channel || 'Unknown channel', avatar: c.w.avatar, plays: c.plays, minutes: Math.round(c.secs / 60) })),
    replayed: [...byVideo].sort((a, b) => b.plays - a.plays || b.secs - a.secs).slice(0, 3).map((v) => ({ id: v.w.id, title: v.w.title, channel: v.w.channel, thumb: v.w.thumb, plays: v.plays })),
    interests: interests.slice(0, 5),
    shortsShare,
    hours: { label: `${hh(bestStart)}–${hh(bestStart + 4)}`, share: bestSum / plays },
    byHour,
    busiest: busiest ? { day: busiest[0], plays: busiest[1] } : null,
    persona,
  };
}
