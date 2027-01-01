import { createStore } from './store';
import { settings } from './store';
import { engine } from './engine';
import './library'; // the library sets its own start-of-track hook first; this one is chained after it
import type { Track } from './types';

/**
 * Scrobbling to ListenBrainz with the listener's own user token. The token stays in this browser.
 * A listen is sent once half the song (or four minutes) has actually been played, as ListenBrainz asks.
 */
const KEY = 'verse.listenbrainz';
export const scrobble = createStore<{ token: string; user: string; last: string; error: string }>({ token: '', user: '', last: '', error: '' });
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved?.token) scrobble.set({ token: String(saved.token), user: String(saved.user || '') });
} catch {
  /* nothing saved */
}

const LB = 'https://api.listenbrainz.org/1';

export async function connectListenBrainz(token: string): Promise<string> {
  const t = token.trim();
  if (!/^[A-Za-z0-9-]{20,60}$/.test(t)) throw new Error('That doesn’t look like a ListenBrainz user token.');
  let res: Response;
  try {
    res = await fetch(`${LB}/validate-token`, { headers: { Authorization: `Token ${t}` } });
  } catch {
    throw new Error('ListenBrainz couldn’t be reached.');
  }
  const body = (await res.json().catch(() => null)) as { valid?: boolean; user_name?: string } | null;
  if (!res.ok || !body?.valid) throw new Error('ListenBrainz didn’t accept that token.');
  scrobble.set({ token: t, user: body.user_name || '', error: '' });
  localStorage.setItem(KEY, JSON.stringify({ token: t, user: body.user_name || '' }));
  return body.user_name || '';
}

export function disconnectListenBrainz() {
  localStorage.removeItem(KEY);
  scrobble.set({ token: '', user: '', last: '', error: '' });
}

async function submit(type: 'playing_now' | 'single', track: Track, at?: number) {
  if (settings.get().incognito) return;
  const { token } = scrobble.get();
  if (!token || !track.title || !track.artist) return;
  const meta = {
    artist_name: track.artist,
    track_name: track.title,
    ...(track.album?.name ? { release_name: track.album.name } : {}),
    additional_info: { media_player: 'Plee Music', submission_client: 'Plee Music', ...(track.duration ? { duration_ms: track.duration * 1000 } : {}) },
  };
  try {
    const res = await fetch(`${LB}/submit-listens`, {
      method: 'POST',
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ listen_type: type, payload: [type === 'single' ? { listened_at: at, track_metadata: meta } : { track_metadata: meta }] }),
    });
    if (!res.ok) throw new Error(res.status === 401 ? 'ListenBrainz no longer accepts this token.' : `ListenBrainz answered ${res.status}.`);
    if (type === 'single') scrobble.set({ last: `${track.title} · ${track.artist}`, error: '' });
  } catch (err) {
    scrobble.set({ error: (err as Error).message });
  }
}

let current: { id: string; startedAt: number; played: number; sent: boolean } | null = null;
const earlier = engine.onTrackStart;
engine.onTrackStart = (track) => {
  earlier?.(track);
  current = { id: track.videoId, startedAt: Math.floor(Date.now() / 1000), played: 0, sent: false };
  void submit('playing_now', track);
};

window.setInterval(() => {
  const s = engine.getState();
  if (!current || !s.current || s.current.videoId !== current.id || !s.playing || s.buffering || current.sent) return;
  current.played += 2;
  const need = Math.min(240, (s.duration || s.current.duration || 480) / 2);
  if (current.played >= need) {
    current.sent = true;
    void submit('single', s.current, current.startedAt);
  }
}, 2000);
