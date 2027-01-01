import { engine } from './engine';
import { trackLink } from './share';
import { createStore, toast, ui } from './store';
import { sizedThumb, type Track } from './types';

/**
 * Twenty more extras (numbers 38 to 57 on the Extras page). What is chosen is kept here; what each one does is in
 * this file too, below. Everything is kept on this device.
 */
export interface Played {
  id: string;
  title: string;
  artist: string;
  thumb: string;
  d: number;
  at: number;
}
export interface PlusState {
  /** 37 · The volume never goes above this, in percent (0: no limit). */
  volCap: number;
  /** 38 · The volume the app opens at, in percent (0: where it was left). */
  openVol: number;
  /** 39 · The time of day the music stops at, as HH:MM ('' for never). */
  bedtime: string;
  /** 40 · Say what is coming up this many seconds before a song ends (0: don't). */
  upNext: number;
  /** 41 · A banner when a new song starts and the player isn't open. */
  banner: boolean;
  /** 42 · The name of each song is spoken as it starts. */
  announce: boolean;
  /** 43 · The phone gives a short buzz when the song changes. */
  buzz: boolean;
  /** 44 · The browser tab's icon is the cover of the song that is playing. */
  tabIcon: boolean;
  /** 45 · Ask before the tab is closed while music is playing. */
  askClose: boolean;
  /** 46 · Every song starts this many seconds in (0: from the top). */
  skipStart: number;
  /** 47 · Every song ends this many seconds early (0: plays out). */
  skipEnd: number;
  /** 48 · Each song is played this many times before the next (1: once). */
  times: number;
  /** 49 · A song heard in the last so-many hours is passed over when the queue arrives at it (0: off). */
  noRepeat: number;
  /** 50 · Pause when nobody has touched the app for this many minutes (0: never). */
  idle: number;
  /** 51 · A reminder to rest your ears after this many minutes of listening (0: none). */
  rest: number;
  /** 52 · Queues saved under a name. */
  queues: { name: string; at: number; tracks: Track[] }[];
  /** 53, 55 · What has been played on this device (the last six hundred songs). */
  log: Played[];
}
const KEY = 'plee.plus';
const DEFAULTS: PlusState = { volCap: 0, openVol: 0, bedtime: '', upNext: 0, banner: false, announce: false, buzz: false, tabIcon: false, askClose: false, skipStart: 0, skipEnd: 0, times: 1, noRepeat: 0, idle: 0, rest: 0, queues: [], log: [] };
function read(): PlusState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
export const plus = createStore<PlusState>(read());
plus.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(plus.get()));
  } catch {
    /* kept for this visit only */
  }
});

const song = (id: string) => !/^(pc|rb):/.test(id);
const slim = (t: Track): Track => ({ videoId: t.videoId, title: t.title, artist: t.artist, artists: t.artists, album: t.album, thumb: t.thumb, duration: t.duration, explicit: t.explicit, url: t.url });

/* ---- a label that comes and goes at the top of the page (up next, now playing, a reminder) ---- */

let labelEl: HTMLDivElement | null = null;
let labelTimer = 0;
function label(kicker: string, title: string, sub: string, cover: string, ms: number) {
  labelEl?.remove();
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.dataset.plus = 'label';
  el.style.cssText = 'position:fixed;left:50%;top:max(.75rem,env(safe-area-inset-top));transform:translateX(-50%);z-index:9984;display:flex;align-items:center;gap:.7rem;max-width:min(92vw,26rem);border-radius:20px;background:rgb(22 22 26/.94);color:#fff;padding:.55rem .95rem .55rem .55rem;box-shadow:0 14px 40px rgb(0 0 0/.5);border:1px solid rgb(255 255 255/.12);pointer-events:none';
  if (cover) {
    const img = document.createElement('img');
    img.src = cover;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:2.6rem;height:2.6rem;border-radius:11px;object-fit:cover;flex:none';
    el.appendChild(img);
  } else el.style.paddingLeft = '.95rem';
  const box = document.createElement('div');
  box.style.cssText = 'min-width:0';
  const line = (text: string, css: string) => {
    const p = document.createElement('p');
    p.textContent = text;
    p.style.cssText = `margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${css}`;
    box.appendChild(p);
  };
  line(kicker, 'font:800 .66rem/1.2 inherit;letter-spacing:.12em;text-transform:uppercase;opacity:.6');
  line(title, 'font:700 .95rem/1.25 inherit');
  if (sub) line(sub, 'font:500 .8rem/1.25 inherit;opacity:.7');
  el.appendChild(box);
  document.body.appendChild(el);
  labelEl = el;
  clearTimeout(labelTimer);
  labelTimer = window.setTimeout(() => {
    el.remove();
    if (labelEl === el) labelEl = null;
  }, ms);
}

/* ---- 52 · saved queues ---- */

