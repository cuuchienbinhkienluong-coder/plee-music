import { foldBpm } from './bpm';
import { engine } from './engine';
import { library } from './library';
import type { Lyrics } from './lyrics';
import { createStore, settings, toast } from './store';
import { getLyrics, getTempo } from './trackinfo';
import { fmtTime, type Track } from './types';

/**
 * Extras: twenty things other players don't do. Thirteen are habits the player takes on while they are switched on
 * (they watch what is playing and act); seven are tools, run from the Extras page. All of it happens in this browser,
 * with what the player already knows: the queue, the clock, the lyrics, each song's tempo, and the phone's motion
 * sensors. Nothing here needs an account.
 */
export interface ExtrasState {
  shake: boolean;
  flip: boolean;
  rewind: boolean;
  gentle: boolean;
  skipMemory: boolean;
  /** Stop after this many more songs (0: off). */
  stopAfter: number;
  /** Focus timer: minutes of music, then minutes of quiet, round and round. */
  focus: boolean;
  focusWork: number;
  focusBreak: number;
  /** Wake-up alarm, as "HH:MM". */
  alarm: boolean;
  alarmAt: string;
  /** Night volume cap: between these hours the volume is held at or under `nightMax` (0 to 1). */
  night: boolean;
  nightFrom: number;
  nightTo: number;
  nightMax: number;
  /** Cadence lock: every song is played at this many beats a minute. */
  cadence: boolean;
  cadenceBpm: number;
  scan: boolean;
  bookmarks: boolean;
  mutePause: boolean;
  /** Daily goal, in minutes of listening. */
  goal: boolean;
  goalMin: number;
}
const DEFAULTS: ExtrasState = { shake: false, flip: false, rewind: false, gentle: false, skipMemory: false, stopAfter: 0, focus: false, focusWork: 25, focusBreak: 5, alarm: false, alarmAt: '07:00', night: false, nightFrom: 22, nightTo: 7, nightMax: 0.4, cadence: false, cadenceBpm: 160, scan: false, bookmarks: false, mutePause: false, goal: false, goalMin: 30 };

const KEY = 'plee.extras';
const DATA = 'plee.extras.data';
const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    return raw && typeof raw === 'object' ? { ...fallback, ...raw } : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage is full or blocked: kept for this visit only */
  }
};
export const extras = createStore<ExtrasState>(read(KEY, DEFAULTS));
extras.subscribe(() => write(KEY, extras.get()));

/** What the habits remember: early skips of each song, where long tracks were left, seconds listened each day, and today's plays. */
interface Data {
  skips: Record<string, { n: number; title: string }>;
  marks: Record<string, number>;
  days: Record<string, number>;
  plays: { t: string; a: string; at: number }[];
}
const data: Data = read(DATA, { skips: {}, marks: {}, days: {}, plays: [] });
const save = () => write(DATA, data);
/** What is going on right now, for the Extras page to show. */
export const live = createStore<{ focus: null | { phase: 'music' | 'quiet'; until: number }; left: number; today: number; streak: number; skipped: number; tick: number }>({ focus: null, left: 0, today: 0, streak: 0, skipped: 0, tick: 0 });

const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const st = () => engine.getState();

/* ----------------------------- goal and streak ----------------------------- */

