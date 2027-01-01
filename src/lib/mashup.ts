import { Deck, YT_STATE } from './yt';
import { Chaser, type JamSnapshot } from './jam';
import type { Lyrics } from './lyrics';

/**
 * Mashup: song 1 plays as it is; after one of its parts (its intro, a verse or a hook) a part of song 2 is sung
 * over the beat of song 1's next part; then song 1 carries on as it is.
 *
 * Three players are kept in step: song 1 itself (the clock), an instrumental upload of song 1 and an acapella upload
 * of song 2. Where the parts of a song begin and end is read from its synced lyrics: the lines that come back are
 * its hook, the stretches between them are its verses. Nothing is separated or re-rendered.
 */

export interface Part {
  kind: 'intro' | 'verse' | 'hook' | 'outro';
  /** Which verse or hook this is, counting from 1. */
  n: number;
  start: number;
  end: number;
  /** Where the first word of the part is sung (its start, for parts with no words). */
  first: number;
}

export interface Parts {
  parts: Part[];
  /** "lyrics" when read from synced lyrics; "length" when there are none and the parts are a guess from the song's length. */
  from: 'lyrics' | 'length';
}

export const partName = (p: Part) => (p.kind === 'intro' ? 'the intro' : p.kind === 'outro' ? 'the outro' : `${p.kind} ${p.n}`);

const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** With no synced lyrics, the usual shape of a song is laid over its length. */
function guess(dur: number): Parts {
  const shape: [Part['kind'], number, number][] = [
    ['intro', 0, 0.07],
    ['verse', 0.07, 0.27],
    ['hook', 0.27, 0.4],
    ['verse', 0.4, 0.58],
    ['hook', 0.58, 0.72],
    ['verse', 0.72, 0.84],
    ['hook', 0.84, 0.95],
    ['outro', 0.95, 1],
  ];
  const n = { intro: 0, verse: 0, hook: 0, outro: 0 };
  return { from: 'length', parts: dur > 0 ? shape.map(([kind, a, b]) => ({ kind, n: ++n[kind], start: a * dur, end: b * dur, first: a * dur + (kind === 'intro' ? 0 : 0.35) })) : [] };
}

/** A song's parts, in order, covering it from start to end. */
export function songParts(ly: Lyrics | null | undefined, dur: number): Parts {
  const lines = ly?.synced ? ly.lines.filter((l) => l.kind === 'line' && !l.bg && l.text.trim()) : [];
  if (lines.length < 6) return guess(dur);
  const total = dur > 0 ? dur : lines[lines.length - 1].end + 5;

  // A line that is sung more than once belongs to the hook.
  const keys = lines.map((l) => keyOf(l.text));
  const count = new Map<string, number>();
  for (const k of keys) if (k.length >= 6) count.set(k, (count.get(k) || 0) + 1);
  let rep = keys.map((k) => (count.get(k) || 0) >= 2);
  // One new line inside a hook is a variation of it; one repeated line inside a verse is not a hook.
  rep = rep.map((r, i) => r || (!!rep[i - 1] && !!rep[i + 1]));
  rep = rep.map((r, i) => r && (!!rep[i - 1] || !!rep[i + 1]));

  // Runs of the same kind, with runs too short to be a part of their own joined to the one before.
  const runs: { hook: boolean; a: number; b: number }[] = [];
  rep.forEach((r, i) => {
    const last = runs[runs.length - 1];
    if (last && last.hook === r) last.b = i;
    else runs.push({ hook: r, a: i, b: i });
  });
  const long = (r: { a: number; b: number }) => lines[r.b].end - lines[r.a].t >= 7;
  const merged: typeof runs = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && (!long(r) || last.hook === r.hook)) last.b = r.b;
    else merged.push({ ...r });
  }
  if (merged.length > 1 && !long(merged[0])) {
    merged[1].a = merged[0].a;
    merged.shift();
  }
  if (merged.length < 2) return guess(dur);

  // A part begins just before its first word, never before the last word of the part ahead of it has finished.
  const edge = (k: number) => {
    const first = lines[merged[k].a].t;
    return k === 0 ? Math.max(0, first - 0.35) : Math.max(first - 0.35, Math.min(lines[merged[k - 1].b].end, first - 0.08));
  };
  const parts: Part[] = [];
  const n = { verse: 0, hook: 0 };
  const begin = edge(0);
  if (begin >= 4) parts.push({ kind: 'intro', n: 1, start: 0, end: begin, first: 0 });
  const lastEnd = Math.min(total, lines[merged[merged.length - 1].b].end + 0.6);
  const outro = total - lastEnd >= 6;
  merged.forEach((r, k) => {
    const kind = r.hook ? 'hook' : 'verse';
    parts.push({ kind, n: ++n[kind], start: k === 0 && begin < 4 ? 0 : edge(k), end: k + 1 < merged.length ? edge(k + 1) : outro ? lastEnd : total, first: lines[r.a].t });
  });
  if (outro) parts.push({ kind: 'outro', n: 1, start: lastEnd, end: total, first: lastEnd });
  return { from: 'lyrics', parts };
}

