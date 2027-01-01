import { searchAnswer, searchAsk } from '../../api/_pinparse.js';
import { bridge, bridgePins, check } from './bridge';
import { hub } from './hub';
import { API_BASE } from './native';
import { createStore, toast } from './store';

/**
 * Pleeterest: the picture half of the app, whose source is Pinterest.
 *
 * The pictures are the public pins of Pinterest profiles and boards, read by the app's server through the
 * addresses Pinterest's own embed widgets use (see api/_pins.js). Liking and saving are kept on this device:
 * nothing is sent to Pinterest, which would need an account there.
 */
export interface Pin {
  id: string;
  title: string;
  description: string;
  /** The page the picture came from, when the pin says. */
  link: string;
  domain: string;
  /** The picture's main colour: what is shown until it has loaded. */
  color: string;
  small: string;
  large: string;
  w: number;
  h: number;
  by: string;
  user: string;
  avatar: string;
  board: string;
  boardPath: string;
  saves: number;
  topic?: string;
}
export interface Feed {
  topics: string[];
  pins: Pin[];
  from: { name: string; kind: string; path: string }[];
  /** What to ask for the page after this one; null at the end. */
  next?: string | null;
}
export interface Found {
  pins: Pin[];
  /** True when Pinterest's own search answered; false when the search was only of the profiles Pleeterest reads. */
  all: boolean;
  from: { name: string; kind: string; path: string }[];
  next?: string | null;
}
export interface Profile {
  name: string;
  user: string;
  about: string;
  avatar: string;
  followers: number;
  pinCount: number;
  pins: Pin[];
}
export interface Board {
  name: string;
  path: string;
  about: string;
  followers: number;
  pinCount: number;
  owner: string;
  pins: Pin[];
}

/* ------------------------------------------------ kept on this device ------------------------------------------------ */

const KEY = 'plee.pins';
interface Kept {
  likes: Pin[];
  saves: Pin[];
  /** What has been looked at, counted: the topics, whose pins, the words of their titles. Suggestions are made from this, on this device. */
  taste: Taste;
  /** Boards of your own: saved pins, gathered under names. */
  boards: PinBoard[];
}
export interface PinBoard {
  id: string;
  name: string;
  pins: Pin[];
}
export interface Taste {
  topics: Record<string, number>;
  users: Record<string, number>;
  words: Record<string, number>;
  /** The pins opened lately (their numbers), so that they aren't suggested again. */
  seen: string[];
}
const NO_TASTE: Taste = { topics: {}, users: {}, words: {}, seen: [] };
const counts = (v: unknown): Record<string, number> => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, number>).filter(([, n]) => typeof n === 'number').slice(0, 300)) : {});
const list = (v: unknown): Pin[] => (Array.isArray(v) ? v.filter((p: Pin) => p && typeof p.id === 'string' && typeof p.large === 'string').slice(0, 600) : []);
function load(): Kept {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { likes: list(r.likes), saves: list(r.saves), taste: { topics: counts(r.taste?.topics), users: counts(r.taste?.users), words: counts(r.taste?.words), seen: Array.isArray(r.taste?.seen) ? r.taste.seen.filter((x: unknown) => typeof x === 'string').slice(0, 200) : [] }, boards: Array.isArray(r.boards) ? r.boards.filter((b: PinBoard) => b && typeof b.id === 'string' && typeof b.name === 'string').slice(0, 60).map((b: PinBoard) => ({ id: b.id, name: b.name.slice(0, 60), pins: list(b.pins) })) : [] };
  } catch {
    return { likes: [], saves: [], taste: NO_TASTE, boards: [] };
  }
}
export const pinStore = createStore<Kept>(load());
pinStore.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(pinStore.get()));
  } catch {
    /* kept for this visit only */
  }
});
function toggle(key: 'likes' | 'saves', p: Pin): boolean {
  const had = pinStore.get()[key].some((x) => x.id === p.id);
  pinStore.set({ [key]: had ? pinStore.get()[key].filter((x) => x.id !== p.id) : [p, ...pinStore.get()[key]].slice(0, 600) } as Partial<Kept>);
  return !had;
}
export const toggleLike = (p: Pin) => (toggle('likes', p) ? (looked(p, 2), true) : false);
export const toggleSave = (p: Pin) => (toggle('saves', p) ? (looked(p, 3), hub.emit('pin:save', { id: p.id, topic: p.topic || '' }), true) : false);
/** A board by that name (made when there is none), with the pin put on it or, when it is there, taken off. Says which. */
export function toBoard(name: string, p: Pin): boolean {
  const boards = pinStore.get().boards;
  const clean = name.trim().slice(0, 60);
  const had = boards.find((b) => b.name.toLowerCase() === clean.toLowerCase());
  if (!had) return (pinStore.set({ boards: [{ id: `b${Date.now().toString(36)}`, name: clean, pins: [p] }, ...boards].slice(0, 60) }), true);
  const on = had.pins.some((x) => x.id === p.id);
  pinStore.set({ boards: boards.map((b) => (b === had ? { ...b, pins: on ? b.pins.filter((x) => x.id !== p.id) : [p, ...b.pins].slice(0, 600) } : b)) });
  return !on;
}
export const dropBoard = (id: string) => pinStore.set({ boards: pinStore.get().boards.filter((b) => b.id !== id) });

