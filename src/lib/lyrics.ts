export interface RawLine {
  t: number;
  text: string;
  words?: { t: number; w: string; p?: { t: number; w: string }[] }[];
}

export interface Word {
  w: string;
  t: number;
  d: number;
  /** The word's syllables, each with its own time, when the lyric file times them. */
  p?: { w: string; t: number; d: number }[];
  /** No space follows (a syllable inside a word). */
  glue?: boolean;
}

export interface Line {
  kind: 'line' | 'gap';
  t: number;
  end: number;
  text: string;
  words: Word[];
  /** Background vocal / ad-lib line, shown smaller. */
  bg: boolean;
  /** Index into `texts` (used to pair a line with its translation); -1 for gaps. */
  i: number;
}

export interface Lyrics {
  found: boolean;
  synced: boolean;
  instrumental: boolean;
  /** True when word timings came from the lyric file rather than being estimated from the line length. */
  wordSynced: boolean;
  lines: Line[];
  texts: string[];
  plain: string[];
  source: string;
  sourceTitle?: string;
  sourceArtist?: string;
  durationDelta: number | null;
  vocalStart: number | null;
  vocalEnd: number | null;
}

export const NO_LYRICS: Lyrics = {
  found: false,
  synced: false,
  instrumental: false,
  wordSynced: false,
  lines: [],
  texts: [],
  plain: [],
  source: 'LRCLIB',
  durationDelta: null,
  vocalStart: null,
  vocalEnd: null,
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Rough sung length of a word: vowel groups for alphabets, one beat per character for CJK. */
export function syllables(word: string): number {
  const cjk = word.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g);
  if (cjk) return cjk.length;
  const groups = word.toLowerCase().match(/[aeiouyà-åè-ïò-öù-ýăâêôơưаеёиоуыэюя]+/g);
  if (groups) return groups.length;
  return Math.max(1, Math.round(word.replace(/[^\p{L}\p{N}]/gu, '').length / 3));
}

interface ApiLyrics {
  found: boolean;
  synced: boolean;
  instrumental?: boolean;
  lines: RawLine[];
  plain: string;
  source: string;
  sourceTitle?: string;
  sourceArtist?: string;
  durationDelta?: number | null;
}

export function buildLyrics(api: ApiLyrics): Lyrics {
  const plain = (api.plain || '').split(/\r?\n/);
  if (!api.found) return { ...NO_LYRICS, source: api.source || 'LRCLIB' };
  const base = {
    found: true,
    instrumental: !!api.instrumental,
    plain,
    source: api.source,
    sourceTitle: api.sourceTitle,
    sourceArtist: api.sourceArtist,
    durationDelta: api.durationDelta ?? null,
  };
  if (!api.synced || !api.lines.length) {
    return { ...base, synced: false, wordSynced: false, lines: [], texts: plain.filter((l) => l.trim()), vocalStart: null, vocalEnd: null };
  }

  const raw = api.lines;
  const lines: Line[] = [];
  const texts: string[] = [];
  let wordSynced = false;

  for (let k = 0; k < raw.length; k++) {
    const cur = raw[k];
    if (!cur.text) continue; // empty stamps only mark where the previous line stops
    const next = raw[k + 1];
    const est = clamp(0.9 + syllables(cur.text.replace(/\s+/g, '')) * 0.14 + cur.text.split(/\s+/).length * 0.22, 1.4, 9);
    let end = cur.t + est;
    if (next) {
      if (!next.text) end = next.t;
      else if (next.t - cur.t <= est + 2.5) end = next.t;
    }
    end = Math.max(end, cur.t + 0.4);

    let words: Word[];
    if (cur.words?.length) {
      wordSynced = true;
      words = cur.words.map((w, j) => {
        const stop = cur.words![j + 1]?.t ?? end;
        const p = w.p && w.p.length > 1 && w.p.map((x) => x.w).join('') === w.w ? w.p.map((x, k) => ({ w: x.w, t: x.t, d: Math.max(0.05, (w.p![k + 1]?.t ?? stop) - x.t) })) : undefined;
        return { w: w.w, t: w.t, d: Math.max(0.08, stop - w.t), p };
      });
    } else {
      const tokens = cur.text.split(/\s+/).filter(Boolean);
      const weights = tokens.map((tk) => syllables(tk) + 0.35);
      const total = weights.reduce((a, b) => a + b, 0) || 1;
      const span = (end - cur.t) * 0.94;
      let at = cur.t;
      words = tokens.map((w, j) => {
        const d = (span * weights[j]) / total;
        const word = { w, t: at, d };
        at += d;
        return word;
      });
    }

    const prev = lines[lines.length - 1];
    const from = prev ? prev.end : 0;
    if (cur.t - from > (prev ? 5.5 : 4)) lines.push({ kind: 'gap', t: from, end: cur.t, text: '', words: [], bg: false, i: -1 });

    texts.push(cur.text);
    lines.push({ kind: 'line', t: cur.t, end, text: cur.text, words, bg: /^\s*[(（[].*[)）\]]\s*$/.test(cur.text), i: texts.length - 1 });
  }

  const sung = lines.filter((l) => l.kind === 'line');
  return {
    ...base,
    synced: true,
    wordSynced,
    lines,
    texts,
    vocalStart: sung.length ? sung[0].t : null,
    vocalEnd: sung.length ? sung[sung.length - 1].end : null,
  };
}

/** Index of the line being sung at `t` (the last line that has started), or -1 before the first. */
export function activeIndex(lines: Line[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Split a word into its syllables by sound groups ("beautiful" → beau·ti·ful). A guess, for words the lyric file doesn't split. */
function splitWord(word: string): string[] {
  if (word.length < 4 || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(word)) return [word];
  const V = 'aeiouyà-åè-ïò-öù-ýăâêôơưаеёиоуыэюя';
  const parts = word.match(new RegExp(`[^${V}]*[${V}]+(?:[^${V}]+$|[^${V}](?=[^${V}]))?`, 'gi'));
  if (!parts || parts.join('') !== word) return [word];
  // A lone trailing "e" ("love", "time") is silent: it belongs to the syllable before it.
  if (parts.length > 1 && /^[^aeiouy]*e[^\p{L}]*$/iu.test(parts[parts.length - 1])) parts.splice(parts.length - 2, 2, parts[parts.length - 2] + parts[parts.length - 1]);
  return parts;
}

/** A line's words as syllables, each a piece to light on its own: timed by the lyric file where it does so, else shared out across the word. */
export function bySyllable(lines: Line[]): Line[] {
  return lines.map((l) =>
    l.kind !== 'line'
      ? l
      : {
          ...l,
          words: l.words.flatMap((w) => {
            const real = w.p;
            const pieces = real || splitWord(w.w).map((x) => ({ w: x, t: 0, d: 0 }));
            if (pieces.length < 2) return [w];
            const total = w.w.length || 1;
            let at = w.t;
            return pieces.map((x, k) => {
              const d = real ? x.d : (w.d * x.w.length) / total;
              const piece: Word = { w: x.w, t: real ? x.t : at, d, glue: k < pieces.length - 1 };
              at += d;
              return piece;
            });
          }),
        },
  );
}