export function saveQueue(name: string): string {
  const st = engine.getState();
  const tracks = st.queue.slice(st.index, st.index + 300).map(slim);
  const n = name.trim().slice(0, 30);
  if (!n) return 'Give the queue a name.';
  if (!tracks.length) return 'There is no queue to save: play something first.';
  const { queues } = plus.get();
  if (queues.length >= 8 && !queues.some((q) => q.name === n)) return 'Eight queues are saved already. Delete one first.';
  plus.set({ queues: [{ name: n, at: Date.now(), tracks }, ...queues.filter((q) => q.name !== n)] });
  return '';
}
export function loadQueue(name: string) {
  const q = plus.get().queues.find((x) => x.name === name);
  if (q) engine.playQueue(q.tracks, 0);
}
export const deleteQueue = (name: string) => plus.set((p) => ({ queues: p.queues.filter((q) => q.name !== name) }));

/* ---- 53 · most played here · 55 · the listening log ---- */

export function mostPlayed(n = 10): { track: Track; plays: number }[] {
  const by = new Map<string, { track: Track; plays: number }>();
  for (const p of plus.get().log) {
    const hit = by.get(p.id);
    if (hit) hit.plays++;
    else by.set(p.id, { track: { videoId: p.id, title: p.title, artist: p.artist, thumb: p.thumb, duration: p.d }, plays: 1 });
  }
  return [...by.values()].sort((a, b) => b.plays - a.plays).slice(0, n);
}
export function exportLog(): number {
  const { log } = plus.get();
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['played at', 'title', 'artist', 'length in seconds'].map(cell).join(','), ...log.map((p) => [new Date(p.at).toISOString(), p.title, p.artist, Math.round(p.d || 0)].map(cell).join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${rows.join('\r\n')}\r\n`], { type: 'text/csv' }));
  a.download = `plee-music-listening-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return log.length;
}

/* ---- 54 · copy what's playing ---- */

export async function copyPlaying(): Promise<void> {
  const t = engine.getState().current;
  if (!t) return void toast('Nothing is playing', 'info');
  const link = trackLink(t);
  try {
    await navigator.clipboard.writeText(`${t.title} — ${t.artist}${link ? `\n${link}` : ''}`);
    toast(`Copied “${t.title} — ${t.artist}”${link ? ' and a link to it' : ''}`, 'ok');
  } catch {
    toast('This browser didn’t allow the copy', 'error');
  }
}

/* ---- what runs ---- */

let cur = '';
let lastIndex = -1;
let lastLen = 0;
let startDue = '';
let endDone = '';
let nextSaid = '';
let logged = '';
let heard = 0;
let plays = 1;
let touched = Date.now();
let listened = 0;
let bedDay = '';
let streak = 0;
let icons: [HTMLLinkElement, string][] | null = null;

function tabIcon(t: Track | null) {
  const want = plus.get().tabIcon && t?.thumb ? sizedThumb(t.thumb, 100) : '';
  if (!want) {
    icons?.forEach(([l, href]) => (l.href = href));
    icons = null;
    return;
  }
  if (!icons) icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')).map((l) => [l, l.getAttribute('href') || '']);
  icons.forEach(([l]) => {
    l.type = '';
    l.href = want;
  });
}

function onChange() {
  const st = engine.getState();
  const p = plus.get();
  // 37 · the volume limit
  if (p.volCap && st.volume > p.volCap / 100 + 0.004) engine.setVolume(p.volCap / 100);
  const t = st.current;
  const id = t?.videoId || '';
  if (id === cur) return;
  const first = !cur;
  // Arrived at by the queue moving on one place from where the last song sat (it ended, or Next was pressed), not chosen by hand.
  const arrived = !first && st.index === lastIndex + 1 && st.queue.length >= lastLen;
  cur = id;
  lastIndex = st.index;
  lastLen = st.queue.length;
  startDue = id;
  endDone = '';
  nextSaid = '';
  heard = 0;
  plays = 1;
  tabIcon(t);
  if (!t || first) return;
  // 49 · no repeats: a song heard lately is passed over when the queue arrives at it
  if (p.noRepeat && arrived && song(id) && st.index < st.queue.length - 1 && streak < 10) {
    const since = Date.now() - p.noRepeat * 3600000;
    if (p.log.some((x) => x.id === id && x.at > since)) {
      streak++;
      toast(`Passed over “${t.title}”: you heard it in the last ${p.noRepeat === 1 ? 'hour' : `${p.noRepeat} hours`}`, 'info');
      return engine.next();
    }
  }
  streak = 0;
  if (p.buzz) navigator.vibrate?.(35);
  if (p.banner && !ui.get().np && !document.hidden) label('Now playing', t.title, t.artist, t.thumb ? sizedThumb(t.thumb, 120) : '', 3600);
  if (p.announce && 'speechSynthesis' in window && song(id)) {
    try {
      speechSynthesis.cancel();
      const say = new SpeechSynthesisUtterance(`${t.title}${t.artist ? `, by ${t.artist}` : ''}`);
      say.volume = 1;
      // The song steps back while its name is said.
      engine.duckTo(0.35, 150);
      const up = () => engine.duckTo(1, 400);
      say.onend = up;
      say.onerror = up;
      window.setTimeout(up, 7000);
      speechSynthesis.speak(say);
    } catch {
      engine.duckTo(1, 0);
    }
  }
}

function tick() {
  const st = engine.getState();
  const p = plus.get();
  const t = st.current;
  if (!t || !st.playing || st.buffering) return;
  const id = t.videoId;
  const now = engine.now();
  const dur = st.duration || t.duration || 0;
  // 53, 55 · a song is written in the log once twenty seconds of it have been heard
  if (++heard >= 80 && logged !== id && song(id)) {
    logged = id;
    plus.set({ log: [{ id, title: t.title, artist: t.artist, thumb: t.thumb, d: Math.round(dur), at: Date.now() }, ...p.log].slice(0, 600) });
  }
  if (!song(id)) return;
  // 46 · every song starts a few seconds in
  if (startDue === id && now > 0.15) {
    startDue = '';
    if (p.skipStart && now < Math.min(3, p.skipStart - 0.5) && dur > p.skipStart * 3) return engine.seek(p.skipStart);
  }
  if (!dur || dur < 30) return;
  // Where this song is left: its end, or where a crossfade or a mix into the next one begins.
  const edge = st.plan && !st.transition ? Math.min(dur, st.plan.startAt) : dur;
  // 48 · each song is played more than once
  if (p.times > 1 && plays < p.times && !st.transition && now >= edge - 0.9) {
    plays++;
    return engine.seek(p.skipStart && dur > p.skipStart * 3 ? p.skipStart : 0);
  }
  const more = st.index < st.queue.length - 1 || st.repeat === 'all';
  // 47 · every song ends a few seconds early
  if (p.skipEnd && endDone !== id && more && !st.transition && dur > p.skipEnd * 3 && now >= dur - p.skipEnd && plays >= p.times) {
    endDone = id;
    return engine.next();
  }
  // 40 · what is coming up
  const next = st.repeat === 'one' ? null : st.queue[st.index + 1] || (st.repeat === 'all' ? st.queue[0] : null);
  if (p.upNext && next && nextSaid !== id && plays >= p.times && now >= edge - p.skipEnd - p.upNext && now < edge - p.skipEnd - 1) {
    nextSaid = id;
    label('Up next', next.title, next.artist, next.thumb ? sizedThumb(next.thumb, 120) : '', 5000);
  }
}

function slow() {
  const st = engine.getState();
  const p = plus.get();
  if (!st.playing) {
    listened = Math.max(0, listened - 5);
    return;
  }
  // 39 · bedtime: at the time of day that was set, the music fades away and stops
  const d = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (p.bedtime && hm === p.bedtime && bedDay !== d.toDateString()) {
    bedDay = d.toDateString();
    toast(`It is ${p.bedtime}: bedtime. The music is fading out`, 'info', 9000);
    engine.duckTo(0, 8000);
    window.setTimeout(() => {
      engine.pause();
      engine.duckTo(1, 0);
    }, 8200);
    return;
  }
  // 50 · still listening?
  if (p.idle && Date.now() - touched > p.idle * 60000) {
    touched = Date.now();
    engine.pause();
    return toast(`Paused: nobody has touched the app for ${p.idle} minutes. Press play to carry on`, 'info', 20000);
  }
  // 51 · a rest for the ears
  listened += 5;
  if (p.rest && listened >= p.rest * 60) {
    listened = 0;
    label('A rest for your ears', `You’ve been listening for ${p.rest} minutes`, 'A few quiet minutes do them good', '', 9000);
  }
}

export const canSpeak = () => 'speechSynthesis' in window;
export const canBuzz = () => 'vibrate' in navigator;

let started = false;
export function initPlus() {
  if (started) return;
  started = true;
  // 38 · the volume the app opens at
  const p = plus.get();
  if (p.openVol) engine.setVolume(Math.min(p.openVol, p.volCap || 100) / 100);
  engine.subscribe(onChange);
  plus.subscribe(() => {
    tabIcon(engine.getState().current);
    onChange();
  });
  window.setInterval(tick, 250);
  window.setInterval(slow, 5000);
  const touch = () => (touched = Date.now());
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, touch, { passive: true, capture: true });
  // 45 · ask before the tab is closed while music is playing
  window.addEventListener('beforeunload', (e) => {
    if (!plus.get().askClose || !engine.getState().playing) return;
    e.preventDefault();
    e.returnValue = '';
  });
  onChange();
}