/* ------------------------------------------------ what to suggest ------------------------------------------------ */

const SMALL = new Set('with from that this your what have will into about more best most for the and you are how why'.split(' '));
const wordsOf = (p: Pin) => [...new Set(`${p.title} ${p.board}`.toLowerCase().match(/[\p{L}]{4,}/gu) || [])].filter((w) => !SMALL.has(w)).slice(0, 12);
/** A pin was opened (or liked, or saved, which count for more): its topic, whose it is and its words are counted. */
export function looked(p: Pin, weight = 1) {
  const t = pinStore.get().taste;
  const bump = (m: Record<string, number>, k: string) => (k ? { ...m, [k]: (m[k] || 0) + weight } : m);
  const words = wordsOf(p).reduce((m, w) => bump(m, w), t.words);
  // Only the hundred and fifty most counted words are kept.
  const kept = Object.fromEntries(Object.entries(words).sort((a, b) => b[1] - a[1]).slice(0, 150));
  pinStore.set({ taste: { topics: bump(t.topics, p.topic || ''), users: bump(t.users, p.user), words: kept, seen: [p.id, ...t.seen.filter((x) => x !== p.id)].slice(0, 200) } });
}
export const forgetTaste = () => pinStore.set({ taste: NO_TASTE });
const fit = (p: Pin, t: Taste) => 3 * (t.topics[p.topic || ''] || 0) + 2 * (t.users[p.user] || 0) + wordsOf(p).reduce((a, w) => a + (t.words[w] || 0), 0);
/**
 * Pins to suggest, from a pile of them, going by what has been looked at: those nearest it first, the ones
 * already opened left out. Also says what it went by, in words. Empty until something has been looked at.
 */
