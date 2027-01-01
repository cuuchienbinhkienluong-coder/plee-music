import { engine } from './engine';
import { activeIndex, type Lyrics } from './lyrics';
import { more, nowLine } from './moreStore';
import { createStore, toast, ui } from './store';
import { getLyrics } from './trackinfo';
import { fmtTime } from './types';

/* What the twelve do (see moreStore.ts for what they are). */

const st = () => engine.getState();

/* ------------------------------ A–B repeat ------------------------------ */
/** A–B repeat (as in mpv and VLC): mark two moments, and the part between them plays round and round. */
export const ab = createStore<{ a: number | null; b: number | null; id: string }>({ a: null, b: null, id: '' });
export function markA() {
  const cur = st().current;
  if (!cur) return toast('Nothing is playing');
  ab.set({ a: engine.now(), b: null, id: cur.videoId });
}
export function markB() {
  const { a, id } = ab.get();
  const t = engine.now();
  if (a == null || id !== st().current?.videoId) return toast('Mark where the part starts (A) first');
  if (t - a < 1) return toast('The end (B) has to come at least a second after the start (A)');
  ab.set({ b: t });
  engine.seek(a);
  toast(`Repeating ${fmtTime(a)} to ${fmtTime(t)}`, 'ok');
}
export const clearAB = () => ab.set({ a: null, b: null, id: '' });

