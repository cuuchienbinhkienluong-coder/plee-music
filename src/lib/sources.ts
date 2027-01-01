import { api, qs, cat } from './api';
import { createStore, settings, useStore } from './store';
import { addonQuery, addons, type AddonsState } from './addons';
import { deviceUrl, onDevice } from './device';
import { more } from './moreStore';
import type { Shelf, Track } from './types';

/**
 * Where music comes from.
 *   ak  Audiomack: the main catalogue. Whole songs, as audio files. Ids look like "ak:12377226".
 *   rb  Radio Browser: internet radio stations, played live. Ids look like "rb:<station id>".
 *   pc  A podcast episode (podcast mode): played from the address its feed gives. Not a source to search for songs in.
 * Two more are add-ons (see lib/addons.ts), there only once they are switched on:
 *   sc  SoundCloud, read the way the Mopidy-SoundCloud extension reads it; played in SoundCloud's own player. Its
 *       SoundCloud Go+ tracks (ids that start "sg:"), which it only samples for 30 seconds, are played from Audiomack.
 *   ex  an add-on server of the kind Echo Music's Lossless Extension is, run by the listener; its songs are audio files.
 * 'lf' is a file added from this device. 'old' is a song imported from a link, or saved from a source the app no
 * longer has (Deezer, InnerTubeX, Audius and the rest): it is played whole from the same recording on Audiomack.
 * A search also says where its song plays outside the app (see webFind).
 */
export type SourceId = 'ak' | 'sc' | 'ex' | 'rb' | 'pc' | 'lf' | 'old';

/** What a search is matched against. '' is everything; playlists and lyric lines exist in the main catalogue only. */
export type SearchBy = '' | 'songs' | 'artists' | 'albums' | 'genre' | 'lyrics' | 'playlists';

export const SOURCES: { id: SourceId; name: string; short: string; color: string; about: string }[] = [
  { id: 'ak', name: 'Audiomack', short: 'AK', color: '#ffa200', about: 'The main catalogue: whole songs (never 30-second previews), albums, artists, playlists and charts, played as audio files' },
  { id: 'sc', name: 'SoundCloud', short: 'SC', color: '#ff5500', about: 'An add-on: SoundCloud, read the way the Mopidy-SoundCloud extension reads it. Tracks play in SoundCloud’s own player; the ones SoundCloud keeps for SoundCloud Go+ (a 30-second sample for everyone else) are played whole from Audiomack instead' },
  { id: 'ex', name: 'Lossless add-on', short: 'EX', color: '#7dd3fc', about: 'An add-on server of the kind Echo Music’s Lossless Extension is, which you run yourself and connect under Library → Add-ons' },
  { id: 'rb', name: 'Radio Browser', short: 'RB', color: '#3aa7ff', about: 'Internet radio stations from all over the world, listed by a community. Search by a station’s name or by a kind of music; stations play live' },
];

const PREFIX: Record<string, SourceId> = { 'ak:': 'ak', 'sc:': 'sc', 'sg:': 'sc', 'ex:': 'ex', 'rb:': 'rb', 'pc:': 'pc', 'lf:': 'lf' };
/** A podcast episode (podcast mode, see lib/podcasts.ts): its id is "pc:" and the address of its audio file, as its feed gives it. */
export const isPodcast = (id: string) => id.startsWith('pc:');
/** A SoundCloud track kept for SoundCloud Go+: everyone else is given a 30-second sample of it, so it is played whole from Audiomack. */
export const isGoPlus = (id: string) => id.startsWith('sg:');
/** The sources there are to choose from right now: the two that are always there, and the add-ons that are switched on. */
export const sourcesOn = (a: AddonsState = addons.get()) => SOURCES.filter((x) => (x.id === 'sc' ? a.soundcloud : x.id === 'ex' ? !!a.lossless : true)).map((x) => (x.id === 'ex' && a.lossless ? { ...x, name: a.lossless.name } : x));
export const useSources = () => sourcesOn(useStore(addons, (x) => x));
/** A live radio station: it has no length, and nothing in it can be skipped to. */
export const isLive = (id: string) => id.startsWith('rb:');
export const sourceOf = (id: string): SourceId => PREFIX[id.slice(0, 3)] || 'old';
const SAVED = { id: 'old' as SourceId, name: 'your library', short: '', color: '#9a9aa3', about: '' };
const LOCAL = { id: 'lf' as SourceId, name: 'this device', short: 'FILE', color: '#9a9aa3', about: '' };
const PODCAST = { id: 'pc' as SourceId, name: 'the podcast’s own feed', short: 'POD', color: '#3aa7ff', about: '' };
export const sourceInfo = (id: SourceId) => SOURCES.find((s) => s.id === id) || (id === 'lf' ? LOCAL : id === 'pc' ? PODCAST : SAVED);