export function suggest(pool: Pin[], n = 12, t: Taste = pinStore.get().taste): { pins: Pin[]; because: string } {
  const seenIds = new Set(t.seen);
  const scored = pool.filter((p) => !seenIds.has(p.id)).map((p) => ({ p, s: fit(p, t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  // Only what is near the best fit is suggested: a word or two in common with something far off isn't a reason.
  const floor = (scored[0]?.s || 0) * 0.4;
  // No more than six from one profile, so that one of them doesn't fill the row.
  const per = new Map<string, number>();
  const pins = scored.filter(({ p, s }) => s >= floor && (per.get(p.user) || 0) < 6 && (per.set(p.user, (per.get(p.user) || 0) + 1), true)).slice(0, n).map((x) => x.p);
  const top = Object.entries(t.topics).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
  return { pins, because: top.length ? top.join(' and ') : Object.entries(t.words).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => `“${k}”`).join(' and ') };
}
/** Pins like one pin: of its topic, sharing its words, from the same profile. */
export function alike(p: Pin, pool: Pin[], n = 20): Pin[] {
  const mine = new Set(wordsOf(p));
  return pool
    .filter((x) => x.id !== p.id)
    .map((x) => ({ x, s: (p.topic && x.topic === p.topic ? 3 : 0) + (x.user === p.user ? 1 : 0) + wordsOf(x).filter((w) => mine.has(w)).length * 2 }))
    // (Of its topic, or sharing two of its words: one word in common isn't likeness.)
    .filter((y) => y.s >= 3)
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((y) => y.x);
}
/** The topics of a pile of pins, the most looked-at first, each with its pins. */
export function byTopic(pool: Pin[], t: Taste = pinStore.get().taste): [string, Pin[]][] {
  const m = new Map<string, Pin[]>();
  for (const p of pool) if (p.topic) m.set(p.topic, [...(m.get(p.topic) || []), p]);
  return [...m.entries()].sort((a, b) => (t.topics[b[0]] || 0) - (t.topics[a[0]] || 0));
}

/* ------------------------------------------------ asking ------------------------------------------------ */

const memo = new Map<string, { at: number; data: unknown }>();
const flying = new Map<string, Promise<unknown>>();
const STORE = 'plee.pins.c:';
const TTL = 15 * 60 * 1000;
/** Every pin seen, by its number: a pin's page opens with what the list it was picked from already said. */
const seen = new Map<string, Pin>();
export const known = (id: string) => seen.get(id) || pinStore.get().saves.find((p) => p.id === id) || pinStore.get().likes.find((p) => p.id === id) || null;
const note = <T extends { pins?: Pin[] }>(d: T) => {
  d.pins?.forEach((p) => seen.set(p.id, p));
  return d;
};
async function ask<T>(query: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams({ action: 'pins', ...query }).toString();
  const hit = memo.get(qs);
  if (hit && Date.now() - hit.at < TTL) return hit.data as T;
  try {
    const r = JSON.parse(sessionStorage.getItem(STORE + qs) || 'null') as { at: number; data: T } | null;
    if (r && Date.now() - r.at < TTL) {
      memo.set(qs, r);
      note(r.data as { pins?: Pin[] });
      return r.data;
    }
  } catch {
    /* nothing kept */
  }
  const going = flying.get(qs);
  if (going) return going as Promise<T>;
  const p = (async () => {
    const stop = new AbortController();
    const timer = window.setTimeout(() => stop.abort(), 14000);
    try {
      const res = await fetch(`${API_BASE}/api/sources?${qs}`, { signal: stop.signal });
      const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
      if (!res.ok || !data) throw new Error(data?.error || `Pleeterest’s server answered ${res.status}.`);
      const entry = { at: Date.now(), data };
      memo.set(qs, entry);
      try {
        sessionStorage.setItem(STORE + qs, JSON.stringify(entry));
      } catch {
        /* the storage is full: kept in memory only */
      }
      return data as T;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new Error('Pinterest didn’t answer in time.');
      if ((err as Error).name === 'TypeError') throw new Error('You appear to be offline. Check your connection and try again.');
      throw err;
    } finally {
      window.clearTimeout(timer);
      flying.delete(qs);
    }
  })();
  flying.set(qs, p);
  return p;
}
/** `page` 2 and after are the boards behind the profiles: there is no end at fifty. */
export const feed = async (topic = '', page = 1) => note(await ask<Feed>({ op: 'feed', ...(topic ? { topic } : {}), ...(page > 1 ? { page: String(page) } : {}) }));
/**
 * A search, a page at a time (`next` is what the page before handed back). With the Plee Bridge the person's own
 * browser asks Pinterest's own search, which goes on for as long as Pinterest has pictures. Without it (or when
 * Pinterest says no) the app's server searches the profiles it reads, and then the boards behind them.
 */
export async function search(q: string, next = ''): Promise<Found> {
  if (!/^\d{1,3}$/.test(next) && (bridge.get().checked ? bridge.get().on : await check())) {
    const [url, headers] = searchAsk(q, next) as [string, Record<string, string>];
    const got = searchAnswer((await bridgePins(url, headers)) as never) as { pins: Pin[]; next: string | null };
    if (got.pins.length) return note({ pins: got.pins, all: true, from: [], next: got.next });
    if (next) return { pins: [], all: true, from: [], next: null };
  }
  return note(await ask<Found>({ op: 'search', q, ...(next ? { next } : {}) }));
}
export const profile = async (name: string) => note(await ask<Profile>({ op: 'user', name }));
export const board = async (path: string) => note(await ask<Board>({ op: 'board', path }));
export async function pin(id: string): Promise<Pin> {
  const p = await ask<Pin>({ op: 'pin', id });
  seen.set(p.id, p);
  return p;
}

/* ------------------------------------------------ saving a picture to the device ------------------------------------------------ */

/** The largest picture Pinterest makes of a pin without being asked for the original. */
export const bigOf = (p: Pin) => p.large.replace(/\/(564x|474x|236x)\//, '/736x/');
function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
/**
 * Download a pin's picture: the original when Pinterest hands it over, else the largest size it makes. It is
 * fetched straight from Pinterest's picture host where the browser is let; where it isn't, through the app's server.
 */
export async function download(p: Pin): Promise<void> {
  const name = `${(p.title || 'pin').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 50) || 'pin'}-${p.id}`;
  const original = p.large.replace(/\/\d+x(\d+)?\//, '/originals/');
  for (const url of [original, bigOf(p)]) {
    try {
      const r = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!r.ok) continue;
      const blob = await r.blob();
      if (!blob.type.startsWith('image/')) continue;
      saveBlob(blob, `${name}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`);
      return void toast(`Saved to your downloads: ${url === original ? 'the original' : 'the large size'}`, 'ok');
    } catch {
      /* the browser wasn't let: the next way is tried */
    }
  }
  try {
    const r = await fetch(`${API_BASE}/api/sources?${new URLSearchParams({ action: 'pins', op: 'image', u: p.large, id: p.id })}`);
    if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error || String(r.status));
    const blob = await r.blob();
    saveBlob(blob, `${name}.${blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg'}`);
    toast('Saved to your downloads', 'ok');
  } catch (err) {
    toast(`The picture couldn’t be downloaded: ${(err as Error).message}`, 'error');
  }
}
export const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