export interface MashPlan {
  /** Index, in song 1's parts, of the part the mashup follows; the part after it is the one sung over. */
  after: number;
  /** Index, in song 2's parts, of the part that is taken. */
  take: number;
  /** Second of song 1 where its instrumental takes over. */
  cutIn: number;
  /** Second of song 1 where it returns as it is. */
  cutOut: number;
  /** Second of song 1 where the first word of song 2's part lands. */
  landAt: number;
  /** Seconds of the acapella where the part taken starts and ends. */
  vocalStart: number;
  vocalEnd: number;
  /** The whole of song 2's part fits; false when it is cut short by song 1 coming back. */
  whole: boolean;
  /** "Acapella over beat": the part is sung over song 1's own intro, before its first words (then `after` is -1). */
  intro: boolean;
  /** How many bars of song 1 the mix runs for, when the tempo is known. */
  bars: number | null;
  /** The mix was fitted to whole phrases of this many bars (0: it wasn't). */
  phrase: number;
}

/**
 * A transition macro: how the hand-over from the song to its instrumental and back is played, and how the vocals come
 * in over it. YouTube's players give a page their volume and nothing else, so a macro is made of levels and timing;
 * filters and echoes can't be put on them.
 */
export interface Macro {
  name: string;
  /** Length of each hand-over, in beats of song 1 (0 is a cut). */
  fade: number;
  /** "smooth" keeps the loudness even through the hand-over; "linear" dips in the middle; "cut" switches at once. */
  curve: 'smooth' | 'linear' | 'cut';
  /** Beats the vocals take to come up to full (0: they are simply there). */
  vocalIn: number;
  /** Beats the vocals take to fade away at the end of their part. */
  vocalOut: number;
  /** How far the beat is turned down while the vocals are sung, 0 to 0.6. */
  duck: number;
}
export const MACROS: Macro[] = [
  { name: 'Quick blend', fade: 1, curve: 'smooth', vocalIn: 0.25, vocalOut: 1, duck: 0 },
  { name: 'Drop in', fade: 0, curve: 'cut', vocalIn: 0, vocalOut: 0.5, duck: 0 },
  { name: 'Long blend', fade: 8, curve: 'smooth', vocalIn: 4, vocalOut: 4, duck: 0.15 },
  { name: 'Radio duck', fade: 2, curve: 'smooth', vocalIn: 1, vocalOut: 2, duck: 0.4 },
  { name: 'Dip and return', fade: 4, curve: 'linear', vocalIn: 2, vocalOut: 2, duck: 0.2 },
];
export function cleanMacro(m: Partial<Macro> | null | undefined): Macro {
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return { name: String(m?.name || 'Custom').slice(0, 24), fade: n(m?.fade, 0, 16, 1), curve: m?.curve === 'linear' || m?.curve === 'cut' ? m.curve : 'smooth', vocalIn: n(m?.vocalIn, 0, 8, 0.25), vocalOut: n(m?.vocalOut, 0, 8, 1), duck: n(m?.duck, 0, 0.6, 0) };
}

/** The parts of song 1 a mashup can follow: every part that has another one after it. */
export const followable = (one: Part[]) => one.map((_, i) => i).filter((i) => i + 1 < one.length);
/** The parts of song 2 that can be taken: the ones with words. */
export const takeable = (two: Part[]) => two.map((_, i) => i).filter((i) => two[i].kind === 'verse' || two[i].kind === 'hook');

/**
 * Lay the mashup out. Unless told otherwise, song 2's first verse comes in after song 1's first hook.
 * `rate` is the speed the acapella plays at; `nudge` moves where its first word lands, in seconds.
 */
/** The parts of song 1 that have room for a verse over the intro: an intro of eight seconds or more. */
export const hasIntro = (one: Part[]) => one[0]?.kind === 'intro' && one[0].end - one[0].start >= 8 && one.length > 1;

