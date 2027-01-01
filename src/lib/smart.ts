import { api, qs } from './api';
import { library } from './library';
import { deviceReplay } from './replay';
import { rowToTrack, type DbTrackRow, type Track } from './types';

/**
 * Smart playlists: a set of rules that is run again every time the playlist is opened,
 * so it keeps up with what you like, play and add. Also where playlists are combined and subtracted.
 */
export interface SmartRules {
  /** Where songs are taken from: 'liked', 'history', 'played', or a playlist as `pl:<id>`. */
  sources: string[];
  /** Songs that are in any of these are left out. */
  without: string[];
  /** Played at least this many times (0: no matter). */
  minPlays: number;
  /** Comma-separated words: at least one must be in the title, artist or album. Empty: no matter. */
  include: string;
  /** Comma-separated words: none may be in the title, artist or album. */
  exclude: string;
  yearFrom: number | null;
  yearTo: number | null;
  sort: 'source' | 'plays' | 'title' | 'artist' | 'newest';
  /** 0: no limit. */
  limit: number;
}
export interface SmartDef {
  id: number | string;
  name: string;
  rules: SmartRules;
}
export const EMPTY_RULES: SmartRules = { sources: ['liked'], without: [], minPlays: 0, include: '', exclude: '', yearFrom: null, yearTo: null, sort: 'source', limit: 0 };

const fold = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const words = (v: string) => v.split(',').map((w) => fold(w).trim()).filter(Boolean);

/** Make whatever was stored into a usable set of rules. */
export function cleanRules(raw: unknown): SmartRules {
  const r = (raw || {}) as Partial<SmartRules>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length < 80).slice(0, 30) : []);
  const year = (v: unknown) => (typeof v === 'number' && v >= 1900 && v <= 2100 ? Math.round(v) : null);
  const sources = list(r.sources);
  return {
    sources: sources.length ? sources : ['liked'],
    without: list(r.without),
    minPlays: Math.max(0, Math.min(999, Math.round(Number(r.minPlays) || 0))),
    include: String(r.include || '').slice(0, 200),
    exclude: String(r.exclude || '').slice(0, 200),
    yearFrom: year(r.yearFrom),
    yearTo: year(r.yearTo),
    sort: ['source', 'plays', 'title', 'artist', 'newest'].includes(r.sort as string) ? (r.sort as SmartRules['sort']) : 'source',
    limit: [0, 25, 50, 100].includes(Number(r.limit)) ? Number(r.limit) : 0,
  };
}

/* ------------------------------ where the rules are kept ------------------------------ */

const LOCAL = 'verse.smart';
const readLocal = (): SmartDef[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL) || '[]');
    return Array.isArray(raw) ? raw.map((d) => ({ id: String(d.id), name: String(d.name || 'Smart playlist'), rules: cleanRules(d.rules) })) : [];
  } catch {
    return [];
  }
};
const writeLocal = (list: SmartDef[]) => {
  try {
    localStorage.setItem(LOCAL, JSON.stringify(list));
  } catch {
    /* private mode */
  }
};

/** Saved smart playlists: in the account when signed in, otherwise on this device. */
export async function listSmart(): Promise<SmartDef[]> {
  if (!library.get().userId) return readLocal();
  const rows = await api<{ id: number; name: string; rules: unknown }[]>('/api/library?type=smart');
  return rows.map((r) => ({ id: r.id, name: r.name, rules: cleanRules(r.rules) }));
}
export async function saveSmart(def: { id?: number | string; name: string; rules: SmartRules }): Promise<SmartDef> {
  if (!library.get().userId) {
    const list = readLocal();
    const saved: SmartDef = { id: def.id != null ? String(def.id) : `d${Date.now()}`, name: def.name, rules: def.rules };
    writeLocal([saved, ...list.filter((d) => d.id !== saved.id)]);
    return saved;
  }
  const r = await api<{ id: number; name: string; rules: unknown }>('/api/library', { method: 'POST', body: { type: 'smart', id: typeof def.id === 'number' ? def.id : undefined, name: def.name, rules: def.rules } });
  return { id: r.id, name: r.name, rules: cleanRules(r.rules) };
}
export async function removeSmart(id: number | string): Promise<void> {
  if (typeof id === 'string') return writeLocal(readLocal().filter((d) => d.id !== id));
  await api('/api/library', { method: 'DELETE', body: { type: 'smart', id } });
}

