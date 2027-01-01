import { api, qs } from './api';
import { createStore } from './store';

/**
 * Ratings. Two kinds, shown side by side on an album's and a song's page:
 *   Musicboard's   the average its members give (out of five) and how many of them, read from musicboard.app;
 *   yours          the stars you give, one to five. They are kept on this device, not sent to Musicboard
 *                  (rating there needs an account with them; the link beside the average goes to its page).
 */
export interface BoardRating {
  found: boolean;
  kind: 'album' | 'track';
  title?: string;
  artist?: string;
  /** Out of five; null when nobody there has rated it yet. */
  rating?: number | null;
  count?: number;
  url?: string;
}
const asked = new Map<string, Promise<BoardRating>>();
export function boardRating(kind: 'album' | 'track', title: string, artist: string): Promise<BoardRating> {
  const key = `${kind}|${title.toLowerCase()}|${artist.toLowerCase()}`;
  let p = asked.get(key);
  if (!p) {
    p = api<BoardRating>(`/api/sources?${qs({ action: 'rating', kind, title, artist })}`);
    asked.set(key, p);
    p.catch(() => asked.delete(key));
  }
  return p;
}

export interface MyRating {
  /** What it is, in one string: the kind, the title and the first artist. */
  key: string;
  kind: 'album' | 'track';
  title: string;
  artist: string;
  thumb: string;
  /** Where its page is in the app. */
  to: string;
  stars: number;
  at: number;
}
const KEY = 'plee.ratings';
function read(): MyRating[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.key === 'string' && r.stars >= 1 && r.stars <= 5).slice(0, 2000) : [];
  } catch {
    return [];
  }
}
export const ratings = createStore<{ list: MyRating[] }>({ list: read() });
ratings.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ratings.get().list));
  } catch {
    /* kept for this visit only */
  }
});
export const ratingKey = (kind: 'album' | 'track', title: string, artist: string) => `${kind}|${title.trim().toLowerCase()}|${artist.split(/,|&| feat/i)[0].trim().toLowerCase()}`;
/** Give it stars (one to five), or take the rating away (0). */
export function rate(item: Omit<MyRating, 'key' | 'stars' | 'at'>, stars: number) {
  const key = ratingKey(item.kind, item.title, item.artist);
  const rest = ratings.get().list.filter((r) => r.key !== key);
  ratings.set({ list: stars ? [{ ...item, key, stars, at: Date.now() }, ...rest] : rest });
}
