import { cat } from './api';
import { createStore } from './store';
import { toTrack, type Item, type Track } from './types';

/**
 * The artists you follow. Following is kept on this device: it is a list of your own, not a count on anybody's
 * profile. It feeds the Following page and the "New from artists you follow" row on the Home page, which are read
 * from each artist's page in the catalogue.
 */
export interface Followed {
  id: string;
  name: string;
  thumb: string;
  at: number;
}
const KEY = 'plee.following';
function read(): Followed[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string').slice(0, 200) : [];
  } catch {
    return [];
  }
}
export const follows = createStore<{ list: Followed[] }>({ list: read() });
follows.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(follows.get().list));
  } catch {
    /* kept for this visit only */
  }
});
/** Follow the artist, or stop. Says which it now is. */
export function toggleFollow(a: { id: string; name: string; thumb: string }): boolean {
  const { list } = follows.get();
  const had = list.some((x) => x.id === a.id);
  follows.set({ list: had ? list.filter((x) => x.id !== a.id) : [{ id: a.id, name: a.name, thumb: a.thumb, at: Date.now() }, ...list].slice(0, 200) });
  return !had;
}

/** The year an album's line says it came out ("The Weeknd · 2025"), or 0. */
const yearOf = (i: Item) => Number(/\b(19|20)\d{2}\b/.exec(i.subtitle || '')?.[0]) || 0;
const pages = (list: Followed[]) => Promise.all(list.slice(0, 12).map((a) => cat.artist(a.id).catch(() => null)));
/**
 * What the artists you follow have brought out this year and last: the albums at the head of each one's page
 * (the catalogue lists them newest first), the newest year first. The first twelve artists are looked at.
 */
export async function newReleases(list: Followed[], year = new Date().getFullYear()): Promise<Item[]> {
  const out: { item: Item; year: number; turn: number }[] = [];
  (await pages(list)).forEach((page, turn) => {
    const albums = page?.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'album'))?.items || [];
    for (const item of albums.slice(0, 4)) if (yearOf(item) >= year - 1) out.push({ item, year: yearOf(item), turn });
  });
  return out.sort((a, b) => b.year - a.year || a.turn - b.turn).map((x) => x.item).slice(0, 24);
}
/** A mix of the artists you follow: the four songs at the top of each one's page, shuffled. */
export async function followMix(list: Followed[]): Promise<Track[]> {
  const songs = (await pages(list)).flatMap((page) => (page?.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'song'))?.items || []).filter((i) => i.videoId).slice(0, 4).map(toTrack));
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  return songs;
}