export function streak(): number {
  const need = extras.get().goalMin * 60;
  let n = 0;
  const d = new Date();
  // Today counts once its goal is met; until then the streak is what stood at the end of yesterday.
  if ((data.days[day(d)] || 0) < need) d.setDate(d.getDate() - 1);
  while ((data.days[day(d)] || 0) >= need && n < 3660) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
const refresh = () => live.set({ today: data.days[day()] || 0, streak: streak(), skipped: Object.values(data.skips).filter((s) => s.n >= 3).length, tick: live.get().tick + 1 });

/* ------------------------------- skip memory ------------------------------- */

export const skippedSongs = () => Object.entries(data.skips).filter(([, v]) => v.n >= 3).map(([id, v]) => ({ id, title: v.title }));
export function forgive(id?: string) {
  if (id) delete data.skips[id];
  else data.skips = {};
  save();
  refresh();
}

/* --------------------------------- tools --------------------------------- */

const flat = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Where the chorus starts: the first singing of the line that is sung most often (at least twice), a little into the song. */
export function chorusAt(ly: Lyrics): number | null {
  if (!ly.synced) return null;
  const lines = ly.lines.filter((l) => l.kind === 'line' && !l.bg && flat(l.text).split(' ').length >= 3);
  const seen = new Map<string, { n: number; first: number }>();
  for (const l of lines) {
    const k = flat(l.text);
    const hit = seen.get(k);
    if (hit) hit.n++;
    else seen.set(k, { n: 1, first: l.t });
  }
  const best = [...seen.values()].filter((x) => x.n >= 2 && x.first > 12).sort((a, b) => b.n - a.n || a.first - b.first)[0];
  return best ? best.first : null;
}
export async function jumpToChorus(): Promise<boolean> {
  const cur = engine.lookupTrack();
  if (!cur) return toast('Nothing is playing'), false;
  const ly = await getLyrics(cur).catch(() => null);
  const at = ly ? chorusAt(ly) : null;
  if (at == null) return toast(ly?.synced ? 'No line of this song is repeated, so there is no chorus to jump to' : 'The chorus is found from timed lyrics, and this song has none'), false;
  engine.seek(Math.max(0, at - 0.4));
  toast(`Chorus at ${fmtTime(at)}`, 'ok');
  return true;
}
/** The lines of the playing song that hold these words, with the time each is sung. */
export async function findLines(q: string): Promise<{ t: number; text: string }[]> {
  const cur = engine.lookupTrack();
  const want = flat(q).split(' ').filter(Boolean);
  if (!cur || !want.length) return [];
  const ly = await getLyrics(cur).catch(() => null);
  if (!ly?.synced) throw new Error('This song has no timed lyrics to look through.');
  return ly.lines.filter((l) => l.kind === 'line' && want.every((w) => flat(l.text).includes(w))).map((l) => ({ t: l.t, text: l.text })).slice(0, 40);
}

const same = (t: Track) => `${flat(t.title.replace(/\s*[([].*$/, ''))}|${flat(t.artist.split(/,|&| feat/i)[0])}`;
/** Take out of what is waiting every song that is already in the queue (the same title by the same artist). */
export function dedupeQueue(): number {
  const { queue, index } = st();
  const have = new Set(queue.slice(0, index + 1).map(same));
  const keep = queue.slice(index + 1).filter((t) => !have.has(same(t)) && have.add(same(t)));
  const gone = queue.length - index - 1 - keep.length;
  if (gone) engine.replaceUpcoming(keep);
  return gone;
}

export type Arc = 'build' | 'wind' | 'wave';
/** Put what is waiting in an order by tempo: rising, falling, or rising to a peak and coming down again. */
export async function arcQueue(shape: Arc): Promise<{ placed: number; of: number }> {
  const { queue, index } = st();
  const waiting = queue.slice(index + 1);
  const head = waiting.slice(0, 40);
  const bpm = new Map<Track, number>();
  for (let i = 0; i < head.length; i += 5) await Promise.all(head.slice(i, i + 5).map((t) => getTempo(t).then((x) => x.bpm && bpm.set(t, foldBpm(x.bpm)), () => null)));
  const known = head.filter((t) => bpm.has(t)).sort((a, b) => bpm.get(a)! - bpm.get(b)!);
  if (known.length < 2) return { placed: known.length, of: head.length };
  let ordered = known;
  if (shape === 'wind') ordered = [...known].reverse();
  // Up through every other song, then down through the rest: the fastest sits in the middle.
  if (shape === 'wave') ordered = [...known.filter((_, i) => i % 2 === 0), ...known.filter((_, i) => i % 2 === 1).reverse()];
  engine.replaceUpcoming([...ordered, ...head.filter((t) => !bpm.has(t)), ...waiting.slice(40)]);
  return { placed: known.length, of: head.length };
}

const download = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
/** The queue as a file, to keep or to send to someone: they open it here and get the same queue. */
export function exportQueue(): number {
  const { queue, index } = st();
  if (!queue.length) return 0;
  const slim = queue.slice(0, 500).map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, album: t.album ? { name: t.album.name } : null, thumb: t.thumb, duration: t.duration || 0, url: t.url }));
  download(new Blob([JSON.stringify({ plee: 'queue', version: 1, at: index, tracks: slim }, null, 1)], { type: 'application/json' }), `queue-${day()}.plee.json`);
  return slim.length;
}
export async function importQueue(file: File): Promise<number> {
  const raw = JSON.parse(await file.text());
  const tracks = (Array.isArray(raw?.tracks) ? raw.tracks : []).filter((t: Track) => t && typeof t.videoId === 'string' && typeof t.title === 'string' && typeof t.artist === 'string').slice(0, 500) as Track[];
  if (raw?.plee !== 'queue' || !tracks.length) throw new Error('That isn’t a queue saved from Plee Music.');
  engine.playQueue(tracks.map((t) => ({ ...t, thumb: t.thumb || '', duration: Number(t.duration) || 0 })), Math.max(0, Math.min(tracks.length - 1, Number(raw.at) || 0)));
  return tracks.length;
}

