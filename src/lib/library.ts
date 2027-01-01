import supabase from './supabase';
import { api, ApiError } from './api';
import { createStore, settings, sanitizeSettings, toast } from './store';
import { engine } from './engine';
import { countPlay } from './replay';
import { more } from './moreStore';
import { rowToTrack, type DbTrackRow, type Track } from './types';

export interface PlaylistSummary {
  id: string;
  user_id: string;
  owner_name: string | null;
  title: string;
  description: string | null;
  cover_url: string | null;
  is_public: boolean;
  updated_at: string;
  track_count: number;
  thumbs: string[];
}

interface LibraryState {
  userId: string | null;
  loading: boolean;
  error: string | null;
  likes: Track[];
  history: Track[];
  playlists: PlaylistSummary[];
  /** Counts the changes heard from this account's other devices: a page showing a playlist fetches it again when this moves. */
  remote: number;
}

export const library = createStore<LibraryState>({ userId: null, loading: false, error: null, likes: [], history: [], playlists: [], remote: 0 });

let applyingRemote = false;
let saveTimer = 0;

const RECENT = 'verse.recent';

/** Without an account, what you played is remembered on this device only, so recommendations still have something to go on. */
function localHistory(): Track[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) || '[]');
    return Array.isArray(list) ? list.filter((t) => t && typeof t.videoId === 'string' && typeof t.title === 'string').slice(0, 40) : [];
  } catch {
    return [];
  }
}

export async function loadLibrary(userId: string | null) {
  listen(userId);
  if (!userId) {
    library.set({ userId: null, loading: false, error: null, likes: [], history: localHistory(), playlists: [] });
    return;
  }
  library.set({ userId, loading: true, error: null });
  try {
    const [lib, playlists] = await Promise.all([
      api<{ likes: DbTrackRow[]; history: DbTrackRow[]; settings: unknown }>('/api/library'),
      api<PlaylistSummary[]>('/api/playlists?scope=mine'),
    ]);
    if (library.get().userId !== userId) return;
    library.set({ loading: false, likes: lib.likes.map(rowToTrack), history: lib.history.map(rowToTrack), playlists });
    if (lib.settings) {
      applyingRemote = true;
      settings.set(sanitizeSettings(lib.settings));
      applyingRemote = false;
    }
  } catch (err) {
    if (library.get().userId !== userId) return;
    library.set({ loading: false, error: (err as Error).message });
  }
}

/**
 * Live updates. Every device signed in to the account listens on one channel; a device that changes the library says
 * so there (the message carries nothing but "changed"), and the others fetch the library again at once. So a playlist
 * made or filled on the phone shows on the computer without a reload.
 */
let channel: ReturnType<typeof supabase.channel> | null = null;
let channelFor: string | null = null;
function listen(userId: string | null) {
  if (userId === channelFor) return;
  if (channel) void supabase.removeChannel(channel);
  channel = null;
  channelFor = userId;
  if (!userId) return;
  channel = supabase
    .channel(`library:${userId}`, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'changed' }, () => {
      void refreshPlaylists(false);
      api<{ likes: DbTrackRow[] }>('/api/library').then((lib) => library.get().userId === userId && library.set({ likes: lib.likes.map(rowToTrack) }), () => {});
      library.set({ remote: library.get().remote + 1 });
    })
    .subscribe();
}
/** Tell this account's other devices that the library changed. */
export function announce() {
  void channel?.send({ type: 'broadcast', event: 'changed', payload: {} });
}

/** Fetch the playlists again. `mine`: this device made the change, so the others are told. */
export async function refreshPlaylists(mine = true) {
  if (!library.get().userId) return;
  if (mine) announce();
  try {
    library.set({ playlists: await api<PlaylistSummary[]>('/api/playlists?scope=mine') });
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}

export async function toggleLike(track: Track) {
  const s = library.get();
  if (!s.userId) return toast('Sign in to like songs', 'info');
  const liked = s.likes.some((t) => t.videoId === track.videoId);
  const before = s.likes;
  library.set({ likes: liked ? before.filter((t) => t.videoId !== track.videoId) : [track, ...before] });
  try {
    if (liked) await api('/api/library', { method: 'DELETE', body: { type: 'like', videoId: track.videoId } });
    else await api('/api/library', { method: 'POST', body: { type: 'like', track } });
    announce();
  } catch (err) {
    library.set({ likes: before });
    toast(`Couldn’t update your likes: ${(err as Error).message}`, 'error');
  }
}

export async function clearHistory() {
  const before = library.get().history;
  library.set({ history: [] });
  try {
    await api('/api/library', { method: 'DELETE', body: { type: 'history' } });
  } catch (err) {
    library.set({ history: before });
    toast((err as Error).message, 'error');
  }
}

// Listening history: every track that starts is remembered, in the account when signed in.
let counting = 0;
engine.onTrackStart = (track) => {
  // Incognito: nothing is counted, kept in history or sent to the account.
  if (settings.get().incognito) return;
  // "Count a play after…": the song is only counted once that much of it has been heard.
  clearInterval(counting);
  const need = more.get().minListen;
  if (need > 0) {
    let heard = 0;
    counting = window.setInterval(() => {
      const s = engine.getState();
      if (s.current?.videoId !== track.videoId) return clearInterval(counting);
      if (s.playing && ++heard >= need) {
        clearInterval(counting);
        played(track);
      }
    }, 1000);
    return;
  }
  played(track);
};
function played(track: Track) {
  countPlay(track);
  const s = library.get();
  library.set({ history: [track, ...s.history.filter((t) => t.videoId !== track.videoId)].slice(0, 60) });
  if (!s.userId) {
    try {
      // Navidrome artwork addresses carry a login, so they are not written down.
      localStorage.setItem(RECENT, JSON.stringify(library.get().history.slice(0, 40).map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, album: t.album, duration: t.duration, url: t.url, thumb: t.videoId.startsWith('nd:') ? '' : t.thumb }))));
    } catch {
      /* private mode */
    }
    return;
  }
  api('/api/library', { method: 'POST', body: { type: 'history', track } }).catch((err: ApiError) => {
    if (err.status !== 401) console.warn('history not saved:', err.message);
  });
}

// Settings follow the account: push changes (debounced) unless they just arrived from the server.
settings.subscribe(() => {
  if (applyingRemote || !library.get().userId) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    api('/api/library', { method: 'PUT', body: { type: 'settings', settings: settings.get() } }).catch(() => {});
  }, 1200);
});