/* ------------------------------ running the rules ------------------------------ */

interface Counted extends DbTrackRow {
  plays: number;
}
let countsAt = 0;
let countsMemo: Promise<Counted[]> | null = null;
/** How often each song has been played: from the account when signed in, otherwise this year's tally on this device. */
function playCounts(): Promise<Counted[]> {
  if (!library.get().userId) return Promise.resolve(deviceReplay().songs.map((s) => ({ video_id: s.video_id, title: s.title, artist: s.artist, album: null, thumb: s.thumb, duration: s.duration, plays: s.plays })));
  if (!countsMemo || Date.now() - countsAt > 60000) {
    countsAt = Date.now();
    countsMemo = api<{ songs: Counted[] }>('/api/library?type=counts').then((r) => r.songs);
    countsMemo.catch(() => (countsMemo = null));
  }
  return countsMemo;
}

const YEARS = 'verse.years';
let years: Record<string, number | null> = {};
try {
  const raw = JSON.parse(localStorage.getItem(YEARS) || '{}');
  if (raw && typeof raw === 'object') years = raw;
} catch {
  /* start empty */
}
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Look up the release year of every song that doesn't have one yet. Slow the first time (about eight songs a second), remembered after that. */
async function fillYears(tracks: Track[], onProgress: (done: number, of: number) => void, alive: () => boolean) {
  const todo = tracks.map((t) => t.videoId).filter((id) => !(id in years) && !/^(nd|lf|bx):/.test(id));
  for (let i = 0; i < todo.length && alive(); i += 20) {
    onProgress(i, todo.length);
    const ids = todo.slice(i, i + 20);
    const started = Date.now();
    const r = await api<{ years: Record<string, number | null> }>(`/api/tempo?${qs({ years: ids.join(',') })}`).catch(() => null);
    // A song the server couldn't ask about yet is left out of the map, so it is tried again next time.
    for (const id of ids) if (r && r.years[id] !== undefined) years[id] = r.years[id];
    // The catalogue allows ten questions a second.
    if (i + 20 < todo.length) await sleep(Math.max(0, 2300 - (Date.now() - started)));
  }
  try {
    const keys = Object.keys(years);
    if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 4000)) delete years[k];
    localStorage.setItem(YEARS, JSON.stringify(years));
  } catch {
    /* storage full */
  }
}

async function pool(id: string, counts: Counted[]): Promise<Track[]> {
  if (id === 'liked') return library.get().likes;
  if (id === 'history') return library.get().history;
  if (id === 'played') return counts.map(rowToTrack);
  if (id.startsWith('pl:')) return (await api<{ tracks: DbTrackRow[] }>(`/api/playlists?id=${encodeURIComponent(id.slice(3))}`)).tracks.map(rowToTrack);
  return [];
}

export interface SmartResult {
  tracks: Track[];
  plays: Map<string, number>;
  years: Map<string, number | null>;
  /** Songs dropped because a year was asked for and theirs isn't known. */
  noYear: number;
  /** Sources that couldn't be read (a deleted playlist, say). */
  missing: string[];
}

