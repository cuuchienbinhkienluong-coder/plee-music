import { engine } from './engine';
import { createStore } from './store';
import type { Track } from './types';

/**
 * Song moments: places in a song the listener has marked ("Beat drop", "Favourite verse", "Good transition", or
 * words of their own). They are kept on this device. A moment can be jumped to, and Remixy offers the moments of
 * the song it is building on as cue points for where a verse lands.
 */
export interface Moment {
  id: string;
  /** The song: enough of it to play it again later. */
  track: Pick<Track, 'videoId' | 'title' | 'artist' | 'thumb' | 'duration'>;
  /** Seconds into the song. */
  t: number;
  label: string;
  /** When it was marked. */
  at: number;
}
export const MOMENT_LABELS = ['Beat drop', 'Favourite verse', 'Good transition', 'Best line', 'Hook'];
const KEY = 'plee.moments';
const MAX = 400;

function load(): Moment[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((m) => m && typeof m.id === 'string' && typeof m.t === 'number' && m.track?.videoId && typeof m.label === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}
export const moments = createStore<{ list: Moment[] }>({ list: load() });
function save(list: Moment[]) {
  moments.set({ list });
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage is full or blocked: the moments last until the page is closed */
  }
}

/** Mark a moment. Two marks with the same name within two seconds of each other are one mark. */
export function addMoment(track: Track, t: number, label: string): Moment | null {
  const name = label.trim().slice(0, 40);
  if (!name || !track.videoId || track.videoId.startsWith('nd:')) return null;
  const list = moments.get().list;
  const same = list.find((m) => m.track.videoId === track.videoId && m.label === name && Math.abs(m.t - t) < 2);
  if (same) return same;
  const m: Moment = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, track: { videoId: track.videoId, title: track.title, artist: track.artist, thumb: track.thumb, duration: track.duration || 0 }, t: Math.max(0, Math.round(t * 10) / 10), label: name, at: Date.now() };
  save([m, ...list].slice(0, MAX));
  return m;
}
export const removeMoment = (id: string) => save(moments.get().list.filter((m) => m.id !== id));
export const momentsOf = (list: Moment[], videoId: string | undefined) => (videoId ? list.filter((m) => m.track.videoId === videoId).sort((a, b) => a.t - b.t) : []);

/** Play a song from a moment: start it if it isn't the one playing, then move to the moment once it is running. */
export function playAt(track: Moment['track'], t: number) {
  const st = engine.getState();
  if (st.current?.videoId === track.videoId) {
    engine.seek(t);
    if (!st.playing) engine.toggle();
    return;
  }
  engine.playTrack({ ...track, album: null } as Track);
  let tries = 0;
  const go = window.setInterval(() => {
    const s = engine.getState();
    const now = engine.now();
    if (++tries > 120 || (s.current && s.current.videoId !== track.videoId)) return clearInterval(go);
    if (!s.playing || now < 0.15) return;
    if (Math.abs(now - t) < 1.5) clearInterval(go);
    else engine.seek(t);
  }, 300);
}
