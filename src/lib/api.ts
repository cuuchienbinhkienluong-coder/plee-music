import supabase from './supabase';
import { API_BASE } from './native';
import type { Item, Shelf, Track } from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function token(): Promise<string | undefined> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

/** Artwork addresses on a private Navidrome server carry its login token, so they never leave this device. */
const scrub = (_key: string, value: unknown) => (typeof value === 'string' && value.includes('/rest/getCoverArt?') ? '' : value);

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const t = await token();
  if (t) headers.Authorization = `Bearer ${t}`;
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body, scrub) : undefined });
  } catch {
    throw new ApiError('You appear to be offline. Check your connection and try again.', 0);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(json?.error || `Request failed (${res.status})`, res.status);
  return json as T;
}

/* Catalogue reads are identical for everyone, so keep them for the session. */
const memo = new Map<string, Promise<unknown>>();
function cached<T>(url: string): Promise<T> {
  let p = memo.get(url) as Promise<T> | undefined;
  if (!p) {
    p = api<T>(url);
    memo.set(url, p);
    p.catch(() => memo.delete(url));
  }
  return p;
}

const qs = (o: Record<string, string | number | undefined | null>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

export interface HomeData {
  chips: { title: string; params: string }[];
  shelves: Shelf[];
}
export interface ExploreData {
  shelves: Shelf[];
  charts: Shelf[];
  moods: { title: string; params: string; color: string | null }[];
}
export interface ArtistData {
  id: string;
  name: string;
  description: string;
  subscribers: string;
  thumb: string;
  avatar: string;
  shelves: Shelf[];
  /** Whose profile this is: "Audiomack". */
  source?: string;
  /** The service vouches that this is the artist's own account. */
  verified?: boolean;
  /** What the profile says about the artist: followers, where they are from, and so on. */
  facts?: [string, string][];
  /** The profile's own page. */
  url?: string;
}
export interface CollectionData {
  kind: 'album' | 'playlist';
  id: string;
  title: string;
  subtitle: string;
  info: string;
  description: string;
  artists: { name: string; id?: string }[];
  thumb: string;
  tracks: (Item & Track)[];
  more: Shelf[];
}
export interface StemCandidate extends Track {
  score: number;
  durationDelta: number | null;
}

const c = (o: Record<string, string | number | undefined | null>) => `/api/sources?${qs({ action: 'catalog', ...o })}`;

/** The music catalogue: charts, genres, artists, albums, playlists, search and radio (Audiomack). */
export const cat = {
  home: (params?: string) => cached<HomeData>(c({ op: 'home', params })),
  explore: () => cached<ExploreData>(c({ op: 'explore' })),
  mood: (params: string) => cached<{ title: string; shelves: Shelf[] }>(c({ op: 'mood', params })),
  search: (q: string, filter?: string) => cached<{ sections: Shelf[] }>(c({ op: 'search', q, filter })),
  suggest: (q: string) => cached<{ suggestions: string[] }>(c({ op: 'suggest', q })),
  /** Songs that go with this one. */
  next: (t: Pick<Track, 'videoId' | 'title' | 'artist'>) => cached<{ tracks: Track[] }>(c({ op: 'next', id: /^(ak|sc):/.test(t.videoId) ? t.videoId : undefined, title: t.title, artist: t.artist })),
  artist: (id: string) => cached<ArtistData>(c({ op: 'artist', id })),
  collection: (id: string) => cached<CollectionData>(c({ op: 'collection', id })),
  resolve: (q: string) => cached<{ track: Track | null }>(c({ op: 'resolve', q })),
};

/** Remixy's stems: fan-made instrumental and acapella uploads of a song, found on YouTube. Nothing else in the app uses YouTube. */
export const yt = {
  stems: (t: Pick<Track, 'title' | 'artist' | 'duration'>, kind: 'instrumental' | 'acapella') =>
    cached<{ candidates: StemCandidate[]; query: string }>(`/api/yt?${qs({ action: 'stems', title: t.title, artist: t.artist, duration: t.duration || undefined, kind })}`),
};


export { qs };