/** The quality ceiling for the connection in use. Browsers that don't say what the connection is are treated as Wi-Fi. */
export function qualityCap(): 'high' | 'normal' {
  const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
  const s = settings.get();
  return c?.type === 'cellular' || c?.saveData ? s.qualityCell : s.qualityWifi;
}

/* ------------------------------- preferences ------------------------------- */

export interface SourcePrefs {
  /** Where Search looks. "auto" asks every source at once. */
  search: 'ak' | 'sc' | 'ex' | 'rb' | 'auto';
}

const KEY = 'verse.sources';
const DEFAULTS: SourcePrefs = { search: 'auto' };

function read(): SourcePrefs {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { search: ['ak', 'sc', 'ex', 'rb', 'auto'].includes(r.search) ? r.search : DEFAULTS.search };
  } catch {
    return DEFAULTS;
  }
}

export const sourcePrefs = createStore<SourcePrefs>(read());
sourcePrefs.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(sourcePrefs.get()));
  } catch {
    /* private mode */
  }
});

/* ---------------------------------- search ---------------------------------- */

const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
type Found = Shelf['items'][number];

type Remote = 'sc' | 'ex' | 'rb';

/** SoundCloud, the connected add-on, or Radio Browser for the words. */
async function remote(source: Remote, q: string, by: SearchBy): Promise<Shelf[]> {
  const name = sourceInfo(source).name;
  if (by === 'genre') throw new Error(`${name} can’t be searched by genre from here. Search it by title or artist instead.`);
  if (by === 'albums') throw new Error(`${name} is searched for songs here. Search it by title or artist instead.`);
  const sections = (await api<{ sections: Shelf[] }>(source === 'ex' ? addonQuery({ op: 'search', q }) : `/api/sources?${qs({ action: 'search', source, q })}`)).sections;
  // Stations aren't songs: there is no title or artist to match them by.
  if (source === 'rb') return sections;
  if (by === 'artists') {
    // By artist: keep the songs whose artist holds every word.
    const flat = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    const want = flat(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return sections.map((shelf) => ({ ...shelf, items: shelf.items.filter((i: Found) => want.every((w) => flat(i.artist || '').includes(w))) })).filter((shelf) => shelf.items.length);
  }
  if (by !== 'songs') return sections;
  // By title: keep the songs whose title holds every word.
  const words = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const want = words(q);
  return sections
    .filter((shelf) => shelf.title === 'Songs')
    .map((shelf) => ({ ...shelf, items: shelf.items.filter((i: Found) => { const have = words(i.title).join(' '); return want.every((w) => have.includes(w)); }) }))
    .filter((shelf) => shelf.items.length);
}

/** Where a search's song plays outside the app. `exact` links go to the song itself; the others to that service's own search. */
export interface WebFind {
  song: { title: string; artist: string; album: string; duration: number; thumb: string } | null;
  links: { id: string; name: string; url: string; exact: boolean }[];
}
const finds = new Map<string, Promise<WebFind>>();
/**
 * For a search: which song it names, and where that song plays whole outside this app (Audiomack: the service that play whole songs to anyone). Found by searching and matching, not by an AI model.
 */
export function webFind(q: string): Promise<WebFind> {
  const key = q.trim().toLowerCase();
  let p = finds.get(key);
  if (!p) {
    p = api<WebFind>(`/api/sources?${qs({ action: 'web', q })}`);
    finds.set(key, p);
    p.catch(() => finds.delete(key));
  }
  return p;
}

/** A genre the catalogue keeps charts for opens those charts; anything else finds playlists named after it. */
async function catGenre(q: string): Promise<Shelf[]> {
  const moods = await cat.explore().then((e) => e.moods, () => []);
  const hit = moods.find((m) => plain(m.title) === plain(q));
  if (hit) {
    const page = await cat.mood(hit.params);
    if (page.shelves.length) return page.shelves;
  }
  return (await cat.search(q, 'playlists')).sections.map((s) => ({ ...s, title: `Playlists for “${q}”` }));
}

/** The main catalogue: everything, one kind of thing, a genre, or a line of lyrics. */
async function catBy(q: string, by: SearchBy): Promise<Shelf[]> {
  if (by === 'genre') return catGenre(q);
  return (await cat.search(q, by || undefined)).sections;
}

export interface SearchResult {
  sections: Shelf[];
  /** Sources that could not be searched (only filled in when searching every source at once). */
  failed: { source: SourceId; message: string }[];
}

const memo = new Map<string, Promise<SearchResult>>();

/** Search one source, or all of them at once ("auto"), by anything or by one field. Lyric lines and playlists are matched through the main catalogue. */
export function searchSource(source: SourcePrefs['search'], q: string, by: SearchBy = ''): Promise<SearchResult> {
  // An add-on that has been switched off since it was chosen: every source is searched instead.
  if (source !== 'auto' && !sourcesOn().some((x) => x.id === source)) source = 'auto';
  if (by === 'lyrics' || by === 'playlists') source = 'ak';
  const key = [source, q, by].join('|');
  let hit = memo.get(key);
  if (!hit) {
    hit = run(source, q, by);
    memo.set(key, hit);
    hit.catch(() => memo.delete(key));
  }
  // "Hide explicit songs": songs marked explicit are left out of what a search shows.
  if (more.get().hideExplicit) return hit.then((r) => ({ ...r, sections: r.sections.map((sec) => ({ ...sec, items: sec.items.filter((i) => !i.explicit) })).filter((sec) => sec.items.length) }));
  return hit;
}

async function run(source: SourcePrefs['search'], q: string, by: SearchBy): Promise<SearchResult> {
  if (source === 'ak') return { sections: await catBy(q, by), failed: [] };
  if (source !== 'auto') return { sections: await remote(source, q, by), failed: [] };

  // Every source at once. The others are searched for songs only, so they sit out genre and album searches.
  const others: Remote[] = by === 'genre' || by === 'albums' || by === 'artists' ? [] : ([...(addons.get().soundcloud ? ['sc'] : []), ...(addons.get().lossless ? ['ex'] : []), 'rb'] as Remote[]);
  const [main, ...rest] = await Promise.allSettled([catBy(q, by), ...others.map((o) => remote(o, q, by))]);
  const out: SearchResult = { sections: [], failed: [] };
  const mine = main.status === 'fulfilled' ? main.value : [];
  if (main.status === 'rejected') out.failed.push({ source: 'ak', message: (main.reason as Error).message });
  const first = (s: Shelf) => s.title === 'Top result' || s.title === 'Songs';
  out.sections.push(...(by ? mine : mine.filter(first)));
  rest.forEach((r, n) => {
    if (r.status === 'rejected') return void out.failed.push({ source: others[n], message: (r.reason as Error).message });
    const name = others[n] === 'ex' ? addons.get().lossless?.name || 'Add-on' : sourceInfo(others[n]).name;
    const songs = r.value.filter((s) => s.title === 'Songs' || s.title === 'Stations').flatMap((s) => s.items).slice(0, others[n] === 'rb' ? 6 : 5);
    if (songs.length) out.sections.push({ title: name, items: songs });
    const artists = r.value.filter((s) => s.title === 'Artists').flatMap((s) => s.items).slice(0, 8);
    if (artists.length) out.sections.push({ title: `Artists on ${name}`, items: artists });
  });
  if (!by) out.sections.push(...mine.filter((s) => !first(s)));
  if (main.status === 'rejected' && !out.sections.length) throw main.reason;
  return out;
}

/* --------------------------------- playback --------------------------------- */

export interface Media {
  url: string;
  /** The host lets a page read the sound (it sends the headers for it). */
  readable?: boolean;
  /** Set only when the file being played is lossless, e.g. "FLAC". */
  quality: string | null;
}

const mediaMemo = new Map<string, { at: number; media: Promise<Media> }>();

/** Forget the address that was looked up for a track, so the next play asks for a new one (used when a download breaks off). */
export const forgetMedia = (id: string) => {
  for (const key of mediaMemo.keys()) if (key.startsWith(`${id}|`)) mediaMemo.delete(key);
};

/** Turn a track id that plays as an audio file into the address to play right now. */
export async function resolveMedia(id: string): Promise<Media> {
  // A copy kept on this device (an added file, or a saved song) always wins: it needs no connection.
  if (onDevice(id) || id.startsWith('lf:')) {
    const f = await deviceUrl(id);
    return { url: f.url, quality: /flac|wav|alac/i.test(f.type) ? (/flac/i.test(f.type) ? 'FLAC' : 'WAV') : null };
  }
  // A podcast episode: its id is the address of its file.
  if (isPodcast(id)) return { url: id.slice(3), quality: null };
  // A song from the connected add-on: the add-on says where its file is (the address doesn't last, so it is asked each time).
  if (sourceOf(id) === 'ex') {
    const r = await api<{ url: string; quality: string | null }>(addonQuery({ op: 'stream', id: id.slice(3) }));
    return { url: r.url, quality: r.quality };
  }
  if (sourceOf(id) !== 'ak' && sourceOf(id) !== 'rb') throw new Error('This song isn’t played as a file.');
  // Audiomack: the address of the file is signed and runs out, so it is asked for when the song is about to play.
  // The quality setting chooses between its high-quality file and the ordinary one, which uses less data.
  const hq = qualityCap() !== 'normal';
  const key = `${id}|${hq ? 'hq' : 'lo'}`;
  const hit = mediaMemo.get(key);
  if (hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.media;
  const media = api<{ url: string; readable?: boolean; quality?: string | null }>(`/api/sources?${qs({ action: 'resolve', id, hq: hq ? undefined : 0 })}`).then((r) => ({ url: r.url, readable: !!r.readable, quality: r.quality || null }));
  mediaMemo.set(key, { at: Date.now(), media });
  media.catch(() => mediaMemo.delete(key));
  return media;
}

/**
 * Last.fm's songs have no audio of their own, and songs saved from a source the app no longer has can't be played
 * from where they were listed. Both are played whole
 * from the same recording on Audiomack: the artist's own upload, or another copy of the same length.
 */
export const needsStream = (id: string) => !onDevice(id) && (isGoPlus(id) || !['ak', 'sc', 'ex', 'rb', 'pc', 'lf'].includes(sourceOf(id)));

export interface Stream {
  /** Id of what to play instead: "ak:…" (an audio file). */
  id: string;
  source: string;
  /** Other places that have the same recording, to fall back on when this one won't play or turns out to be a sample. */
  alts: { id: string; source: string }[];
  /** How long the recording really is, in seconds, when that is known. */
  duration: number;
}

const streams = new Map<string, Promise<Stream | null>>();
const found = new Map<string, string>();
const lengths = new Map<string, number>();

/** The stream already found for a song this session, if any. */
export const knownStream = (id: string): string | null => found.get(id) ?? null;
/** The real length of a song whose listing doesn't give one, once its stream has been looked up. */
export const knownLength = (id: string): number => lengths.get(id) || 0;

/** The service a song actually plays from. */
export const sourceName = (id: string) => sourceInfo(sourceOf(id)).name;

/** What to play for a song saved from a source that is gone, or null when nobody has that recording. */
export function findStream(t: Pick<Track, 'videoId' | 'title' | 'artist' | 'duration'>): Promise<Stream | null> {
  let p = streams.get(t.videoId);
  if (!p) {
    const ask = api<{ id: string | null; source?: string; alts?: { id: string; source: string }[]; duration?: number }>(`/api/sources?${qs({ action: 'stream', title: t.title, artist: t.artist, duration: t.duration || undefined })}`);
    p = ask.then((r) => {
      const all = [...(r.id ? [{ id: r.id, source: r.source || sourceName(r.id) }, ...(r.alts || [])] : [])];
      if (!all.length) return null;
      found.set(t.videoId, all[0].id);
      if (r.duration) lengths.set(t.videoId, r.duration);
      return { id: all[0].id, source: all[0].source, alts: all.slice(1), duration: r.duration || 0 };
    });
    streams.set(t.videoId, p);
    // A failed lookup (offline, say) may be tried again; "no such recording" is remembered for the session.
    p.catch(() => streams.delete(t.videoId));
  }
  return p;
}

/** The next place to play a song from, after the ones in `tried` have failed. Null when there is nowhere left. */
export async function nextStream(t: Pick<Track, 'videoId' | 'title' | 'artist' | 'duration'>, tried: Set<string>): Promise<{ id: string; source: string } | null> {
  const st = await findStream(t).catch(() => null);
  if (!st) return null;
  const pick = [{ id: st.id, source: st.source }, ...st.alts].find((x) => !tried.has(x.id) && x.id !== t.videoId) || null;
  if (pick) found.set(t.videoId, pick.id);
  return pick;
}

/** A page for this track on the service it came from, when one is known. */
export function permalink(t: Pick<Track, 'videoId' | 'url'>): string | null {
  if (t.url && /^https:\/\//.test(t.url)) return t.url;
  return null;
}
