import { engine } from './engine';
import { hub, type HubEvents } from './hub';
import { extractPalette } from './palette';
import { feed as pinFeed, known as knownPin, pinStore, suggest, toBoard } from './pins';
import { leftAt, sideOf, type Side } from './sides';
import { createStore, toast } from './store';
import { addNote, clock, dislikes, known, queueAdd, setPrefs, songOf, subjectOf, tube, type Sub } from './tube';
import type { Track } from './types';

/**
 * A hundred extensions for the three sides of the app: Plee (music), Pleetube (video), Pleeterest (pictures),
 * and some that tie the three together. Each is small, does one thing, and is off until switched on (on the
 * Extensions page). They are written for this app: none is anyone else's code.
 *
 * How they are made, so that a hundred of them cost nothing while off and little while on:
 *  - most of what they do to the page is a few lines of CSS, added when on and taken away when off;
 *  - what they mark on cards is marked with attributes (the CSS does the rest), by one shared watcher that runs
 *    at most three times a second, and only when the page has changed;
 *  - what they know of a video or a picture they hear from the hub (lib/hub), not by reading the players.
 */
export interface X {
  id: string;
  side: Side | 'all';
  name: string;
  about: string;
  css?: string;
  keys?: [string, string][];
  opt?: { label: string; kind: 'number' | 'text'; def: number | string; min?: number; max?: number; unit?: string };
  actions?: { label: string; run: () => void }[];
  start?: () => void | (() => void);
}
interface State {
  on: Record<string, boolean>;
  opt: Record<string, number | string>;
  data: Record<string, unknown>;
}
const KEY = 'plee.x100';
function load(): State {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { on: r.on && typeof r.on === 'object' ? r.on : {}, opt: r.opt && typeof r.opt === 'object' ? r.opt : {}, data: r.data && typeof r.data === 'object' ? r.data : {} };
  } catch {
    return { on: {}, opt: {}, data: {} };
  }
}
export const x100 = createStore<State>(load());
const opt = <T extends number | string>(id: string): T => (x100.get().opt[id] ?? LIST.find((x) => x.id === id)?.opt?.def) as T;
const data = <T,>(key: string, def: T): T => (x100.get().data[key] as T) ?? def;
const keep = (key: string, value: unknown) => x100.set((s) => ({ data: { ...s.data, [key]: value } }));
export const setOn = (id: string, on: boolean) => x100.set((s) => ({ on: { ...s.on, [id]: on } }));
export const setOpt = (id: string, value: number | string) => x100.set((s) => ({ opt: { ...s.opt, [id]: value } }));

/* ------------------------------------------------ tools ------------------------------------------------ */

const path = () => window.location.hash.slice(1) || '/';
const side = () => sideOf(path().split('?')[0]);
const go = (to: string) => void (window.location.hash = `#${to}`);
const here = () => `${window.location.origin}${window.location.pathname}`;
const typing = (e: Event) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
};
const today = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const startOfDay = (back = 0) => new Date(new Date().setHours(0, 0, 0, 0) - back * 86400000).getTime();
const words = (text: string) => String(text).toLowerCase().split(/[,\n]+/).map((w) => w.trim()).filter((w) => w.length > 1);
const on = <K extends keyof HubEvents>(name: K, fn: (e: HubEvents[K]) => void) => hub.on(name, fn);
function listen<K extends keyof WindowEventMap>(name: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): () => void {
  window.addEventListener(name, fn, opts);
  return () => window.removeEventListener(name, fn, opts);
}
const every = (ms: number, fn: () => void) => {
  const t = window.setInterval(fn, ms);
  return () => clearInterval(t);
};
const all = (...undo: (void | (() => void))[]) => () => undo.forEach((u) => u && u());
/** Keys, on one side of the app (or all of it), when nothing is being typed and no Ctrl, ⌘ or Alt is held. */
function keys(where: Side | 'all', map: Record<string, (e: KeyboardEvent) => void>) {
  return listen('keydown', (e) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || (where !== 'all' && side() !== where)) return;
    const fn = map[e.key] || map[e.key.toLowerCase()];
    if (!fn) return;
    e.preventDefault();
    fn(e);
  });
}
/** The corner where extensions say things: pills that stay (a clock, a count) and chips that offer something and go. */
function corner(): HTMLElement {
  let el = document.getElementById('x-corner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'x-corner';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  return el;
}
function pill(id: string, text: string | null) {
  let el = document.getElementById(`x-pill-${id}`);
  if (text === null) return void el?.remove();
  if (!el) {
    el = document.createElement('span');
    el.id = `x-pill-${id}`;
    el.className = 'x-pill';
    corner().prepend(el);
  }
  if (el.textContent !== text) el.textContent = text;
}
function chip(text: string, run?: () => void, ms = 9000) {
  const el = document.createElement('button');
  el.className = 'x-chip';
  el.textContent = text;
  el.onclick = () => {
    el.remove();
    run?.();
  };
  [...corner().querySelectorAll('.x-chip')].slice(2).forEach((old) => old.remove());
  corner().appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}
/** A sheet over the page, shut by Escape or a press outside it. */
function sheet(label: string, build: (box: HTMLElement, shut: () => void) => void | (() => void)): () => void {
  const back = document.createElement('div');
  back.className = 'x-sheet';
  back.setAttribute('role', 'dialog');
  back.setAttribute('aria-label', label);
  const box = document.createElement('div');
  back.appendChild(box);
  const held: { undo: void | (() => void) } = { undo: undefined };
  const esc = listen('keydown', (e) => e.key === 'Escape' && shut());
  function shut() {
    esc();
    if (held.undo) held.undo();
    back.remove();
  }
  back.onclick = (e) => e.target === back && shut();
  held.undo = build(box, shut);
  document.body.appendChild(back);
  return shut;
}
function saveFile(text: string | Blob, name: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(typeof text === 'string' ? new Blob([text], { type }) : text);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
function pickFile(accept: string): Promise<string | null> {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => (i.files?.[0] ? void i.files[0].text().then(resolve, () => resolve(null)) : resolve(null));
    i.click();
  });
}
const copy = (text: string, said: string) => void navigator.clipboard.writeText(text).then(() => toast(said, 'ok'), () => toast('This browser wouldn’t let the page copy', 'error'));
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');

/** Marking cards. One watcher for every extension that marks: it runs when the page has changed, at most three times a second. */
const marks = new Set<() => void>();
let watcher: MutationObserver | null = null;
let due = 0;
const runMarks = () => {
  due = 0;
  marks.forEach((m) => {
    try {
      m();
    } catch {
      /* one extension's trouble isn't the others' */
    }
  });
};
const remark = () => void (due ||= window.setTimeout(runMarks, 320));
function mark(sel: string, attr: string, test: (card: HTMLElement) => string | boolean | null | undefined): () => void {
  const run = () =>
    document.querySelectorAll<HTMLElement>(sel).forEach((c) => {
      const v = test(c);
      const want = v === true ? '' : v || null;
      if (want === null) {
        if (c.hasAttribute(attr)) c.removeAttribute(attr);
      } else if (c.getAttribute(attr) !== want) c.setAttribute(attr, want);
    });
  marks.add(run);
  if (!watcher) {
    watcher = new MutationObserver(remark);
    watcher.observe(document.getElementById('root') || document.body, { childList: true, subtree: true });
    window.addEventListener('hashchange', remark);
  }
  run();
  return () => {
    marks.delete(run);
    document.querySelectorAll(`[${attr}]`).forEach((c) => c.removeAttribute(attr));
    if (!marks.size) {
      watcher?.disconnect();
      watcher = null;
      window.removeEventListener('hashchange', remark);
    }
  };
}
const TCARD = '.tube-card[data-vid]';
const PCARD = '.pin-card[data-pin]';
const titleOfCard = (c: HTMLElement) => (c.querySelector('a[title]')?.getAttribute('title') || c.querySelector('a.line-clamp-2, a[class*="line-clamp"]')?.textContent || '').toLowerCase();
/** CSS that takes a marked card away, and the wrapper it sits in with it. */
const gone = (attr: string) => `[${attr}],div:has(>[${attr}]:only-child),li:has(>[${attr}]:only-child){display:none!important}`;

/* ------------------------------------------------ what is playing ------------------------------------------------ */