export async function runSmart(rules: SmartRules, onProgress: (text: string) => void = () => {}, alive: () => boolean = () => true): Promise<SmartResult> {
  const needCounts = rules.minPlays > 0 || rules.sort === 'plays' || rules.sources.includes('played') || rules.without.includes('played');
  const counts = needCounts ? await playCounts() : [];
  const plays = new Map(counts.map((c) => [c.video_id, c.plays]));
  const missing: string[] = [];
  const read = async (id: string) => pool(id, counts).catch(() => (missing.push(id), [] as Track[]));

  const seen = new Set<string>();
  let tracks: Track[] = [];
  for (const id of rules.sources) for (const t of await read(id)) if (!seen.has(t.videoId) && seen.add(t.videoId)) tracks.push(t);
  if (rules.without.length) {
    const out = new Set<string>();
    for (const id of rules.without) for (const t of await read(id)) out.add(t.videoId);
    tracks = tracks.filter((t) => !out.has(t.videoId));
  }
  if (rules.minPlays > 0) tracks = tracks.filter((t) => (plays.get(t.videoId) || 0) >= rules.minPlays);
  const any = words(rules.include);
  const none = words(rules.exclude);
  if (any.length || none.length) {
    tracks = tracks.filter((t) => {
      const text = fold(`${t.title} ${t.artist} ${t.album?.name || ''}`);
      return (!any.length || any.some((w) => text.includes(w))) && !none.some((w) => text.includes(w));
    });
  }
  let noYear = 0;
  const byYear = rules.yearFrom != null || rules.yearTo != null;
  if (byYear || rules.sort === 'newest') {
    await fillYears(tracks, (done, of) => onProgress(`Looking up release years… ${done} of ${of}`), alive);
    if (byYear) {
      // A song whose year isn't known can't be said to fall in the range, so it is left out and counted.
      noYear = tracks.filter((t) => years[t.videoId] == null).length;
      tracks = tracks.filter((t) => {
        const y = years[t.videoId];
        return y != null && (rules.yearFrom == null || y >= rules.yearFrom) && (rules.yearTo == null || y <= rules.yearTo);
      });
    }
  }
  const title = (t: Track) => fold(t.title);
  if (rules.sort === 'plays') tracks = tracks.slice().sort((a, b) => (plays.get(b.videoId) || 0) - (plays.get(a.videoId) || 0));
  else if (rules.sort === 'title') tracks = tracks.slice().sort((a, b) => title(a).localeCompare(title(b)));
  else if (rules.sort === 'artist') tracks = tracks.slice().sort((a, b) => fold(a.artist).localeCompare(fold(b.artist)) || title(a).localeCompare(title(b)));
  else if (rules.sort === 'newest') tracks = tracks.slice().sort((a, b) => (years[b.videoId] || 0) - (years[a.videoId] || 0));
  if (rules.limit) tracks = tracks.slice(0, rules.limit);
  return { tracks: tracks.slice(0, 1000), plays, years: new Map(tracks.map((t) => [t.videoId, years[t.videoId] ?? null])), noYear, missing };
}
/* ------------------------------ search: leaving things out ------------------------------ */

/**
 * Split a search into what to look for and what to leave out.
 * `hip hop NOT drake`, `hip hop -drake` and `hip hop NOT "the weeknd"` all work; NOT must be in capitals,
 * so a song called "Not Afraid" can still be searched for.
 */
export function parseQuery(q: string): { text: string; not: string[] } {
  const not: string[] = [];
  const text = q
    .replace(/(^|\s)(?:(?:BUT\s+)?NOT\s+(?:by\s+)?|-)(?:"([^"]+)"|“([^”]+)”|([^\s"“]+))/g, (_m, lead: string, a?: string, b?: string, c?: string) => {
      not.push(fold(a || b || c || '').trim());
      return lead;
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { text, not: not.filter(Boolean) };
}

/** Whether an item mentions any of the left-out words in its title, artist or subtitle. */
export const mentions = (item: { title?: string; artist?: string; subtitle?: string }, not: string[]) => {
  if (!not.length) return false;
  const text = fold(`${item.title || ''} ${item.artist || ''} ${item.subtitle || ''}`);
  return not.some((w) => text.includes(w));
};