/* ---------------------------- backup and restore ---------------------------- */
const mine = (k: string) => (k.startsWith('verse.') || k.startsWith('plee.')) && k !== 'plee.session';
/** Everything the app keeps on this device (settings, sound presets, extras, search history, what it has learnt about songs), as one file. Sign-in isn't in it. */
export function backup(): number {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && mine(k)) data[k] = localStorage.getItem(k) || '';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ plee: 'backup', version: 1, made: new Date().toISOString(), data })], { type: 'application/json' }));
  a.download = `plee-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return Object.keys(data).length;
}
export async function restore(file: File): Promise<number> {
  const raw = JSON.parse(await file.text());
  const entries = raw?.plee === 'backup' && raw.data && typeof raw.data === 'object' ? Object.entries(raw.data).filter(([k, v]) => mine(k) && typeof v === 'string') : [];
  if (!entries.length) throw new Error('That isn’t a backup made by Plee Music.');
  for (const [k, v] of entries) localStorage.setItem(k, v as string);
  return entries.length;
}

/* --------------------------------- the rest --------------------------------- */
let started = false;
export function startMore() {
  if (started) return;
  started = true;
  const root = document.documentElement;
  const paint = () => (root.dataset.lyricAlign = more.get().lyricAlign);
  paint();
  more.subscribe(paint);
  more.subscribe(() => (engine.pauseOnRepeat = more.get().pauseOnRepeat));
  engine.pauseOnRepeat = more.get().pauseOnRepeat;

  startEverywhere();

  /* While any slider is held, the moving pictures behind the player stand still (see "Sliders" in index.css). */
  let resting = 0;
  const slide = (on: boolean) => {
    clearTimeout(resting);
    if (on) root.dataset.sliding = 'on';
    else resting = window.setTimeout(() => delete root.dataset.sliding, 160);
  };
  const isSlider = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type === 'range';
  document.addEventListener('pointerdown', (e) => isSlider(e.target) && slide(true), true);
  document.addEventListener('touchstart', (e) => isSlider(e.target) && slide(true), { capture: true, passive: true });
  for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'blur'] as const) window.addEventListener(ev, () => root.dataset.sliding && slide(false), true);

  /* Fade on pause and resume (Retro Music, Namida). */
  const toggle = engine.toggle.bind(engine);
  let fading = 0;
  engine.toggle = () => {
    const ms = more.get().fade;
    const s = st();
    if (!ms || !s.current || s.error || s.blocked) return toggle();
    clearTimeout(fading);
    if (s.playing) {
      engine.duckTo(0, ms);
      fading = window.setTimeout(() => {
        if (st().playing) toggle();
        engine.duckTo(1, 0);
      }, ms);
    } else {
      engine.duckTo(0, 0);
      toggle();
      engine.duckTo(1, ms);
    }
  };

  /* Hide explicit songs (InnerTune): one the queue arrives at is passed over. Search leaves them out (see sources.ts). */
  const next = engine.next.bind(engine);
  let advancing = false;
  let chain = 0;
  engine.next = (auto = false) => {
    advancing = true;
    window.setTimeout(() => (advancing = false), 4000);
    return next(auto);
  };
  const before = engine.onTrackStart;
  engine.onTrackStart = (t) => {
    before?.(t);
    const arrived = advancing || !!st().transition;
    advancing = false;
    if (more.get().hideExplicit && t.explicit && arrived && chain < 6) {
      chain++;
      window.setTimeout(() => next(true), 80);
    } else chain = 0;
    // A–B repeat belongs to the song it was set on.
    if (ab.get().id && ab.get().id !== t.videoId) clearAB();
  };
  window.setInterval(() => {
    const { a, b, id } = ab.get();
    if (a == null || b == null || !st().playing || st().current?.videoId !== id) return;
    const t = engine.now();
    if (t >= b || t < a - 1.5) engine.seek(a);
  }, 120);

  /* Keep the screen on while the player is open and a song is playing (Retro Music, RiMusic). */
  type Lock = { release: () => Promise<void> };
  let lock: Lock | null = null;
  let asking = false;
  const awake = async () => {
    const want = more.get().awake && ui.get().np && st().playing && !document.hidden;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
    if (want && !lock && !asking && wl) {
      asking = true;
      lock = await wl.request('screen').catch(() => null);
      asking = false;
      root.dataset.awake = lock ? 'on' : 'off';
    } else if (!want && lock) {
      void lock.release().catch(() => null);
      lock = null;
      root.dataset.awake = 'off';
    }
  };
  more.subscribe(() => void awake());
  ui.subscribe(() => void awake());
  engine.subscribe(() => void awake());
  document.addEventListener('visibilitychange', () => {
    // The system lets go of the lock when the page is hidden: it is asked for again on coming back.
    if (document.hidden) lock = null;
    void awake();
  });

  /* Double-tap the cover to move back or forward (Namida), and swipe the mini player to change song (ViMusic, RiMusic). */
  let last = { t: 0, x: 0, y: 0 };
  let down: { x: number; y: number; mini: boolean } | null = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLElement | null;
    down = { x: e.clientX, y: e.clientY, mini: !!el?.closest?.('.dock-mini') };
  });
  document.addEventListener('pointerup', (e) => {
    const from = down;
    down = null;
    const el = e.target as HTMLElement | null;
    if (!from || !el?.closest) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (from.mini && more.get().swipeMini && Math.abs(dx) > 64 && Math.abs(dy) < 44 && st().current) {
      if (dx < 0) next(false);
      else engine.prev();
      return;
    }
    const step = more.get().dtap;
    if (!step || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
    const onCover = !!el.closest('[aria-label="Now playing"]') && !!el.closest('.np-art, .ss-art, .np-skin img, .np-skin canvas') && !el.closest('.np-controls, input');
    const now = performance.now();
    if (onCover && now - last.t < 320 && Math.abs(e.clientX - last.x) < 44 && Math.abs(e.clientY - last.y) < 44 && st().current) {
      const fwd = e.clientX > window.innerWidth / 2;
      engine.seek(Math.max(0, Math.min((st().duration || engine.now() + step) - 1, engine.now() + (fwd ? step : -step))));
      toast(fwd ? `+${step} s` : `−${step} s`, 'info', 900);
      last = { t: 0, x: 0, y: 0 };
    } else last = onCover ? { t: now, x: e.clientX, y: e.clientY } : { t: 0, x: 0, y: 0 };
  });
}

/* ------------------------------ notifications ------------------------------ */
/** Whether this browser can show notifications at all. The Android app's web view can't: there the system's media notification shows the song. */
export const canNotify = () => 'Notification' in window;
/** Ask, from the tap that switched it on. True when notifications are allowed. */
export async function allowNotify(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission === 'granted') return true;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}
function notify(title: string, body: string, icon: string) {
  if (!canNotify() || Notification.permission !== 'granted') return;
  const opts = { body, icon: icon || undefined, tag: 'plee-now-playing', silent: true };
  try {
    const n = new Notification(title, opts);
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // Phones only take notifications through a service worker, when the site has one.
    void navigator.serviceWorker?.getRegistration().then((r) => r?.showNotification(title, opts), () => null);
  }
}

/** Lyrics everywhere, song notifications and the lag guard. Called once, with the rest. */
function startEverywhere() {
  /* The line being sung, kept up to date for whoever shows it. */
  let ly: Lyrics | null = null;
  let forId = '';
  let shown = '';
  const titleBefore = document.title;
  const lock = (line: string) => {
    const ms = navigator.mediaSession;
    const t = st().current;
    if (!ms?.metadata || !t) return;
    try {
      // The artist's row carries the line while one is being sung, and the artist again between lines.
      ms.metadata = new MediaMetadata({ title: t.title, artist: line || t.artist, album: line ? t.artist : t.album?.name || '', artwork: [...ms.metadata.artwork] });
    } catch {
      /* older browsers */
    }
  };
  window.setInterval(() => {
    const s = st();
    const m = more.get();
    const cur = s.current;
    const wanted = (m.lyricMini || m.lyricTitle || m.lyricLock) && !!cur;
    if (cur && cur.videoId !== forId) {
      forId = cur.videoId;
      ly = null;
      if (wanted) void getLyrics(cur).then((l) => forId === cur.videoId && (ly = l), () => null);
    }
    let line = '';
    if (wanted && ly?.synced && s.playing) {
      const i = activeIndex(ly.lines, engine.now());
      const at = i >= 0 ? ly.lines[i] : null;
      if (at?.kind === 'line') line = at.text;
    }
    if (line === shown && nowLine.get().id === forId) return;
    shown = line;
    nowLine.set({ line, id: forId });
    if (m.lyricTitle) document.title = line && cur ? `${line} — ${cur.title}` : cur && s.playing ? `${cur.title} · ${cur.artist}` : titleBefore;
    if (m.lyricLock) lock(line);
  }, 300);

  /* While music is playing the page holds a lock, which tells the browser it is in use: a page that holds one isn't
     frozen or put away when it is out of sight, so the next song can start when this one ends. It is let go half a
     minute after the music stops. */
  let release: (() => void) | null = null;
  let letGo = 0;
  const hold = () => {
    const playing = st().playing;
    clearTimeout(letGo);
    if (playing && !release && navigator.locks) {
      void navigator.locks.request('plee-playing', { mode: 'shared' }, () => new Promise<void>((done) => (release = done))).catch(() => (release = null));
    } else if (!playing && release) {
      letGo = window.setTimeout(() => {
        release?.();
        release = null;
      }, 30000);
    }
  };
  engine.subscribe(hold);

  /* A notification when a new song starts while the app is out of sight. */
  const before = engine.onTrackStart;
  engine.onTrackStart = (t) => {
    before?.(t);
    if (more.get().notify && document.hidden) notify(t.title, t.artist, t.thumb && /^https:/.test(t.thumb) ? t.thumb : '');
  };

}

/** Where the app opens (InnerTune's "default open tab"): asked once, before the first screen is drawn. */
export function openOnStartPage() {
  const page = more.get().startPage;
  if (page !== 'home' && (!window.location.hash || window.location.hash === '#/' || window.location.hash === '#')) window.location.hash = `#/${page}`;
}