/**
 * `intro`: sing the part over song 1's own intro, before its first words ("acapella over beat").
 * `phrase` (8 or 16) with `beat` (seconds per beat of song 1): the mix is fitted to whole phrases of that many bars,
 * counted from where it starts, so song 1 comes back on a phrase and not in the middle of one.
 */
export function planMashup(one: Part[], two: Part[], dur1: number, rate: number, choice: { after?: number; take?: number; nudge?: number; intro?: boolean; phrase?: number; beat?: number } = {}): MashPlan | null {
  const canFollow = followable(one);
  const canTake = takeable(two);
  if (!canFollow.length || !canTake.length || !(dur1 > 20)) return null;
  const firstOf = (kind: Part['kind']) => canFollow.find((i) => one[i].kind === kind);
  const after = choice.after != null && canFollow.includes(choice.after) ? choice.after : (firstOf('hook') ?? firstOf('verse') ?? canFollow[0]);
  const take = choice.take != null && canTake.includes(choice.take) ? choice.take : (canTake.find((i) => two[i].kind === 'verse' && two[i].end - two[i].first >= 8) ?? canTake[0]);
  const intro = !!choice.intro && hasIntro(one);
  // Over the intro, the mix starts just after the song does and runs to its first words.
  const over = intro ? { ...one[0], start: 0.4, first: 0.4 + (one[0].end > 14 ? 1.2 : 0.6) } : one[after + 1];
  const part = two[take];
  const r = rate > 0 ? rate : 1;
  const bar = choice.beat && choice.beat > 0.2 ? choice.beat * 4 : 0;

  const cutIn = over.start;
  const landAt = Math.max(cutIn + 0.05, over.first + (choice.nudge || 0));
  const length = (part.end - part.first) / r;
  const sungTo = landAt + length;
  // Song 1 comes back at its next part when song 2's part ends near there (or runs past it). When the part sung
  // over is short, or song 2's part ends long before it does, song 1 comes back as soon as song 2 has finished.
  const natural = over.end;
  const roomy = natural - cutIn >= 12;
  let cutOut = Math.min(dur1 - 0.5, intro ? Math.min(natural - 0.15, sungTo + 0.3) : roomy && sungTo >= natural - 9 ? natural : sungTo + 0.3);
  // Fitted to whole phrases: the nearest count of 8 (or 16) bars, at least one, that still ends inside the song
  // (and, over the intro, before its first words).
  let phrase = 0;
  if (bar && (choice.phrase === 8 || choice.phrase === 16)) {
    const len = choice.phrase * bar;
    const limit = intro ? natural - 0.15 : dur1 - 0.5;
    let n = Math.max(1, Math.round((cutOut - cutIn) / len));
    while (n > 1 && cutIn + n * len > limit) n--;
    if (cutIn + n * len <= limit) {
      cutOut = cutIn + n * len;
      phrase = choice.phrase;
    }
  }
  if (cutOut - cutIn < 3) return null;
  const vocalEnd = Math.min(part.end, part.first + (cutOut - landAt) * r);
  return { after: intro ? -1 : after, take, cutIn, cutOut, landAt, vocalStart: part.first, vocalEnd, whole: vocalEnd >= part.end - 0.5, intro, bars: bar ? Math.round(((cutOut - cutIn) / bar) * 10) / 10 : null, phrase };
}

export interface MashConfig extends Pick<MashPlan, 'cutIn' | 'cutOut' | 'landAt' | 'vocalStart' | 'vocalEnd'> {
  /** Song 1 as it is: an id any player here can play. */
  origId: string;
  /** An instrumental upload of song 1. */
  instId: string;
  /** An acapella upload of song 2. */
  vocalId: string;
  /** Playback rate of the acapella so its tempo matches song 1. */
  rate: number;
  /** Seconds the instrumental upload runs ahead of the song itself (uploads often start a moment early or late). */
  instOffset: number;
  songVol: number;
  vocalVol: number;
  /** How the hand-overs are played, and the length of one beat of song 1 in seconds (the macro counts in beats). */
  macro?: Macro;
  beat?: number;
}

export interface MashSnapshot extends JamSnapshot {
  /** Where the mashup is: song 1 before the mix, the mix itself, or song 1 after it. */
  phase: 'before' | 'mix' | 'after';
}

/** Seconds before the mix that the instrumental and the acapella are started, silently, to be lined up. */
const LEAD = 4;
/** Length of the hand-over between song 1 and its instrumental. */
const FADE = 0.4;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const live = (d: Deck) => d.state === YT_STATE.PLAYING || d.state === YT_STATE.BUFFERING;

