import { cors, fail, cacheGet, cacheSet, getJson, norm, cleanTitle, mediaKey } from './_util.js';

// Time-synced lyrics + line-by-line translation.
//
// Providers, in the order they are trusted:
//   LyricsPlus     word-timed; its hosted instance (lyricsplus.binimum.org) draws on Apple timing through lrc.red, Musixmatch and others
//   BetterLyrics   word-timed TTML
//   LRCLIB         line-timed, community-kept
//   KuGou          line-timed
//   NetEase        word-timed for much of its catalogue, line-timed for the rest (NetEase Cloud Music's public web API)
//   Megalobiz      line-timed, community-made
//   Lyrics.ovh     plain text, when nobody has timing
// The first provider with word timing wins, then the first with line timing, then plain text.

const LRCLIB = 'https://lrclib.net/api';
const LRC_HEADERS = { 'User-Agent': 'VerseHub/1.0 (open-source music hub)' };

export const LANGS = [
  'en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'no', 'da', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'tr', 'ru',
  'uk', 'sr', 'hr', 'lt', 'ca', 'ar', 'iw', 'fa', 'ur', 'hi', 'bn', 'pa', 'ta', 'te', 'mr', 'gu', 'ml', 'zh-CN', 'zh-TW', 'ja',
  'ko', 'vi', 'th', 'id', 'ms', 'tl', 'sw', 'af', 'am', 'zu',
];

function parseLrc(lrc) {
  const lines = [];
  for (const raw of String(lrc).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stamps.length) continue;
    let body = raw.replace(/\[[^\]]*\]/g, '').trim();
    // Enhanced LRC carries per-word stamps: <00:12.30>word
    let words = null;
    if (/<\d+:\d+(?:\.\d+)?>/.test(body)) {
      words = [];
      const re = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g;
      let m;
      while ((m = re.exec(body))) {
        const w = m[3].trim();
        if (w) words.push({ t: Number(m[1]) * 60 + Number(m[2]), w });
      }
      body = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      if (!words.length) words = null;
    }
    for (const s of stamps) {
      const t = Number(s[1]) * 60 + Number(String(s[2]).replace(':', '.'));
      lines.push(words ? { t, text: body, words } : { t, text: body });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

function shape(rec, duration) {
  const synced = !!rec.syncedLyrics;
  return {
    found: true,
    synced,
    instrumental: !!rec.instrumental,
    lines: synced ? parseLrc(rec.syncedLyrics) : [],
    plain: rec.plainLyrics || '',
    source: 'LRCLIB',
    sourceId: rec.id,
    sourceTitle: rec.trackName,
    sourceArtist: rec.artistName,
    sourceDuration: rec.duration || 0,
    durationDelta: duration && rec.duration ? Math.round((rec.duration - duration) * 10) / 10 : null,
  };
}

async function lrclib({ title, artist, duration }) {
  const track = cleanTitle(title);
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const d = Number(duration) || 0;

  if (d && first) {
    try {
      const rec = await getJson(
        `${LRCLIB}/get?track_name=${encodeURIComponent(track)}&artist_name=${encodeURIComponent(first)}&duration=${Math.round(d)}`,
        { headers: LRC_HEADERS, timeout: 6000 },
      );
      if (rec?.syncedLyrics) return shape(rec, d);
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) console.warn('lrclib get failed', err.message);
    }
  }

  const tries = [
    first ? `${LRCLIB}/search?track_name=${encodeURIComponent(track)}&artist_name=${encodeURIComponent(first)}` : null,
    `${LRCLIB}/search?q=${encodeURIComponent(`${track} ${first}`.trim())}`,
  ].filter(Boolean);

  const want = norm(track);
  const wantArtist = norm(first);
  for (const url of tries) {
    let list = [];
    try {
      list = await getJson(url, { headers: LRC_HEADERS, timeout: 7000 });
    } catch (err) {
      console.warn('lrclib search failed', err.message);
      continue;
    }
    const scored = (Array.isArray(list) ? list : [])
      .filter((r) => {
        const t = norm(r.trackName || r.name || '');
        const a = norm(r.artistName || '');
        const titleOk = t === want || t.includes(want) || want.includes(t);
        const artistOk = !wantArtist || a.includes(wantArtist) || wantArtist.includes(a);
        return titleOk && artistOk && (r.syncedLyrics || r.plainLyrics);
      })
      .map((r) => {
        const delta = d && r.duration ? Math.abs(r.duration - d) : 5;
        return { r, cost: delta + (r.syncedLyrics ? 0 : 40) + (norm(r.trackName || '') === want ? 0 : 6) };
      })
      .sort((a, b) => a.cost - b.cost);
    if (scored.length) return shape(scored[0].r, d);
  }
  return null;
}

