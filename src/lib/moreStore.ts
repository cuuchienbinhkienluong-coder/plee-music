import { createStore } from './store';

/**
 * Twelve habits and tools found in open-source players on GitHub (Auxio, Retro Music, Namida, RiMusic, InnerTune,
 * ViMusic, mpv) that this one lacked. They are written for this app, not copied from those projects; what each does
 * is in lib/more.ts. This file holds only what is chosen, so that anything may read it.
 */
export interface MoreState {
  /** Fade on pause and resume, in milliseconds (0: off). */
  fade: number;
  pauseOnRepeat: boolean;
  /** A song counts as played (history, play counts) only once this many seconds of it have been heard (0: at once). */
  minListen: number;
  awake: boolean;
  /** Double-tap the cover's left or right half to move this many seconds (0: off). */
  dtap: number;
  searchHistory: boolean;
  startPage: 'home' | 'search' | 'library';
  lyricAlign: 'left' | 'center' | 'right';
  hideExplicit: boolean;
  swipeMini: boolean;
  /** Lyrics everywhere: the line being sung on the mini player, in the tab's title, and on the lock screen and notification. */
  lyricMini: boolean;
  lyricTitle: boolean;
  lyricLock: boolean;
  /** A notification when a new song starts while the app is in the background. */
  notify: boolean;
}
const DEFAULTS: MoreState = { fade: 0, pauseOnRepeat: false, minListen: 0, awake: false, dtap: 0, searchHistory: true, startPage: 'home', lyricAlign: 'left', hideExplicit: false, swipeMini: false, lyricMini: true, lyricTitle: true, lyricLock: true, notify: false };
const KEY = 'plee.more';
function read(): MoreState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
export const more = createStore<MoreState>(read());
more.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(more.get()));
  } catch {
    /* kept for this visit only */
  }
});

/* Search history: the last twenty searches, newest first. */
const SEARCHES = 'plee.searches';
export const searches = createStore<{ list: string[] }>({ list: (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(SEARCHES) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
})() });
const keep = (list: string[]) => {
  searches.set({ list });
  try {
    localStorage.setItem(SEARCHES, JSON.stringify(list));
  } catch {
    /* kept for this visit only */
  }
};
export function rememberSearch(q: string) {
  const v = q.trim();
  if (!more.get().searchHistory || v.length < 2) return;
  keep([v, ...searches.get().list.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 20));
}
export const forgetSearch = (q?: string) => keep(q ? searches.get().list.filter((x) => x !== q) : []);

/** The line of the lyrics being sung right now ('' between lines, or when the song has no timed lyrics). */
export const nowLine = createStore<{ line: string; id: string }>({ line: '', id: '' });