export class MashupSession {
  cfg: MashConfig | null = null;
  playing = false;
  ready = false;
  loading = false;
  /** Called when one of the three won't play, so the page can try another upload or say so. */
  onError: ((side: 'orig' | 'inst' | 'vocal', code: number) => void) | null = null;

  /** Song 1 as it is. The other two players are shared with the remix (see JamSession). */
  orig: Deck;
  private inst: Deck;
  private vocal: Deck;
  private seq = 0;
  private timer = 0;
  private playedAt = 0;
  private fixed = { inst: 0, vocal: 0 };
  private chase = { inst: new Chaser(), vocal: new Chaser() };
  private level = new Map<Deck, number>();

  constructor(orig: Deck, inst: Deck, vocal: Deck) {
    this.orig = orig;
    this.inst = inst;
    this.vocal = vocal;
  }

  /** Listen to the players. Called whenever the mashup takes the shared two over from the remix. */
  bind() {
    this.orig.onError = (c) => this.onError?.('orig', c);
    this.inst.onError = (c) => this.onError?.('inst', c);
    this.vocal.onError = (c) => this.onError?.('vocal', c);
    this.inst.onState = null;
    this.vocal.onState = null;
    this.orig.onState = (s) => {
      if (this.orig.priming) return;
      if (s === YT_STATE.ENDED) {
        this.pause();
        this.orig.seek(0);
      } else if (s === YT_STATE.PAUSED && this.playing && performance.now() - this.playedAt > 900) {
        // Paused by the browser or the phone, not by us.
        this.pause();
      }
    };
  }

  /** Where the acapella should be when song 1 is at `tau`. */
  private want(tau: number): number {
    const c = this.cfg as MashConfig;
    return c.vocalStart + (tau - c.landAt) * c.rate;
  }

  private gain(d: Deck, g: number) {
    const v = Math.round(clamp(g, 0, 1) * 100) / 100;
    if (this.level.get(d) === v) return;
    this.level.set(d, v);
    d.setGain(v);
  }

  async load(cfg: MashConfig): Promise<boolean> {
    const seq = ++this.seq;
    this.halt();
    this.cfg = cfg;
    this.ready = false;
    this.loading = true;
    this.level.clear();
    try {
      const at = Math.max(0, cfg.cutIn - LEAD);
      await Promise.all([this.orig.prime(cfg.origId, 0), this.inst.prime(cfg.instId, Math.max(0, at + cfg.instOffset)), this.vocal.prime(cfg.vocalId, Math.max(0, this.want(at)))]);
      if (seq !== this.seq) return false;
      this.orig.setRate(1);
      this.inst.setRate(1);
      this.vocal.setRate(cfg.rate);
      this.ready = true;
      return true;
    } catch {
      return false;
    } finally {
      if (seq === this.seq) this.loading = false;
    }
  }

  /** Change the timing, the tempo or the levels without loading anything again. */
  update(patch: Partial<Omit<MashConfig, 'origId' | 'instId' | 'vocalId'>>) {
    if (!this.cfg) return;
    const before = this.cfg;
    this.cfg = { ...before, ...patch };
    if (!this.ready) return;
    if (this.cfg.rate !== before.rate) this.vocal.setRate(this.cfg.rate);
    const moved = (['rate', 'cutIn', 'cutOut', 'landAt', 'vocalStart', 'vocalEnd', 'instOffset'] as const).some((k) => this.cfg![k] !== before[k]);
    if (this.playing) this.tick(moved);
  }

