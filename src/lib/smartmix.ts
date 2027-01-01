import { foldBpm, keyDistance } from './bpm';
import type { Lyrics } from './lyrics';

/**
 * Smart Mix, after Offtrack's: play the best part of each song, leave and enter at phrase ends,
 * and put the queue in an order that flows. Everything here works from data the app really has:
 * synced lyric timing, track length and tempo. No audio is analysed.
 */

/** Where the hook is: the first time the song's most repeated line is sung. */
export function bestPart(ly: Lyrics | null | undefined): number | null {
  if (!ly?.synced) return null;
  const seen = new Map<string, { n: number; t: number }>();
  for (const l of ly.lines) {
    if (l.kind !== 'line' || l.bg) continue;
    const key = l.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (key.length < 8) continue;
    const e = seen.get(key);
    if (e) e.n++;
    else seen.set(key, { n: 1, t: l.t });
  }
  let best: { n: number; t: number } | null = null;
  for (const e of seen.values()) if (e.n >= 2 && (!best || e.n > best.n || (e.n === best.n && e.t < best.t))) best = e;
  return best ? best.t : null;
}

export interface Highlight {
  /** Where a song is entered when it is mixed in. */
  start: number;
  /** Where it has been faded out by. */
  end: number;
  /** What the two points were taken from. */
  from: 'hook' | 'lyrics' | 'length' | 'whole';
}

/** The lyric-line boundary nearest to `t`, if one lies within `reach` seconds. */
function snap(points: number[], t: number, reach: number): number | null {
  let best: number | null = null;
  for (const p of points) if (Math.abs(p - t) <= reach && (best == null || Math.abs(p - t) < Math.abs(best - t))) best = p;
  return best;
}

/**
 * The part of a song Smart Mix plays: `pct` percent of it (never under 45 seconds), placed around the hook.
 * At 100 the whole song plays, less a long instrumental ending.
 */
export function highlight(dur: number, pct: number, ly?: Lyrics | null): Highlight {
  const lines = ly?.synced ? ly.lines.filter((l) => l.kind === 'line' && !l.bg) : [];
  const vocalEnd = lines.length ? lines[lines.length - 1].end : null;
  // A long outro is cut short even when whole songs are played: the next song arrives a few bars after the last line.
  const wholeEnd = vocalEnd != null && dur - vocalEnd > 18 ? Math.min(dur - 0.4, vocalEnd + 8) : dur - 0.4;
  if (!dur || dur < 80 || pct >= 100) return { start: 0, end: Math.max(0, wholeEnd), from: 'whole' };

  const want = Math.min(dur, Math.max(45, (dur * pct) / 100));
  if (lines.length >= 4 && vocalEnd != null) {
    const vocalStart = lines[0].t;
    const hook = bestPart(ly);
    // With no repeated line to call a hook, a third of the way through the vocal is the usual place for the first chorus.
    const anchor = hook ?? vocalStart + (vocalEnd - vocalStart) * 0.3;
    // The hook sits about two fifths into the part that is played, so there is a run-up to it.
    const raw = Math.min(Math.max(anchor - want * 0.4, Math.max(0, vocalStart - 4)), Math.max(0, vocalEnd - want));
    const lineStart = snap(lines.map((l) => l.t), raw, 10);
    let start = Math.max(0, (lineStart ?? raw) - 1);
    if (start < 8) start = 0; // not worth skipping a few seconds
    const lineEnd = snap(lines.map((l) => l.end), start + want, 10);
    let end = Math.min(dur - 0.4, (lineEnd ?? start + want) + 0.8);
    if (dur - end < 14) end = Math.min(dur - 0.4, wholeEnd); // nearly at the end anyway: play it out
    return { start, end, from: hook != null ? 'hook' : 'lyrics' };
  }
  // No synced lyrics: skip the opening and play the same share from there.
  let start = Math.min(dur * 0.16, 35);
  if (start < 8) start = 0;
  let end = Math.min(dur - 0.4, start + want);
  if (dur - end < 14) end = dur - 0.4;
  return { start, end, from: 'length' };
}

