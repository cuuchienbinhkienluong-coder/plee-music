import { api, qs } from './api';
import { engine } from './engine';
import { createStore } from './store';
import type { Track } from './types';

/**
 * A sound effect when the featured artist's verse comes on.
 *
 * The sound is one from myinstants.com (a site of short sounds that anyone may upload): a handful are offered, and
 * any other can be searched for. When it is played is read from the lyrics: lyrics timed the way Apple Music's are
 * say which voice sings each line, so the moment a second voice takes over from the one who carries the song is
 * known to the second. Songs whose lyrics don't say who is singing get no sound: nothing is guessed.
 * It is only looked for in songs that credit more than one artist.
 */
export interface FxSound {
  name: string;
  url: string;
}
export const FX_SOUNDS: FxSound[] = [
  { name: 'Airhorn DJ', url: 'https://www.myinstants.com/media/sounds/dj-airhorn-sound-effect.mp3' },
  { name: 'Rap air horn', url: 'https://www.myinstants.com/media/sounds/air-horn_1.mp3' },
  { name: 'Vine boom', url: 'https://www.myinstants.com/media/sounds/vine-boom.mp3' },
  { name: 'Record scratch', url: 'https://www.myinstants.com/media/sounds/record-scratch-clean.mp3' },
  { name: 'Let’s go', url: 'https://www.myinstants.com/media/sounds/lets-go-meme_m93gdas.mp3' },
  { name: 'Ta-da', url: 'https://www.myinstants.com/media/sounds/ta-da_yrvBrlS.mp3' },
];
export interface FeatFx {
  on: boolean;
  sound: FxSound;
  /** 0 to 1. */
  volume: number;
  /** Every time a featured voice takes over, not only the first time each one is heard. */
  every: boolean;
  /** Turn the music down a little while the sound plays. */
  duck: boolean;
}
const KEY = 'plee.featfx';
const DEFAULTS: FeatFx = { on: false, sound: FX_SOUNDS[0], volume: 0.7, every: false, duck: true };
/** Only sounds kept on myinstants.com are played. */
export const fromMyinstants = (url: string) => /^https:\/\/www\.myinstants\.com\/media\/sounds\/[\w.%()-]+\.mp3$/.test(url);
function read(): FeatFx {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULTS;
    const s = { ...DEFAULTS, ...raw };
    return { ...s, sound: s.sound && fromMyinstants(String(s.sound.url)) ? { name: String(s.sound.name).slice(0, 60), url: s.sound.url } : DEFAULTS.sound, volume: Math.min(1, Math.max(0.05, Number(s.volume) || 0.7)) };
  } catch {
    return DEFAULTS;
  }
}
export const featfx = createStore<FeatFx>(read());
featfx.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(featfx.get()));
  } catch {
    /* kept for this visit only */
  }
});

/** What is known about the song that is playing: where its featured voices come in. */
export interface FeatNow {
  id: string;
  /** off: the feature is off · solo: one artist only · looking · none: the lyrics don't say who sings · ready */
  status: 'off' | 'solo' | 'looking' | 'none' | 'ready';
  moments: number[];
  /** How many times the sound has been played in this song. */
  fired: number;
}
export const featNow = createStore<FeatNow>({ id: '', status: 'off', moments: [], fired: 0 });

export const searchSounds = (q: string) => api<{ sounds: FxSound[] }>(`/api/sources?${qs({ action: 'sfx', q })}`).then((r) => r.sounds.filter((s) => fromMyinstants(s.url)));

/** A song that credits more than one artist. */
export const hasFeature = (t: Pick<Track, 'title' | 'artist' | 'artists'>) => (t.artists?.length || 0) > 1 || /,|&| x | feat\.?\s| ft\.?\s| with /i.test(t.artist) || /\b(feat|ft)\b\.?|\(with /i.test(t.title);

/**
 * The moments a featured voice takes over. The voice with the most lines is taken to carry the song; a moment is
 * a line sung by another voice straight after a line that wasn't theirs. Unless `every` is set, each voice counts
 * only the first time it is heard.
 */
export function featMoments(lines: [number, string][], every: boolean): number[] {
  const count = new Map<string, number>();
  for (const [, v] of lines) count.set(v, (count.get(v) || 0) + 1);
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const out: number[] = [];
  const heard = new Set<string>();
  let prev = '';
  for (const [t, v] of lines) {
    if (v !== prev && v !== main && (every || !heard.has(v))) out.push(t);
    heard.add(v);
    prev = v;
  }
  return out;
}

const sfx = typeof Audio === 'undefined' ? null : new Audio();
if (sfx) sfx.preload = 'auto';
let unduck = 0;
/** Play a sound once: the chosen one when a verse comes on, or any one to hear what it is. */
export function playFx(sound: FxSound = featfx.get().sound, duck = false) {
  if (!sfx || !fromMyinstants(sound.url)) return;
  sfx.src = sound.url;
  sfx.volume = featfx.get().volume;
  sfx.currentTime = 0;
  void sfx.play().catch(() => {});
  if (!duck) return;
  // The music steps back for the sound, and comes up again when it is over (three seconds at most).
  engine.duckTo(0.4, 120);
  clearTimeout(unduck);
  const up = () => {
    clearTimeout(unduck);
    sfx.removeEventListener('ended', up);
    engine.duckTo(1, 350);
  };
  sfx.addEventListener('ended', up);
  unduck = window.setTimeout(up, 3000);
}

const voices = new Map<string, Promise<[number, string][] | null>>();
function getVoices(t: Track): Promise<[number, string][] | null> {
  let p = voices.get(t.videoId);
  if (!p) {
    p = api<{ found: boolean; lines: [number, string][] }>(`/api/lyrics?${qs({ voices: 1, videoId: t.videoId, title: t.title, artist: t.artist, duration: t.duration || undefined })}`).then(
      (r) => (r.found ? r.lines : null),
      () => {
        voices.delete(t.videoId);
        return null;
      },
    );
    voices.set(t.videoId, p);
  }
  return p;
}

let key = '';
let last = 0;
function look() {
  const f = featfx.get();
  const t = engine.getState().current;
  const k = `${t?.videoId || ''}|${f.on}|${f.every}`;
  if (k === key) return;
  key = k;
  last = engine.now();
  const id = t?.videoId || '';
  if (!f.on || !t) return featNow.set({ id, status: 'off', moments: [], fired: 0 });
  if (/^(pc|rb):/.test(id) || !hasFeature(t)) return featNow.set({ id, status: 'solo', moments: [], fired: 0 });
  featNow.set({ id, status: 'looking', moments: [], fired: 0 });
  void getVoices(t).then((lines) => {
    if (key !== k) return;
    const moments = lines ? featMoments(lines, f.every) : [];
    featNow.set({ id, status: moments.length ? 'ready' : 'none', moments, fired: 0 });
  });
}
function tick() {
  const st = engine.getState();
  const n = featNow.get();
  const now = engine.now();
  const was = last;
  last = now;
  if (n.status !== 'ready' || !st.playing || st.buffering || n.id !== st.current?.videoId) return;
  // A moment is passed when the song plays across it (not when it is jumped over by more than a second and a half).
  const hit = n.moments.some((m) => was < m && now >= m && now - m < 1.5);
  if (!hit) return;
  playFx(featfx.get().sound, featfx.get().duck);
  featNow.set({ fired: n.fired + 1 });
}
let started = false;
export function initFeatFx() {
  if (started) return;
  started = true;
  engine.subscribe(look);
  featfx.subscribe(look);
  window.setInterval(tick, 150);
  look();
}