  play() {
    if (!this.ready || !this.cfg) return;
    this.playing = true;
    this.playedAt = performance.now();
    this.level.clear();
    this.tick(true);
    this.orig.play();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(false), 50);
  }

  private halt() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = 0;
  }

  pause() {
    this.halt();
    for (const d of [this.orig, this.inst, this.vocal]) if (d.ready) d.pause();
  }

  seek(tau: number) {
    if (!this.ready) return;
    const t = clamp(tau, 0, Math.max(0, this.orig.duration() - 1));
    this.orig.seek(t);
    this.tick(true, t);
  }

  /**
   * Keep the three in step, and set who is heard. Song 1 is the clock. Its instrumental and the acapella are started
   * a few seconds early, silent, and lined up to it then; once they are heard they are kept in step by running a
   * touch fast or slow, and only moved if they have slipped badly, because moving a player can be heard.
   */
  private tick(force: boolean, tau = this.orig.time()) {
    const c = this.cfg;
    if (!c || !this.ready) return;
    const now = performance.now();
    // 0 while song 1 is heard, 1 while its instrumental is, crossing over at each end of the mix.
    // The macro says how long each hand-over is and what shape it has. A hand-over never takes more than a third of the mix.
    const m = c.macro;
    const beat = c.beat && c.beat > 0.2 ? c.beat : 0.5;
    const fade = m ? clamp(m.curve === 'cut' ? 0.03 : m.fade * beat, 0.03, (c.cutOut - c.cutIn) / 3) : FADE;
    const k = tau < (c.cutIn + c.cutOut) / 2 ? clamp((tau - (c.cutIn - fade / 2)) / fade, 0, 1) : 1 - clamp((tau - (c.cutOut - fade / 2)) / fade, 0, 1);
    const linear = m?.curve === 'linear';
    this.gain(this.orig, c.songVol * (linear ? 1 - k : Math.cos((k * Math.PI) / 2)));

    const near = tau >= c.cutIn - LEAD && tau < c.cutOut + 0.8;
    const keep = (d: Deck, which: 'inst' | 'vocal', want: number, rate: number, heard: boolean) => {
      if (!this.playing) {
        if (force) d.seek(Math.max(0, want));
        return;
      }
      if (!live(d) || force) {
        if (!force && now - this.fixed[which] < 700) return; // just asked it to start; give it a moment
        this.chase[which].release(d, rate);
        d.seek(Math.max(0, want + d.latency * rate));
        d.play();
        this.fixed[which] = now;
        this.chase[which].reset(now);
        return;
      }
      // While it can't be heard it is moved into place; once it can, it is kept there by small changes of speed (see Chaser).
      this.chase[which].follow(d, want, rate, now, !heard);
    };
    const rest = (d: Deck, at: number, which: 'inst' | 'vocal', rate: number) => {
      this.chase[which].release(d, rate);
      this.gain(d, 0);
      if (live(d)) d.pause();
      if (force) d.seek(Math.max(0, at));
    };

    if (near) {
      keep(this.inst, 'inst', tau + c.instOffset, 1, k > 0.05);
      // The beat is turned down under the vocals by as much as the macro asks ("duck").
      const sung = Math.min(c.cutOut, c.landAt + (c.vocalEnd - c.vocalStart) / c.rate);
      const under = m?.duck && tau >= c.landAt - 0.2 && tau < sung ? 1 - m.duck * clamp((tau - (c.landAt - 0.2)) / 0.4, 0, 1) * clamp((sung - tau) / 0.6, 0, 1) : 1;
      this.gain(this.inst, c.songVol * under * (linear ? k : Math.sin((k * Math.PI) / 2)));
    } else rest(this.inst, c.cutIn - LEAD + c.instOffset, 'inst', 1);

    const w = this.want(tau);
    // The acapella is heard from the moment the instrumental takes over until its part has been sung, or song 1 is back.
    const sungTo = Math.min(c.cutOut, c.landAt + (c.vocalEnd - c.vocalStart) / c.rate);
    if (near && w >= 0 && tau < sungTo + 0.3) {
      const heard = tau >= c.cutIn - 0.05;
      keep(this.vocal, 'vocal', w, c.rate, heard);
      const up = m ? Math.max(0.05, m.vocalIn * beat) : 0.12;
      const down = m ? Math.max(0.1, m.vocalOut * beat) : 0.35;
      this.gain(this.vocal, c.vocalVol * clamp((tau - (c.cutIn - 0.05)) / up, 0, 1) * clamp((sungTo - tau) / down, 0, 1));
    } else rest(this.vocal, this.want(c.cutIn - LEAD), 'vocal', c.rate);
  }

  snapshot(): MashSnapshot {
    const pos = this.orig.ready ? this.orig.time() : 0;
    const c = this.cfg;
    return {
      ready: this.ready,
      loading: this.loading,
      playing: this.playing,
      pos,
      duration: this.orig.duration(),
      vocalDuration: this.vocal.duration(),
      vocalLive: this.vocal.state === YT_STATE.PLAYING,
      drift: 0,
      phase: !c || pos < c.cutIn ? 'before' : pos < c.cutOut ? 'mix' : 'after',
    };
  }

  /** Stop, and give up song 1's player. The other two belong to the remix. */
  destroy() {
    this.seq++;
    this.halt();
    this.orig.destroy();
  }
}