/* ----------------------------- other providers ----------------------------- */

const sameSong = (gotTitle, gotArtist, title, artist) => {
  const t = norm(cleanTitle(gotTitle || ''));
  const w = norm(cleanTitle(title));
  const a = norm(gotArtist || '');
  const wa = norm(String(artist || '').split(/,|&| x | feat/i)[0]);
  return !!t && (t === w || t.includes(w) || w.includes(t)) && (!wa || !a || a.includes(wa) || wa.includes(a));
};

const result = (source, lines, extra = {}) => ({ found: true, synced: true, instrumental: false, lines, plain: lines.map((l) => l.text).join('\n'), source, durationDelta: null, ...extra });

/** LyricsPlus: lines with syllables. Syllables are joined back into words (a word starts when its first syllable does). */
async function lyricsPlus({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const q = new URLSearchParams({ title: cleanTitle(title), artist: first });
  if (duration) q.set('duration', String(Math.round(duration)));
  const d = await getJson(`https://lyricsplus.binimum.org/v2/lyrics/get?${q}`, { timeout: 8000 });
  const m = d?.metadata || {};
  if (!Array.isArray(d?.lyrics) || !d.lyrics.length || (m.title && !sameSong(m.title, m.artist, title, artist))) return null;
  const wordy = d.type === 'Word';
  const lines = d.lyrics
    .map((l) => {
      const text = String(l.text || '').replace(/\s+/g, ' ').trim();
      const line = { t: (Number(l.time) || 0) / 1000, text };
      if (wordy && Array.isArray(l.syllabus) && l.syllabus.length) {
        const words = [];
        let open = null;
        for (const sy of l.syllabus) {
          const piece = String(sy.text || '');
          if (!piece.trim()) continue;
          const at = (Number(sy.time) || 0) / 1000;
          if (open) {
            // A word sung in several syllables keeps each one's own time, for syllable highlighting.
            if (!open.p) open.p = [{ t: open.t, w: open.w }];
            open.p.push({ t: at, w: piece.trim() });
            open.w += piece.trim();
          } else {
            open = { t: at, w: piece.trim() };
            words.push(open);
          }
          if (/\s$/.test(piece)) open = null;
        }
        // Only keep word timing that spells the line exactly, so the highlight can never drift from the text.
        if (words.length && words.map((w) => w.w).join(' ') === text) line.words = words;
      }
      return line;
    })
    .filter(notCredits(title))
    .sort((x, y) => x.t - y.t);
  if (!lines.length) return null;
  const via = /lrc\.red/.test(m.sourceUrl || '') ? ' via lrc.red' : '';
  return result(`LyricsPlus${m.source ? ` (${m.source}${via})` : ''}`, lines, { sourceTitle: m.title, sourceArtist: m.artist });
}

const clock = (v) => String(v).split(':').reduce((acc, part) => acc * 60 + parseFloat(part), 0);
const unxml = (v) => v.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'");

/** BetterLyrics: Apple-style TTML, one <p> per line and one timed <span> per syllable. */
async function betterLyrics({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const q = new URLSearchParams({ s: cleanTitle(title), a: first });
  if (duration) q.set('d', String(Math.round(duration)));
  const d = await getJson(`https://lyrics-api.boidu.dev/getLyrics?${q}`, { timeout: 8000 });
  const ttml = String(d?.ttml || '');
  const body = /<body[^>]*\bdur="([^"]+)"/.exec(ttml);
  // The service names no title, so its own length is the check that this is the same recording.
  if (!ttml || (duration && body && Math.abs(clock(body[1]) - duration) > 12)) return null;
  const lines = [];
  for (const p of ttml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const begin = /\bbegin="([^"]+)"/.exec(p[1]);
    if (!begin) continue;
    const words = [];
    let open = null;
    for (const sp of p[2].matchAll(/<span\b[^>]*\bbegin="([^"]+)"[^>]*>([^<]*)<\/span>(\s*)/g)) {
      const piece = unxml(sp[2]);
      if (!piece.trim()) continue;
      if (open) open.w += piece.trim();
      else {
        open = { t: clock(sp[1]), w: piece.trim() };
        words.push(open);
      }
      if (sp[3] || /\s$/.test(piece)) open = null;
    }
    const text = words.length ? words.map((w) => w.w).join(' ') : unxml(p[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (text) lines.push(words.length > 1 ? { t: clock(begin[1]), text, words } : { t: clock(begin[1]), text });
  }
  return lines.length ? result('BetterLyrics', lines.sort((x, y) => x.t - y.t)) : null;
}