/**
 * Put songs in an order that flows: each one is followed by the song nearest to it in tempo, and,
 * where keys are known, in a key that mixes cleanly with it. Songs with no known tempo are spread evenly
 * through the result. `fresh` picks among the three nearest at random, so pressing it again gives a different mix.
 */
export function orderForFlow<T>(tracks: T[], bpmOf: (t: T) => number | null | undefined, seedBpm: number | null, fresh = false, keyOf: (t: T) => number | null | undefined = () => null, seedKey: number | null = null): T[] {
  const known = tracks.filter((t) => bpmOf(t));
  const unknown = tracks.filter((t) => !bpmOf(t));
  const tempo = (t: T) => foldBpm(bpmOf(t) as number);
  const left = known.slice();
  const chain: T[] = [];
  let at = seedBpm ? foldBpm(seedBpm) : left.length ? tempo(left[Math.floor(left.length / 2)]) : 0;
  let key = seedKey;
  // A key that clashes costs about as much as a 5% difference in tempo.
  const cost = (t: T) => {
    const k = keyOf(t);
    return Math.abs(Math.log2(tempo(t) / at)) + (key != null && k != null ? keyDistance(key, k) * 0.035 : 0.035);
  };
  while (left.length) {
    left.sort((a, b) => cost(a) - cost(b));
    const pick = fresh ? Math.floor(Math.random() * Math.min(3, left.length)) : 0;
    const [next] = left.splice(pick, 1);
    chain.push(next);
    at = tempo(next);
    key = keyOf(next) ?? null;
  }
  if (!unknown.length) return chain;
  const pool = fresh ? unknown.slice().sort(() => Math.random() - 0.5) : unknown;
  const out: T[] = [];
  const every = (chain.length + pool.length) / pool.length;
  let placed = 0;
  for (let i = 0; chain.length || placed < pool.length; i++) {
    if (placed < pool.length && (i + 1 >= (placed + 1) * every || !chain.length)) out.push(pool[placed++]);
    else out.push(chain.shift() as T);
  }
  return out;
}

/**
 * How energetic a song is, from what is known about it: how loud it was mastered and how fast it is.
 * Returns null when neither is known.
 */
export function energyOf(t: { bpm: number | null; gain: number | null }): number | null {
  if (t.bpm == null && t.gain == null) return null;
  // Loudness runs from about -3 dB (quiet, dynamic) to -13 dB (loud, dense); tempo from 70 to 140 once folded.
  const loud = t.gain == null ? 0.5 : Math.min(1, Math.max(0, (-t.gain - 3) / 10));
  const fast = t.bpm == null ? 0.5 : Math.min(1, Math.max(0, (foldBpm(t.bpm) - 70) / 70));
  return loud * 0.6 + fast * 0.4;
}

/** Arrange songs as an arc: start mellow, build to a peak about two thirds of the way through, then wind down. Songs with no energy figure sit in the middle of the climb. */
export function energyArc<T>(tracks: T[], energy: (t: T) => number | null): T[] {
  const known = tracks.filter((t) => energy(t) != null).sort((a, b) => (energy(a) as number) - (energy(b) as number));
  const unknown = tracks.filter((t) => energy(t) == null);
  const sorted = [...known.slice(0, Math.floor(known.length / 2)), ...unknown, ...known.slice(Math.floor(known.length / 2))];
  const up: T[] = [];
  const down: T[] = [];
  sorted.forEach((t, i) => (i % 3 === 2 ? down : up).push(t));
  return [...up, ...down.reverse()];
}

/** Run `job` over `items`, a few at a time, keeping the results in order. */
export async function inBatches<T, R>(items: T[], size: number, job: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await job(items[i]);
      }
    }),
  );
  return out;
}
