import { engine } from './engine';
import { appUrl } from './share';
import { createStore, settings } from './store';

/**
 * Rich Presence: what is playing, sent to a small bridge program on this computer, which shows it as the listener's
 * Discord status with a progress bar (see public/bridge/plee-presence-bridge.mjs). A web page can't reach the
 * Discord app itself; the bridge can. Nothing is sent anywhere but 127.0.0.1, and only while this is switched on.
 */
const KEY = 'plee.presence';
const PORT = 6473;
export const presence = createStore<{ on: boolean; state: 'off' | 'looking' | 'connected'; discord: boolean; last: string }>({ on: false, state: 'off', discord: false, last: '' });

let ws: WebSocket | null = null;
let retry = 0;
let sent = '';

function message() {
  const s = engine.getState();
  const t = s.current;
  if (!t || !s.playing || settings.get().incognito) return { type: 'activity', playing: false };
  const pos = engine.now();
  const dur = s.duration || t.duration || 0;
  const start = Date.now() - pos * 1000;
  return {
    type: 'activity',
    playing: true,
    title: t.title,
    artist: t.artist,
    album: t.album?.name || '',
    cover: /^https:\/\//.test(t.thumb || '') ? t.thumb : '',
    url: appUrl('/'),
    duration: dur,
    position: pos,
    start,
    end: dur ? start + dur * 1000 : 0,
  };
}
/** Tell the bridge what is playing. `force` sends it even when nothing seems to have changed (a seek moves the progress bar). */
function push(force = false) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const m = message();
  // The same song at the same place in time needn't be sent again: the start time says where the bar is.
  const key = m.playing ? `${m.title}|${m.artist}|${Math.round((m.start as number) / 2000)}` : 'none';
  if (!force && key === sent) return;
  sent = key;
  ws.send(JSON.stringify(m));
  presence.set({ last: m.playing ? `${m.title} · ${m.artist}` : '' });
}

function connect() {
  clearTimeout(retry);
  if (!presence.get().on || ws) return;
  presence.set({ state: 'looking' });
  let sock: WebSocket;
  try {
    sock = new WebSocket(`ws://127.0.0.1:${PORT}`);
  } catch {
    // The browser won't open a local connection from this page at all (Safari).
    presence.set({ state: 'looking' });
    return;
  }
  ws = sock;
  sock.onopen = () => {
    presence.set({ state: 'connected' });
    sent = '';
    push(true);
  };
  sock.onmessage = (e) => {
    try {
      const m = JSON.parse(String(e.data));
      if (m.type === 'hello') presence.set({ discord: !!m.discord });
    } catch {
      /* not for us */
    }
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    if (!presence.get().on) return;
    presence.set({ state: 'looking', discord: false });
    // The bridge isn't running (yet): look for it again in a while.
    retry = window.setTimeout(connect, 8000);
  };
  sock.onerror = () => {};
}

export function setPresence(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  presence.set({ on, state: on ? 'looking' : 'off', discord: false, last: '' });
  clearTimeout(retry);
  if (on) connect();
  else {
    ws?.close();
    ws = null;
  }
}

let started = false;
export function startPresence() {
  if (started) return;
  started = true;
  engine.subscribe(() => push());
  // Every ten seconds, in case the song was moved: the bar's start time follows.
  window.setInterval(() => push(), 10000);
  try {
    if (localStorage.getItem(KEY)) setPresence(true);
  } catch {
    /* private mode */
  }
}
