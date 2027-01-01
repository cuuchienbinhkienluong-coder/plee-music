import { foldBpm, keyName } from './bpm';
import { engine } from './engine';
import qrcode from 'qrcode-generator';
import { library, toggleLike, type PlaylistSummary } from './library';
import { api, cat } from './api';
import { plus } from './plus';
import { appUrl, trackLink } from './share';
import { addons } from './addons';
import { searchSource, sourceName } from './sources';
import { createStore, settings, toast } from './store';
import { findArticles } from './wiki';
import { getInfo, peekInfo } from './trackinfo';
import { fmtTime, rowToTrack, setPixelArt, sizedThumb, toTrack, type DbTrackRow, type Track } from './types';

/**
 * Extensions: small things a listener can switch on, each modelled on an extension or plug-in that people have
 * published on GitHub: most for Spicetify (the tool that adds extensions to Spotify's desktop app), a few for
 * Pear Desktop (the YouTube Music desktop app that was th-ch/youtube-music). Those are written against other
 * programs and can't be loaded anywhere else, so none of their code runs here: each one is written again for
 * this player, to do what its page says it does. Every entry names the project it follows.
 * Everything is kept on this device.
 */
export type ExtOption =
  | { key: string; label: string; kind: 'number'; min: number; max: number; def: number; unit?: string }
  | { key: string; label: string; kind: 'select'; choices: [string, string][]; def: string }
  | { key: string; label: string; kind: 'toggle'; def: boolean }
  | { key: string; label: string; kind: 'text'; def: string; placeholder?: string; max: number };
export interface ExtDef {
  id: string;
  name: string;
  /** The project on GitHub it is modelled on: what to show, and where it is. */
  by: string;
  url: string;
  about: string;
  /** The keys it listens for, for the list of keyboard shortcuts: [keys, what they do]. */
  keys?: [string, string][];
  options?: ExtOption[];
  actions?: { label: string; run: () => void }[];
  status?: (s: ExtState) => string;
  list?: (s: ExtState) => { key: string; label: string; onOpen?: () => void; onRemove: () => void }[];
  /** Runs while the extension is on; returns what undoes it. */
  start?: () => () => void;
  /** A reason to skip this song, or null to let it play. */
  skip?: (t: Track) => string | null;
}
interface Mark {
  track: Track;
  at: number;
  made: number;
}
export interface ExtState {
  on: Record<string, boolean>;
  opt: Record<string, Record<string, string | number | boolean>>;
  bookmarks: Mark[];
  trashSongs: { id: string; title: string; artist: string }[];
  trashArtists: string[];
  skips: Record<string, { n: number; title: string }>;
  loop: { id: string; title: string; a: number | null; b: number | null } | null;
  /** Skip Song Part: the stretches of each song that are jumped over, and one that has only its start so far. */
  parts: Record<string, { title: string; a: number; b: number }[]>;
  partStart: { id: string; at: number } | null;
  /** Writeify: what was written about a song, by the song's id. */
  notes: Record<string, { title: string; text: string }>;
}
const KEY = 'plee.ext';
const DEFAULTS: ExtState = { on: {}, opt: {}, bookmarks: [], trashSongs: [], trashArtists: [], skips: {}, loop: null, parts: {}, partStart: null, notes: {} };
function read(): ExtState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
export const exts = createStore<ExtState>(read());
exts.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(exts.get()));
  } catch {
    /* kept for this visit only */
  }
});

const gh = (path: string) => `https://github.com/${path}`;
const cli = (file: string) => ({ by: `spicetify/cli · ${file}`, url: gh(`spicetify/cli/blob/HEAD/Extensions/${file}`) });
export function opt<T extends string | number | boolean>(id: string, key: string): T {
  const def = EXTENSIONS.find((e) => e.id === id)?.options?.find((o) => o.key === key)?.def;
  return (exts.get().opt[id]?.[key] ?? def) as T;
}
export const setOpt = (id: string, key: string, value: string | number | boolean) => exts.set((s) => ({ opt: { ...s.opt, [id]: { ...s.opt[id], [key]: value } } }));
export const isOn = (id: string) => !!exts.get().on[id];

const current = () => engine.getState().current;
const needSong = (): Track | null => {
  const t = current();
  if (!t) toast('Nothing is playing', 'info');
  return t;
};
const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};
const onKey = (fn: (e: KeyboardEvent) => void) => {
  window.addEventListener('keydown', fn);
  return () => window.removeEventListener('keydown', fn);
};
const every = (ms: number, fn: () => void) => {
  const t = window.setInterval(fn, ms);
  return () => clearInterval(t);
};
const slim = (t: Track): Track => ({ videoId: t.videoId, title: t.title, artist: t.artist, artists: t.artists, album: t.album, thumb: t.thumb, duration: t.duration, explicit: t.explicit, url: t.url });
const names = (artist: string) => artist.split(/,|&| feat\.? | ft\.? | x /i).map((a) => a.trim().toLowerCase()).filter(Boolean);

/** Play a song and go to a place in it once it is really playing. */
function playAt(track: Track, at: number) {
  engine.playTrack(track);
  const stop = window.setTimeout(() => un(), 25000);
  const un = engine.subscribe(() => {
    const s = engine.getState();
    if (s.current?.videoId !== track.videoId || !s.playing || s.buffering || engine.now() < 0.2) return;
    un();
    clearTimeout(stop);
    if (at > 1) engine.seek(at);
  });
}

/* ---- overlays drawn straight onto the page ---- */

function overlay(css: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = css;
  document.body.appendChild(el);
  return el;
}

let closeDisplay: (() => void) | null = null;
function fullAppDisplay() {
  if (closeDisplay) return closeDisplay();
  const el = overlay('position:fixed;inset:0;z-index:9990;display:grid;place-items:center;background:#000;color:#fff;overflow:hidden;cursor:pointer');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Full App Display. Press Escape or click to close');
  el.innerHTML =
    '<div data-bg style="position:absolute;inset:-12%;background-size:cover;background-position:center;filter:blur(60px) brightness(0.45) saturate(1.4)"></div>' +
    '<div style="position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:clamp(1.25rem,4vw,3.5rem);padding:6vw;max-width:1400px">' +
    '<img data-cover alt="" referrerpolicy="no-referrer" style="width:min(62vw,52vh);aspect-ratio:1;object-fit:cover;border-radius:18px;box-shadow:0 30px 80px rgb(0 0 0/.6)">' +
    '<div style="min-width:0;max-width:min(88vw,36rem)"><p data-title style="font:800 clamp(1.6rem,4.6vw,3.6rem)/1.08 var(--font-display,inherit);letter-spacing:-.02em;margin:0"></p>' +
    '<p data-artist style="font:600 clamp(1rem,2.2vw,1.6rem)/1.3 inherit;opacity:.75;margin:.6rem 0 1.4rem"></p>' +
    '<div style="height:5px;border-radius:9px;background:rgb(255 255 255/.22);overflow:hidden"><i data-bar style="display:block;height:100%;width:0;background:#fff;border-radius:9px"></i></div>' +
    '<p data-time style="font:600 .95rem/1 ui-monospace,monospace;opacity:.7;margin:.6rem 0 0"></p></div></div>';
  const q = <T extends HTMLElement>(k: string) => el.querySelector(`[data-${k}]`) as T;
  let shown = '';
  const draw = () => {
    const s = engine.getState();
    const t = s.current;
    if (t && t.videoId !== shown) {
      shown = t.videoId;
      const src = sizedThumb(t.thumb, 800);
      q<HTMLImageElement>('cover').src = src;
      q('bg').style.backgroundImage = `url("${src}")`;
      q('title').textContent = t.title;
      q('artist').textContent = t.artist;
    }
    const dur = s.duration || t?.duration || 0;
    q('bar').style.width = dur ? `${Math.min(100, (engine.now() / dur) * 100)}%` : '0';
    q('time').textContent = dur ? `${fmtTime(engine.now())} / ${fmtTime(dur)}` : '';
  };
  draw();
  const stop = every(500, draw);
  const key = onKey((e) => e.key === 'Escape' && closeDisplay?.());
  el.addEventListener('click', () => closeDisplay?.());
  closeDisplay = () => {
    stop();
    key();
    el.remove();
    closeDisplay = null;
  };
}

let closeBar: (() => void) | null = null;
function powerBar() {
  if (closeBar) return closeBar();
  const el = overlay('position:fixed;inset:0;z-index:9991;background:rgb(0 0 0/.55);display:flex;justify-content:center;align-items:flex-start;padding:16vh 1rem 0');
  el.innerHTML = '<form role="search" style="width:min(100%,38rem)"><input aria-label="Power Bar: search for anything" placeholder="Search for a song, an artist, an album…" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="150" style="width:100%;height:3.6rem;border-radius:18px;border:1px solid rgb(255 255 255/.22);background:rgb(28 28 32/.96);color:#fff;font:600 1.15rem/1 inherit;padding:0 1.25rem;outline:none;box-shadow:0 24px 70px rgb(0 0 0/.6)"><p style="margin:.6rem .4rem 0;font:600 .8rem/1.3 inherit;color:rgb(255 255 255/.6)">Enter to search · Escape to close</p></form>';
  const input = el.querySelector('input') as HTMLInputElement;
  const key = onKey((e) => e.key === 'Escape' && closeBar?.());
  el.addEventListener('click', (e) => e.target === el && closeBar?.());
  el.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    closeBar?.();
    location.hash = `#/search?q=${encodeURIComponent(v)}`;
  });
  closeBar = () => {
    key();
    el.remove();
    closeBar = null;
  };
  input.focus();
}

