import { engine } from './engine';
import { createStore, settings } from './store';
import './scrobble'; // the hooks set before this one are chained, not replaced
import type { Track } from './types';

/**
 * Discord: what is playing is posted to a channel through a webhook the listener makes in that channel's settings.
 * (A web page can't set Discord's "Listening to" status: only an app installed on the computer can.) The webhook's
 * address stays on this device and is sent to nobody but Discord. A song is posted once it has played for fifteen
 * seconds, at most one every twenty; nothing is posted in Incognito.
 */
const KEY = 'plee.discord';
const HOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,25}\/[\w-]{20,100}$/;
export const discord = createStore<{ url: string; last: string; error: string }>({ url: '', last: '', error: '' });
try {
  const saved = localStorage.getItem(KEY) || '';
  if (HOOK.test(saved)) discord.set({ url: saved });
} catch {
  /* nothing saved */
}

async function post(url: string, body: unknown) {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Discord couldn’t be reached.');
  }
  if (res.status === 401 || res.status === 404) throw new Error('Discord says that webhook no longer exists.');
  if (!res.ok) throw new Error(`Discord turned the message away (${res.status}).`);
}

/** Use a webhook. It is tried first, with a message saying what will be posted there. */
export async function connectDiscord(raw: string) {
  const url = raw.trim().replace(/\?.*$/, '');
  if (!HOOK.test(url)) throw new Error('Paste the webhook’s address: it starts with https://discord.com/api/webhooks/');
  await post(url, { username: 'Plee Music', content: 'Connected. The songs played in Plee Music will be posted here.' });
  localStorage.setItem(KEY, url);
  discord.set({ url, error: '', last: '' });
}
export function disconnectDiscord() {
  localStorage.removeItem(KEY);
  discord.set({ url: '', last: '', error: '' });
}

let timer = 0;
let sentAt = 0;
function onStart(track: Track) {
  clearTimeout(timer);
  if (!discord.get().url) return;
  timer = window.setTimeout(() => {
    const { url } = discord.get();
    const s = engine.getState();
    if (!url || settings.get().incognito || s.current?.videoId !== track.videoId || !s.playing || Date.now() - sentAt < 20000) return;
    sentAt = Date.now();
    const mins = track.duration ? `${Math.floor(track.duration / 60)}:${String(Math.round(track.duration % 60)).padStart(2, '0')}` : '';
    post(url, {
      username: 'Plee Music',
      embeds: [{ author: { name: 'Now playing' }, title: track.title.slice(0, 250), description: [track.artist, track.album?.name, mins].filter(Boolean).join(' · ').slice(0, 500), color: 0xfa2d48, ...(/^https:\/\//.test(track.thumb || '') ? { thumbnail: { url: track.thumb } } : {}) }],
    }).then(
      () => discord.set({ last: `${track.title} · ${track.artist}`, error: '' }),
      (err: Error) => discord.set({ error: err.message }),
    );
  }, 15000);
}

const before = engine.onTrackStart;
engine.onTrackStart = (t) => {
  before?.(t);
  onStart(t);
};