export const playsToday = () => data.plays.filter((p) => day(new Date(p.at)) === day());
/** Today's listening as a till receipt, saved as a picture. */
export function receipt(): number {
  const plays = playsToday();
  const rows = plays.slice(-14);
  const W = 640;
  const H = 420 + rows.length * 54;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6f1e4';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1c1915';
  g.textAlign = 'center';
  g.font = '700 44px "DM Mono", ui-monospace, monospace';
  g.fillText('PLEE MUSIC', W / 2, 78);
  g.font = '500 20px "DM Mono", ui-monospace, monospace';
  g.fillText(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase(), W / 2, 116);
  const rule = (y: number) => g.fillText('- '.repeat(26).trim(), W / 2, y);
  rule(150);
  g.textAlign = 'left';
  let y = 198;
  const fit = (text: string, max: number) => {
    let s = text;
    while (s.length > 3 && g.measureText(s).width > max) s = `${s.slice(0, -2).trimEnd()}…`;
    return s;
  };
  rows.forEach((p, i) => {
    g.font = '700 22px "DM Mono", ui-monospace, monospace';
    g.fillText(fit(`${String(i + 1).padStart(2, '0')}  ${p.t.toUpperCase()}`, W - 190), 48, y);
    g.textAlign = 'right';
    g.fillText(new Date(p.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }), W - 48, y);
    g.textAlign = 'left';
    g.font = '500 18px "DM Mono", ui-monospace, monospace';
    g.fillText(fit(`    ${p.a}`, W - 96), 48, y + 24);
    y += 54;
  });
  if (!rows.length) {
    g.textAlign = 'center';
    g.font = '500 20px "DM Mono", ui-monospace, monospace';
    g.fillText('NOTHING PLAYED YET TODAY', W / 2, y);
    y += 54;
  }
  g.textAlign = 'center';
  g.font = '500 20px "DM Mono", ui-monospace, monospace';
  rule(y);
  g.textAlign = 'left';
  g.font = '700 22px "DM Mono", ui-monospace, monospace';
  g.fillText('SONGS', 48, y + 44);
  g.fillText('MINUTES', 48, y + 78);
  g.textAlign = 'right';
  g.fillText(String(plays.length), W - 48, y + 44);
  g.fillText(String(Math.round((data.days[day()] || 0) / 60)), W - 48, y + 78);
  g.textAlign = 'center';
  g.font = '500 20px "DM Mono", ui-monospace, monospace';
  rule(y + 112);
  g.fillText('THANK YOU FOR LISTENING', W / 2, y + 150);
  // A barcode made from the day's date.
  let x = 120;
  for (const ch of `${day()}${plays.length}`.repeat(4)) {
    const w = (ch.charCodeAt(0) % 4) + 1;
    g.fillRect(x, y + 172, w, 46);
    x += w + 3;
    if (x > W - 120) break;
  }
  c.toBlob((blob) => blob && download(blob, `plee-receipt-${day()}.png`), 'image/png');
  return plays.length;
}

/* ------------------------------ the habits ------------------------------ */