/** The cat that runs after the pointer: adryd325's oneko.js (MIT), by way of kyrie25's Spicetify version, written again here. */
function oneko(): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const sprites: Record<string, number[][]> = {
    idle: [[-3, -3]], alert: [[-7, -3]], tired: [[-3, -2]], sleeping: [[-2, 0], [-2, -1]],
    N: [[-1, -2], [-1, -3]], NE: [[0, -2], [0, -3]], E: [[-3, 0], [-3, -1]], SE: [[-5, -1], [-5, -2]],
    S: [[-6, -3], [-7, -2]], SW: [[-5, -3], [-6, -1]], W: [[-4, -2], [-4, -3]], NW: [[-1, 0], [-1, -1]],
  };
  const el = overlay('position:fixed;width:32px;height:32px;z-index:9980;pointer-events:none;image-rendering:pixelated;background-image:url(/ext/oneko.gif)');
  el.setAttribute('aria-hidden', 'true');
  el.dataset.ext = 'oneko';
  let x = 32;
  let y = 32;
  let mx = x;
  let my = y;
  let frame = 0;
  let idle = 0;
  const show = (name: string, f: number) => {
    const s = sprites[name][f % sprites[name].length];
    el.style.backgroundPosition = `${s[0] * 32}px ${s[1] * 32}px`;
  };
  const place = () => {
    el.style.left = `${x - 16}px`;
    el.style.top = `${y - 16}px`;
  };
  const move = (e: PointerEvent) => {
    mx = e.clientX;
    my = e.clientY;
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerdown', move);
  place();
  show('idle', 0);
  const stop = every(100, () => {
    frame++;
    const dx = x - mx;
    const dy = y - my;
    const dist = Math.hypot(dx, dy);
    if (dist < 48) {
      idle++;
      show(idle > 60 ? 'sleeping' : idle > 40 ? 'tired' : 'idle', Math.floor(frame / 4));
      return;
    }
    if (idle > 1) {
      // Woken: a start of surprise before the chase.
      idle = Math.min(idle, 7) - 1;
      return show('alert', 0);
    }
    idle = 0;
    const dir = `${dy / dist > 0.5 ? 'N' : dy / dist < -0.5 ? 'S' : ''}${dx / dist > 0.5 ? 'W' : dx / dist < -0.5 ? 'E' : ''}`;
    show(dir || 'idle', frame);
    x = Math.min(Math.max(16, x - (dx / dist) * 10), window.innerWidth - 16);
    y = Math.min(Math.max(16, y - (dy / dist) * 10), window.innerHeight - 16);
    place();
  });
  return () => {
    stop();
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', move);
    el.remove();
  };
}

function backup() {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || '';
    if (/^(plee|verse)\./.test(k)) data[k] = localStorage.getItem(k) || '';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'plee-music', made: new Date().toISOString(), data }, null, 1)], { type: 'application/json' }));
  a.download = `plee-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Saved a backup of ${Object.keys(data).length} settings`, 'ok');
}
function restore() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.onchange = async () => {
    try {
      const raw = JSON.parse(await input.files![0].text());
      const entries = Object.entries(raw?.data || {}).filter(([k, v]) => /^(plee|verse)\./.test(k) && typeof v === 'string') as [string, string][];
      if (raw?.app !== 'plee-music' || !entries.length) throw new Error('not a backup');
      entries.forEach(([k, v]) => localStorage.setItem(k, v));
      toast(`Restored ${entries.length} settings. Reloading…`, 'ok');
      window.setTimeout(() => location.reload(), 900);
    } catch {
      toast('That file isn’t a Plee Music backup', 'error');
    }
  };
  input.click();
}

