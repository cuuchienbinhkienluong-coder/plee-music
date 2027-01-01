import { myLrc, parseLrc } from './myLrc';
import { api, qs } from './api';
import { buildLyrics, NO_LYRICS, type Lyrics } from './lyrics';
import { analyseClip } from './bpm';
import { createStore, eff, settings, LYRIC_PROVIDERS } from './store';
import type { Track } from './types';

export interface Tempo {
  bpm: number | null;
  source: 'deezer' | 'measured' | null;
  /** The catalogue's loudness figure in dB (more negative = louder), when it has one. */
  gain: number | null;
  /** Estimated key: 0-11 C to B major, 12-23 C to B minor. Looked for only while Smart Mix is on. */
  key: number | null;
}

export interface TrackInfo extends Tempo {
  lyrics: Lyrics;
  vocalStart: number | null;
  vocalEnd: number | null;
}

type Basic = Pick<Track, 'videoId' | 'title' | 'artist' | 'duration'>;

const lyricsCache = new Map<string, Promise<Lyrics>>();
const tempoCache = new Map<string, Promise<Tempo>>();
const resolved = new Map<string, TrackInfo>();
const subs = new Set<() => void>();

export function getLyrics(t: Basic): Promise<Lyrics> {
  // A radio station has no lyrics to look for.
  if (t.videoId.startsWith('rb:')) return Promise.reject(new Error('Live radio has no lyrics.'));
  if (t.videoId.startsWith('pc:')) return Promise.reject(new Error('A podcast episode has no lyrics.'));
  // Lyrics the listener has timed for this song (the LRC editor) come before anything a provider has.
  const mine = myLrc.get().by[t.videoId];
  if (mine) {
    const lines = parseLrc(mine);
    if (lines.length) return Promise.resolve(buildLyrics({ found: true, synced: true, lines, plain: lines.map((l) => l.text).join('\n'), source: 'your own timing' }));
  }
  // Only the providers the listener left switched on are asked.
  const on = settings.get().lyricProviders;
  const some = on.length < LYRIC_PROVIDERS.length ? on.join(',') : undefined;
  const key = `${t.videoId}|${some || ''}`;
  let p = lyricsCache.get(key);
  if (!p) {
    p = api<Parameters<typeof buildLyrics>[0]>(`/api/lyrics?${qs({ videoId: t.videoId, title: t.title, artist: t.artist, duration: t.duration || undefined, p: some })}`)
      .then(buildLyrics)
      .catch((err) => {
        lyricsCache.delete(key);
        throw err;
      });
    lyricsCache.set(key, p);
  }
  return p;
}

interface TempoApi {
  bpm: number | null;
  source: 'deezer' | 'measured' | null;
  gain?: number | null;
  key?: number | null;
  preview?: string | null;
}

/* What has been learnt about songs (tempo and loudness) is kept in this browser, so it isn't looked up or measured twice. */
const AKEY = 'verse.analysis';
interface Saved {
  b: number | null;
  s: 'deezer' | 'measured' | null;
  g: number | null;
  /** True when the tempo was left unmeasured because analysis was set to "Battery saver". */
  k?: boolean;
  /** Key, once it has been looked for (null: none could be found). */
  y?: number | null;
}
let saved: Record<string, Saved> = {};
try {
  const raw = JSON.parse(localStorage.getItem(AKEY) || '{}');
  if (raw && typeof raw === 'object') saved = raw as Record<string, Saved>;
} catch {
  /* unreadable: start empty */
}
const sizeOf = () => ({ songs: Object.keys(saved).length, bytes: Object.keys(saved).length ? JSON.stringify(saved).length : 0 });
export const analysis = createStore(sizeOf());

function remember(id: string, t: Tempo, skipped: boolean, keyed: boolean) {
  saved[id] = { b: t.bpm, s: t.source, g: t.gain, ...(skipped ? { k: true } : {}), ...(keyed ? { y: t.key } : {}) };
  const ids = Object.keys(saved);
  if (ids.length > 1500) for (const old of ids.slice(0, ids.length - 1500)) delete saved[old];
  try {
    localStorage.setItem(AKEY, JSON.stringify(saved));
  } catch {
    /* storage full or blocked: keep it for this session only */
  }
  analysis.set(sizeOf());
}

/** Forget everything learnt about songs on this device. Songs are looked up again the next time they come up. */
export function clearAnalysis() {
  saved = {};
  try {
    localStorage.removeItem(AKEY);
  } catch {
    /* nothing to remove */
  }
  tempoCache.clear();
  infoCache.clear();
  resolved.clear();
  analysis.set(sizeOf());
  subs.forEach((fn) => fn());
}