let started = false;
export function startExtras() {
  if (started) return;
  started = true;
  refresh();

  let advancing = false;
  let chain = 0;
  let scanTimer = 0;
  let countdown = 0;
  let pausedAt = 0;
  let wasPlaying = false;
  let mutedPause = false;
  let lastVolume = st().volume;
  let alarmDone = '';
  let lastShake = 0;
  let flipped = false;
  let flipPaused = false;

  /* Skips are told apart from songs that ended: a skip is "next" pressed by hand. */
  const next = engine.next.bind(engine);
  engine.next = (auto = false) => {
    const cur = st().current;
    if (!auto && cur && extras.get().skipMemory) {
      const t = engine.now();
      // Moved on from within its first half-minute: it is counted against the song.
      if (t > 1 && t < 30) {
        const hit = (data.skips[cur.videoId] ||= { n: 0, title: cur.title });
        hit.n++;
        save();
        refresh();
        if (hit.n === 3) toast(`“${cur.title}” has been skipped three times: from now on it is passed over (Extras → Skip memory undoes it)`);
      }
    }
    advancing = true;
    window.setTimeout(() => (advancing = false), 4000);
    return next(auto);
  };

  const before = engine.onTrackStart;
  engine.onTrackStart = (t) => {
    before?.(t);
    const x = extras.get();
    const arrived = advancing || !!st().transition;
    advancing = false;
    data.plays.push({ t: t.title, a: t.artist, at: Date.now() });
    if (data.plays.length > 300) data.plays.splice(0, data.plays.length - 300);
    save();
    refresh();

    // Skip memory: a song skipped early three times is passed over when the queue arrives at it (not when it is chosen by hand).
    if (x.skipMemory && arrived && (data.skips[t.videoId]?.n || 0) >= 3 && chain < 5) {
      chain++;
      window.setTimeout(() => next(true), 60);
      return;
    }
    chain = 0;

    // Stop after N songs: this one is the one too many.
    if (x.stopAfter > 0 && arrived) {
      countdown++;
      live.set({ left: Math.max(0, x.stopAfter - countdown) });
      if (countdown >= x.stopAfter) {
        countdown = 0;
        extras.set({ stopAfter: 0 });
        window.setTimeout(() => engine.pause(), 150);
        toast('That was the last song you asked for: playback stopped', 'ok');
        return;
      }
    }

    // Cadence lock: the song is played at the speed that puts it on the chosen beats a minute.
    if (x.cadence) void cadenceFor(t);

    // Long-track bookmarks: a long track is picked up where it was left.
    const mark = data.marks[t.videoId];
    if (x.bookmarks && mark && mark > 30) {
      window.setTimeout(() => {
        if (st().current?.videoId !== t.videoId || !(st().duration > mark + 30)) return;
        engine.seek(mark);
        toast(`Picked up at ${fmtTime(mark)}`, 'ok');
      }, 1500);
    }

    // Scan: twenty seconds from a third of the way in, then the next song.
    clearTimeout(scanTimer);
    if (x.scan) {
      window.setTimeout(() => {
        const s = st();
        if (s.current?.videoId === t.videoId && s.duration > 60) engine.seek(s.duration * 0.33);
      }, 1200);
      scanTimer = window.setTimeout(() => extras.get().scan && st().current?.videoId === t.videoId && next(true), 21500);
    }
  };

  async function cadenceFor(t: Track) {
    const target = extras.get().cadenceBpm;
    const tempo = await getTempo(t).catch(() => null);
    if (!extras.get().cadence || st().current?.videoId !== t.videoId) return;
    let speed = 1;
    if (tempo?.bpm) {
      // The song's tempo, or half or double it, whichever is nearest the target; never more than 15% away from its own speed.
      const options = [tempo.bpm, tempo.bpm * 2, tempo.bpm / 2].map((b) => target / b).filter((r) => r >= 0.85 && r <= 1.15);
      if (options.length) speed = Math.round(options.sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0] * 100) / 100;
    }
    if (settings.get().speed !== speed) settings.set({ speed });
  }

  let prev = { ...extras.get() };
  extras.subscribe(() => {
    const x = extras.get();
    if (x.cadence !== prev.cadence || x.cadenceBpm !== prev.cadenceBpm) {
      const cur = st().current;
      if (x.cadence && cur) void cadenceFor(cur);
      else if (!x.cadence && prev.cadence) settings.set({ speed: 1 });
    }
    if (x.stopAfter !== prev.stopAfter) {
      countdown = 0;
      live.set({ left: x.stopAfter });
    }
    if (x.focus !== prev.focus) {
      if (x.focus) {
        live.set({ focus: { phase: 'music', until: Date.now() + x.focusWork * 60000 } });
        if (st().current && !st().playing) engine.toggle();
      } else live.set({ focus: null });
    }
    if (x.scan !== prev.scan && !x.scan) clearTimeout(scanTimer);
    if (x.goalMin !== prev.goalMin) refresh();
    if (x.night !== prev.night || x.nightMax !== prev.nightMax || x.nightFrom !== prev.nightFrom || x.nightTo !== prev.nightTo) cap();
    prev = { ...x };
  });

  /** Night volume cap. */
  function cap() {
    const x = extras.get();
    if (!x.night) return;
    const h = new Date().getHours();
    const inside = x.nightFrom <= x.nightTo ? h >= x.nightFrom && h < x.nightTo : h >= x.nightFrom || h < x.nightTo;
    if (inside && st().volume > x.nightMax + 0.005) {
      engine.setVolume(x.nightMax);
      toast(`Night volume: held at ${Math.round(x.nightMax * 100)}% until ${String(x.nightTo).padStart(2, '0')}:00`);
    }
  }

  engine.subscribe(() => {
    const s = st();
    const x = extras.get();
    if (s.playing !== wasPlaying) {
      wasPlaying = s.playing;
      if (!s.playing) pausedAt = Date.now();
      else if (pausedAt) {
        const away = Date.now() - pausedAt;
        pausedAt = 0;
        // Rewind on resume: after two minutes away, five seconds are heard again.
        if (x.rewind && away > 120000 && engine.now() > 6) engine.seek(engine.now() - 5);
        // Gentle start: after half a minute away, the sound comes up over three seconds.
        if (x.gentle && away > 30000) {
          engine.duckTo(0, 0);
          engine.duckTo(1, 3000);
        }
      }
    }
    if (s.volume !== lastVolume) {
      const was = lastVolume;
      lastVolume = s.volume;
      cap();
      // Pause on mute: turned all the way down, the song waits; turned up again, it carries on.
      if (x.mutePause) {
        if (s.volume === 0 && was > 0 && s.playing) {
          mutedPause = true;
          engine.pause();
        } else if (s.volume > 0 && mutedPause) {
          mutedPause = false;
          if (!st().playing) engine.toggle();
        }
      }
    }
  });

  /* Once a second: the day's listening, bookmarks, the focus timer and the alarm. */
  let n = 0;
  window.setInterval(() => {
    const s = st();
    const x = extras.get();
    n++;
    if (s.playing) {
      data.days[day()] = (data.days[day()] || 0) + 1;
      if (n % 5 === 0) {
        const before = live.get().today;
        const need = x.goalMin * 60;
        // Long tracks: where this one has got to.
        if (x.bookmarks && s.current && s.duration > 600) {
          const t = engine.now();
          if (t > 30 && t < s.duration - 30) data.marks[s.current.videoId] = Math.floor(t);
          else delete data.marks[s.current.videoId];
        }
        save();
        refresh();
        if (x.goal && before < need && live.get().today >= need) toast(`Today’s goal reached: ${x.goalMin} minute${x.goalMin === 1 ? '' : 's'} of music. Streak: ${streak()} day${streak() === 1 ? '' : 's'}`, 'ok');
      }
    }
    const f = live.get().focus;
    if (x.focus && f && Date.now() >= f.until) {
      if (f.phase === 'music') {
        if (st().playing) engine.pause();
        live.set({ focus: { phase: 'quiet', until: Date.now() + x.focusBreak * 60000 } });
        toast(`Focus: ${x.focusWork} minutes done. ${x.focusBreak} minutes of quiet`, 'ok');
      } else {
        if (st().current && !st().playing) engine.toggle();
        live.set({ focus: { phase: 'music', until: Date.now() + x.focusWork * 60000 } });
        toast('Focus: back to it', 'ok');
      }
    } else if (f) live.set({ tick: live.get().tick + 1 });
    if (n % 20 === 0) cap();
    // The alarm: at its minute, what was last playing (or your liked songs) starts quietly and comes up over twenty seconds.
    if (x.alarm) {
      const now = new Date();
      const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const stamp = `${day(now)} ${hm}`;
      if (hm === x.alarmAt && alarmDone !== stamp) {
        alarmDone = stamp;
        if (!st().playing) {
          if (st().current) {
            engine.duckTo(0, 0);
            engine.toggle();
            engine.duckTo(1, 20000);
          } else if (library.get().likes.length) {
            engine.duckTo(0, 0);
            engine.playQueue([...library.get().likes].sort(() => Math.random() - 0.5));
            engine.duckTo(1, 20000);
          }
        }
        toast(`Alarm: ${hm}. Good morning`, 'ok', 8000);
      }
    }
  }, 1000);

  /* The phone's motion: a shake skips, face down pauses. */
  window.addEventListener('devicemotion', (e) => {
    if (!extras.get().shake) return;
    const a = e.acceleration || e.accelerationIncludingGravity;
    if (!a) return;
    // Without gravity a still phone reads zero; with it, about 9.8.
    const force = Math.hypot(a.x || 0, a.y || 0, a.z || 0) - (e.acceleration ? 0 : 9.8);
    if (force > 18 && Date.now() - lastShake > 1500 && st().current) {
      lastShake = Date.now();
      next(false);
      toast('Shaken: next song', 'ok', 1500);
    }
  });
  window.addEventListener('deviceorientation', (e) => {
    if (!extras.get().flip || e.beta == null) return;
    // Face down: tipped more than 150 degrees front to back.
    const down = Math.abs(e.beta) > 150;
    if (down === flipped) return;
    flipped = down;
    if (down && st().playing) {
      flipPaused = true;
      engine.pause();
    } else if (!down && flipPaused) {
      flipPaused = false;
      if (st().current && !st().playing) engine.toggle();
    }
  });
}

/** iPhones ask before a page may read the motion sensors: this asks, from the tap that switched the habit on. */
export async function allowMotion(): Promise<boolean> {
  const ask = (window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
  if (!ask) return true;
  try {
    return (await ask()) === 'granted';
  } catch {
    return false;
  }
}