function shuffleUpcoming() {
  const s = engine.getState();
  const rest = s.queue.slice(s.index + 1);
  if (rest.length < 2) return toast('There aren’t two songs coming up to shuffle', 'info');
  // Fisher–Yates, with the browser's own source of randomness: every order is as likely as any other.
  const pick = new Uint32Array(rest.length);
  crypto.getRandomValues(pick);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = pick[i] % (i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  engine.replaceUpcoming(rest);
  toast(`Shuffled the ${rest.length} songs coming up`, 'ok');
}

const KINDS: [string, string, RegExp][] = [
  ['remix', 'Remixes', /\bremix(ed)?\b|\bre-?edit\b|\bbootleg\b|\b(club|radio|extended) (mix|edit)\b/i],
  ['acoustic', 'Acoustic versions', /\bacoustic\b|\bunplugged\b|\bstripped\b/i],
  ['live', 'Live recordings', /[([-]\s*live\b|\blive (at|in|from|on|version|session)\b/i],
  ['instrumental', 'Instrumentals and karaoke', /\binstrumental\b|\bkaraoke\b/i],
  ['sped', 'Sped up and slowed versions', /\bsped[ -]?up\b|\bslowed\b|\bnightcore\b|\breverb\b/i],
  ['christmas', 'Christmas songs', /\bchristmas\b|\bxmas\b|\bsanta\b|\bjingle\b|\bnoel\b/i],
];

export const EXTENSIONS: ExtDef[] = [
  { id: 'autoSkipExplicit', name: 'Auto Skip Explicit', ...cli('autoSkipExplicit.js'), about: 'Songs marked explicit are skipped as soon as they come up.', skip: (t) => (t.explicit ? 'it is marked explicit' : null) },
  {
    id: 'bookmark',
    name: 'Bookmark',
    ...cli('bookmark.js'),
    about: 'Keep a place in a song to come back to. Opening a bookmark plays the song from that moment.',
    actions: [
      {
        label: 'Bookmark this moment',
        run: () => {
          const t = needSong();
          if (!t) return;
          const at = Math.floor(engine.now());
          exts.set((s) => ({ bookmarks: [{ track: slim(t), at, made: Date.now() }, ...s.bookmarks].slice(0, 60) }));
          toast(`Bookmarked “${t.title}” at ${fmtTime(at)}`, 'ok');
        },
      },
    ],
    list: (s) => s.bookmarks.map((m) => ({ key: `${m.track.videoId}@${m.at}@${m.made}`, label: `${m.track.title} — ${m.track.artist} · ${fmtTime(m.at)}`, onOpen: () => playAt(m.track, m.at), onRemove: () => exts.set((x) => ({ bookmarks: x.bookmarks.filter((b) => b !== m) })) })),
  },
  {
    id: 'keyboardShortcut',
    keys: [['J / K', 'Scroll down / up'], ['G / Shift+G', 'Top / bottom of the page'], ['M', 'Like the song'], ['/', 'Open Search'], ['Shift+H / Shift+L', 'Back / forward']],
    name: 'Keyboard Shortcut',
    ...cli('keyboardShortcut.js'),
    about: 'Vim-style keys: J and K scroll down and up, G and Shift+G go to the top and bottom, M likes the song, / opens Search, Shift+H and Shift+L go back and forward.',
    start: () =>
      onKey((e) => {
        if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key;
        if (k === 'j') window.scrollBy({ top: window.innerHeight / 3 });
        else if (k === 'k') window.scrollBy({ top: -window.innerHeight / 3 });
        else if (k === 'g') window.scrollTo({ top: 0 });
        else if (k === 'G') window.scrollTo({ top: document.documentElement.scrollHeight });
        else if (k === 'm') {
          const t = current();
          if (t) void toggleLike(t);
        } else if (k === '/') {
          e.preventDefault();
          location.hash = '#/search';
        } else if (k === 'H') history.back();
        else if (k === 'L') history.forward();
      }),
  },
  {
    id: 'loopyLoop',
    name: 'Loopy Loop',
    ...cli('loopyLoop.js'),
    about: 'Mark a start and an end in the song that is playing, and that stretch repeats until you clear it.',
    actions: [
      { label: 'Start here', run: () => setLoopPoint('a') },
      { label: 'End here', run: () => setLoopPoint('b') },
      { label: 'Clear', run: () => exts.set({ loop: null }) },
    ],
    status: (s) => (!s.loop ? 'No loop is set.' : s.loop.a != null && s.loop.b != null ? `Looping ${fmtTime(s.loop.a)} → ${fmtTime(s.loop.b)} of “${s.loop.title}”.` : `“${s.loop.title}”: ${s.loop.a != null ? `starts at ${fmtTime(s.loop.a)}; now mark the end` : `ends at ${fmtTime(s.loop.b || 0)}; now mark the start`}.`),
    start: () =>
      every(200, () => {
        const l = exts.get().loop;
        const t = current();
        if (!l || l.a == null || l.b == null || !t || t.videoId !== l.id || !engine.getState().playing) return;
        const now = engine.now();
        if (now >= l.b || now < l.a - 1) engine.seek(l.a);
      }),
  },
  {
    id: 'trashbin',
    name: 'Trash Bin',
    ...cli('trashbin.js'),
    about: 'Throw a song or an artist in the bin, and they are skipped whenever they come up.',
    actions: [
      {
        label: 'Bin this song',
        run: () => {
          const t = needSong();
          if (!t) return;
          exts.set((s) => ({ trashSongs: [{ id: t.videoId, title: t.title, artist: t.artist }, ...s.trashSongs.filter((x) => x.id !== t.videoId)].slice(0, 300) }));
          skipNow(t, 'it is in the bin');
        },
      },
      {
        label: 'Bin this artist',
        run: () => {
          const t = needSong();
          const who = t && names(t.artist)[0];
          if (!t || !who) return;
          exts.set((s) => ({ trashArtists: [who, ...s.trashArtists.filter((x) => x !== who)].slice(0, 200) }));
          skipNow(t, `${who} is in the bin`);
        },
      },
    ],
    list: (s) => [
      ...s.trashArtists.map((a) => ({ key: `a:${a}`, label: `Artist: ${a}`, onRemove: () => exts.set((x) => ({ trashArtists: x.trashArtists.filter((y) => y !== a) })) })),
      ...s.trashSongs.map((t) => ({ key: `s:${t.id}`, label: `${t.title} — ${t.artist}`, onRemove: () => exts.set((x) => ({ trashSongs: x.trashSongs.filter((y) => y.id !== t.id) })) })),
    ],
    skip: (t) => {
      const s = exts.get();
      if (s.trashSongs.some((x) => x.id === t.videoId)) return 'it is in the bin';
      const who = names(t.artist).find((n) => s.trashArtists.includes(n));
      return who ? `${who} is in the bin` : null;
    },
  },
  { id: 'shufflePlus', name: 'Shuffle+', ...cli('shuffle+.js'), about: 'A true shuffle of what is coming up: the Fisher–Yates method, in which every order is as likely as any other.', actions: [{ label: 'Shuffle what’s coming up', run: shuffleUpcoming }] },
  {
    id: 'fullAppDisplay',
    keys: [['Shift+F', 'Open or close Full App Display']],
    name: 'Full App Display',
    ...cli('fullAppDisplay.js'),
    about: 'A plain full-window view of what is playing: the cover, the title, the artist and how far along it is. Shift+F opens and closes it.',
    actions: [{ label: 'Open', run: fullAppDisplay }],
    start: () => {
      const un = onKey((e) => !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'F' && fullAppDisplay());
      return () => {
        un();
        closeDisplay?.();
      };
    },
  },
  {
    id: 'autoSkip',
    name: 'Auto Skip',
    by: 'daksh2k/Spicetify-stuff · auto-skip',
    url: gh('daksh2k/Spicetify-stuff/tree/HEAD/Extensions/auto-skip'),
    about: 'Skips the kinds of version you choose, told by the words in a song’s title. It doesn’t go looking for the original.',
    options: KINDS.map(([key, label], i) => ({ key, label, kind: 'toggle' as const, def: i < 2 })),
    skip: (t) => {
      const hit = KINDS.find(([key, , re]) => opt<boolean>('autoSkip', key) && re.test(t.title));
      return hit ? `it is one of the ${hit[1].toLowerCase()}` : null;
    },
  },
  { id: 'volumePercentage', name: 'Volume Percentage', by: 'daksh2k/Spicetify-stuff · volumePercentage.js', url: gh('daksh2k/Spicetify-stuff/blob/HEAD/Extensions/volumePercentage.js'), about: 'Shows the volume as a number above the player.' },
  {
    id: 'seekSong',
    keys: [['0 – 9', 'Jump to that tenth of the song']],
    name: 'Seek Song',
    by: 'Tetrax-10/Spicetify-Extensions · Seek-Song',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Seek-Song'),
    about: 'The number keys jump through the song the way they do on YouTube: 1 is a tenth of the way in, 5 the middle, 0 the start.',
    start: () =>
      onKey((e) => {
        if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !/^[0-9]$/.test(e.key)) return;
        const dur = engine.getState().duration;
        if (dur) engine.seek((Number(e.key) / 10) * dur);
      }),
  },
  {
    id: 'likedSongs',
    name: 'Skip or Play Liked Songs',
    by: 'Tetrax-10/Spicetify-Extensions · Skip-or-Play-Liked-Songs',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Skip-or-Play-Liked-Songs'),
    about: 'Either skip the songs you have already liked, to hear new ones, or play only the ones you have liked. Needs you to be signed in, since that is where likes are kept.',
    options: [{ key: 'mode', label: 'What to do', kind: 'select', choices: [['skip', 'Skip songs I’ve liked'], ['only', 'Play only songs I’ve liked']], def: 'skip' }],
    skip: (t) => {
      const likes = library.get().likes;
      if (!likes.length) return null;
      const liked = likes.some((x) => x.videoId === t.videoId);
      const only = opt<string>('likedSongs', 'mode') === 'only';
      return only ? (liked ? null : 'you haven’t liked it') : liked ? 'you have already liked it' : null;
    },
  },
  {
    id: 'playOnYouTube',
    name: 'Play on YouTube',
    by: 'Tetrax-10/Spicetify-Extensions · Play-on-YouTube',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Play-on-YouTube'),
    about: 'Opens YouTube’s search for the song that is playing, in a new tab.',
    actions: [
      {
        label: 'Find this song on YouTube',
        run: () => {
          const t = needSong();
          if (t) window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(`${t.artist} ${t.title}`)}`, '_blank', 'noopener');
        },
      },
    ],
  },
  {
    id: 'imageOpener',
    name: 'Image Opener',
    by: 'Tetrax-10/Spicetify-Extensions · Image-Opener',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Image-Opener'),
    about: 'Opens the cover of the song that is playing in a new tab, as large as it comes.',
    actions: [
      {
        label: 'Open the cover',
        run: () => {
          const t = needSong();
          if (!t) return;
          if (!t.thumb) return toast('This song has no cover', 'info');
          window.open(sizedThumb(t.thumb, 1200), '_blank', 'noopener');
        },
      },
    ],
  },
  {
    id: 'skipStats',
    name: 'Skip Stats',
    by: 'huhridge/huh-spicetify-extensions · skipStats',
    url: gh('huhridge/huh-spicetify-extensions/tree/HEAD/skipStats'),
    about: 'Counts how often you leave each song before its end, and can skip the ones you keep skipping.',
    options: [{ key: 'after', label: 'Skip a song by itself once you have skipped it this many times (0: never)', kind: 'number', min: 0, max: 20, def: 3 }],
    actions: [{ label: 'Forget the counts', run: () => exts.set({ skips: {} }) }],
    status: (s) => (Object.keys(s.skips).length ? '' : 'No skips counted yet.'),
    list: (s) =>
      Object.entries(s.skips)
        .sort((a, b) => b[1].n - a[1].n)
        .slice(0, 12)
        .map(([id, v]) => ({ key: id, label: `${v.n}× · ${v.title}`, onRemove: () => exts.set((x) => ({ skips: Object.fromEntries(Object.entries(x.skips).filter(([k]) => k !== id)) })) })),
    skip: (t) => {
      const after = Number(opt<number>('skipStats', 'after')) || 0;
      return after > 0 && (exts.get().skips[t.videoId]?.n || 0) >= after ? `you have skipped it ${exts.get().skips[t.videoId].n} times` : null;
    },
  },
  { id: 'playbarClock', name: 'Playbar Clock', by: 'ohitstom/spicetify-extensions · playbarClock', url: gh('ohitstom/spicetify-extensions/tree/HEAD/playbarClock'), about: 'Shows the time of day above the player.' },
  {
    id: 'npvAmbience',
    name: 'NPV Ambience',
    by: 'ohitstom/spicetify-extensions · npvAmbience',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/npvAmbience'),
    about: 'A soft glow in the cover’s own colours behind the artwork in the player.',
    start: () => {
      document.documentElement.dataset.extAmbience = 'on';
      return () => delete document.documentElement.dataset.extAmbience;
    },
  },
  {
    id: 'gamepad',
    name: 'Gamepad',
    by: 'ohitstom/spicetify-extensions · gamepad',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/gamepad'),
    about: 'A game controller works the player: A plays and pauses, the shoulder buttons go to the previous and next song, the D-pad turns the volume up and down and moves ten seconds back and on.',
    start: () => {
      let held: boolean[] = [];
      return every(120, () => {
        const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
        if (!pad) return;
        const now = pad.buttons.map((b) => b.pressed);
        const hit = (i: number) => now[i] && !held[i];
        if (hit(0)) engine.toggle();
        if (hit(4)) engine.prev();
        if (hit(5)) engine.next();
        if (hit(12)) engine.setVolume(Math.min(1, engine.getState().volume + 0.05));
        if (hit(13)) engine.setVolume(Math.max(0, engine.getState().volume - 0.05));
        if (hit(14)) engine.seek(Math.max(0, engine.now() - 10));
        if (hit(15)) engine.seek(engine.now() + 10);
        held = now;
      });
    },
  },
  { id: 'hidePodcasts', name: 'Hide Podcasts', by: 'theRealPadster/spicetify-hide-podcasts', url: gh('theRealPadster/spicetify-hide-podcasts'), about: 'Takes Podcasts out of the Library, for those who only want music. The podcasts you follow are kept.' },
  {
    id: 'startupPage',
    name: 'Startup Page',
    by: 'Resxt/Spicetify-Extensions · startup-page',
    url: gh('Resxt/Spicetify-Extensions/tree/HEAD/startup-page'),
    about: 'Choose the page the app opens on.',
    options: [{ key: 'page', label: 'Open on', kind: 'select', choices: [['/library', 'Library'], ['/search', 'Search'], ['/explore', 'Explore'], ['/radio', 'Radio'], ['/podcasts', 'Podcasts']], def: '/library' }],
  },
  {
    id: 'powerBar',
    keys: [['Ctrl+Space', 'Open the Power Bar']],
    name: 'Power Bar',
    by: 'jeroentvb/spicetify-power-bar',
    url: gh('jeroentvb/spicetify-power-bar'),
    about: 'A search bar that drops in over whatever you are doing. Ctrl+Space (or ⌘+Space) opens it; Enter searches.',
    actions: [{ label: 'Open the Power Bar', run: powerBar }],
    start: () => {
      const un = onKey((e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
          e.preventDefault();
          powerBar();
        }
      });
      return () => {
        un();
        closeBar?.();
      };
    },
  },
  { id: 'oneko', name: 'Oneko', by: 'kyrie25/spicetify-oneko', url: gh('kyrie25/spicetify-oneko'), about: 'A little pixel cat that runs after your pointer and falls asleep when you leave it alone. It stays away when your device asks for less motion.', start: oneko },
  {
    id: 'autoVolume',
    name: 'Auto Volume',
    by: 'amanharwara/spicetify-autoVolume',
    url: gh('amanharwara/spicetify-autoVolume'),
    about: 'Turns the volume down a little at a time while you listen, to spare your ears over a long session. It never goes below a fifth. (An iPhone only lets its own buttons change the volume.)',
    options: [
      { key: 'minutes', label: 'Every', kind: 'number', min: 1, max: 120, def: 30, unit: 'minutes' },
      { key: 'step', label: 'Lower by', kind: 'number', min: 1, max: 20, def: 5, unit: '%' },
    ],
    start: () => {
      let listened = 0;
      return every(10000, () => {
        if (!engine.getState().playing) return;
        listened += 10;
        if (listened < Number(opt<number>('autoVolume', 'minutes')) * 60) return;
        listened = 0;
        const v = engine.getState().volume;
        const to = Math.max(0.2, v - Number(opt<number>('autoVolume', 'step')) / 100);
        if (to < v) {
          engine.setVolume(to);
          toast(`Auto Volume: turned down to ${Math.round(to * 100)}%`, 'info');
        }
      });
    },
  },
  { id: 'queueTime', name: 'Queue Time', by: 'Theblockbuster1/spicetify-extensions · QueueTime', url: gh('Theblockbuster1/spicetify-extensions/tree/HEAD/QueueTime'), about: 'Shows how long the queue has left to run, above the player.' },
  { id: 'songStats', name: 'Song Stats', by: 'CharlieS1103/spicetify-extensions · songstats', url: gh('CharlieS1103/spicetify-extensions/tree/HEAD/songstats'), about: 'Shows the tempo of the song that is playing above the player, and its key when that is known (keys are worked out while Smart Mix is on).' },
  {
    id: 'backup',
    name: 'Backup',
    by: 'ohitstom/spicetify-extensions · spotifyBackup',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/spotifyBackup'),
    about: 'Saves everything this app keeps on this device (settings, add-ons, extensions, podcasts) to a file, and puts it back from one. Songs saved for offline aren’t included.',
    actions: [
      { label: 'Save a backup', run: backup },
      { label: 'Restore from a file', run: restore },
    ],
  },
  {
    id: 'skipSongPart',
    name: 'Skip Song Part',
    by: 'Resxt/Spicetify-Extensions · skip-song-part',
    url: gh('Resxt/Spicetify-Extensions/tree/HEAD/skip-song-part'),
    about: 'Mark a stretch of a song (a long intro, a skit, a spoken outro) and it is jumped over every time that song plays.',
    actions: [
      {
        label: 'Part starts here',
        run: () => {
          const t = needSong();
          if (!t) return;
          exts.set({ partStart: { id: t.videoId, at: Math.floor(engine.now() * 10) / 10 } });
        },
      },
      {
        label: 'Part ends here',
        run: () => {
          const t = needSong();
          const from = exts.get().partStart;
          if (!t) return;
          if (!from || from.id !== t.videoId) return toast('Mark where the part starts first', 'info');
          const b = Math.floor(engine.now() * 10) / 10;
          if (b - from.at < 1) return toast('The end has to be at least a second after the start', 'error');
          exts.set((x) => ({ partStart: null, parts: { ...x.parts, [t.videoId]: [...(x.parts[t.videoId] || []), { title: t.title, a: from.at, b }].slice(-6) } }));
          toast(`“${t.title}” will skip ${fmtTime(from.at)} → ${fmtTime(b)} from now on`, 'ok');
        },
      },
    ],
    status: (s) => (s.partStart ? `A part starts at ${fmtTime(s.partStart.at)}. Now mark where it ends.` : Object.keys(s.parts).length ? '' : 'No parts are marked yet.'),
    list: (s) =>
      Object.entries(s.parts).flatMap(([id, list]) =>
        list.map((p, i) => ({
          key: `${id}@${i}`,
          label: `${p.title} · ${fmtTime(p.a)} → ${fmtTime(p.b)}`,
          onRemove: () =>
            exts.set((x) => {
              const rest = (x.parts[id] || []).filter((q) => q !== p);
              const parts = { ...x.parts };
              if (rest.length) parts[id] = rest;
              else delete parts[id];
              return { parts };
            }),
        })),
      ),
    start: () =>
      every(250, () => {
        const st = engine.getState();
        const t = st.current;
        const list = t && exts.get().parts[t.videoId];
        if (!t || !list || !st.playing) return;
        const now = engine.now();
        const hit = list.find((p) => now >= p.a && now < p.b - 0.4);
        if (!hit) return;
        // A part that runs to the end of the song: the next song is gone to.
        if (st.duration && hit.b >= st.duration - 2) {
          bySelf = true;
          return engine.next();
        }
        engine.seek(hit.b);
      }),
  },
  {
    id: 'fullQueueClear',
    name: 'Full Queue Clear',
    by: 'Resxt/Spicetify-Extensions · full-queue-clear',
    url: gh('Resxt/Spicetify-Extensions/tree/HEAD/full-queue-clear'),
    about: 'One button empties everything that is coming up. The song that is playing carries on.',
    actions: [
      {
        label: 'Clear what’s coming up',
        run: () => {
          const s = engine.getState();
          const n = Math.max(0, s.queue.length - s.index - 1);
          if (!n) return toast('Nothing is coming up', 'info');
          engine.replaceUpcoming([]);
          toast(`Cleared ${n} ${n === 1 ? 'song' : 'songs'} from the queue`, 'ok');
        },
      },
    ],
  },
  {
    id: 'goToSong',
    name: 'Go To Song',
    by: 'huhridge/huh-spicetify-extensions · goToSong',
    url: gh('huhridge/huh-spicetify-extensions/tree/HEAD/goToSong'),
    about: 'Takes you to the page of the song that is playing, from wherever you are. Shift+T does it too.',
    keys: [['Shift+T', 'Go to the page of the song that is playing']],
    actions: [{ label: 'Go to the playing song', run: goToSong }],
    start: () => onKey((e) => !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'T' && goToSong()),
  },
  {
    id: 'wikify',
    name: 'Wikify',
    by: 'CharlieS1103/spicetify-extensions · wikify',
    url: gh('CharlieS1103/spicetify-extensions/tree/HEAD/wikify'),
    about: 'Shows what Wikipedia says about the artist who is playing. Shift+W opens it; nothing is shown when Wikipedia has no article about them.',
    keys: [['Shift+W', 'What Wikipedia says about the artist']],
    actions: [{ label: 'About this artist', run: () => void wikify() }],
    start: () => {
      const un = onKey((e) => !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'W' && void wikify());
      return () => {
        un();
        closeWiki?.();
      };
    },
  },
  {
    id: 'immersiveView',
    name: 'Immersive View',
    by: 'ohitstom/spicetify-extensions · immersiveView',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/immersiveView'),
    about: 'Puts the tabs and the mini player out of sight, so only the page is left. Shift+I, or the small bar left at the bottom, brings them back.',
    keys: [['Shift+I', 'Hide or show the tabs and the mini player']],
    actions: [{ label: 'Hide the tabs and player', run: () => immersive(true) }],
    start: () => {
      const un = onKey((e) => !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'I' && immersive());
      return () => {
        un();
        immersive(false);
      };
    },
  },
  {
    id: 'phraseToPlaylist',
    name: 'Phrase to Playlist',
    by: 'CharlieS1103/spicetify-extensions · phraseToPlaylist',
    url: gh('CharlieS1103/spicetify-extensions/tree/HEAD/phraseToPlaylist'),
    about: 'Type a sentence and get a queue whose song titles spell it out, word by word (or a few words at a time where a song is called just that). Up to twelve words.',
    options: [{ key: 'phrase', label: 'The phrase', kind: 'text', def: '', placeholder: 'e.g. hello stranger thank you', max: 90 }],
    actions: [{ label: 'Make the queue', run: () => void phraseToPlaylist() }],
  },
  {
    id: 'preciseVolume',
    name: 'Precise Volume',
    by: 'pear-devs/pear-desktop · precise-volume',
    url: gh('pear-devs/pear-desktop/tree/HEAD/src/plugins/precise-volume'),
    about: 'Sets the volume one step at a time: Shift+↑ and Shift+↓, or the mouse wheel over the mini player. (An iPhone only lets its own buttons change the volume.)',
    keys: [['Shift+↑ / Shift+↓', 'Volume up / down by one step']],
    options: [{ key: 'step', label: 'One step is', kind: 'select', choices: [['1', '1%'], ['2', '2%'], ['5', '5%']], def: '1' }],
    start: () => {
      const nudge = (dir: number) => {
        const to = Math.min(1, Math.max(0, Math.round(engine.getState().volume * 100 + dir * Number(opt<string>('preciseVolume', 'step'))) / 100));
        engine.setVolume(to);
        bubble(`Volume ${Math.round(to * 100)}%`);
      };
      const un = onKey((e) => {
        if (typing(e) || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        nudge(e.key === 'ArrowUp' ? 1 : -1);
      });
      const wheel = (e: WheelEvent) => {
        if (!(e.target as HTMLElement | null)?.closest?.('.dock-mini') || !e.deltaY) return;
        e.preventDefault();
        nudge(e.deltaY < 0 ? 1 : -1);
      };
      window.addEventListener('wheel', wheel, { passive: false });
      return () => {
        un();
        window.removeEventListener('wheel', wheel);
      };
    },
  },
  {
    id: 'playbackSpeed',
    name: 'Playback Speed',
    by: 'pear-devs/pear-desktop · playback-speed',
    url: gh('pear-devs/pear-desktop/tree/HEAD/src/plugins/playback-speed'),
    about: 'Listen faster or slower from the keyboard: > speeds up, < slows down, and Shift+0 goes back to normal. From half speed to double.',
    keys: [['< / >', 'Slower / faster'], ['Shift+0', 'Normal speed']],
    options: [{ key: 'step', label: 'Each press changes the speed by', kind: 'select', choices: [['0.05', '0.05×'], ['0.1', '0.1×'], ['0.25', '0.25×']], def: '0.05' }],
    start: () =>
      onKey((e) => {
        if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || (e.key !== '<' && e.key !== '>' && e.key !== ')')) return;
        const step = Number(opt<string>('playbackSpeed', 'step'));
        const now = settings.get().speed || 1;
        const to = e.key === ')' ? 1 : Math.min(2, Math.max(0.5, Math.round((now + (e.key === '>' ? step : -step)) * 100) / 100));
        settings.set({ speed: to });
        bubble(`Speed ${to}×`);
      }),
  },
  {
    id: 'skipByDuration',
    name: 'Auto Skip Tracks by Duration',
    by: 'Bergbok/Spicetify-Creations · auto-skip-tracks-by-duration',
    url: gh('Bergbok/Spicetify-Creations/tree/HEAD/src/extensions/auto-skip-tracks-by-duration'),
    about: 'Skips songs that are shorter or longer than you say: interludes and skits on one side, hour-long mixes on the other.',
    options: [
      { key: 'min', label: 'Skip songs shorter than', kind: 'number', min: 0, max: 600, def: 60, unit: 'seconds (0: don’t)' },
      { key: 'max', label: 'Skip songs longer than', kind: 'number', min: 0, max: 600, def: 0, unit: 'minutes (0: don’t)' },
    ],
    skip: (t) => {
      const min = Number(opt<number>('skipByDuration', 'min')) || 0;
      const max = (Number(opt<number>('skipByDuration', 'max')) || 0) * 60;
      if (!t.duration) return null;
      return min && t.duration < min ? `it is shorter than ${min} seconds` : max && t.duration > max ? `it is longer than ${max / 60} minutes` : null;
    },
  },
  {
    id: 'skipOrPlayLiked',
    name: 'Skip or Play Liked Songs',
    by: 'Tetrax-10/Spicetify-Extensions · Skip-or-Play-Liked-Songs',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Skip-or-Play-Liked-Songs'),
    about: 'Either passes over the songs you have liked, for when you are after something new, or plays only those, for when you want your favourites out of an album or a playlist. It goes by the likes on your account, so it does nothing until you are signed in.',
    options: [{ key: 'mode', label: 'Do this', kind: 'select', choices: [['skip', 'Skip the songs I’ve liked'], ['only', 'Play only the songs I’ve liked']], def: 'skip' }],
    skip: (t) => {
      const lib = library.get();
      if (!lib.userId || lib.loading || !lib.likes.length) return null;
      const liked = lib.likes.some((x) => x.videoId === t.videoId);
      return opt<string>('skipOrPlayLiked', 'mode') === 'only' ? (liked ? null : 'it isn’t one of your liked songs') : liked ? 'you have liked it already' : null;
    },
  },
  {
    id: 'sortByPlayCount',
    name: 'Sort By Play Count',
    by: 'Tetrax-10/Spicetify-Extensions · Sort-by-Play-count',
    url: gh('Tetrax-10/Spicetify-Extensions/tree/HEAD/Sort-by-Play-count'),
    about: 'Puts the songs coming up in order of how often you have played them. The original can go by Spotify’s and Last.fm’s counts; this goes by its “personal scrobbles”, which here is the count this device keeps of its last six hundred plays.',
    actions: [
      { label: 'Most played first', run: () => sortByPlays(true) },
      { label: 'Least played first', run: () => sortByPlays(false) },
    ],
  },
  {
    id: 'tracksToEdges',
    name: 'Tracks To Edges',
    by: 'ohitstom/spicetify-extensions · tracksToEdges',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/tracksToEdges'),
    about: 'Moves a song to the top or the bottom in one press. The original does it to a playlist; here it is the queue: the last song is brought up to play next, or the next one is sent to the end.',
    actions: [
      { label: 'Bring the last song up next', run: () => toEdge('top') },
      { label: 'Send the next song to the end', run: () => toEdge('bottom') },
    ],
  },
  {
    id: 'pixelatedImages',
    name: 'Pixelated Images',
    by: 'ohitstom/spicetify-extensions · pixelatedImages',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/pixelatedImages'),
    about: 'Draws the covers in big square pixels, like pixel art. Covers that are on the screen already change when their page is opened again.',
    start: () => {
      setPixelArt(true);
      document.documentElement.dataset.extPixel = '';
      return () => {
        setPixelArt(false);
        delete document.documentElement.dataset.extPixel;
      };
    },
  },
  {
    id: 'scannables',
    name: 'Scannables',
    by: 'ohitstom/spicetify-extensions · scannables',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/scannables'),
    about: 'Shows a code to scan for the song that is playing. The original shows Spotify’s own kind of code; this one is a QR code, which any phone’s camera reads, and it opens the song here.',
    actions: [{ label: 'Show the code for this song', run: showCode }],
  },
  {
    id: 'quickQueue',
    name: 'Quick Queue',
    by: 'ohitstom/spicetify-extensions · quickQueue',
    url: gh('ohitstom/spicetify-extensions/tree/HEAD/quickQueue'),
    about: 'Adds a button to every row of songs that puts the song at the end of the queue in one press, and takes it out again with another.',
  },
  {
    id: 'exponentialVolume',
    name: 'Exponential Volume',
    by: 'pear-devs/pear-desktop · exponential-volume',
    url: gh('pear-devs/pear-desktop/tree/HEAD/src/plugins/exponential-volume'),
    about: 'Makes the volume slider exponential, so that quiet volumes are easier to choose: half-way along is an eighth of full volume, not a half. Everything below the top is quieter than the same place was before. (An iPhone only lets its own buttons change the volume.)',
    start: () => {
      // The same exponent the original uses (and PulseAudio): the cube.
      engine.setVolumeCurve((v) => v ** 3);
      return () => engine.setVolumeCurve(null);
    },
  },
  {
    id: 'writeify',
    name: 'Writeify',
    by: 'CharlieS1103/spicetify-extensions · writeify',
    url: gh('CharlieS1103/spicetify-extensions/tree/HEAD/writeify'),
    about: 'Take notes on songs. A song’s note is shown above the player whenever it plays, and all your notes are listed here. They are kept on this device.',
    actions: [{ label: 'Write a note on this song', run: () => writeNote() }],
    status: (s) => {
      const n = Object.keys(s.notes).length;
      return n ? `${n} ${n === 1 ? 'song has' : 'songs have'} a note` : '';
    },
    list: (s) =>
      Object.entries(s.notes).map(([id, n]) => ({
        key: id,
        label: `${n.title}: ${n.text.replace(/\s+/g, ' ').slice(0, 70)}`,
        onOpen: () => writeNote(id),
        onRemove: () =>
          exts.set((x) => {
            const notes = { ...x.notes };
            delete notes[id];
            return { notes };
          }),
      })),
  },
  {
    id: 'listPlaylistsWithSong',
    name: 'List Playlists with Song',
    by: 'huhridge/huh-spicetify-extensions · listPlaylistsWithSong',
    url: gh('huhridge/huh-spicetify-extensions/tree/HEAD/listPlaylistsWithSong'),
    about: 'Shows which of your playlists the song that is playing is in. Your playlists are kept on your account, so you need to be signed in.',
    actions: [{ label: 'Which of my playlists is this in?', run: () => void playlistsWith() }],
  },
  {
    id: 'findDuplicates',
    name: 'Find Duplicates',
    by: 'Konsl/spicetify-extensions · find-duplicates',
    url: gh('Konsl/spicetify-extensions/tree/HEAD/find-duplicates'),
    about: 'Finds the songs you have more than once. The original goes by a recording’s international code; this goes by the title and the first artist, so the same song from two sources or two releases counts. It looks through your liked songs, and can take doubles out of the queue.',
    actions: [
      { label: 'Find doubles in my liked songs', run: likedDoubles },
      { label: 'Take doubles out of the queue', run: queueDoubles },
    ],
  },
  // ---- extensions about where the music comes from ----
  {
    id: 'audiomackCharts',
    name: 'Audiomack Charts',
    by: 'FitzAfful/AudiomackSwiftLibrary',
    url: gh('FitzAfful/AudiomackSwiftLibrary'),
    about: 'Audiomack’s own charts, one press away: what is trending there right now, or its top songs, for everything or for one kind of music. (The library this follows wraps those same lists of Audiomack’s: “Get Trending Music”, “Get Genre-specific Trending Music”.)',
    options: [{ key: 'genre', label: 'Kind of music', kind: 'select', choices: [['', 'Everything'], ['rap', 'Hip-Hop & Rap'], ['rnb', 'R&B'], ['pop', 'Pop'], ['afrobeats', 'Afrobeats'], ['latin', 'Latin'], ['electronic', 'Electronic'], ['dancehall', 'Reggae & Dancehall']], def: '' }],
    actions: [
      { label: 'Play what’s trending', run: () => void playChart('Trending now') },
      { label: 'Play the top songs', run: () => void playChart('Top songs') },
    ],
  },
  {
    id: 'audiomackPlaylists',
    name: 'Audiomack Trending Playlists',
    by: 'FitzAfful/AudiomackSwiftLibrary',
    url: gh('FitzAfful/AudiomackSwiftLibrary'),
    about: 'Plays one of the playlists that are at the top of Audiomack right now, picked by chance, in the kind of music chosen under Audiomack Charts. (After the same library’s “Get Trending Playlists”.)',
    actions: [{ label: 'Play a trending playlist', run: () => void playTrendingPlaylist() }],
  },
  {
    id: 'audiomackEmbed',
    name: 'Audiomack Embed',
    by: 'WPPlugins/audiomack',
    url: gh('WPPlugins/audiomack'),
    about: 'Copies the embed code of the song that is playing: a few words of HTML that put Audiomack’s own player for it on a web page or a blog. The plug-in this follows does that for WordPress. For songs that come from Audiomack.',
    actions: [
      { label: 'Copy the embed code', run: () => void copyEmbed(true) },
      { label: 'Copy the song’s Audiomack link', run: () => void copyEmbed(false) },
    ],
  },
  {
    id: 'switchSource',
    name: 'Switch Source',
    by: 'linuxwff789/multi-source.js',
    url: gh('linuxwff789/multi-source.js'),
    about: 'Looks for the song that is playing on the other sources (other uploads on Audiomack and, with its add-on switched on, SoundCloud) and lets you carry on with one of those instead: for when the one you have is the wrong version, or cut short. (The plug-in this follows changes source across QQ Music, NetEase and Audiomack for the MusicFree app.)',
    actions: [{ label: 'Find this song on other sources', run: () => void otherSources() }],
  },
];

/* ---- the extensions about sources ---- */
async function chartSongs(shelf: string): Promise<Track[]> {
  const genre = opt<string>('audiomackCharts', 'genre');
  const home = await cat.home(genre || undefined);
  return (home.shelves.find((s) => s.title === shelf)?.items || []).filter((i) => i.type === 'song' && i.videoId).map(toTrack);
}
async function playChart(shelf: string) {
  try {
    const songs = await chartSongs(shelf);
    if (!songs.length) return toast('Audiomack has nothing on that chart right now', 'info');
    engine.playQueue(songs, 0);
    toast(`${shelf === 'Top songs' ? 'Audiomack’s top songs' : 'Trending on Audiomack'}: ${songs.length} songs`, 'ok');
  } catch (err) {
    toast(`Audiomack’s chart couldn’t be had: ${(err as Error).message}`, 'error');
  }
}
async function playTrendingPlaylist() {
  try {
    const home = await cat.home(opt<string>('audiomackCharts', 'genre') || undefined);
    const lists = (home.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'playlist'))?.items || []).filter((i) => i.id);
    if (!lists.length) return toast('Audiomack has no trending playlists to offer right now', 'info');
    const pick = lists[Math.floor(Math.random() * lists.length)];
    const list = await cat.collection(pick.id!);
    const songs = list.tracks.filter((i) => i.videoId).map(toTrack);
    if (!songs.length) return toast(`“${pick.title}” is empty`, 'info');
    engine.playQueue(songs, 0);
    toast(`Playing “${pick.title}”: ${songs.length} songs`, 'ok');
  } catch (err) {
    toast(`The playlist couldn’t be had: ${(err as Error).message}`, 'error');
  }
}
async function copyEmbed(code: boolean) {
  const t = needSong();
  if (!t) return;
  const page = t.url && /^https:\/\/audiomack\.com\/[^/]+\/song\/[^/?#]+/.exec(t.url)?.[0];
  if (!page) return toast('This song doesn’t come from Audiomack, so there is no Audiomack player for it', 'info');
  // Audiomack's embedded player lives at the same address with "embed" before the artist.
  const text = code ? `<iframe src="${page.replace('https://audiomack.com/', 'https://audiomack.com/embed/')}" scrolling="no" width="100%" height="252" frameborder="0" title="${`${t.title} — ${t.artist}`.replace(/"/g, '&quot;')}"></iframe>` : page;
  try {
    await navigator.clipboard.writeText(text);
    toast(code ? 'The embed code is copied' : 'The Audiomack link is copied', 'ok');
  } catch {
    toast('This browser wouldn’t let the app copy', 'error');
  }
}
async function otherSources() {
  const t = needSong();
  if (!t) return;
  const q = `${t.title.replace(/\s*[([][^)\]]*[)\]]/g, '')} ${names(t.artist)[0] || ''}`.trim();
  toast('Looking on the other sources…', 'info');
  const from: ('ak' | 'sc')[] = addons.get().soundcloud ? ['ak', 'sc'] : ['ak'];
  const found = (await Promise.all(from.map((src) => searchSource(src, q, 'songs').then((r) => r.sections.flatMap((sec) => sec.items), () => [])))).flat();
  const want = songKey(t);
  const seen = new Set([t.videoId]);
  const same = found.filter((i) => i.type === 'song' && i.videoId && !seen.has(i.videoId) && seen.add(i.videoId)).map(toTrack).filter((x) => songKey(x).split('|')[0] === want.split('|')[0]).slice(0, 12);
  closeBox?.();
  closeBox = panel(`Other sources of ${t.title}`, (box) => {
    box.appendChild(line('h2', t.title, HEAD));
    box.appendChild(line('p', same.length ? `${same.length} other ${same.length === 1 ? 'upload' : 'uploads'} of a song by this name. Press one to carry on with it.` : `Nothing else by this name on ${from.length > 1 ? 'Audiomack or SoundCloud' : 'Audiomack'}.${from.length > 1 ? '' : ' (SoundCloud is searched too when its add-on is on.)'}`, DIM));
    for (const x of same) {
      const b = document.createElement('button');
      b.style.cssText = 'display:block;width:100%;margin-top:.5rem;border-radius:14px;background:rgb(255 255 255/.08);padding:.7rem .9rem;text-align:left;color:#fff';
      b.setAttribute('aria-label', `Carry on with ${x.title} by ${x.artist}, from ${sourceName(x.videoId)}`);
      b.appendChild(line('span', x.title, 'display:block;font:700 .95rem/1.25 inherit'));
      b.appendChild(line('span', `${x.artist} · ${sourceName(x.videoId)}${x.duration ? ` · ${fmtTime(x.duration)}` : ''}`, `display:block;${DIM}`));
      b.addEventListener('click', () => {
        // The other upload takes this one's place: it is put next in the queue and gone to.
        engine.addNext(x);
        engine.next();
        closeBox?.();
      });
      box.appendChild(b);
    }
  });
}

/* ---- what the ten above do ---- */
const upcoming = () => {
  const s = engine.getState();
  return s.queue.slice(s.index + 1);
};
/** What makes two entries the same song: the title (without who is featured, or that it was remastered) and the first artist. */
const songKey = (t: { title: string; artist: string }) =>
  `${t.title
    .toLowerCase()
    .replace(/\s*[([]\s*(feat|ft|with)\b[^)\]]*[)\]]/g, '')
    .replace(/\s*[([][^)\]]*remaster[^)\]]*[)\]]/g, '')
    .replace(/\s+-\s+(\d{4}\s+)?remaster(ed)?.*$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()}|${names(t.artist)[0] || ''}`;
const DIM = 'margin-top:.2rem;font:500 .85rem/1.35 inherit;color:rgb(255 255 255/.62)';
const HEAD = 'font:800 1.15rem/1.2 inherit';

function sortByPlays(most: boolean) {
  const rest = upcoming();
  if (rest.length < 2) return toast('There aren’t two songs coming up to put in order', 'info');
  const plays = new Map<string, number>();
  for (const p of plus.get().log) plays.set(songKey(p), (plays.get(songKey(p)) || 0) + 1);
  const counted = rest.map((t, i) => ({ t, i, n: plays.get(songKey(t)) || 0 }));
  if (!counted.some((c) => c.n)) return toast('None of the songs coming up has been played on this device yet, so there is no order to put them in', 'info');
  counted.sort((a, b) => (most ? b.n - a.n : a.n - b.n) || a.i - b.i);
  engine.replaceUpcoming(counted.map((c) => c.t));
  toast(`The ${rest.length} songs coming up: ${most ? 'most' : 'least'} played first`, 'ok');
}

function toEdge(to: 'top' | 'bottom') {
  const rest = upcoming();
  if (rest.length < 2) return toast('There aren’t two songs coming up to move', 'info');
  const moved = to === 'top' ? rest.pop()! : rest.shift()!;
  if (to === 'top') rest.unshift(moved);
  else rest.push(moved);
  engine.replaceUpcoming(rest);
  toast(to === 'top' ? `“${moved.title}” plays next` : `“${moved.title}” was sent to the end of the queue`, 'ok');
}

let closeBox: (() => void) | null = null;
function showCode() {
  const t = needSong();
  if (!t) return;
  if (!trackLink(t) || /^(lf|pc|rb):/.test(t.videoId)) return toast('There is no link to this one that would open for anybody else', 'info');
  // A short link (the song, and enough to show it while it is found) makes a code that is easy to read.
  const url = appUrl(`/track?${new URLSearchParams({ id: t.videoId, t: t.title.slice(0, 80), a: t.artist.slice(0, 60), ...(t.duration ? { d: String(Math.round(t.duration)) } : {}) })}`);
  const code = qrcode(0, 'M');
  code.addData(url);
  code.make();
  closeBox?.();
  closeBox = panel(`A code for ${t.title}`, (box) => {
    box.appendChild(line('h2', t.title, HEAD));
    box.appendChild(line('p', t.artist, DIM));
    const img = document.createElement('img');
    img.src = code.createDataURL(8, 16);
    img.alt = `A QR code that opens ${t.title} by ${t.artist}`;
    img.style.cssText = 'display:block;width:min(100%,17rem);margin:1rem auto .8rem;border-radius:18px;image-rendering:pixelated';
    box.appendChild(img);
    box.appendChild(line('p', 'Point a phone’s camera at it: the song opens here, ready to play.', `${DIM};text-align:center`));
  });
}

function writeNote(id?: string) {
  const cur = current();
  const key = id || cur?.videoId;
  if (!key) return void needSong();
  const have = exts.get().notes[key];
  const title = have?.title || (cur && cur.videoId === key ? `${cur.title} — ${cur.artist}` : 'This song');
  closeBox?.();
  closeBox = panel(`A note on ${title}`, (box) => {
    box.appendChild(line('h2', have ? 'Your note' : 'Write a note', HEAD));
    box.appendChild(line('p', title, DIM));
    const text = document.createElement('textarea');
    text.value = have?.text || '';
    text.maxLength = 600;
    text.rows = 5;
    text.placeholder = 'What you want to remember about it';
    text.setAttribute('aria-label', 'Your note on this song');
    text.style.cssText = 'display:block;width:100%;margin-top:.9rem;border-radius:16px;background:rgb(255 255 255/.1);padding:.8rem .9rem;font:500 1rem/1.4 inherit;color:#fff;outline:none;resize:vertical';
    const save = document.createElement('button');
    save.textContent = 'Save the note';
    save.style.cssText = 'margin:.8rem .5rem 0 0;height:2.75rem;padding:0 1.25rem;border-radius:99px;background:#fff;font:800 .9rem/1 inherit;color:#000';
    save.addEventListener('click', () => {
      const said = text.value.trim();
      exts.set((s) => {
        const notes = { ...s.notes };
        if (said) notes[key] = { title, text: said };
        else delete notes[key];
        return { notes };
      });
      toast(said ? 'Note saved' : have ? 'Note removed' : 'Nothing was written', said || have ? 'ok' : 'info');
      closeBox?.();
    });
    box.append(text, save);
    window.setTimeout(() => text.focus(), 0);
  });
}

async function playlistsWith() {
  const t = needSong();
  if (!t) return;
  const lib = library.get();
  if (!lib.userId) return toast('Sign in to look through your playlists', 'info');
  if (!lib.playlists.length) return toast('You have no playlists yet', 'info');
  const lists = lib.playlists.slice(0, 60);
  toast(`Looking through ${lists.length === 1 ? 'your playlist' : `your ${lists.length} playlists`}…`, 'info');
  const key = songKey(t);
  const found: PlaylistSummary[] = [];
  let unread = 0;
  // Four at a time, so that a long shelf of playlists isn't asked for all at once.
  for (let i = 0; i < lists.length; i += 4) {
    await Promise.all(
      lists.slice(i, i + 4).map(async (p) => {
        try {
          const got = await api<{ tracks: DbTrackRow[] }>(`/api/playlists?id=${encodeURIComponent(p.id)}`);
          if (got.tracks.map(rowToTrack).some((x) => x.videoId === t.videoId || songKey(x) === key)) found.push(p);
        } catch {
          unread++;
        }
      }),
    );
  }
  found.sort((a, b) => lists.indexOf(a) - lists.indexOf(b));
  closeBox?.();
  closeBox = panel(`Playlists with ${t.title}`, (box) => {
    box.appendChild(line('h2', t.title, HEAD));
    box.appendChild(line('p', found.length ? `In ${found.length} of your ${lists.length} playlists${lib.playlists.length > lists.length ? ' (the first sixty were looked through)' : ''}` : `Not in any of your ${lists.length} playlists`, DIM));
    for (const p of found) {
      const a = document.createElement('a');
      a.href = `#/playlist/${p.id}`;
      a.textContent = `${p.title} · ${p.track_count} ${p.track_count === 1 ? 'song' : 'songs'}`;
      a.style.cssText = 'display:block;margin-top:.5rem;border-radius:14px;background:rgb(255 255 255/.08);padding:.75rem .9rem;font:700 .95rem/1.25 inherit;color:#fff';
      a.addEventListener('click', () => closeBox?.());
      box.appendChild(a);
    }
    if (unread) box.appendChild(line('p', `${unread} ${unread === 1 ? 'playlist' : 'playlists'} couldn’t be read just now.`, DIM));
  });
}

function likedDoubles() {
  const lib = library.get();
  if (!lib.userId) return toast('Sign in to look through your liked songs', 'info');
  const by = new Map<string, Track[]>();
  for (const t of lib.likes) by.set(songKey(t), [...(by.get(songKey(t)) || []), t]);
  const groups = [...by.values()].filter((g) => g.length > 1);
  closeBox?.();
  closeBox = panel('Doubles in your liked songs', (box) => {
    box.appendChild(line('h2', groups.length ? `${groups.length} ${groups.length === 1 ? 'song is' : 'songs are'} in your liked songs more than once` : 'No doubles', HEAD));
    box.appendChild(line('p', groups.length ? 'The one you liked last is kept when you take the others out.' : `None of your ${lib.likes.length} liked songs is there twice.`, DIM));
    for (const g of groups) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:.7rem;margin-top:.5rem;border-radius:14px;background:rgb(255 255 255/.08);padding:.7rem .9rem';
      const words = document.createElement('div');
      words.style.cssText = 'min-width:0;flex:1';
      words.appendChild(line('p', `${g[0].title} × ${g.length}`, 'font:700 .95rem/1.25 inherit'));
      words.appendChild(line('p', g[0].artist, DIM));
      const drop = document.createElement('button');
      drop.textContent = 'Keep one';
      drop.setAttribute('aria-label', `Keep one ${g[0].title} and unlike the other ${g.length - 1}`);
      drop.style.cssText = 'flex:none;height:2.4rem;padding:0 1rem;border-radius:99px;background:rgb(255 255 255/.14);font:700 .82rem/1 inherit;color:#fff';
      drop.addEventListener('click', async () => {
        drop.disabled = true;
        // (Likes are listed newest first: the first is kept.)
        for (const extra of g.slice(1)) await toggleLike(extra);
        row.remove();
      });
      row.append(words, drop);
      box.appendChild(row);
    }
  });
}

function queueDoubles() {
  const s = engine.getState();
  if (!s.current) return void needSong();
  const seen = new Set(s.queue.slice(0, s.index + 1).map(songKey));
  const rest = upcoming();
  const keep = rest.filter((t) => {
    const k = songKey(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const out = rest.length - keep.length;
  if (!out) return toast('No song is in the queue twice', 'info');
  engine.replaceUpcoming(keep);
  toast(`Took ${out} ${out === 1 ? 'double' : 'doubles'} out of what’s coming up`, 'ok');
}

/* ---- a small label that comes and goes (the volume, the speed) ---- */

let bubbleEl: HTMLDivElement | null = null;
let bubbleTimer = 0;
function bubble(text: string) {
  if (!bubbleEl) {
    bubbleEl = overlay('position:fixed;left:50%;top:14%;transform:translateX(-50%);z-index:9985;pointer-events:none;border-radius:99px;background:rgb(20 20 24/.9);color:#fff;padding:.6rem 1.1rem;font:800 1rem/1 ui-monospace,monospace;box-shadow:0 10px 30px rgb(0 0 0/.45)');
    bubbleEl.setAttribute('role', 'status');
  }
  bubbleEl.textContent = text;
  clearTimeout(bubbleTimer);
  bubbleTimer = window.setTimeout(() => {
    bubbleEl?.remove();
    bubbleEl = null;
  }, 1100);
}

function goToSong() {
  const t = needSong();
  if (!t) return;
  const q = new URLSearchParams({ id: t.videoId, t: t.title, a: t.artist });
  if (t.album?.name) q.set('al', t.album.name);
  if (t.duration) q.set('d', String(Math.round(t.duration)));
  if (t.thumb) q.set('th', t.thumb);
  location.hash = `#/track?${q}`;
}

/** A plain panel over the page, with a title, some words and a way out. Returns what closes it. */
function panel(label: string, build: (box: HTMLDivElement) => void): () => void {
  const el = overlay('position:fixed;inset:0;z-index:9992;background:rgb(0 0 0/.6);display:grid;place-items:center;padding:1rem');
  const box = document.createElement('div');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  box.tabIndex = -1;
  box.style.cssText = 'width:min(100%,34rem);max-height:min(84vh,44rem);overflow:auto;border-radius:24px;background:rgb(24 24 28/.98);color:#fff;padding:1.25rem 1.25rem 1rem;box-shadow:0 30px 90px rgb(0 0 0/.6);border:1px solid rgb(255 255 255/.12);outline:none';
  el.appendChild(box);
  build(box);
  const done = document.createElement('button');
  done.textContent = 'Close';
  done.style.cssText = 'margin-top:1rem;height:2.75rem;padding:0 1.25rem;border-radius:99px;background:rgb(255 255 255/.12);font:700 .9rem/1 inherit;color:#fff';
  box.appendChild(done);
  const close = () => {
    if (!el.isConnected) return;
    key();
    el.remove();
    closeKeys = null;
    closeWiki = null;
  };
  const key = onKey((e) => e.key === 'Escape' && close());
  done.addEventListener('click', close);
  el.addEventListener('click', (e) => e.target === el && close());
  box.focus();
  return close;
}
const line = (tag: string, text: string, css: string) => {
  const n = document.createElement(tag);
  n.textContent = text;
  n.style.cssText = css;
  return n;
};

let closeWiki: (() => void) | null = null;
async function wikify() {
  const t = needSong();
  if (!t) return;
  closeWiki?.();
  const who = t.artist.split(/,|&| feat\.? | ft\.? /i)[0].trim();
  if (!who) return toast('This song names no artist', 'info');
  const found = await findArticles(who).catch(() => []);
  // The article has to be about them: its title is the artist's name, give or take what Wikipedia adds in brackets.
  const flat = (v: string) => v.toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const art = found.find((a) => flat(a.title) === flat(who));
  if (!art) return toast(`Wikipedia has no article that is plainly about ${who}`, 'info');
  const close = panel(`Wikipedia: ${art.title}`, (box) => {
    if (art.thumb) {
      const img = document.createElement('img');
      img.src = art.thumb;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.style.cssText = 'float:right;width:6.5rem;height:6.5rem;object-fit:cover;border-radius:16px;margin:0 0 .75rem 1rem';
      box.appendChild(img);
    }
    box.appendChild(line('h2', art.title, 'font:800 1.4rem/1.15 var(--font-display,inherit);margin:0'));
    if (art.description) box.appendChild(line('p', art.description, 'font:600 .85rem/1.3 inherit;opacity:.65;margin:.25rem 0 0'));
    box.appendChild(line('p', art.extract, 'font:500 .95rem/1.55 inherit;margin:.85rem 0 0;white-space:pre-line;clear:none'));
    const a = line('a', 'Read the article on Wikipedia', 'display:inline-block;margin-top:.85rem;font:700 .9rem/1.3 inherit;color:#fff;text-decoration:underline;text-underline-offset:3px') as HTMLAnchorElement;
    a.href = art.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    box.appendChild(a);
    box.appendChild(line('p', 'From Wikipedia, under CC BY-SA.', 'font:500 .75rem/1.3 inherit;opacity:.5;margin:.6rem 0 0'));
  });
  closeWiki = () => {
    close();
    closeWiki = null;
  };
}

let handle: HTMLButtonElement | null = null;
/** Immersive View: the tabs and the mini player are put out of sight (see index.css), and a small bar is left to bring them back. */
function immersive(on = !document.documentElement.dataset.extImmersive) {
  const root = document.documentElement;
  if (!on) {
    delete root.dataset.extImmersive;
    handle?.remove();
    handle = null;
    return;
  }
  if (root.dataset.extImmersive) return;
  root.dataset.extImmersive = 'on';
  handle = document.createElement('button');
  handle.setAttribute('aria-label', 'Show the tabs and the mini player');
  handle.style.cssText = 'position:fixed;left:50%;bottom:max(.5rem,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:45;width:5.5rem;height:1.6rem;display:grid;place-items:center;background:transparent';
  handle.innerHTML = '<span style="display:block;width:3.2rem;height:.34rem;border-radius:9px;background:rgb(255 255 255/.45);box-shadow:0 1px 4px rgb(0 0 0/.5)"></span>';
  handle.addEventListener('click', () => immersive(false));
  document.body.appendChild(handle);
}

let spelling = false;
async function phraseToPlaylist() {
  if (spelling) return;
  const flat = (v: string) => v.toLowerCase().replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const words = flat(opt<string>('phraseToPlaylist', 'phrase')).split(' ').filter(Boolean).slice(0, 12);
  if (!words.length) return toast('Type a phrase first', 'info');
  spelling = true;
  toast('Looking for songs that spell it out…', 'info');
  const out: Track[] = [];
  const missed: string[] = [];
  try {
    for (let i = 0; i < words.length; ) {
      let took = 0;
      // The longest run of words that is some song's whole title is taken first.
      for (let n = Math.min(3, words.length - i); n >= 1 && !took; n--) {
        const want = words.slice(i, i + n).join(' ');
        const r = await cat.search(want, 'songs').catch(() => null);
        const hit = (r?.sections || []).flatMap((x) => x.items).find((x) => x.type === 'song' && x.videoId && flat(x.title) === want && !out.some((t) => t.videoId === x.videoId));
        if (hit) {
          out.push(toTrack(hit));
          took = n;
        }
      }
      if (!took) missed.push(words[i]);
      i += took || 1;
    }
  } finally {
    spelling = false;
  }
  if (!out.length) return toast('No song is called any of those words', 'info');
  engine.playQueue(out, 0);
  toast(`${out.map((t) => t.title).join(' · ')}${missed.length ? ` — no song is called “${missed.join('”, “')}”` : ''}`, 'ok', 8000);
}

/* ---- the list of keyboard shortcuts (the ? key) ---- */

let closeKeys: (() => void) | null = null;
export function openShortcuts() {
  if (closeKeys) return closeKeys();
  const rows: [string, string, string][] = [
    ['Space', 'Play or pause', ''],
    ['← / →', 'Back / forward five seconds', ''],
    ['Esc', 'Close the player, or whatever is open', ''],
    ['?', 'This list', ''],
    ...EXTENSIONS.filter((e) => e.keys && isOn(e.id)).flatMap((e) => e.keys!.map(([k, what]) => [k, what, e.name] as [string, string, string])),
  ];
  const off = EXTENSIONS.filter((e) => e.keys && !isOn(e.id)).map((e) => e.name);
  const close = panel('Keyboard shortcuts', (box) => {
    box.appendChild(line('h2', 'Keyboard shortcuts', 'font:800 1.4rem/1.15 var(--font-display,inherit);margin:0 0 .75rem'));
    const dl = document.createElement('dl');
    dl.style.cssText = 'display:grid;grid-template-columns:auto 1fr;gap:.55rem 1rem;margin:0;align-items:baseline';
    for (const [k, what, from] of rows) {
      dl.appendChild(line('dt', k, 'font:700 .85rem/1.2 ui-monospace,monospace;white-space:nowrap;background:rgb(255 255 255/.1);border-radius:8px;padding:.3rem .5rem;justify-self:start'));
      const dd = line('dd', what, 'font:500 .95rem/1.35 inherit;margin:0');
      if (from) dd.appendChild(line('span', ` · ${from}`, 'opacity:.55;font-size:.8rem'));
      dl.appendChild(dd);
    }
    box.appendChild(dl);
    if (off.length) box.appendChild(line('p', `More keys come with these extensions, which are off: ${off.join(', ')}. Switch them on under Library → Add-ons.`, 'font:500 .85rem/1.45 inherit;opacity:.6;margin:1rem 0 0'));
  });
  closeKeys = () => {
    close();
    closeKeys = null;
  };
}

function setLoopPoint(which: 'a' | 'b') {
  const t = needSong();
  if (!t) return;
  const now = Math.floor(engine.now() * 10) / 10;
  const was = exts.get().loop;
  const l = was && was.id === t.videoId ? { ...was } : { id: t.videoId, title: t.title, a: null as number | null, b: null as number | null };
  l[which] = now;
  if (l.a != null && l.b != null && l.b - l.a < 1) return toast('The end has to be at least a second after the start', 'error');
  exts.set({ loop: l });
}

/* ---- songs that are skipped, and skips that are counted ---- */

let streak = 0;
let bySelf = false;
function skipNow(t: Track, why: string) {
  const s = engine.getState();
  bySelf = true;
  if (++streak > 8) {
    if (streak === 9) toast('Nine songs in a row were skipped by your extensions, so this one is left to play', 'info');
    return;
  }
  toast(`Skipped “${t.title}”: ${why}`, 'info');
  if (s.index < s.queue.length - 1 || s.repeat === 'all') return engine.next();
  // Nothing comes after it: it is stopped. A song that is still being fetched starts by itself when it arrives, so it is stopped then too.
  const stop = () => {
    const now = engine.getState();
    if (now.current?.videoId === t.videoId && now.playing) engine.pause();
  };
  stop();
  window.setTimeout(stop, 1500);
  window.setTimeout(stop, 4000);
}
let last: { track: Track; pos: number; dur: number } | null = null;
function onSong() {
  const s = engine.getState();
  const t = s.current;
  if (t?.videoId === last?.track.videoId) return;
  // The song that was left: was it left before its end, and by the listener?
  if (last && !bySelf && isOn('skipStats') && last.pos >= 3 && last.dur > 30 && last.pos < last.dur - 15) {
    const { track } = last;
    exts.set((x) => ({ skips: { ...x.skips, [track.videoId]: { n: (x.skips[track.videoId]?.n || 0) + 1, title: `${track.title} — ${track.artist}` } } }));
  }
  bySelf = false;
  last = t ? { track: t, pos: 0, dur: t.duration || 0 } : null;
  // An episode of a podcast or a radio station is never skipped by these: they are for songs.
  if (!t || /^(pc|rb):/.test(t.videoId)) return;
  for (const e of EXTENSIONS) {
    if (!e.skip || !isOn(e.id)) continue;
    const why = e.skip(t);
    if (why) return skipNow(t, why);
  }
}

/** What the small labels above the player say (see components/ExtChips). */
export function chipTexts(): string[] {
  const s = engine.getState();
  const out: string[] = [];
  if (isOn('playbarClock')) out.push(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  if (isOn('volumePercentage')) out.push(`Volume ${Math.round(s.volume * 100)}%`);
  if (s.current && isOn('queueTime')) {
    const left = Math.max(0, (s.duration || s.current.duration || 0) - engine.now()) + s.queue.slice(s.index + 1).reduce((a, t) => a + (t.duration || 0), 0);
    out.push(`Queue ${fmtTime(left)} left`);
  }
  if (s.current && isOn('songStats')) {
    const info = peekInfo(s.current.videoId);
    if (!info) void getInfo(s.current).catch(() => null);
    if (info?.bpm) out.push(`${Math.round(foldBpm(info.bpm))} BPM${info.key != null ? ` · ${keyName(info.key)}` : ''}`);
  }
  if (s.current && isOn('writeify')) {
    const note = exts.get().notes[s.current.videoId]?.text.replace(/\s+/g, ' ');
    if (note) out.push(`✎ ${note.length > 48 ? `${note.slice(0, 47)}…` : note}`);
  }
  return out;
}

const running = new Map<string, () => void>();
function sync() {
  const { on } = exts.get();
  for (const e of EXTENSIONS) {
    if (!e.start) continue;
    if (on[e.id] && !running.has(e.id)) running.set(e.id, e.start());
    else if (!on[e.id] && running.has(e.id)) {
      running.get(e.id)!();
      running.delete(e.id);
    }
  }
}
let started = false;
export function initExtensions() {
  if (started) return;
  started = true;
  // Startup Page: the app opens on the page that was chosen, unless a link asked for another.
  if (isOn('startupPage') && ['', '#', '#/'].includes(location.hash)) location.replace(`#${opt<string>('startupPage', 'page')}`);
  sync();
  exts.subscribe(sync);
  // The ? key shows the keyboard shortcuts, whatever is switched on.
  onKey((e) => !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?' && openShortcuts());
  engine.subscribe(onSong);
  window.setInterval(() => {
    const s = engine.getState();
    if (!last || !s.playing) return;
    last.pos = engine.now();
    last.dur = s.duration || last.dur;
    if (last.pos > 6) streak = 0;
  }, 1000);
}