/** What the hub last said of the video on the screen. */
let now: HubEvents['tube:info'] | null = null;
const T = () => hub.tube;
const chapterAt = (t: number) => (now ? now.chapters.reduce((at, c, i) => (c[0] <= t + 0.3 ? i : at), -1) : -1);
const first = (t: Track | null) => (t?.artist || '').split(/,|&| feat\.?| ft\.?| x /i)[0].trim();
/** A song began: called with it. */
function onSong(fn: (t: Track) => void): () => void {
  let id = engine.getState().current?.videoId || '';
  return engine.subscribe(() => {
    const cur = engine.getState().current;
    if (!cur || cur.videoId === id) return;
    id = cur.videoId;
    fn(cur);
  });
}
const upcoming = () => {
  const s = engine.getState();
  return s.queue.slice(s.index + 1);
};
interface Play {
  id: string;
  title: string;
  artist: string;
  d: number;
  at: number;
}
const plays = (): Play[] => {
  try {
    return (JSON.parse(localStorage.getItem('plee.plus') || '{}').log || []) as Play[];
  } catch {
    return [];
  }
};
let ac: AudioContext | null = null;
const audio = () => {
  ac ??= new AudioContext();
  void ac.resume();
  return ac;
};
function beep(freq = 880, at = 0, len = 0.18, level = 0.08) {
  const c = audio();
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = freq;
  g.gain.setValueAtTime(level, c.currentTime + at);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + len);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + at);
  o.stop(c.currentTime + at + len + 0.02);
}
/** A link someone copied, as a page of this app: a video, a channel, a picture, a profile. Null for anything else. */
export function linkToPage(text: string): string | null {
  const t = text.trim();
  const v = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(t);
  if (v) {
    const at = /[?&#]t=(\d+)/.exec(t)?.[1];
    return `/tube/watch?v=${v[1]}${at ? `&t=${at}` : ''}`;
  }
  const ch = /youtube\.com\/channel\/(UC[\w-]{22})/.exec(t);
  if (ch) return `/tube/channel/${ch[1]}`;
  const pin = /pinterest\.[a-z.]+\/pin\/(?:[\w-]*--)?(\d{5,24})/.exec(t);
  if (pin) return `/pins/pin/${pin[1]}`;
  const user = /pinterest\.[a-z.]+\/([\w-]{2,40})\/?(?:$|\?)/.exec(t);
  if (user && !/^(pin|search|ideas|today|explore)$/.test(user[1])) return `/pins/user/${user[1]}`;
  return null;
}
const hueOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (l < 0.16) return 'dark';
  if (l > 0.86) return 'light';
  if (max - min < 0.12) return 'grey';
  const h = (max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60;
  return h < 18 || h >= 340 ? 'red' : h < 45 ? 'orange' : h < 70 ? 'yellow' : h < 165 ? 'green' : h < 255 ? 'blue' : h < 290 ? 'purple' : 'pink';
};
const HUES: [string, string][] = [['red', '#e5484d'], ['orange', '#f76b15'], ['yellow', '#f5d90a'], ['green', '#30a46c'], ['blue', '#3e8eff'], ['purple', '#8e4ec6'], ['pink', '#e93d82'], ['grey', '#8b8d98'], ['light', '#f4f4f5'], ['dark', '#18181b']];
/** A row of buttons in the corner, shown on one side of the app only. */
function control(id: string, where: Side, build: (bar: HTMLElement) => void): () => void {
  const bar = document.createElement('div');
  bar.className = 'x-control';
  bar.id = `x-control-${id}`;
  build(bar);
  const show = () => (bar.style.display = side() === where ? '' : 'none');
  show();
  corner().prepend(bar);
  return all(listen('hashchange', show), () => bar.remove());
}
/** A sheet of rules that an extension rewrites as it goes (a filter that is picked, say). */
function liveCss(id: string) {
  const el = document.createElement('style');
  el.id = `x-live-${id}`;
  document.head.appendChild(el);
  return { set: (css: string) => (el.textContent = css), remove: () => el.remove() };
}

/* ------------------------------------------------ the hundred ------------------------------------------------ */

const THUMB = '.tube-card > a.relative';
export const LIST: X[] = [
  /* ---------- Pleetube ---------- */
  {
    id: 'tKeys', side: 'tube', name: 'Keyboard pilot', about: 'Steer a video from the keys: back and on ten seconds, pause, mute, full screen, slower and faster, and the number keys to jump along it.',
    keys: [['J / L', 'Back / on 10 seconds'], ['K', 'Play or pause'], ['M', 'Mute'], ['F', 'Full screen'], [', / .', 'Slower / faster'], ['0–9', 'Jump to that tenth']],
    start: () => {
      const map: Record<string, () => void> = { j: () => T()?.seek(T()!.time() - 10), l: () => T()?.seek(T()!.time() + 10), k: () => T()?.toggle(), m: () => T()?.mute(), f: () => T()?.full(), ',': () => setPrefs({ speed: Math.max(0.25, tube.get().prefs.speed - 0.25) }), '.': () => setPrefs({ speed: Math.min(2, tube.get().prefs.speed + 0.25) }) };
      for (let i = 0; i < 10; i++) map[String(i)] = () => T()?.seek((T()!.duration() * i) / 10);
      return keys('tube', map);
    },
  },
  {
    id: 'tHoldFast', side: 'tube', name: 'Hold for 2×', about: 'Press and hold on a video and it plays at twice the speed for as long as you hold; let go and it is back to the speed it had.',
    start: () => {
      let timer = 0;
      let was = 0;
      const down = (e: PointerEvent) => {
        if (!(e.target as HTMLElement).closest?.('.tube-veil-tap, .tube-player video')) return;
        timer = window.setTimeout(() => {
          was = tube.get().prefs.speed;
          setPrefs({ speed: 2 });
          pill('hold', '2× while you hold');
        }, 450);
      };
      const up = () => {
        clearTimeout(timer);
        if (!was) return;
        setPrefs({ speed: was });
        was = 0;
        pill('hold', null);
        // (The press that ends a hold isn't a press on the video.)
        window.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true });
      };
      return all(listen('pointerdown', down), listen('pointerup', up), listen('pointercancel', up), () => pill('hold', null));
    },
  },
  {
    id: 'tEndsAt', side: 'tube', name: 'Ends at', about: 'Says how long is left at the speed you are watching at, and the time on the clock when the video will end.',
    start: () => all(on('tube:time', ({ t, d }) => {
      if (!d) return;
      const left = (d - t) / tube.get().prefs.speed;
      pill('ends', `${clock(left)} left · ends ${new Date(Date.now() + left * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    }), on('tube:end', () => pill('ends', null)), listen('hashchange', () => !path().startsWith('/tube/watch') && pill('ends', null)), () => pill('ends', null)),
  },
  {
    id: 'tPomodoro', side: 'tube', name: 'Study timer', about: 'After this many minutes of watching, the video pauses and a break is offered; then the count starts again. For lectures and courses.',
    opt: { label: 'Minutes of watching before a break', kind: 'number', def: 25, min: 5, max: 120, unit: 'min' },
    start: () => {
      let secs = 0;
      return on('tube:time', () => {
        if (++secs < Number(opt('tPomodoro')) * 60) return;
        secs = 0;
        T()?.pause();
        chip(`${opt('tPomodoro')} minutes done. Take five, then press play.`, undefined, 20000);
      });
    },
  },
  {
    id: 'tDailyCap', side: 'tube', name: 'Daily budget', about: 'When today’s watching passes the minutes you set, the video pauses once and says so. After that it is your call.',
    opt: { label: 'Minutes a day', kind: 'number', def: 60, min: 10, max: 600, unit: 'min' },
    start: () => {
      let n = 0;
      return on('tube:time', () => {
        if (++n % 30 || data('cap.day', '') === today()) return;
        const secs = tube.get().log.filter((w) => w.at >= startOfDay()).reduce((a, w) => a + w.secs, 0);
        if (secs < Number(opt('tDailyCap')) * 60) return;
        keep('cap.day', today());
        T()?.pause();
        chip(`That is ${Math.round(secs / 60)} minutes of video today: your budget is ${opt('tDailyCap')}.`, undefined, 20000);
      });
    },
  },
  {
    id: 'tBedtime', side: 'tube', name: 'Bedtime', about: 'From the hour you set until five in the morning, Pleetube warms and dims the screen and reminds you once a night what time it is.',
    opt: { label: 'From this hour (24-hour clock)', kind: 'number', def: 23, min: 18, max: 23, unit: 'h' },
    css: ':root[data-x-night][data-app="tube"] #root{filter:brightness(.82) sepia(.28)}',
    start: () => {
      const check = () => {
        const h = new Date().getHours();
        const late = h >= Number(opt('tBedtime')) || h < 5;
        document.documentElement.toggleAttribute('data-x-night', late);
        if (late && side() === 'tube' && data('bed.day', '') !== today()) {
          keep('bed.day', today());
          chip(`It is ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. The videos will be here tomorrow.`);
        }
      };
      check();
      return all(every(60000, check), () => document.documentElement.removeAttribute('data-x-night'));
    },
  },
  {
    id: 'tChapterKeys', side: 'tube', name: 'Chapter keys', about: 'When a video’s description lists chapters, [ goes to the one before and ] to the next.',
    keys: [['[ / ]', 'Chapter before / next chapter']],
    start: () => keys('tube', {
      '[': () => now && T() && T()!.seek(now.chapters[Math.max(0, chapterAt(T()!.time() - 3))]?.[0] ?? 0),
      ']': () => {
        const next = now?.chapters[chapterAt(T()?.time() ?? 0) + 1];
        if (next) T()?.seek(next[0]);
      },
    }),
  },
  {
    id: 'tChapterToast', side: 'tube', name: 'Chapter announcer', about: 'Says the name of each chapter as it begins, so you know where you are without opening the list.',
    start: () => {
      let at = -2;
      return on('tube:time', ({ t }) => {
        const i = chapterAt(t);
        if (i === at || !now) return;
        at = i;
        if (i >= 0) toast(`Chapter ${i + 1} of ${now.chapters.length}: ${now.chapters[i][1]}`, 'info', 3000);
      });
    },
  },
  {
    id: 'tLoopChapter', side: 'tube', name: 'Loop this chapter', about: 'R repeats the chapter you are in until you press R again. For practising a passage or a move.',
    keys: [['R', 'Repeat this chapter / stop repeating']],
    start: () => {
      let loop: [number, number] | null = null;
      return all(keys('tube', {
        r: () => {
          if (loop) return ((loop = null), toast('Chapter loop is off'));
          const i = chapterAt(T()?.time() ?? 0);
          if (!now || i < 0) return toast('This video has no chapters to loop');
          loop = [now.chapters[i][0], now.chapters[i + 1]?.[0] ?? now.duration];
          toast(`Looping “${now.chapters[i][1]}”`, 'ok');
        },
      }), on('tube:time', ({ t }) => loop && t >= loop[1] - 0.6 && T()?.seek(loop[0])), on('tube:info', () => (loop = null)));
    },
  },
  {
    id: 'tBookmarkKey', side: 'tube', name: 'One-key bookmark', about: 'B puts a bookmark at the moment the video is at: it is kept with your notes, marked on the line, and exported with them.',
    keys: [['B', 'Bookmark this moment']],
    start: () => keys('tube', {
      b: () => {
        if (!now || !T()) return;
        const t = Math.floor(T()!.time());
        const ch = now.chapters[chapterAt(t)]?.[1];
        addNote({ video: now.id, title: now.title, channel: now.channel, t, text: ch ? `Bookmark (${ch})` : 'Bookmark' });
        toast(`Bookmarked ${clock(t)}`, 'ok', 2000);
      },
    }),
  },
  {
    id: 'tClipLink', side: 'tube', name: 'Link to this moment', about: 'C copies a link that opens this video at the second it is at now.',
    keys: [['C', 'Copy a link to this moment']],
    start: () => keys('tube', { c: () => now && T() && copy(`${here()}#/tube/watch?v=${now.id}&t=${Math.floor(T()!.time())}`, `Copied a link to ${clock(T()!.time())}`) }),
  },
  {
    id: 'tNextPart', side: 'tube', name: 'Next part, queued', about: 'When a video is “Part 3” or “Episode 12”, looks for the next one from the same channel among the suggestions and puts it in your queue.',
    start: () => on('tube:info', (v) => {
      const m = /\b(part|episode|ep\.?|pt\.?|chapter|lesson|day|#)\s*(\d{1,3})\b/i.exec(v.title);
      if (!m) return;
      const next = new RegExp(`\\b${m[1].replace(/[.#]/g, '\\$&')}\\s*0*${Number(m[2]) + 1}\\b`, 'i');
      const hit = v.related.find((r) => next.test(r.title) && (!r.channelId || r.channelId === v.channelId));
      const full = hit && known(hit.id);
      if (full && queueAdd(full, true)) chip(`Queued the next one: ${full.title}`);
    }),
  },
  {
    id: 'tProgressBars', side: 'tube', name: 'How far you got', about: 'A red line along the foot of a thumbnail shows how much of that video you have watched.',
    css: `${THUMB}::after{content:"";position:absolute;left:0;bottom:0;height:3px;width:var(--x-prog,0);background:#ff1f44}`,
    start: () => all(mark(TCARD, 'data-x-prog', (c) => {
      const at = tube.get().pos[c.dataset.vid!];
      const d = Number(c.dataset.secs);
      if (!at || !d) return null;
      c.style.setProperty('--x-prog', `${Math.min(100, Math.round((at / d) * 100))}%`);
      return true;
    }), () => document.querySelectorAll<HTMLElement>(TCARD).forEach((c) => c.style.removeProperty('--x-prog'))),
  },
  {
    id: 'tDimWatched', side: 'tube', name: 'Dim what you have seen', about: 'Videos in your history are faded in every list, so what is new to you stands out.',
    css: '[data-x-seen]{opacity:.4;transition:opacity .3s}[data-x-seen]:hover{opacity:1}',
    start: () => mark(TCARD, 'data-x-seen', (c) => !path().startsWith('/tube/history') && tube.get().history.some((v) => v.id === c.dataset.vid)),
  },
  {
    id: 'tHideWatched', side: 'tube', name: 'Hide what you have seen', about: 'Videos in your history are left out of every list (except the history itself).',
    css: gone('data-x-seen2'),
    start: () => mark(TCARD, 'data-x-seen2', (c) => !path().startsWith('/tube/history') && !path().startsWith('/tube/watch') && tube.get().history.some((v) => v.id === c.dataset.vid)),
  },
  {
    id: 'tTimeBudget', side: 'tube', name: 'Only short enough', about: 'Hides videos longer than the minutes you have. Ten minutes before the bus: only what fits.',
    opt: { label: 'Longest video to show', kind: 'number', def: 20, min: 1, max: 240, unit: 'min' },
    css: gone('data-x-long'),
    start: () => mark(TCARD, 'data-x-long', (c) => !path().startsWith('/tube/history') && Number(c.dataset.secs) > Number(opt('tTimeBudget')) * 60),
  },
  {
    id: 'tSpoilerShield', side: 'tube', name: 'Spoiler shield', about: 'Videos whose titles have any of your words are left out of every list: a match you haven’t watched, a finale, a name you are tired of.',
    opt: { label: 'Words, with commas between', kind: 'text', def: 'spoiler, ending explained, final score' },
    css: gone('data-x-spoil'),
    start: () => {
      const list = words(String(opt('tSpoilerShield')));
      return mark(TCARD, 'data-x-spoil', (c) => list.some((w) => titleOfCard(c).includes(w)));
    },
  },
  {
    id: 'tRealTime', side: 'tube', name: 'Real length', about: 'When you watch faster or slower than normal, each thumbnail says how long the video will really take you.',
    css: `${THUMB}[data-x-real]::before,.tube-card[data-x-real] > a.relative::before{content:attr(data-x-real);position:absolute;left:.4rem;bottom:.4rem;z-index:1;border-radius:.4rem;background:rgb(0 0 0/.8);padding:.1rem .4rem;font:700 11px ui-monospace,monospace;color:#fff}`,
    start: () => all(mark(TCARD, 'data-x-real', (c) => {
      const sp = tube.get().prefs.speed;
      const d = Number(c.dataset.secs);
      const text = sp !== 1 && d ? `${clock(d / sp)} at ${sp}×` : null;
      const a = c.querySelector(':scope > a.relative');
      if (a && text) a.setAttribute('data-x-real', text);
      else a?.removeAttribute('data-x-real');
      return null;
    }), () => document.querySelectorAll('a[data-x-real]').forEach((a) => a.removeAttribute('data-x-real'))),
  },
  {
    id: 'tFreshness', side: 'tube', name: 'How old is this', about: 'Videos over two years old carry their year beside the title: worth knowing before you follow a tutorial or trust a review.',
    css: '.tube-card[data-x-old] a[class*="line-clamp"]::after{content:var(--x-old);color:#ffb020;font-weight:800;white-space:nowrap}',
    start: () => all(mark(TCARD, 'data-x-old', (c) => {
      const at = Number(c.dataset.at);
      if (!at || Date.now() - at < 2 * 365 * 86400000) return null;
      // (The words are handed to the stylesheet through the card, which the title inherits from.)
      c.style.setProperty('--x-old', `" · from ${new Date(at).getFullYear()}"`);
      return true;
    }), () => document.querySelectorAll<HTMLElement>(TCARD).forEach((c) => c.style.removeProperty('--x-old'))),
  },
  { id: 'tNoMetrics', side: 'tube', name: 'No numbers', about: 'Takes away view counts, like counts and the rest, so that you pick a video for what it is and not for how many picked it before you.', css: '.tube-card .text-faint,[role=group][aria-label=Rating] span,.tube-watch h1 + p > span:not(.font-bold){display:none!important}' },
  { id: 'tTheatre', side: 'tube', name: 'Theatre', about: 'On a wide screen the video takes the whole width of the page, and the suggestions go beneath it.', css: '@media(min-width:1024px){.tube-watch > .grid{grid-template-columns:minmax(0,1fr)!important}}' },
  { id: 'tLightsOut', side: 'tube', name: 'Lights out', about: 'The colours behind a video are put out: the page around it is black.', css: '.tube-ambient{background:#000!important}' },
  { id: 'tStickyPlayer', side: 'tube', name: 'Video stays put', about: 'On a phone, the video stays at the top of the screen while you scroll down to the comments, the notes and the transcript.', css: '@media(max-width:1023px){.tube-watch .tube-player{position:sticky;top:.35rem;z-index:30}}' },
  {
    id: 'tTabTimer', side: 'tube', name: 'Time left in the tab', about: 'The browser tab’s title counts down what is left of the video, so you can see it from another tab.',
    start: () => {
      const was = document.title;
      return all(on('tube:time', ({ t, d }) => d && (document.title = `−${clock((d - t) / tube.get().prefs.speed)} · ${now?.title || 'Pleetube'}`)), on('tube:end', () => (document.title = was)), () => (document.title = was));
    },
  },
  {
    id: 'tMediaKeys', side: 'tube', name: 'Media keys', about: 'The play, pause and skip keys of your keyboard or headset steer the video, and the lock screen shows what it is, where the browser allows it.',
    start: () => on('tube:play', (v) => {
      const ms = navigator.mediaSession;
      if (!ms) return;
      ms.metadata = new MediaMetadata({ title: v.title, artist: v.channel, artwork: [{ src: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }] });
      const set = (a: MediaSessionAction, fn: () => void) => {
        try {
          ms.setActionHandler(a, fn);
        } catch {
          /* this browser has no such key */
        }
      };
      set('play', () => T()?.toggle());
      set('pause', () => T()?.pause());
      set('seekbackward', () => T()?.seek(T()!.time() - 10));
      set('seekforward', () => T()?.seek(T()!.time() + 10));
      set('nexttrack', () => tube.get().queue[0] && go(`/tube/watch?v=${tube.get().queue[0].id}`));
    }),
  },
  {
    id: 'tSpeedByChannel', side: 'tube', name: 'A speed for each channel', about: 'Remembers the speed you watch each channel at (the slow talker at 1.5×, the music at 1×) and sets it when one of their videos starts.',
    start: () => {
      let who = '';
      return all(on('tube:play', (v) => {
        who = v.channel;
        const sp = data<Record<string, number>>('speeds', {})[who];
        if (sp && sp !== tube.get().prefs.speed) setPrefs({ speed: sp });
      }), tube.subscribe(() => {
        const sp = tube.get().prefs.speed;
        const all2 = data<Record<string, number>>('speeds', {});
        if (who && path().startsWith('/tube/watch') && all2[who] !== sp) keep('speeds', { ...all2, [who]: sp });
      }));
    },
  },
  {
    id: 'tResumeMusic', side: 'tube', name: 'Music comes back', about: 'If music was playing when you started a video, it starts again by itself when the video ends.',
    start: () => {
      let last = 0;
      let was = false;
      return all(engine.subscribe(() => engine.getState().playing && (last = Date.now())), on('tube:play', () => (was = was || Date.now() - last < 3000)), on('tube:end', () => {
        if (was && !engine.getState().playing && engine.getState().current) engine.toggle();
        was = false;
      }));
    },
  },
  {
    id: 'tShortestFirst', side: 'tube', name: 'Queue: shortest first', about: 'Keeps your queue in order of length, shortest first, so the quick ones are out of the way before the long one.',
    start: () => {
      const sort = () => {
        const q = tube.get().queue;
        const s = [...q].sort((a, b) => (a.duration || 1e9) - (b.duration || 1e9));
        if (s.some((v, i) => v.id !== q[i].id)) tube.set({ queue: s });
      };
      sort();
      return tube.subscribe(sort);
    },
  },
  {
    id: 'tIncognito', side: 'tube', name: 'Off the record', about: 'While this is on, what you watch isn’t put in your history, isn’t counted in your recap, and doesn’t shape what is suggested.',
    start: () => on('tube:play', (v) => {
      const t = tube.get();
      tube.set({ history: t.history.filter((h) => h.id !== v.id), log: t.log[0]?.id === v.id ? t.log.slice(1) : t.log });
    }),
  },
  {
    id: 'tDislikeGuard', side: 'tube', name: 'Heads-up on disliked videos', about: 'When a video starts and more than three in ten of its ratings are dislikes, says so: handy before a tutorial wastes your evening.',
    start: () => {
      let told = '';
      return on('tube:play', (v) => {
        if (told === v.id) return;
        told = v.id;
        void dislikes(v.id).then((d) => {
          const share = d && d.likes + d.dislikes > 50 ? d.dislikes / (d.likes + d.dislikes) : 0;
          if (share > 0.3) chip(`Heads-up: about ${Math.round(share * 100)}% of this video’s ratings are dislikes.`, undefined, 12000);
        });
      });
    },
  },
  {
    id: 'tOpmlOut', side: 'tube', name: 'Subscriptions as OPML', about: 'Saves your subscriptions as an OPML file, which any feed reader takes: your channels aren’t locked in here.',
    actions: [{ label: 'Save the OPML file', run: () => {
      const subs = tube.get().subs;
      if (!subs.length) return toast('You have no subscriptions yet');
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      saveFile(`<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>Pleetube subscriptions</title></head><body>\n${subs.map((c) => `<outline type="rss" text="${esc(c.name)}" title="${esc(c.name)}" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}"/>`).join('\n')}\n</body></opml>\n`, 'pleetube-subscriptions.opml', 'text/xml');
    } }],
  },
  {
    id: 'tSubsIn', side: 'tube', name: 'Bring your subscriptions', about: 'Reads a subscriptions file from somewhere else (OPML, a Google Takeout “subscriptions.csv”, or a NewPipe or FreeTube export) and subscribes you to those channels here.',
    actions: [{ label: 'Choose a file', run: () => void pickFile('.opml,.xml,.csv,.json,.db,.txt').then((text) => {
      if (!text) return;
      const found = new Map<string, string>();
      for (const m of text.matchAll(/(?:text|title)="([^"]*)"[^>]*channel_id=(UC[\w-]{22})/g)) found.set(m[2], m[1].replace(/&amp;/g, '&'));
      for (const m of text.matchAll(/^(UC[\w-]{22}),[^,\n]*,(.*)$/gm)) found.set(m[1], m[2].trim());
      for (const m of text.matchAll(/channel\/(UC[\w-]{22})"\s*,\s*"name"\s*:\s*"([^"]*)"/g)) found.set(m[1], m[2]);
      for (const m of text.matchAll(/"id"\s*:\s*"(UC[\w-]{22})"\s*,\s*"name"\s*:\s*"([^"]*)"/g)) found.set(m[1], m[2]);
      for (const m of text.matchAll(/(UC[\w-]{22})/g)) if (!found.has(m[1])) found.set(m[1], 'A channel');
      const had = new Set(tube.get().subs.map((c) => c.id));
      const add: Sub[] = [...found].filter(([id]) => !had.has(id)).map(([id, name]) => ({ id, name, avatar: '' }));
      if (!found.size) return toast('No channels were found in that file', 'error');
      tube.set({ subs: [...add, ...tube.get().subs].slice(0, 300) });
      toast(`${add.length} channels added${found.size - add.length ? `; ${found.size - add.length} you already had` : ''}`, 'ok', 5000);
    }) }],
  },
  {
    id: 'tHistoryCsv', side: 'tube', name: 'History as a spreadsheet', about: 'Saves everything you have watched this year as a CSV file: when, what, whose, and for how many minutes.',
    actions: [{ label: 'Save the CSV', run: () => (tube.get().log.length ? saveFile(csv([['When', 'Title', 'Channel', 'Minutes', 'Video'], ...tube.get().log.map((w) => [new Date(w.at).toISOString(), w.title, w.channel, (w.secs / 60).toFixed(1), w.id])]), 'pleetube-history.csv', 'text/csv') : toast('Nothing has been watched yet')) }],
  },
  {
    id: 'tRoulette', side: 'tube', name: 'Rewatch roulette', about: 'Opens one video at random from what you liked and what you put in playlists. For when you can’t choose.',
    actions: [{ label: 'Spin', run: () => {
      const pool = [...tube.get().likes, ...tube.get().playlists.flatMap((l) => l.videos)];
      if (!pool.length) return toast('Like a video or make a playlist first');
      go(`/tube/watch?v=${pool[Math.floor(Math.random() * pool.length)].id}`);
    } }],
  },
  {
    id: 'tWheelSeek', side: 'tube', name: 'Scroll to seek', about: 'Hold Shift and turn the mouse wheel over a video to move through it five seconds at a time.',
    start: () => listen('wheel', (e) => {
      if (!e.shiftKey || !T() || !(e.target as HTMLElement).closest?.('.tube-player')) return;
      e.preventDefault();
      T()!.seek(T()!.time() + ((e.deltaY || e.deltaX) > 0 ? 5 : -5));
    }, { passive: false }),
  },
  {
    id: 'tNewDot', side: 'tube', name: 'New since you were last here', about: 'Videos uploaded since your last visit carry a red dot before their title.',
    css: '.tube-card[data-x-new] a[class*="line-clamp"]::before{content:"● ";color:#ff1f44}',
    start: () => {
      const last = data('visit.before', 0);
      const t = window.setTimeout(() => keep('visit.before', Date.now()), 60000);
      return all(mark(TCARD, 'data-x-new', (c) => !!last && Number(c.dataset.at) > last), () => clearTimeout(t));
    },
  },
  { id: 'tDenseGrid', side: 'tube', name: 'More on the screen', about: 'Video grids get smaller cards and more columns: more to choose from without scrolling.', css: 'main div:has(> .tube-card):not(.flex){grid-template-columns:repeat(auto-fill,minmax(170px,1fr))!important;gap:.9rem .7rem!important}main div:has(> .tube-card) .tube-card .h-9.w-9{display:none}' },
  {
    id: 'tHoverPreview', side: 'tube', name: 'Peek before you press', about: 'Rest the pointer on a thumbnail and it steps through three frames from the video itself: a look at what is really in it.',
    start: () => {
      let img: HTMLImageElement | null = null;
      let was = '';
      let timer = 0;
      const stop = () => {
        clearInterval(timer);
        if (img) img.src = was;
        img = null;
      };
      return all(listen('pointerover', (e) => {
        const a = (e.target as HTMLElement).closest?.(`${TCARD} > a.relative`);
        const el = a?.querySelector('img');
        if (!a || !el || el === img || e.pointerType !== 'mouse') return;
        stop();
        img = el;
        was = el.src;
        const id = (a.parentElement as HTMLElement).dataset.vid;
        let n = 0;
        timer = window.setInterval(() => img && (img.src = `https://i.ytimg.com/vi/${id}/hq${(n++ % 3) + 1}.jpg`), 850);
      }), listen('pointerout', (e) => img && !(e.relatedTarget as HTMLElement | null)?.closest?.('a.relative')?.contains(img) && stop()), stop);
    },
  },
  {
    id: 'tCite', side: 'tube', name: 'Cite this video', about: 'Y copies a citation for the video at the moment it is at: title, channel, date and a link that opens there. For notes, essays and arguments.',
    keys: [['Y', 'Copy a citation']],
    start: () => keys('tube', { y: () => now && copy(`${now.title}. ${now.channel}${now.date ? `, ${now.date}` : ''}. ${here()}#/tube/watch?v=${now.id}&t=${Math.floor(T()?.time() ?? 0)} (at ${clock(T()?.time() ?? 0)})`, 'Citation copied') }),
  },
  {
    id: 'tQueuePage', side: 'tube', name: 'Queue the whole page', about: 'Puts every video on the page you are looking at into your queue, in order: a channel’s uploads, a search, a playlist. Then press play once.',
    actions: [{ label: 'Queue what is on this page', run: () => {
      if (side() !== 'tube') return (go('/tube'), toast('Open a page of videos in Pleetube, then press this'));
      const list = [...document.querySelectorAll<HTMLElement>(TCARD)].map((c) => known(c.dataset.vid!)).filter((v) => v && !v.short).slice(0, 40);
      const n = list.filter((v) => queueAdd(v!)).length;
      toast(n ? `${n} videos added to the queue` : 'There was nothing new on this page to queue', n ? 'ok' : 'info');
    } }],
  },

  /* ---------- Pleeterest ---------- */
  {
    id: 'pColour', side: 'pins', name: 'Colour filter', about: 'A row of colours in the corner: press one and only pictures that are mostly that colour stay. For building a board in one palette.',
    start: () => {
      const live = liveCss('colour');
      let picked = '';
      const undo = control('colour', 'pins', (bar) => HUES.forEach(([name, hex]) => {
        const b = document.createElement('button');
        b.title = b.ariaLabel = `Only ${name} pictures`;
        b.style.background = hex;
        b.onclick = () => {
          picked = picked === name ? '' : name;
          bar.querySelectorAll('button').forEach((x) => x.toggleAttribute('data-on', x === b && !!picked));
          live.set(picked ? `${PCARD}:not([data-x-hue="${picked}"]){display:none}` : '');
        };
        bar.appendChild(b);
      }));
      return all(undo, mark(PCARD, 'data-x-hue', (c) => (/^#[0-9a-f]{6}$/i.test(c.dataset.color || '') ? hueOf(c.dataset.color!) : null)), live.remove);
    },
  },
  {
    id: 'pShape', side: 'pins', name: 'Shape filter', about: 'A button in the corner that goes round: every shape, only tall pictures (phone wallpapers), only wide (desktops), only square.',
    start: () => {
      const live = liveCss('shape');
      const order = ['', 'tall', 'wide', 'square'];
      let at = 0;
      return all(control('shape', 'pins', (bar) => {
        const b = document.createElement('button');
        b.className = 'x-text';
        b.textContent = 'Every shape';
        b.onclick = () => {
          at = (at + 1) % order.length;
          b.textContent = order[at] ? `Only ${order[at]}` : 'Every shape';
          live.set(order[at] ? `${PCARD}:not([data-shape="${order[at]}"]){display:none}` : '');
        };
        bar.appendChild(b);
      }), live.remove);
    },
  },
  { id: 'pJustPictures', side: 'pins', name: 'Just the pictures', about: 'Titles and names go: the wall is pictures and nothing else, as a mood board should be.', css: '.pin-card > a{display:none!important}.pin-card{margin-bottom:.75rem}' },
  { id: 'pDense', side: 'pins', name: 'Dense wall', about: 'More, smaller columns: three on a phone, up to eight on a wide screen. For scanning a lot quickly.', css: '.pin-wall{columns:3!important;column-gap:.45rem!important}@media(min-width:640px){.pin-wall{columns:5!important}}@media(min-width:1100px){.pin-wall{columns:7!important}}@media(min-width:1700px){.pin-wall{columns:8!important}}.pin-card{margin-bottom:.45rem}.pin-card > a{font-size:11px!important}' },
  { id: 'pGallery', side: 'pins', name: 'Gallery', about: 'Fewer, larger pictures: one column on a phone, two or three on a wide screen. For looking properly.', css: '.pin-wall{columns:1!important}@media(min-width:640px){.pin-wall{columns:2!important}}@media(min-width:1280px){.pin-wall{columns:3!important}}' },
  { id: 'pSquare', side: 'pins', name: 'Tidy squares', about: 'Every picture is cropped to a square, so the wall is an even grid.', css: '.pin-pic{aspect-ratio:1/1!important}' },
  { id: 'pMono', side: 'pins', name: 'Black and white until you point', about: 'The wall is in black and white; a picture is in colour while the pointer or a finger is on it. Composition first, colour second.', css: '.pin-pic img{filter:grayscale(1);transition:filter .45s}.pin-pic:hover img,.pin-pic:active img{filter:none}' },
  {
    id: 'pSlideshow', side: 'pins', name: 'Slideshow', about: 'Plays the pictures on the page one after another on the whole screen, five seconds each. Arrows go back and on; Escape ends it.',
    keys: [['S', 'Start the slideshow (on a Pleeterest page)']],
    start: () => {
      const run = () => {
        const list = [...document.querySelectorAll<HTMLImageElement>(`${PCARD} .pin-pic img`)].map((i) => i.src.replace(/\/(236x|474x|564x)\//, '/736x/'));
        if (!list.length) return toast('There are no pictures on this page to show');
        sheet('Slideshow', (box, shut) => {
          box.className = 'x-slides';
          const img = document.createElement('img');
          img.referrerPolicy = 'no-referrer';
          box.appendChild(img);
          let i = -1;
          const step = (d: number) => (img.src = list[(i = (i + d + list.length) % list.length)]);
          step(1);
          const t = window.setInterval(() => step(1), 5000);
          box.onclick = shut;
          return all(listen('keydown', (e) => (e.key === 'ArrowRight' ? step(1) : e.key === 'ArrowLeft' ? step(-1) : 0)), () => clearInterval(t));
        });
      };
      runSlides = run;
      return keys('pins', { s: run });
    },
    actions: [{ label: 'Start', run: () => (side() === 'pins' ? runSlides() : (go('/pins'), toast('Open a wall of pictures, then press S'))) }],
  },
  {
    id: 'pArrows', side: 'pins', name: 'Arrow through the wall', about: 'On a picture’s page, the left and right arrow keys go to the picture before and after it in the wall you came from.',
    keys: [['← / →', 'The picture before / after']],
    start: () => all(listen('click', (e) => {
      if ((e.target as HTMLElement).closest?.(`${PCARD} a`)) sessionStorage.setItem('x.pins.order', [...document.querySelectorAll<HTMLElement>(PCARD)].map((c) => c.dataset.pin).join(','));
    }, { capture: true }), keys('pins', Object.fromEntries((['ArrowLeft', 'ArrowRight'] as const).map((k) => [k, () => {
      const id = /^\/pins\/pin\/(\d+)/.exec(path())?.[1];
      const order = (sessionStorage.getItem('x.pins.order') || '').split(',');
      const next = id && order[order.indexOf(id) + (k === 'ArrowRight' ? 1 : -1)];
      if (next && order.includes(id)) go(`/pins/pin/${next}`);
    }])))),
  },
  {
    id: 'pHoverKeys', side: 'pins', name: 'Point and press', about: 'With the pointer on a picture: S saves it, L likes it, D downloads it. No opening, no aiming at small buttons.',
    keys: [['S / L / D', 'Save, like or download the picture under the pointer']],
    start: () => {
      let card: HTMLElement | null = null;
      const press = (label: RegExp) => () => [...(card?.querySelectorAll<HTMLButtonElement>('.pin-actions button') || [])].find((b) => label.test(b.getAttribute('aria-label') || ''))?.click();
      return all(listen('pointerover', (e) => (card = (e.target as HTMLElement).closest?.(PCARD) || null)), keys('pins', { l: press(/^(Like|Take the like back)$/), d: press(/^Download$/), s: (e) => (card ? press(/^(Save|Take out of Saved)$/)() : void e) }));
    },
  },
  {
    id: 'pAutoBoard', side: 'pins', name: 'Saves sort themselves', about: 'When you save a picture it is also put on a board of yours named after its topic (Food, Travel…), so Saved never becomes a heap.',
    start: () => on('pin:save', ({ id, topic }) => {
      const p = knownPin(id);
      const name = topic || 'Unsorted';
      if (p && !pinStore.get().boards.find((b) => b.name === name)?.pins.some((x) => x.id === id)) toBoard(name, p);
    }),
  },
  {
    id: 'pHex', side: 'pins', name: 'Palette of a picture', about: 'Opening a picture reads its main colours and offers them as hex codes; press and they are copied. For designers and decorators.',
    start: () => on('pin:open', ({ image }) => void extractPalette(image).then((p) => {
      const hex = [...new Set(p)].filter((c) => /^#[0-9a-f]{6}$/i.test(c));
      if (hex.length) chip(`Palette: ${hex.join('  ')} · press to copy`, () => copy(hex.join(', '), 'Palette copied'), 12000);
    })),
  },
  {
    id: 'pWallpaper', side: 'pins', name: 'Would it fit my screen', about: 'Opening a picture says whether its shape suits this screen as a wallpaper, and whether it is large enough to look sharp.',
    start: () => on('pin:open', ({ w, h }) => {
      const sw = Math.round(window.screen.width * devicePixelRatio);
      const sh = Math.round(window.screen.height * devicePixelRatio);
      const fit = Math.abs(h / w - sh / sw) < 0.18;
      const big = Math.max(w, 736) * (h / w) >= sh * 0.7;
      chip(fit ? `Fits this screen’s shape${big ? '' : `, but it is small for ${sw}×${sh}: it would look soft`}` : `Not this screen’s shape: it would be cropped ${h / w > sh / sw ? 'top and bottom' : 'at the sides'}`, undefined, 7000);
    }),
  },
  { id: 'pSourceBadge', side: 'pins', name: 'Where it is from', about: 'Each picture carries the site it came from in its corner, so you can tell a shop from a blog from a museum at a glance.', css: `.pin-pic[data-domain]::before{content:attr(data-domain);position:absolute;left:.4rem;top:.4rem;z-index:1;max-width:80%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:99px;background:rgb(0 0 0/.6);padding:.1rem .5rem;font:700 10px/1.5 inherit;color:#fff}` },
  { id: 'pSavesBadge', side: 'pins', name: 'How loved it is', about: 'Each picture shows how many times it has been saved on Pinterest.', css: `.pin-pic[data-saves]::after{content:"♥ " attr(data-saves);position:absolute;right:.4rem;top:.4rem;z-index:1;border-radius:99px;background:rgb(0 0 0/.6);padding:.1rem .5rem;font:700 10px/1.5 inherit;color:#fff}` },
  {
    id: 'pFreshEyes', side: 'pins', name: 'Fresh eyes', about: 'Pictures you have already opened are left out of the walls, so each visit shows you what you haven’t looked at.',
    css: gone('data-x-pseen'),
    start: () => mark(PCARD, 'data-x-pseen', (c) => /^\/pins(\?|$)/.test(path()) && pinStore.get().taste.seen.includes(c.dataset.pin!)),
  },
  {
    id: 'pMarkMine', side: 'pins', name: 'Ring what is yours', about: 'Pictures you have saved or liked wear a ring wherever they turn up, so you don’t save the same one twice.',
    css: '[data-x-mine] .pin-pic{box-shadow:0 0 0 3px var(--color-accent)}',
    start: () => mark(PCARD, 'data-x-mine', (c) => !/^\/pins\/(saved|boards)/.test(path()) && [...pinStore.get().saves, ...pinStore.get().likes].some((p) => p.id === c.dataset.pin)),
  },
  {
    id: 'pMoodboard', side: 'pins', name: 'Mood board as one picture', about: 'Lays your twelve newest saved pictures out as one image and saves it: something to send a client, a tattooist, a builder.',
    actions: [{ label: 'Make the picture', run: () => void (async () => {
      const list = pinStore.get().saves.slice(0, 12);
      if (list.length < 2) return toast('Save a few pictures first');
      toast('Making the mood board…');
      try {
        const imgs = await Promise.all(list.map((p) => new Promise<HTMLImageElement>((ok, no) => {
          const i = new Image();
          i.crossOrigin = 'anonymous';
          i.referrerPolicy = 'no-referrer';
          i.onload = () => ok(i);
          i.onerror = no;
          i.src = p.large;
        })));
        const cols = imgs.length < 4 ? imgs.length : imgs.length < 9 ? 3 : 4;
        const cell = 420;
        const cv = document.createElement('canvas');
        cv.width = cols * cell;
        cv.height = Math.ceil(imgs.length / cols) * cell;
        const c = cv.getContext('2d')!;
        c.fillStyle = '#111';
        c.fillRect(0, 0, cv.width, cv.height);
        imgs.forEach((im, k) => {
          const s = Math.min(im.naturalWidth, im.naturalHeight);
          c.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, (k % cols) * cell + 6, Math.floor(k / cols) * cell + 6, cell - 12, cell - 12);
        });
        cv.toBlob((b) => (b ? (saveFile(b, 'pleeterest-moodboard.png'), toast('Saved to your downloads', 'ok')) : toast('The picture couldn’t be made', 'error')), 'image/png');
      } catch {
        toast('The pictures couldn’t be read to make the board', 'error');
      }
    })() }],
  },
  {
    id: 'pSavedList', side: 'pins', name: 'Saved pictures as a list', about: 'Saves your saved pictures as a Markdown file: each with its picture, title, source and link. Paste it into a document or Notion.',
    actions: [{ label: 'Save the list', run: () => (pinStore.get().saves.length ? saveFile(`# Saved on Pleeterest\n\n${pinStore.get().saves.map((p) => `## ${p.title || 'Untitled'}\n![](${p.large})\n${p.by ? `By ${p.by}. ` : ''}${p.link ? `[Source](${p.link}) · ` : ''}[On Pinterest](https://www.pinterest.com/pin/${p.id}/)\n`).join('\n')}`, 'pleeterest-saved.md', 'text/markdown') : toast('Nothing is saved yet')) }],
  },
  {
    id: 'pMute', side: 'pins', name: 'Mute profiles', about: 'Pictures from the profiles you name are left out of every wall.',
    opt: { label: 'Profile names, with commas between', kind: 'text', def: '' },
    css: gone('data-x-muted'),
    start: () => {
      const list = words(String(opt('pMute')));
      return mark(PCARD, 'data-x-muted', (c) => list.includes((c.dataset.user || '').toLowerCase()));
    },
  },
  {
    id: 'pWordShield', side: 'pins', name: 'Word shield', about: 'Pictures whose titles have any of your words are left out: “sponsored”, “giveaway”, a trend you are done with.',
    opt: { label: 'Words, with commas between', kind: 'text', def: 'giveaway, promo code, sale' },
    css: gone('data-x-pword'),
    start: () => {
      const list = words(String(opt('pWordShield')));
      return mark(PCARD, 'data-x-pword', (c) => list.some((w) => titleOfCard(c).includes(w)));
    },
  },
  { id: 'pLoupe', side: 'pins', name: 'Loupe', about: 'Rest the pointer on a picture and it grows in place, uncropped, over its neighbours. A closer look without leaving the wall.', css: '@media(hover:hover) and (pointer:fine){.pin-card{content-visibility:visible}.pin-pic:hover{overflow:visible;z-index:20}.pin-pic:hover img{transform:scale(1.45)!important;border-radius:1rem;box-shadow:0 20px 60px rgb(0 0 0/.6)}.pin-pic:hover .pin-actions{display:none}}' },
  {
    id: 'pSurprise', side: 'pins', name: 'Surprise me', about: 'Opens one picture at random: from the wall on the screen, or failing that from what you have saved.',
    actions: [{ label: 'Open one', run: () => {
      const ids = [...document.querySelectorAll<HTMLElement>(PCARD)].map((c) => c.dataset.pin!);
      const pool = ids.length ? ids : pinStore.get().saves.map((p) => p.id);
      go(pool.length ? `/pins/pin/${pool[Math.floor(Math.random() * pool.length)]}` : '/pins');
    } }],
  },
  {
    id: 'pInspoTimer', side: 'pins', name: 'Go and make it', about: 'After this many minutes of looking at pictures in one sitting, a nudge: you have enough ideas, go and make the thing.',
    opt: { label: 'Minutes of looking', kind: 'number', def: 15, min: 5, max: 120, unit: 'min' },
    start: () => {
      let half = 0;
      return every(30000, () => {
        if (side() !== 'pins' || document.hidden) return;
        if (++half === Number(opt('pInspoTimer')) * 2) chip(`${opt('pInspoTimer')} minutes of ideas. Enough to start: go and make it.`, undefined, 15000);
      });
    },
  },
  {
    id: 'pDaily', side: 'pins', name: 'Picture of the day', about: 'Once a day, the first time you come to Pleeterest, one picture is picked for you from the topics you look at most.',
    start: () => {
      const check = () => {
        if (side() !== 'pins' || data('pin.day', '') === today()) return;
        keep('pin.day', today());
        void pinFeed().then((f) => {
          const p = suggest(f.pins, 1).pins[0] || f.pins[Math.floor(Math.random() * f.pins.length)];
          if (p) chip(`Picture of the day: ${p.title || `from ${p.by}`}`, () => go(`/pins/pin/${p.id}`), 14000);
        }, () => {});
      };
      check();
      return listen('hashchange', check);
    },
  },

  /* ---------- Plee (music) ---------- */
  {
    id: 'mTabTitle', side: 'plee', name: 'Song in the tab', about: 'The browser tab’s title is the song that is playing and who it is by, so you can read it from another tab.',
    start: () => {
      const was = document.title;
      const set = () => {
        const s = engine.getState();
        document.title = s.current && s.playing ? `▶ ${s.current.title} · ${s.current.artist}` : was;
      };
      set();
      return all(engine.subscribe(set), () => (document.title = was));
    },
  },
  {
    id: 'mArtistSpacing', side: 'plee', name: 'Not the same artist twice running', about: 'When the next song in the queue is by the artist you are hearing now, another song is moved in between.',
    start: () => onSong((t) => {
      const up = upcoming();
      const who = first(t).toLowerCase();
      if (up.length < 2 || !who || first(up[0]).toLowerCase() !== who) return;
      const j = up.findIndex((x) => first(x).toLowerCase() !== who);
      if (j > 0) engine.replaceUpcoming([up[j], ...up.slice(0, j), ...up.slice(j + 1)]);
    }),
  },
  {
    id: 'mEarBreak', side: 'plee', name: 'Ear break', about: 'After an hour of music without five quiet minutes, a reminder to give your ears a rest.',
    start: () => {
      let loud = 0;
      let quiet = 0;
      return every(60000, () => {
        if (engine.getState().playing) {
          quiet = 0;
          if (++loud === 60) {
            loud = 0;
            chip('An hour of music without a pause. Five quiet minutes would do your ears good.', undefined, 15000);
          }
        } else if (++quiet >= 5) loud = 0;
      });
    },
  },
  {
    id: 'mLoudGuard', side: 'plee', name: 'Volume ceiling', about: 'The volume can’t be taken above the level you set. For headphones, and for whoever else uses this device.',
    opt: { label: 'Highest volume', kind: 'number', def: 70, min: 20, max: 100, unit: '%' },
    start: () => {
      const cap = () => engine.getState().volume > Number(opt('mLoudGuard')) / 100 + 0.001 && engine.setVolume(Number(opt('mLoudGuard')) / 100);
      cap();
      return engine.subscribe(cap);
    },
  },
  {
    id: 'mSkipNudge', side: 'plee', name: 'Stuck skipping', about: 'Five songs skipped within seconds of starting, one after another: Plee notices, and offers to take you somewhere else.',
    start: () => {
      let began = Date.now();
      let run = 0;
      return onSong(() => {
        run = Date.now() - began < 15000 ? run + 1 : 0;
        began = Date.now();
        if (run === 5) {
          run = 0;
          chip('Five skips in a row. Nothing here is landing: search for something else?', () => go('/search'));
        }
      });
    },
  },
  {
    id: 'mLastSong', side: 'plee', name: 'Last song', about: 'Shift+L, or the button here: the music stops at the end of the song that is playing. For “one more and then I go”.',
    keys: [['Shift + L', 'Stop at the end of this song']],
    start: () => keys('all', { L: (e) => e.shiftKey && (engine.setSleep('track'), toast('The music will stop when this song ends', 'ok')) }),
    actions: [{ label: 'Stop after this song', run: () => (engine.setSleep('track'), toast('The music will stop when this song ends', 'ok')) }],
  },
  {
    id: 'mIdleStop', side: 'plee', name: 'Still there?', about: 'When nothing has been touched for this many hours, the music pauses: no playing to an empty room all night.',
    opt: { label: 'Hours without a touch', kind: 'number', def: 2, min: 1, max: 12, unit: 'h' },
    start: () => {
      let last = Date.now();
      const touch = () => (last = Date.now());
      return all(listen('pointerdown', touch, { passive: true }), listen('keydown', touch), every(60000, () => {
        if (!engine.getState().playing || Date.now() - last < Number(opt('mIdleStop')) * 3600000) return;
        engine.pause();
        last = Date.now();
        chip(`Paused: nothing was touched for ${opt('mIdleStop')} hours.`, undefined, 3600000);
      }));
    },
  },
  {
    id: 'mCommuteFit', side: 'plee', name: 'Fit the journey', about: 'Cuts the queue to the songs that fit in the minutes you have, so the music ends when the journey does.',
    opt: { label: 'Minutes you have', kind: 'number', def: 30, min: 5, max: 300, unit: 'min' },
    actions: [{ label: 'Trim the queue to fit', run: () => {
      let left = Number(opt('mCommuteFit')) * 60;
      const fit = upcoming().filter((t) => (t.duration || 210) <= left && ((left -= t.duration || 210), true));
      if (!upcoming().length) return toast('There is nothing coming up to trim');
      engine.replaceUpcoming(fit);
      toast(`${fit.length} songs coming up: ${Math.round((Number(opt('mCommuteFit')) * 60 - left) / 60)} minutes`, 'ok');
    } }],
  },
  {
    id: 'mOnePerArtist', side: 'plee', name: 'One song each', about: 'Keeps only the first song by each artist in what is coming up: a taste of everyone instead of an album of one.',
    actions: [{ label: 'Thin out the queue', run: () => {
      const seen = new Set<string>([first(engine.getState().current).toLowerCase()]);
      const up = upcoming();
      const kept = up.filter((t) => !seen.has(first(t).toLowerCase()) && seen.add(first(t).toLowerCase()));
      if (kept.length === up.length) return toast('Every song coming up is by someone different already');
      engine.replaceUpcoming(kept);
      toast(`${up.length - kept.length} songs taken out; ${kept.length} left`, 'ok');
    } }],
  },
  {
    id: 'mSnapshot', side: 'plee', name: 'Queue, kept for later', about: 'Puts the queue as it stands to one side, and brings it back when you want it: lend the speaker to a friend and get your evening back after.',
    actions: [
      { label: 'Keep this queue', run: () => {
        const s = engine.getState();
        if (!s.current) return toast('Nothing is playing');
        keep('snapshot', s.queue.slice(s.index, s.index + 200));
        toast(`Kept: ${Math.min(200, s.queue.length - s.index)} songs, from “${s.current.title}”`, 'ok');
      } },
      { label: 'Bring it back', run: () => {
        const q = data<Track[]>('snapshot', []);
        if (q.length) engine.playQueue(q, 0);
        else toast('No queue has been kept yet');
      } },
    ],
  },
  {
    id: 'mTalkingDj', side: 'plee', name: 'Says what is playing', about: 'As each song starts, a voice says its name and who it is by, with the music turned down under it. For driving, cooking, or not looking.',
    start: () => all(onSong((t) => {
      if (!('speechSynthesis' in window)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`${t.title.replace(/\(.*?\)|\[.*?\]/g, '')}, by ${first(t)}`);
      u.volume = 0.9;
      u.onend = u.onerror = () => engine.duckTo(1, 700);
      window.setTimeout(() => {
        engine.duckTo(0.3, 300);
        speechSynthesis.speak(u);
      }, 900);
    }), () => ('speechSynthesis' in window && speechSynthesis.cancel(), engine.duckTo(1, 300))),
  },
  {
    id: 'mHourChime', side: 'plee', name: 'On the hour', about: 'While music plays, two soft notes mark each hour and the time is shown. Time passes differently with headphones on.',
    start: () => {
      let hour = new Date().getHours();
      return every(20000, () => {
        const h = new Date().getHours();
        if (h === hour) return;
        hour = h;
        if (!engine.getState().playing) return;
        beep(660);
        beep(880, 0.22, 0.3);
        toast(`It is ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
      });
    },
  },
  {
    id: 'mPlaysCsv', side: 'plee', name: 'Plays as a spreadsheet', about: 'Saves the songs you have played as a CSV file (when, song, artist, length): yours to chart, or to take to a scrobbling service.',
    actions: [{ label: 'Save the CSV', run: () => (plays().length ? saveFile(csv([['When', 'Title', 'Artist', 'Seconds'], ...plays().map((p) => [new Date(p.at).toISOString(), p.title, p.artist, p.d])]), 'plee-plays.csv', 'text/csv') : toast('Nothing has been played yet')) }],
  },
  {
    id: 'mYesterday', side: 'plee', name: 'Yesterday in numbers', about: 'The first time you open Plee each day: how many songs you played yesterday, for how long, and which you played most.',
    start: () => {
      if (data('yday', '') === today()) return;
      keep('yday', today());
      const list = plays().filter((p) => p.at >= startOfDay(1) && p.at < startOfDay());
      if (list.length < 3) return;
      const n = new Map<string, number>();
      list.forEach((p) => n.set(p.title, (n.get(p.title) || 0) + 1));
      const top = [...n].sort((a, b) => b[1] - a[1])[0];
      const mins = Math.round(list.reduce((a, p) => a + (p.d || 0), 0) / 60);
      window.setTimeout(() => chip(`Yesterday: ${list.length} songs, ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`}. Most played: ${top[0]}${top[1] > 1 ? ` ×${top[1]}` : ''}.`, undefined, 14000), 2500);
    },
  },
  {
    id: 'mArtistRun', side: 'plee', name: 'On a run', about: 'Five songs in a row by one artist and Plee offers you the rest of them.',
    start: () => {
      let who = '';
      let n = 0;
      return onSong((t) => {
        n = first(t) === who ? n + 1 : 1;
        who = first(t);
        if (n === 5 && who) chip(`Five in a row by ${who}. See everything of theirs?`, () => go(`/search?${new URLSearchParams({ q: who, f: 'artists' })}`));
      });
    },
  },
  {
    id: 'mWheelVolume', side: 'plee', name: 'Wheel for volume', about: 'Turn the mouse wheel over the small player at the foot of the page to change the volume, a little at a time.',
    start: () => all(listen('wheel', (e) => {
      if (!(e.target as HTMLElement).closest?.('.dock-mini')) return;
      e.preventDefault();
      const v = Math.max(0, Math.min(1, engine.getState().volume + (e.deltaY > 0 ? -0.04 : 0.04)));
      engine.setVolume(v);
      pill('vol', `Volume ${Math.round(v * 100)}%`);
      window.clearTimeout(volT);
      volT = window.setTimeout(() => pill('vol', null), 1200);
    }, { passive: false }), () => pill('vol', null)),
  },
  {
    id: 'mShakeSkip', side: 'plee', name: 'Shake to skip', about: 'On a phone: give it a shake and the next song plays. For when your hands are wet, gloved or full.',
    start: () => {
      let last = 0;
      let prev = 0;
      const ask = (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
      if (ask) void ask().catch(() => {});
      return listen('devicemotion', (e) => {
        const a = e.accelerationIncludingGravity;
        if (!a) return;
        const m = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
        const jolt = Math.abs(m - prev);
        prev = m;
        if (jolt > 22 && Date.now() - last > 1500 && engine.getState().playing) {
          last = Date.now();
          engine.next();
        }
      });
    },
  },
  {
    id: 'mTapTempo', side: 'plee', name: 'Tap the tempo', about: 'Opens a pad: tap along to the song (or press Space) and it tells you the beats a minute. For dancers, DJs and drummers.',
    actions: [{ label: 'Open the pad', run: () => void sheet('Tap the tempo', (box) => {
      box.className = 'x-pad';
      box.innerHTML = '<b>Tap</b><span>along to the beat, here or on Space</span>';
      const taps: number[] = [];
      const tap = () => {
        const t = performance.now();
        if (taps.length && t - taps[taps.length - 1] > 2500) taps.length = 0;
        taps.push(t);
        if (taps.length > 9) taps.shift();
        if (taps.length > 2) box.querySelector('b')!.textContent = `${Math.round(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)))} BPM`;
      };
      box.onpointerdown = tap;
      return listen('keydown', (e) => e.key === ' ' && (e.preventDefault(), tap()));
    }) }],
  },
  {
    id: 'mMetronome', side: 'plee', name: 'Metronome', about: 'A click at the tempo you set, for as long as this is on, over the music or without it. For practising.',
    opt: { label: 'Beats a minute', kind: 'number', def: 100, min: 40, max: 220, unit: 'BPM' },
    start: () => {
      let n = 0;
      return every(60000 / Number(opt('mMetronome')), () => beep(n++ % 4 ? 1200 : 1700, 0, 0.05, 0.12));
    },
  },
  {
    id: 'mBrownNoise', side: 'plee', name: 'Rain under the music', about: 'A soft, low rush of noise under whatever plays (or under nothing): it covers a noisy room and helps some people concentrate.',
    opt: { label: 'How loud', kind: 'number', def: 20, min: 5, max: 60, unit: '%' },
    start: () => {
      const c = audio();
      const buf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.value = (Number(opt('mBrownNoise')) / 100) * 0.5;
      src.connect(g).connect(c.destination);
      src.start();
      return () => src.stop();
    },
  },

  /* ---------- all three together ---------- */
  {
    id: 'xEverywhereKey', side: 'all', name: 'Search from anywhere', about: 'Press / (or Ctrl+K) on any page and you are in Everywhere: one box that searches songs, videos and pictures at once.',
    keys: [['/  or  Ctrl + K', 'Search everywhere']],
    start: () => listen('keydown', (e) => {
      if (!((e.key === '/' && !typing(e) && !e.ctrlKey && !e.metaKey) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)))) return;
      e.preventDefault();
      go('/everywhere');
    }),
  },
  {
    id: 'xSideKeys', side: 'all', name: 'Alt+1, 2, 3', about: 'Alt+1 is Plee, Alt+2 Pleetube, Alt+3 Pleeterest: each opens where you left it.',
    keys: [['Alt + 1 / 2 / 3', 'Plee / Pleetube / Pleeterest']],
    start: () => listen('keydown', (e) => {
      const to = e.altKey && !e.ctrlKey && !e.metaKey ? ({ '1': 'plee', '2': 'tube', '3': 'pins' } as Record<string, Side>)[e.key] : undefined;
      if (!to) return;
      e.preventDefault();
      go(leftAt(to));
    }),
  },
  { id: 'xVideoOfSong', side: 'all', name: 'The video of this song', about: 'When a song starts in Plee, a way to its videos in Pleetube is offered for a few seconds.', start: () => onSong((t) => chip(`Watch “${t.title}” in Pleetube`, () => go(`/tube/search?${new URLSearchParams({ q: `${first(t)} ${t.title}` })}`), 7000)) },
  {
    id: 'xPinsOfSong', side: 'all', name: 'Pictures of this artist', about: 'When an artist you haven’t heard today starts playing, a way to pictures of them in Pleeterest is offered.',
    start: () => {
      const told = new Set<string>();
      return onSong((t) => first(t) && !told.has(first(t)) && (told.add(first(t)), chip(`Pictures of ${first(t)} in Pleeterest`, () => go(`/pins/search?${new URLSearchParams({ q: first(t) })}`), 7000)));
    },
  },
  {
    id: 'xSongCatcher', side: 'all', name: 'Song catcher', about: 'A minute into a music video, Pleetube offers to find the song in Plee, where it plays as a song and can go in your library.',
    start: () => {
      let told = '';
      return on('tube:time', ({ id, t }) => {
        if (told === id || t < 60 || !now || now.id !== id || subjectOf(now.title) !== 'Music') return;
        told = id;
        chip(`Find “${songOf(now.title) || now.title}” in Plee`, () => go(`/search?${new URLSearchParams({ q: songOf(now!.title) || now!.title })}`), 10000);
      });
    },
  },
  {
    id: 'xSoundtrack', side: 'all', name: 'Music for what you are looking at', about: 'Open a topic in Pleeterest and music to go with it is offered from Plee: cooking music for Food, road songs for Travel.',
    start: () => {
      const told = new Set<string>();
      const WORDS: Record<string, string> = { Food: 'cooking music', Travel: 'road trip songs', Space: 'ambient space music', Nature: 'nature ambient', Fashion: 'runway music', Tattoos: 'rock classics', Streetwear: 'hip hop instrumental' };
      const check = () => {
        const topic = /^\/pins\?t=([^&]+)/.exec(path())?.[1];
        const name = topic && decodeURIComponent(topic);
        if (!name || told.has(name)) return;
        told.add(name);
        const q = WORDS[name] || `${name.split(/\s|&/)[0].toLowerCase()} music`;
        chip(`Music for ${name}: ${q}`, () => go(`/search?${new URLSearchParams({ q })}`), 9000);
      };
      check();
      return listen('hashchange', check);
    },
  },
  {
    id: 'xHandoff', side: 'all', name: 'Carry on where you were', about: 'When you open the app, the video you last left unfinished is offered, at the second you left it.',
    start: () => {
      const pos = tube.get().pos;
      const id = Object.keys(pos).pop();
      const v = id && tube.get().history.find((h) => h.id === id);
      if (v && !path().startsWith('/tube/watch')) window.setTimeout(() => chip(`Carry on: ${v.title} at ${clock(pos[id])}`, () => go(`/tube/watch?v=${id}`), 12000), 1800);
    },
  },
  {
    id: 'xDailyBrief', side: 'all', name: 'The day’s brief', about: 'Once a day, one line when you open the app: videos left unfinished, what is queued, pictures saved this week, channels you follow.',
    start: () => {
      if (data('brief', '') === today()) return;
      keep('brief', today());
      const t = tube.get();
      const bits = [Object.keys(t.pos).length && `${Object.keys(t.pos).length} videos unfinished`, t.queue.length && `${t.queue.length} queued`, pinStore.get().saves.length && `${pinStore.get().saves.length} pictures saved`, t.subs.length && `${t.subs.length} subscriptions`].filter(Boolean);
      if (bits.length) window.setTimeout(() => chip(`Today: ${bits.join(' · ')}`, () => go('/tube/history'), 12000), 3200);
    },
  },
  {
    id: 'xBackupAll', side: 'all', name: 'Everything in one file', about: 'One file with all of it: your music library’s settings, queue and extensions, your Pleetube history, subscriptions, playlists and notes, your Pleeterest saves and boards. Bring it in on another device and you are home.',
    actions: [
      { label: 'Save everything', run: () => {
        const out: Record<string, string> = {};
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)!;
          if (/^(plee|verse)\./.test(k) && !/^sb-|auth|token/i.test(k)) out[k] = localStorage.getItem(k)!;
        }
        saveFile(JSON.stringify({ kind: 'plee-everything', version: 1, saved: new Date().toISOString(), keys: out }), `plee-everything-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      } },
      { label: 'Bring a file in', run: () => void pickFile('.json,application/json').then((text) => {
        if (!text) return;
        try {
          const f = JSON.parse(text) as { kind?: string; keys?: Record<string, string> };
          if (f.kind !== 'plee-everything' || !f.keys) throw new Error('not ours');
          const n = Object.entries(f.keys).filter(([k, v]) => /^(plee|verse)\./.test(k) && typeof v === 'string').map(([k, v]) => localStorage.setItem(k, v)).length;
          toast(`${n} things brought in. The app opens again with them.`, 'ok');
          window.setTimeout(() => window.location.reload(), 1200);
        } catch {
          toast('That isn’t a “Plee: everything” file', 'error');
        }
      }) },
    ],
  },
  {
    id: 'xStreak', side: 'all', name: 'Days in a row', about: 'Counts the days in a row you have opened the app, and tells you when you reach three, seven, fourteen, thirty, a hundred.',
    start: () => {
      const s = data<{ day: string; n: number }>('streak', { day: '', n: 0 });
      if (s.day === today()) return;
      const n = s.day === today(new Date(Date.now() - 86400000)) ? s.n + 1 : 1;
      keep('streak', { day: today(), n });
      if ([3, 7, 14, 30, 50, 100, 200, 365].includes(n)) window.setTimeout(() => chip(`${n} days in a row with Plee. Thank you for being here.`, undefined, 12000), 4200);
    },
  },
  {
    id: 'xPasteOpen', side: 'all', name: 'Paste a link, land on it', about: 'Copy a YouTube or Pinterest link anywhere, come here and paste (Ctrl+V, with nothing selected): the video opens in Pleetube, the picture in Pleeterest.',
    start: () => listen('paste', (e) => {
      const to = !typing(e) && linkToPage(e.clipboardData?.getData('text') || '');
      if (to) go(to);
    }),
  },
  {
    id: 'xDropOpen', side: 'all', name: 'Drop a link, land on it', about: 'Drag a YouTube or Pinterest link from another tab or a chat and drop it on the app: it opens here.',
    start: () => all(listen('dragover', (e) => e.dataTransfer?.types.some((t) => /uri|text/.test(t)) && e.preventDefault()), listen('drop', (e) => {
      const to = linkToPage(e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '');
      if (!to) return;
      e.preventDefault();
      go(to);
    })),
  },
  {
    id: 'xPanic', side: 'all', name: 'Quiet, now', about: 'Press ` twice quickly: the music and the video both pause and the Library opens. For the knock at the door.',
    keys: [['` `', 'Pause everything']],
    start: () => {
      let last = 0;
      return listen('keydown', (e) => {
        if (e.key !== '`' || typing(e)) return;
        if (Date.now() - last < 600) {
          if (engine.getState().playing) engine.pause();
          T()?.pause();
          go('/library');
        }
        last = Date.now();
      });
    },
  },
  {
    id: 'xDataSaver', side: 'all', name: 'Data saver', about: 'One switch for a thin connection: videos start at 480p (with the Plee Bridge), the glow behind them is off, and the small round pictures of channels and profiles aren’t fetched.',
    css: '.tube-ambient{display:none}.tube-card img.rounded-full,.pin-card > a img{display:none}',
    start: () => {
      const was = tube.get().quality;
      tube.set({ quality: 480 });
      return () => tube.set({ quality: was });
    },
  },
  {
    id: 'xTimeMirror', side: 'all', name: 'Where the time went', about: 'A plain account of your time here, today and over seven days: minutes of music, of video, and (while this is on) of pictures.',
    start: () => every(30000, () => {
      if (side() !== 'pins' || document.hidden) return;
      const m = data<Record<string, number>>('pin.mins', {});
      keep('pin.mins', { ...Object.fromEntries(Object.entries(m).slice(-13)), [today()]: (m[today()] || 0) + 0.5 });
    }),
    actions: [{ label: 'Show', run: () => void sheet('Where the time went', (box) => {
      box.className = 'x-mirror';
      const mins = (from: number) => [plays().filter((p) => p.at >= from).reduce((a, p) => a + (p.d || 0), 0) / 60, tube.get().log.filter((w) => w.at >= from).reduce((a, w) => a + w.secs, 0) / 60];
      const pm = data<Record<string, number>>('pin.mins', {});
      const row = (name: string, a: number, b: number) => `<tr><th>${name}</th><td>${Math.round(a)} min</td><td>${b >= 60 ? `${(b / 60).toFixed(1)} h` : `${Math.round(b)} min`}</td></tr>`;
      const [m1, v1] = mins(startOfDay());
      const [m7, v7] = mins(startOfDay(6));
      const p7 = Object.entries(pm).slice(-7).reduce((a, [, n]) => a + n, 0);
      box.innerHTML = `<h2>Where the time went</h2><table><tr><th></th><td>Today</td><td>Seven days</td></tr>${row('Music', m1, m7)}${row('Video', v1, v7)}${row('Pictures', pm[today()] || 0, p7)}</table><p>Counted on this device. Pictures are counted only while this extension is on.</p>`;
    }) }],
  },
];
let runSlides: () => void = () => {};
let volT = 0;

/* ------------------------------------------------ running them ------------------------------------------------ */

const running = new Map<string, { undo: void | (() => void); opt: unknown }>();
function sync() {
  const s = x100.get();
  for (const x of LIST) {
    const want = !!s.on[x.id];
    const have = running.get(x.id);
    // An option was changed: the extension starts again with it.
    if (have && (!want || have.opt !== s.opt[x.id])) {
      try {
        if (have.undo) have.undo();
      } catch {
        /* it had nothing to undo */
      }
      document.getElementById(`x-css-${x.id}`)?.remove();
      running.delete(x.id);
    }
    if (want && !running.has(x.id)) {
      if (x.css) {
        const el = document.createElement('style');
        el.id = `x-css-${x.id}`;
        el.textContent = x.css;
        document.head.appendChild(el);
      }
      let undo: void | (() => void);
      try {
        undo = x.start?.();
      } catch {
        undo = undefined;
      }
      running.set(x.id, { undo, opt: s.opt[x.id] });
    }
  }
}
/** Called once when the app opens. With nothing switched on it does nothing but listen for a switch. */
export function initX100() {
  hub.on('tube:info', (v) => (now = v));
  window.addEventListener('hashchange', () => !path().startsWith('/tube/watch') && (now = null));
  let last = '';
  const save = () => {
    const s = x100.get();
    const text = JSON.stringify(s);
    if (text === last) return;
    last = text;
    try {
      localStorage.setItem(KEY, text);
    } catch {
      /* kept for this visit only */
    }
    sync();
  };
  x100.subscribe(save);
  sync();
}