/** A song's tempo. `withKey` also asks for its musical key (which takes a download of its 30-second preview). */
export function getTempo(t: Basic, withKey = false): Promise<Tempo> {
  if (t.videoId.startsWith('rb:') || t.videoId.startsWith('pc:')) return Promise.resolve({ bpm: null, source: null, gain: null, key: null });
  const cacheKey = withKey ? `${t.videoId}|key` : t.videoId;
  let p = tempoCache.get(cacheKey);
  if (!p) {
    p = (async (): Promise<Tempo> => {
      const low = eff(settings.get()).automixPerf === 'low';
      // The key is only worth a preview download while Smart Mix is choosing what follows what.
      const wantKey = withKey || (!low && settings.get().transition === 'smartmix');
      const hit = saved[t.videoId];
      if (hit && (hit.b || !hit.k || low) && (!wantKey || hit.y !== undefined)) return { bpm: hit.b, source: hit.s, gain: hit.g, key: hit.y ?? null };
      const r = await api<TempoApi>(`/api/tempo?${qs({ videoId: t.videoId, title: t.title, artist: t.artist, duration: t.duration || undefined, key: wantKey ? 1 : undefined })}`);
      const gain = typeof r.gain === 'number' ? r.gain : null;
      let bpm = r.bpm;
      let source = r.source;
      let key = typeof r.key === 'number' && r.key >= 0 && r.key < 24 ? r.key : null;
      const needBpm = !bpm;
      const needKey = wantKey && key == null;
      // "Battery saver": never measure in the browser; songs without a published tempo simply crossfade.
      if (r.preview && (!low || withKey) && (needBpm || needKey)) {
        // Whatever the catalogue doesn't publish is measured from the 30-second preview clip, then shared.
        const m = await analyseClip(r.preview, needKey).catch(() => null);
        if (m) {
          if (needBpm && m.bpm) {
            bpm = m.bpm;
            source = 'measured';
          }
          if (needKey) key = m.key;
          const share = { bpm: needBpm && m.bpm && m.bpm >= 50 && m.bpm <= 220 ? m.bpm : undefined, key: needKey && m.key != null ? m.key : undefined };
          // Shared with other listeners, except for songs on a private Navidrome server or on this device.
          if (!/^(nd|lf|bx):/.test(t.videoId) && (share.bpm || share.key != null)) api('/api/tempo', { method: 'POST', body: { videoId: t.videoId, ...share } }).catch(() => {});
        }
      }
      const out: Tempo = { bpm: bpm || null, source: bpm ? source : null, gain, key };
      remember(t.videoId, out, !bpm && low && !!r.preview, wantKey);
      return out;
    })().catch(() => ({ bpm: null, source: null, gain: null, key: null }));
    tempoCache.set(cacheKey, p);
  }
  return p;
}

const infoCache = new Map<string, Promise<TrackInfo>>();
/** A song's lyrics have changed (timed by hand, or that timing taken away): what was worked out from the old ones is dropped. */
export function forgetInfo(videoId: string) {
  infoCache.delete(videoId);
  resolved.delete(videoId);
  subs.forEach((fn) => fn());
}

/** Everything the transition planner needs about a track: tempo plus where the vocals start and stop. */
export function getInfo(t: Basic): Promise<TrackInfo> {
  let p = infoCache.get(t.videoId);
  if (!p) {
    p = Promise.all([getLyrics(t).catch(() => NO_LYRICS), getTempo(t)]).then(([lyrics, tempo]) => {
      const info: TrackInfo = { ...tempo, lyrics, vocalStart: lyrics.vocalStart, vocalEnd: lyrics.vocalEnd };
      resolved.set(t.videoId, info);
      subs.forEach((fn) => fn());
      return info;
    });
    infoCache.set(t.videoId, p);
  }
  return p;
}

export const peekInfo = (videoId: string) => resolved.get(videoId);

export function onInfo(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

// Leaving "Battery saver" lets the songs it skipped be measured after all.
let mixMode = settings.get().transition;
let perf = eff(settings.get()).automixPerf;
settings.subscribe(() => {
  // Turning Smart Mix on makes keys worth knowing: songs already looked up this session are asked about again.
  const mode = settings.get().transition;
  if (mode !== mixMode) {
    mixMode = mode;
    if (mode === 'smartmix') {
      tempoCache.clear();
      infoCache.clear();
    }
  }
  const now = eff(settings.get()).automixPerf;
  if (now === perf) return;
  const was = perf;
  perf = now;
  if (was !== 'low') return;
  for (const [id, v] of Object.entries(saved)) {
    if (!v.k) continue;
    tempoCache.delete(id);
    infoCache.delete(id);
    resolved.delete(id);
  }
});