/** Credit lines some LRC files open with ("Lyrics by: ...", "Title - Artist"). */
const notCredits = (title) => (l) => l.text && !/^(lyrics|composed|produced|written|arranged|music)\s+by\b|^(作词|作曲|编曲|制作人)|：/i.test(l.text) && !(l.t < 12 && / - /.test(l.text) && norm(l.text).includes(norm(cleanTitle(title)))) && !(l.t < 30 && (l.text.match(/\//g) || []).length >= 2);

async function kugou({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const q = new URLSearchParams({ ver: '1', man: 'yes', client: 'pc', keyword: `${first} - ${cleanTitle(title)}` });
  if (duration) q.set('duration', String(Math.round(duration * 1000)));
  const d = await getJson(`https://lyrics.kugou.com/search?${q}`, { timeout: 7000 });
  const pick = (d?.candidates || []).find((c) => sameSong(c.song, c.singer, title, artist) && (!duration || !c.duration || Math.abs(c.duration / 1000 - duration) < 8));
  if (!pick) return null;
  const file = await getJson(`https://lyrics.kugou.com/download?${new URLSearchParams({ ver: '1', client: 'pc', id: pick.id, accesskey: pick.accesskey, fmt: 'lrc', charset: 'utf8' })}`, { timeout: 7000 });
  const lines = parseLrc(Buffer.from(String(file?.content || ''), 'base64').toString('utf8')).filter(notCredits(title));
  return lines.length > 3 ? result('KuGou', lines, { sourceTitle: pick.song, sourceArtist: pick.singer }) : null;
}

/** NetEase Cloud Music: a search, then the song's lyric file. Its "yrc" file times every word; its "lrc" file every line. */
async function netease({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const head = { headers: { Referer: 'https://music.163.com/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' }, timeout: 7000 };
  const d = await getJson(`https://music.163.com/api/cloudsearch/pc?${new URLSearchParams({ s: `${cleanTitle(title)} ${first}`, type: '1', limit: '8' })}`, head);
  const pick = (d?.result?.songs || []).find((c) => sameSong(c.name, (c.ar || []).map((a) => a.name).join(' '), title, artist) && (!duration || !c.dt || Math.abs(c.dt / 1000 - duration) < 6));
  if (!pick) return null;
  const file = await getJson(`https://music.163.com/api/song/lyric?${new URLSearchParams({ id: String(pick.id), lv: '1', yv: '1', tv: '-1' })}`, head);
  const extra = { sourceTitle: pick.name, sourceArtist: (pick.ar || []).map((a) => a.name).join(', ') };
  const wordy = [];
  for (const row of String(file?.yrc?.lyric || '').split('\n')) {
    const m = /^\[(\d+),(\d+)\](.*)$/.exec(row);
    if (!m) continue;
    const words = [];
    let open = null;
    for (const w of m[3].matchAll(/\((\d+),(\d+),\d+\)([^(]*)/g)) {
      const piece = w[3];
      if (!piece.trim()) continue;
      const at = Number(w[1]) / 1000;
      // A piece that opens with a space starts a new word.
      if (/^\s/.test(piece)) open = null;
      if (open) {
        if (!open.p) open.p = [{ t: open.t, w: open.w }];
        open.p.push({ t: at, w: piece.trim() });
        open.w += piece.trim();
      } else {
        open = { t: at, w: piece.trim() };
        words.push(open);
      }
      // Latin words end at a space; Chinese, Japanese and Korean are timed a character at a time and stay apart.
      if (/\s$/.test(piece) || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(piece)) open = null;
    }
    const text = words.map((x) => x.w).join(' ');
    if (text) wordy.push({ t: Number(m[1]) / 1000, text, words });
  }
  const timed = wordy.filter(notCredits(title));
  if (timed.length > 3) return result('NetEase', timed, extra);
  const lines = parseLrc(String(file?.lrc?.lyric || '')).filter(notCredits(title));
  return lines.length > 3 ? result('NetEase', lines, extra) : null;
}

/** Lyrics.ovh: the words alone, with no timing. Asked last. */
async function ovh({ title, artist }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  if (!first) return null;
  const d = await getJson(`https://api.lyrics.ovh/v1/${encodeURIComponent(first)}/${encodeURIComponent(cleanTitle(title))}`, { timeout: 6000 });
  const text = String(d?.lyrics || '').replace(/\r/g, '').replace(/^Paroles de la chanson.*\n/i, '').replace(/\n{3,}/g, '\n\n').trim();
  return text.split('\n').length > 4 ? { found: true, synced: false, instrumental: false, lines: [], plain: text, source: 'Lyrics.ovh', durationDelta: null } : null;
}

async function megalobiz({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const q = new URLSearchParams({ title: cleanTitle(title), artist: first });
  if (duration) q.set('duration', String(Math.round(duration)));
  const d = await getJson(`https://api.megalobiz.com/api/public/v1/search?${q}`, { timeout: 7000 });
  const pick = (d?.results || []).find((r) => sameSong(r.title, r.artist, title, artist) && (!duration || r.duration_diff == null || Math.abs(r.duration_diff) < 6));
  if (!pick || !/^\d+$/.test(String(pick.id))) return null;
  const res = await fetch(`https://api.megalobiz.com/api/public/v1/lrc/${pick.id}?format=lrc`, { signal: AbortSignal.timeout(7000) });
  if (!res.ok) return null;
  const lines = parseLrc(await res.text()).filter(notCredits(title));
  return lines.length > 3 ? result('Megalobiz', lines, { sourceTitle: pick.title, sourceArtist: pick.artist }) : null;
}

/**
 * Who sings each line, for songs with more than one artist: the time of every line and the voice that sings it.
 * Only lyrics timed the way Apple Music's are say this (each line carries a voice: v1, v2…), so that is what is
 * looked for: LyricsPlus when its timing is Apple's, then BetterLyrics, whose files are Apple-style TTML.
 * Voices that aren't one person (a choir, "everyone") are left out. Not found when fewer than two people are told apart.
 */
async function voices({ title, artist, duration }) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const two = (lines) => new Set(lines.map((l) => l[1])).size >= 2;
  const q = new URLSearchParams({ title: cleanTitle(title), artist: first });
  if (duration) q.set('duration', String(Math.round(duration)));
  const d = await getJson(`https://lyricsplus.binimum.org/v2/lyrics/get?${q}`, { timeout: 8000 }).catch(() => null);
  const m = d?.metadata || {};
  if (Array.isArray(d?.lyrics) && (!m.title || sameSong(m.title, m.artist, title, artist))) {
    const people = new Set(Object.values(m.agents || {}).filter((a) => a?.type === 'person').map((a) => a.alias));
    const lines = d.lyrics.map((l) => [Math.round(Number(l.time) || 0) / 1000, String(l.element?.singer || '')]).filter((l) => /^v\d{1,4}$/.test(l[1]) && (!people.size || people.has(l[1]))).sort((a, b) => a[0] - b[0]);
    if (two(lines)) return { found: true, lines, source: `LyricsPlus${m.source ? ` (${m.source})` : ''}` };
  }
  const b = new URLSearchParams({ s: cleanTitle(title), a: first });
  if (duration) b.set('d', String(Math.round(duration)));
  const t = await getJson(`https://lyrics-api.boidu.dev/getLyrics?${b}`, { timeout: 8000 }).catch(() => null);
  const ttml = String(t?.ttml || '');
  const body = /<body[^>]*\bdur="([^"]+)"/.exec(ttml);
  if (ttml && !(duration && body && Math.abs(clock(body[1]) - duration) > 12)) {
    const people = new Set([...ttml.matchAll(/<ttm:agent\b([^>]*)>/g)].filter((a) => /\btype="person"/.test(a[1])).map((a) => /\bxml:id="([^"]+)"/.exec(a[1])?.[1]));
    const lines = [...ttml.matchAll(/<p\b([^>]*)>/g)]
      .map((p) => [/\bbegin="([^"]+)"/.exec(p[1])?.[1], /\bttm:agent="([^"]+)"/.exec(p[1])?.[1]])
      .filter((l) => l[0] && /^v\d{1,4}$/.test(l[1] || '') && (!people.size || people.has(l[1])))
      .map((l) => [Math.round(clock(l[0]) * 1000) / 1000, l[1]])
      .sort((x, y) => x[0] - y[0]);
    if (two(lines)) return { found: true, lines, source: 'BetterLyrics' };
  }
  return { found: false, lines: [] };
}

const quiet = (name, job) =>
  job.catch((err) => {
    if (err.status !== 404) console.warn(`${name} lyrics failed:`, err.message);
    return null;
  });

const PROVIDERS = ['lp', 'bl', 'ne', 'lr', 'kg', 'mb', 'ov'];

/** Ask the providers the listener allows (all of them by default) and keep the best-timed answer. */
async function lookup(song, allow = PROVIDERS) {
  const q = { ...song, duration: Number(song.duration) || 0 };
  const ask = (id, name, run) => (allow.includes(id) ? quiet(name, run(q)) : Promise.resolve(null));
  const [plus, better, ease, lrc] = await Promise.all([ask('lp', 'LyricsPlus', lyricsPlus), ask('bl', 'BetterLyrics', betterLyrics), ask('ne', 'NetEase', netease), ask('lr', 'LRCLIB', lrclib)]);
  const wordy = (r) => r?.synced && r.lines.some((l) => l.words);
  const timed = [plus, better, ease, lrc].filter((r) => r?.synced && r.lines.length);
  const best = timed.find(wordy) || timed[0] || (await ask('kg', 'KuGou', kugou)) || (await ask('mb', 'Megalobiz', megalobiz)) || lrc || (await ask('ov', 'Lyrics.ovh', ovh));
  const names = { lp: 'LyricsPlus', bl: 'BetterLyrics', ne: 'NetEase', lr: 'LRCLIB', kg: 'KuGou', mb: 'Megalobiz', ov: 'Lyrics.ovh' };
  return best || { found: false, synced: false, lines: [], plain: '', source: allow.map((id) => names[id]).join(', ') };
}

/* --------------------------- translation --------------------------- */

async function googleBatch(lines, lang) {
  const body = new URLSearchParams();
  for (const l of lines) body.append('q', l);
  const res = await fetch(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(lang)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    },
    body,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`translate ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json)) throw new Error('translate: unexpected answer');
  const out = json.map((row) => (Array.isArray(row) ? String(row[0] ?? '') : String(row ?? '')));
  if (out.length !== lines.length) throw new Error('translate: line count mismatch');
  return out;
}

async function myMemoryLine(line, lang) {
  const target = lang === 'iw' ? 'he' : lang;
  const json = await getJson(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(line.slice(0, 450))}&langpair=${encodeURIComponent(`autodetect|${target}`)}`,
    { timeout: 7000 },
  );
  const t = json?.responseData?.translatedText;
  if (!t || json?.responseStatus !== 200) throw new Error('mymemory failed');
  return t;
}

async function translate(lines, lang) {
  // Chunk so each request stays small, then run the chunks side by side.
  const chunks = [];
  let cur = [];
  let size = 0;
  for (const l of lines) {
    if (cur.length >= 30 || size + l.length > 2400) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(l);
    size += l.length;
  }
  if (cur.length) chunks.push(cur);

  try {
    const parts = await Promise.all(chunks.map((c) => googleBatch(c, lang)));
    return { lines: parts.flat(), engine: 'Google Translate' };
  } catch (err) {
    console.warn('primary translator failed:', err.message);
  }
  if (lines.length > 90) throw new Error('The translation service is busy. Try again in a minute.');
  const out = [];
  for (let i = 0; i < lines.length; i += 10) {
    const part = await Promise.all(lines.slice(i, i + 10).map((l) => myMemoryLine(l, lang).catch(() => '')));
    out.push(...part);
  }
  if (out.filter(Boolean).length < lines.length * 0.6) throw new Error('The translation service is busy. Try again in a minute.');
  return { lines: out, engine: 'MyMemory' };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method === 'GET') {
      const { videoId, title, artist, duration } = req.query || {};
      if (!title) return res.status(400).json({ error: 'title is required' });
      // ?voices=1: who sings each line (for the sound played when a featured artist's verse comes on).
      if ((req.query || {}).voices) {
        const vkey = mediaKey('vo1', videoId);
        const hit = vkey ? await cacheGet(vkey, 60 * 60 * 24 * 30) : null;
        if (hit && (hit.found || Date.now() - (hit.at || 0) < 24 * 3600 * 1000)) {
          res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
          return res.status(200).json({ ...hit, cached: true });
        }
        const data = await voices({ title: String(title), artist: String(artist || ''), duration: Number(duration) || 0 });
        if (vkey) await cacheSet(vkey, { ...data, at: Date.now() });
        res.setHeader('Cache-Control', `public, s-maxage=${data.found ? 3600 : 600}, stale-while-revalidate=86400`);
        return res.status(200).json(data);
      }
      // ?p=lp,lr limits the lookup to those providers; such answers are cached apart from the full lookup.
      const allow = PROVIDERS.filter((id) => String((req.query || {}).p || '').split(',').includes(id));
      const some = allow.length > 0 && allow.length < PROVIDERS.length;
      const base = mediaKey('ly4', videoId);
      const key = base && some ? `${base}|${allow.join('')}` : base;
      if (key) {
        const hit = await cacheGet(key, 60 * 60 * 24 * 30);
        if (hit && (hit.found || Date.now() - (hit.at || 0) < 6 * 3600 * 1000)) {
          res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
          return res.status(200).json({ ...hit, cached: true });
        }
      }
      const data = await lookup({ title: String(title), artist: String(artist || ''), duration }, some ? allow : PROVIDERS);
      if (key) await cacheSet(key, { ...data, at: Date.now() });
      res.setHeader('Cache-Control', `public, s-maxage=${data.found ? 3600 : 300}, stale-while-revalidate=86400`);
      return res.status(200).json(data);
    }

    if (req.method === 'POST') {
      const { videoId, lang, lines } = req.body || {};
      if (!LANGS.includes(lang)) return res.status(400).json({ error: 'Unsupported language' });
      if (!Array.isArray(lines) || !lines.length) return res.status(400).json({ error: 'lines is required' });
      const clean = lines.slice(0, 400).map((l) => String(l ?? '').slice(0, 300));
      if (clean.join('').length > 24000) return res.status(400).json({ error: 'Lyrics are too long to translate' });
      const key = mediaKey('tr', videoId) && `${mediaKey('tr', videoId)}:${lang}`;
      if (key) {
        const hit = await cacheGet(key);
        if (hit?.lines?.length === clean.length && hit.first === clean[0]) return res.status(200).json({ lang, lines: hit.lines, engine: hit.engine, cached: true });
      }
      // Translate each distinct line once (choruses repeat a lot).
      const uniq = [...new Set(clean.filter((l) => l.trim()))];
      const { lines: tr, engine } = await translate(uniq, lang);
      const map = new Map(uniq.map((l, i) => [l, tr[i] || '']));
      const out = clean.map((l) => (l.trim() ? map.get(l) || '' : ''));
      if (key) await cacheSet(key, { lines: out, engine, first: clean[0] });
      return res.status(200).json({ lang, lines: out, engine });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err, 'Lyrics are unavailable right now.');
  }
}
