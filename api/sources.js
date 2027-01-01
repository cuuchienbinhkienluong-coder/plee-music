import { podcast } from './_podcast.js';
import { cors, fail, cacheGet, cacheSet, getDb, norm, cleanTitle } from './_util.js';
import { catalog, findTrack, akStream, akCandidates } from './_catalog.js';
import { sfxSearch } from './_remote.js';
import { clientSearch, radioStream } from './_clients.js';
import { shazam, audd } from './_shazam.js';
import { importLink } from './_import.js';
import { billboard } from './_billboard.js';
import { news } from './_news.js';
import { boardRating } from './_musicboard.js';
import * as pinterest from './_pins.js';

// Everything the app asks about music (Remixy's stem search apart, see yt.js):
//   catalog    the main catalogue, which is Audiomack (see _catalog.js)
//   resolve    the address of an Audiomack song's audio file, asked for when the song is about to play
//   podcast    podcast mode, after AntennaPod: Apple's chart and search of podcasts, and a podcast's own RSS feed (see _podcast.js)
//   search     SoundCloud (an add-on) and Radio Browser (live radio stations), see _clients.js
//   audio      an Audiomack song's file passed through this server, so that the sound tools can read it
//   web        for a search: the song it names, and where that song plays whole outside this app
//   sfx        sound effects from myinstants.com, for the sound played when a featured verse comes on
//   import     a song, an album or a playlist from Spotify, Apple Music, YouTube Music or Tidal, by its link (see _import.js)
//   stream     for songs imported from a link, or saved from sources the app no longer
//              has: the same recording, whole, on Audiomack
// Also here: the animated canvas for the Now Playing screen (Apple Music motion artwork), artist signatures,
// song recognition and lyric search.

const UA = 'VerseHub/1.0 (open-source music hub)';

async function json(url, { timeout = 9000, headers = {}, ...rest } = {}) {
  const res = await fetch(url, { ...rest, headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    const err = new Error(`Upstream responded ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const type = res.headers.get('content-type') || '';
  if (!type.includes('json')) throw new Error('The source answered with a page instead of data. It may be blocking this server.');
  return res.json();
}

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const noSuch = (message) => Object.assign(new Error(message), { status: 400 });

/* ------------------------------- animated canvas ------------------------------- */

let apple = null; // { jwt, exp } — kept in memory only

/** The read-only token Apple Music's web player gives every anonymous visitor. */
async function appleToken(fresh = false) {
  if (apple && !fresh && apple.exp - 60000 > Date.now()) return apple.jwt;
  const html = await fetch('https://music.apple.com/us/browse', { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(8000) }).then((r) => r.text());
  const scripts = [...new Set(html.match(/\/assets\/index(?:-legacy)?[~-][A-Za-z0-9_-]+\.js/g) || [])];
  for (const path of scripts.slice(0, 3)) {
    const js = await fetch(`https://music.apple.com${path}`, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) }).then((r) => r.text()).catch(() => '');
    for (const jwt of js.match(/ey[A-Za-z0-9_-]+\.ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []) {
      try {
        const exp = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp * 1000;
        if (exp > Date.now() && jwt !== apple?.rejected) return (apple = { jwt, exp }).jwt;
      } catch {
        /* not a token */
      }
    }
  }
  throw new Error('Apple Music’s catalogue is unavailable right now.');
}

async function amp(path) {
  const call = async (jwt) => fetch(`https://amp-api.music.apple.com/v1/catalog/us/${path}`, { headers: { Authorization: `Bearer ${jwt}`, Origin: 'https://music.apple.com', 'User-Agent': BROWSER }, signal: AbortSignal.timeout(8000) });
  let res = await call(await appleToken());
  if (res.status === 401) {
    apple = { rejected: apple?.jwt, exp: 0 };
    res = await call(await appleToken(true));
  }
  if (!res.ok) throw new Error(`Apple Music responded ${res.status}`);
  return res.json();
}

const motion = (ev, ...keys) => keys.map((k) => ev?.[k]?.video).find((u) => typeof u === 'string' && u.startsWith('https://')) || null;

/**
 * A looping video for an artist's page: the moving portrait Apple Music shows at the top of the artist's own page,
 * when the artist has one. Failing that, the motion artwork of one of their albums. Found by the artist's exact name.
 */
async function artistVideo(name) {
  const who = norm(name);
  if (!who) return { found: false };
  const key = `av2:${who}`;
  const hit = await cacheGet(key, 7 * 86400);
  if (hit && (hit.found || Date.now() - (hit.at || 0) < 86400000)) return hit;
  const found = await amp(`search?${new URLSearchParams({ term: name, types: 'artists', limit: '6', extend: 'editorialVideo' })}`);
  const artist = (found?.results?.artists?.data || []).find((a) => norm(a.attributes?.name || '') === who);
  let out = { found: false, at: Date.now() };
  if (artist) {
    let ev = artist.attributes?.editorialVideo;
    if (!ev) ev = (await amp(`artists/${artist.id}?${new URLSearchParams({ extend: 'editorialVideo' })}`).catch(() => null))?.data?.[0]?.attributes?.editorialVideo;
    const wide = motion(ev, 'motionArtistWide16x9', 'motionArtistFullscreen16x9');
    const square = motion(ev, 'motionArtistSquare1x1');
    if (wide || square) out = { found: true, wide, square, of: 'artist', source: 'Apple Music' };
    else {
      const albums = await amp(`artists/${artist.id}/albums?${new URLSearchParams({ limit: '25', extend: 'editorialVideo' })}`).catch(() => null);
      for (const al of albums?.data || []) {
        const av = al.attributes?.editorialVideo;
        const sq = motion(av, 'motionDetailSquare', 'motionSquareVideo1x1');
        const tall = motion(av, 'motionDetailTall', 'motionTallVideo3x4');
        if (sq || tall) {
          out = { found: true, wide: null, square: sq || tall, of: 'album', album: String(al.attributes?.name || '').slice(0, 200), source: 'Apple Music' };
          break;
        }
      }
    }
  }
  await cacheSet(key, out);
  return out;
}

/** Motion artwork for a song: the looping clip its album carries on Apple Music, when the label made one. */
async function canvas({ title, artist, album }) {
  const want = norm(cleanTitle(title));
  const who = norm(String(artist || '').split(/,|&| x | feat/i)[0]);
  if (!want || !who) return { found: false };
  const key = `cv:${who}|${want}`;
  const hit = await cacheGet(key, 7 * 86400);
  if (hit && (hit.found || Date.now() - (hit.at || 0) < 86400000)) return hit;

  const found = await amp(`search?${new URLSearchParams({ term: `${String(artist).split(',')[0]} ${cleanTitle(title)}`, types: 'songs', limit: '10' })}`);
  const wantAlbum = norm(cleanTitle(album || ''));
  const ids = [];
  for (const s of found?.results?.songs?.data || []) {
    const a = s.attributes || {};
    const name = norm(cleanTitle(a.name || ''));
    const by = norm(a.artistName || '');
    if (!(name === want || name.includes(want) || want.includes(name)) || !(by.includes(who) || who.includes(by))) continue;
    const id = /\/album\/[^/]+\/(\d+)/.exec(a.url || '')?.[1];
    if (id && !ids.some((x) => x.id === id)) ids.push({ id, exact: !!wantAlbum && norm(cleanTitle(a.albumName || '')) === wantAlbum });
  }
  ids.sort((a, b) => Number(b.exact) - Number(a.exact));
  let out = { found: false, at: Date.now() };
  if (ids.length) {
    const albums = await amp(`albums?${new URLSearchParams({ ids: ids.slice(0, 6).map((x) => x.id).join(','), extend: 'editorialVideo' })}`);
    const byId = new Map((albums?.data || []).map((al) => [al.id, al.attributes || {}]));
    for (const { id } of ids) {
      const al = byId.get(id);
      const ev = al?.editorialVideo;
      // The album has to be the artist's own: DJ mixes and compilations carry artwork made for something else.
      if (!ev || !norm(al.artistName || '').includes(who)) continue;
      const square = motion(ev, 'motionDetailSquare', 'motionSquareVideo1x1');
      const tall = motion(ev, 'motionDetailTall', 'motionTallVideo3x4');
      if (square || tall) {
        out = { found: true, square, tall, album: String(al.name || '').slice(0, 200), source: 'Apple Music' };
        break;
      }
    }
  }
  await cacheSet(key, out);
  return out;
}

/* ------------------------------ full-length streams ------------------------------ */

const VARIANT = /\b(remix|remixed|live|cover|karaoke|instrumental|sped up|speed up|slowed|nightcore|acoustic|mashup|tribute|8d|reverb|demo)\b/i;

/** How well a found title fits the wanted one: 0 exact, 5 the wanted title plus more words, -1 not the same song. */
function fit(wantRaw, gotRaw) {
  const variant = (v) => (VARIANT.exec(v)?.[1] || '').toLowerCase().replace(/ed$|\s/g, '');
  if (variant(wantRaw) !== variant(gotRaw)) return -1; // a remix, live take or cover of it is a different recording
  const want = norm(cleanTitle(wantRaw));
  const got = norm(cleanTitle(gotRaw));
  if (!want || !got) return -1;
  if (want === got) return 0;
  return got.startsWith(`${want} `) || want.startsWith(`${got} `) ? 5 : -1;
}

/** The candidates that are the same recording (same title, same lead artist and, when known, the same length), best first. */
function rankSame(want, candidates) {
  // Any of the credited artists will do: a song credited "composer, singer" (as JioSaavn's are) is listed elsewhere under the singer alone.
  const names = String(want.artist || '').split(/,|&| x | feat/i).map((n) => norm(n)).filter(Boolean).slice(0, 4);
  const length = Number(want.duration) || 0;
  const out = [];
  for (const c of candidates) {
    const f = fit(want.title, c.title);
    if (f < 0) continue;
    const by = norm(c.artist || '');
    // Names are compared with and without their spaces: "M-TP" and "MTP" are the same artist.
    const tight = (v) => v.replace(/ /g, '');
    const at = names.findIndex((who) => by.includes(who) || tight(by).includes(tight(who)) || (by && who.includes(by.split(' ')[0]) && by.split(' ')[0].length > 3));
    if (names.length && at < 0) continue;
    const off = length && c.duration ? Math.abs(c.duration - length) : null;
    // Matched on a later credit only, the length has to agree as well.
    if (off === null ? f > 0 || at > 0 : off > (f || at > 0 ? 4 : 12)) continue;
    out.push({ c, cost: (off ?? 3) + f + (at > 0 ? 1 : 0) });
  }
  return out.sort((a, b) => a.cost - b.cost).map((x) => x.c);
}

/**
 * How long the recording really is, when the listing doesn't say (Amazon Music's search doesn't).
 * Knowing it is what keeps a 30-second sample, a sped-up copy or a live take from being taken for the song.
 */
async function trueLength(title, artist) {
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const q = `${first ? `artist:"${first}" ` : ''}track:"${cleanTitle(title)}"`;
  const data = await json(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: '8' })}`, { timeout: 5000 }).catch(() => null);
  const rows = (data?.data || []).map((t) => ({ title: t.title, artist: t.artist?.name || '', duration: Number(t.duration) || 0 }));
  // Asked without a length, only an exact title by the same artist passes.
  return rankSame({ title, artist, duration: 0 }, rows.map((r) => ({ ...r, length: r.duration, duration: 0 })))[0]?.length || 0;
}

/**
 * Songs imported from a link, or saved from a source the app no longer has (Cider, InnerTubeX, Qobuz and the rest), are
 * played whole from the same recording on a source that has its file. In order: the artist's own upload on Audiomack,
 * then another copy on Audiomack whose length matches.
 * The answer names the best one and the others to fall back on. Null when nobody has the song.
 */
async function findStream(want) {
  const first = String(want.artist || '').split(/,|&| x | feat/i)[0].trim();
  const key = `st13:${norm(first)}|${norm(want.title)}|${(VARIANT.exec(want.title)?.[1] || '').toLowerCase()}|${want.duration ? Math.round(want.duration / 8) : 'x'}`;
  const hit = await cacheGet(key, 14 * 86400);
  if (hit?.id) return { id: hit.id, source: hit.source, alts: hit.alts || [], duration: hit.duration || 0 };
  if (hit?.none && Date.now() - hit.at < 86400000) return null;

  // A source that didn't answer this time is not the same as a source that hasn't got the song: such an answer isn't kept.
  let shaky = false;
  const none = () => {
    shaky = true;
    return [];
  };
  const [length, mack] = await Promise.all([want.duration ? want.duration : trueLength(want.title, want.artist).catch(() => 0), akCandidates(want.title, want.artist).catch(none)]);
  const target = { ...want, duration: length };
  const mine = rankSame(target, mack);
  const picks = [
    ...mine.filter((c) => c.official).map((c) => ({ id: c.videoId, source: 'Audiomack' })),
    // A copy somebody else uploaded is trusted when its length matches, or, when the real length isn't known, when it
    // goes by exactly this title and is long enough to be a whole song.
    ...mine.filter((c) => !c.official && c.duration && (length ? Math.abs(c.duration - length) <= 4 : c.duration >= 90 && fit(want.title, c.title) === 0)).map((c) => ({ id: c.videoId, source: 'Audiomack' })),
  ];
  const seen = new Set();
  const order = picks.filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, 6);
  const found = order.length ? { ...order[0], alts: order.slice(1), duration: length || 0 } : null;
  if (!shaky) await cacheSet(key, found || { none: true, at: Date.now() });
  return found;
}

/* ------------------------------ around the web ------------------------------ */

/**
 * A song's audio, passed through this server. The catalogue's file server doesn't let a web page read the sound of
 * what it plays, and the sound tools (the equalizer, Lo-fi, Vaporwave, Party, the vocal remover) have to read it to
 * shape it; a file that comes from the app's own address can be read. It is handed over in pieces of at most three
 * megabytes (the player asks for the next piece by itself) and passed on as it arrives, so no answer is large or
 * slow, and moving about in the song works. Only used while one of those tools is on.
 */
const PIECE = 3 * 1024 * 1024;
const signed = new Map();
async function audio(req, res, id) {
  const m = /^ak:(\d{1,14})$/.exec(id);
  if (!m) return res.status(400).json({ error: 'Not a song this server can find a file for' });
  // The file's address is signed and lasts a while: it is kept for five minutes rather than asked for with every piece.
  let at = signed.get(m[1]);
  if (!at || Date.now() - at.t > 300000) {
    at = { url: (await akStream(m[1])).url, t: Date.now() };
    signed.set(m[1], at);
    if (signed.size > 200) signed.delete(signed.keys().next().value);
  }
  const asked = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''));
  const from = asked ? Number(asked[1]) : 0;
  const to = Math.min(asked && asked[2] ? Number(asked[2]) : Infinity, from + PIECE - 1);
  const up = await fetch(at.url, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(20000) });
  if (up.status === 416) return res.status(416).end();
  if (up.status !== 206 && up.status !== 200) {
    signed.delete(m[1]);
    return res.status(502).json({ error: 'The song’s file couldn’t be fetched.' });
  }
  res.setHeader('Content-Type', up.headers.get('content-type') || 'audio/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=600');
  const length = up.headers.get('content-length');
  if (length) res.setHeader('Content-Length', length);
  const range = up.headers.get('content-range');
  if (up.status === 206 && range) res.setHeader('Content-Range', range);
  res.statusCode = up.status === 206 && range ? 206 : 200;
  // Passed on as it arrives, rather than held until the whole piece is here: the song starts sooner and never waits on this server.
  if (up.body && typeof res.write === 'function') {
    try {
      for await (const chunk of up.body) if (!res.write(chunk)) await new Promise((go) => res.once('drain', go));
    } catch {
      /* the listener moved on, or the source cut off: the player asks again from where it got to */
    }
    return res.end();
  }
  return res.end(Buffer.from(await up.arrayBuffer()));
}

/**
 * An artist's best known songs, the best known first: Deezer's public "top tracks" for the artist, in the order of
 * the rank Deezer gives each one, which follows how much it is played. Only the titles are used (Guess the Song's ladder is laid along them);
 * the songs themselves are played from the catalogue. Empty when Deezer doesn't know the artist.
 */
async function topTracks(name) {
  const key = `top1:${norm(name)}`;
  const hit = await cacheGet(key, 7 * 86400);
  if (hit?.titles) return hit;
  const found = await json(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: name, limit: '5' })}`, { timeout: 7000 }).catch(() => null);
  const artist = (found?.data || []).find((a) => norm(a.name) === norm(name)) || null;
  if (!artist) return { artist: null, titles: [] };
  const top = await json(`https://api.deezer.com/artist/${artist.id}/top?limit=60`, { timeout: 7000 }).catch(() => null);
  if (!Array.isArray(top?.data)) return { artist: artist.name, titles: [] };
  const seen = new Set();
  // Deezer gives each song a rank that follows how much it is played: the list is put in that order.
  const titles = [...top.data]
    .sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0))
    .map((t) => String(t.title_short || t.title || '').trim())
    .filter((t) => t && !seen.has(norm(cleanTitle(t))) && seen.add(norm(cleanTitle(t))))
    .slice(0, 50);
  const data = { artist: artist.name, titles };
  if (titles.length) await cacheSet(key, data);
  return data;
}

/**
 * For a search: work out which song it names, then find where that song plays whole outside this app.
 *
 * No AI model does this (the app has none to call). The song is the first one Deezer's public catalogue search gives
 * for the words that holds every word typed; it is then looked for on each service that plays whole songs to anyone, with no account:
 * Audiomack. Only the same recording counts (same title, same lead artist, same
 * length), so a link is to that song and not to a cover of it. Services that give visitors a 30-second sample
 * (Spotify, Apple Music, Deezer, Amazon Music, Tidal) are left out. Whatever isn't found gets a link to that
 * service's own search instead, which always works.
 */
async function webFind(q) {
  const key = `web4:${norm(q)}`;
  const hit = await cacheGet(key, 7 * 86400);
  if (hit?.links) return hit;

  const found = await json(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: '10' })}`, { timeout: 7000 }).catch(() => null);
  const words = norm(q).split(' ').filter(Boolean);
  // The song has to be what was typed: every word of the search is in its title, its artist or its album.
  const fits = (found?.data || [])
    .map((r) => ({ trackName: r.title, artistName: r.artist?.name, collectionName: r.album?.title || '', seconds: Number(r.duration) || 0, cover: r.album?.cover_big || r.album?.cover_medium || '' }))
    .filter((r) => r.trackName && r.artistName && words.every((w) => norm(`${r.trackName} ${r.artistName} ${r.collectionName}`).includes(w)));
  // The plain recording, unless a remix or a live take was asked for by name.
  const top = fits.find((r) => VARIANT.test(q) || (!VARIANT.test(r.trackName) && !/\bversion\b/i.test(r.trackName))) || fits[0];
  const term = encodeURIComponent(top ? `${cleanTitle(top.trackName)} ${top.artistName}` : q);
  const searches = [
    { id: 'ak', name: 'Audiomack', url: `https://audiomack.com/search?q=${term}` },
  ];
  if (!top) return { song: null, links: searches.map((x) => ({ ...x, exact: false })) };

  const want = { title: top.trackName, artist: top.artistName, duration: top.seconds };
  const first = String(want.artist).split(/,|&| x | feat/i)[0].trim();
  const text = `${cleanTitle(want.title)} ${first}`.trim();
  let shaky = false;
  const none = () => {
    shaky = true;
    return [];
  };
  const mack = await akCandidates(want.title, want.artist).catch(none);
  const upload = rankSame(want, mack).find((c) => c.official && /^https:\/\/audiomack\.com\//.test(c.url || ''));
  const exact = { ak: upload?.url };
  const data = {
    song: { title: top.trackName, artist: top.artistName, album: top.collectionName, duration: want.duration, thumb: top.cover },
    // The exact song first, then the searches for the services that haven't got it (or didn't answer).
    links: [...searches.filter((x) => exact[x.id]).map((x) => ({ ...x, url: exact[x.id], exact: true })), ...searches.filter((x) => !exact[x.id]).map((x) => ({ ...x, exact: false }))],
  };
  if (!shaky) await cacheSet(key, data);
  return data;
}

/* -------------------------------- lyric search -------------------------------- */

/** Songs whose lyrics contain a line. Apple Music's search reads lyrics; the hits are then looked up in the catalogue. */
async function lyricSearch(q) {
  const found = await amp(`search?${new URLSearchParams({ term: q, types: 'songs', limit: '12' })}`);
  const seen = new Set();
  const wanted = (found?.results?.songs?.data || [])
    .map((s) => s.attributes || {})
    .filter((a) => a.name && a.artistName && !seen.has(`${norm(a.name)}|${norm(a.artistName)}`) && seen.add(`${norm(a.name)}|${norm(a.artistName)}`))
    .slice(0, 8);
  const tracks = await Promise.all(wanted.map((a) => findTrack(a.name, a.artistName).catch(() => null)));
  const items = tracks.filter(Boolean).map(({ official: _official, ...t }) => t);
  return { sections: items.length ? [{ title: 'Songs with these words', items }] : [] };
}

/* ------------------------------ artist signatures ------------------------------ */

/** One size of an Apple Music artwork, from its "{w}x{h}bb.jpg" template. PNG keeps a logo's transparency. */
function appleImage(art, maxW, ext) {
  const w = Math.min(maxW, art.width || maxW);
  const h = Math.max(1, Math.round((w * (art.height || w)) / (art.width || w)));
  return String(art.url || '').replace(/\{w\}x\{h\}([a-z]*)\.(?:\{f\}|[a-z]+)$/, (_m, crop) => `${w}x${h}${crop || 'bb'}.${ext}`);
}

/** The logo Apple Music shows on an artist's page (their wordmark, drawn to sit on a photo), when the artist has one. */
async function appleLogo(artist) {
  const who = norm(artist);
  if (!who) return { found: false };
  const key = `alogo:${who}`;
  const hit = await cacheGet(key, 14 * 86400);
  if (hit && (hit.found || Date.now() - (hit.at || 0) < 2 * 86400000)) return hit;
  const found = await amp(`search?${new URLSearchParams({ term: artist, types: 'artists', limit: '5' })}`);
  // Only the act with this very name: the first hit for a short name is often somebody else.
  const match = (found?.results?.artists?.data || []).find((a) => norm(a.attributes?.name || '') === who);
  let out = { found: false, at: Date.now() };
  if (match) {
    const full = await amp(`artists/${match.id}?${new URLSearchParams({ extend: 'editorialArtwork' })}`);
    const at = full?.data?.[0]?.attributes || {};
    const logo = at.editorialArtwork?.musicContentColorLogoTrimmed;
    if (logo?.url && logo.width && logo.height) {
      out = { found: true, kind: 'logo', source: 'Apple Music', name: at.name || artist, url: appleImage(logo, 1200, 'png'), w: logo.width, h: logo.height, page: at.url || 'https://music.apple.com' };
      if (!/^https:\/\/[a-z0-9-]+\.mzstatic\.com\/.+\.png$/.test(out.url)) out = { found: false, at: Date.now() };
    }
  }
  await cacheSet(key, out);
  return out;
}

const WIKI = { 'User-Agent': 'PleeMusic/1.0 (open-source music hub; artist signatures)' };
// Wikidata occupations and kinds that mean "this is a music act".
const MUSIC_ACT = new Set(['Q177220', 'Q2252262', 'Q639669', 'Q753110', 'Q488205', 'Q183945', 'Q36834', 'Q130857', 'Q855091', 'Q386854', 'Q584301', 'Q215380', 'Q5741069', 'Q2088357', 'Q9648008']);
const claimIds = (e, prop) => (e.claims?.[prop] || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);

/** An artist's handwritten signature, where Wikimedia Commons has one on file (Wikidata property P109). */
async function wikiSignature(artist) {
  const key = `sig:${norm(artist)}`;
  const hit = await cacheGet(key, 30 * 86400);
  if (hit && (hit.found || Date.now() - (hit.at || 0) < 7 * 86400000)) return hit;
  const search = await json(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbsearchentities', search: artist, language: 'en', type: 'item', limit: '5', format: 'json' })}`, { headers: WIKI });
  const hits = (search?.search || []).filter((x) => /^Q\d+$/.test(x.id));
  const ids = hits.map((x) => x.id);
  let out = { found: false, at: Date.now() };
  if (ids.length) {
    const got = await json(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims', format: 'json' })}`, { headers: WIKI });
    for (const id of ids) {
      const e = got?.entities?.[id];
      const file = e?.claims?.P109?.[0]?.mainsnak?.datavalue?.value;
      // Only a music act with this very name: a search for "Drake" also finds a family name and a duck.
      const isAct = [...claimIds(e || {}, 'P106'), ...claimIds(e || {}, 'P31')].some((x) => MUSIC_ACT.has(x));
      // The name comes from the search hit: Wikidata keeps many names as one language-neutral label that an English lookup leaves out.
      const label = hits.find((x) => x.id === id)?.label || '';
      if (typeof file !== 'string' || !isAct || norm(label) !== norm(artist)) continue;
      out = {
        found: true,
        kind: 'ink',
        source: 'Wikimedia Commons',
        name: label,
        url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640`,
        page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`,
      };
      break;
    }
  }
  await cacheSet(key, out);
  return out;
}

/** Apple Music's artist logo first; where it has none, a handwritten signature from Wikimedia Commons. */
async function signatureOf(artist) {
  const logo = await appleLogo(artist).catch((err) => {
    console.warn('Apple Music logo lookup failed:', err.message);
    return null;
  });
  if (logo?.found) return logo;
  const ink = await wikiSignature(artist);
  // An older cached answer has no kind: it can only be a handwritten one.
  if (ink.found) return { kind: 'ink', source: 'Wikimedia Commons', ...ink };
  // Don't let the CDN keep "nothing" for a day when Apple simply didn't answer.
  return logo ? ink : { ...ink, error: true };
}

/* ------------------------------ song recognition ------------------------------ */

/** Name the song in a short clip (16 kHz mono 16-bit PCM, base64): Shazam first, AudD if Shazam doesn't know it. */
async function identify(body) {
  const raw = typeof body?.pcm === 'string' ? Buffer.from(body.pcm, 'base64') : null;
  if (!raw || raw.length < 16000 * 2 * 3 || raw.length > 16000 * 2 * 20) throw noSuch('Send between 3 and 20 seconds of audio.');
  const samples = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const tried = [];
  let hit = null;
  for (const [name, engine] of [['Shazam', shazam], ['AudD', audd]]) {
    try {
      hit = await engine(samples);
      tried.push(`${name}: ${hit ? 'match' : 'no match'}`);
    } catch (err) {
      console.warn(`${name} failed:`, err.message);
      tried.push(`${name}: unavailable`);
    }
    if (hit) break;
  }
  if (!hit) {
    // Nothing answered at all: that is a failure to try again later, not "no match".
    if (tried.every((t) => t.endsWith('unavailable'))) throw Object.assign(new Error('The recognition services can’t be reached right now.'), { status: 502 });
    return { found: false, tried };
  }
  // The same song in the catalogue, so it can be played, queued and added to playlists.
  const cat = await findTrack(hit.title, hit.artist).catch(() => null);
  return { found: true, ...hit, tried, track: cat ? (({ official: _official, ...t }) => t)(cat) : null };
}

/* ----------------------------------- handler ----------------------------------- */

export default async function handler(req, res) {
  if (cors(req, res)) return;
  const q = req.query || {};
  try {
    if (req.method === 'POST' && q.action === 'identify') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(await identify(req.body));
    }
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    if (q.action === 'catalog') {
      if (q.op === 'search' && q.filter === 'lyrics') {
        const text = String(q.q || '').trim().slice(0, 150);
        if (!text) return res.status(400).json({ error: 'q is required' });
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json(await lyricSearch(text));
      }
      const [data, ttl] = await catalog(q);
      res.setHeader('Cache-Control', `public, s-maxage=${ttl}, stale-while-revalidate=86400`);
      return res.status(200).json(data);
    }
    if (q.action === 'search') {
      const text = String(q.q || '').trim().slice(0, 150);
      if (!text) return res.status(400).json({ error: 'q is required' });
      if (q.source !== 'sc' && q.source !== 'rb') return res.status(400).json({ error: 'Unknown source' });
      const data = await clientSearch(String(q.source), text);
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
      return res.status(200).json(data);
    }
    if (q.action === 'audio') return await audio(req, res, String(q.id || ''));
    if (q.action === 'billboard') {
      const data = await billboard(String(q.chart || 'hot-100'));
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return res.status(200).json(data);
    }
    if (q.action === 'pins') {
      // Pleeterest: pictures from Pinterest's public profiles and boards (see _pins.js).
      const op = String(q.op || 'feed');
      if (op === 'image') {
        const img = await pinterest.image(q.u);
        res.setHeader('Content-Type', img.type);
        res.setHeader('Content-Disposition', `attachment; filename="pleeterest-${String(q.id || 'picture').replace(/[^\w-]/g, '').slice(0, 30)}.${img.ext}"`);
        res.setHeader('Cache-Control', 'public, s-maxage=86400');
        return res.status(200).send(img.bytes);
      }
      const data =
        op === 'feed' ? await pinterest.feed(String(q.topic || '').slice(0, 60), Math.max(1, Math.min(40, parseInt(q.page, 10) || 1)))
        : op === 'search' ? await pinterest.search(String(q.q || '').slice(0, 120), /^[\w=+\/%-]{1,1200}$/.test(String(q.next || '')) ? String(q.next) : '')
        : op === 'user' ? await pinterest.profile(String(q.name || ''))
        : op === 'board' ? await pinterest.board(String(q.path || ''))
        : op === 'pin' ? await pinterest.one(String(q.id || ''))
        : null;
      if (!data) return res.status(400).json({ error: 'Unknown op' });
      res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=7200');
      return res.status(200).json(data);
    }
    if (q.action === 'roadmap') {
      // The hundred-feature list and where each one stands (the Top 100 page): kept in the database, so it can be brought up to date without a new build.
      const db = await getDb();
      if (!db) return res.status(503).json({ error: 'The list is unavailable right now.' });
      const { data, error } = await db.from('roadmap_features').select('n, grp, title, tech, status, note, link').order('n', { ascending: true }).limit(200);
      if (error) throw error;
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
      return res.status(200).json(data);
    }
    if (q.action === 'rating') {
      const title = String(q.title || '').trim().slice(0, 200);
      if (!title) return res.status(400).json({ error: 'title is required' });
      const data = await boardRating(q.kind === 'track' ? 'track' : 'album', title, String(q.artist || '').slice(0, 200));
      res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=604800');
      return res.status(200).json(data);
    }
    if (q.action === 'news') {
      const data = await news();
      // Only when both sources answered is it kept for long: a half-empty page shouldn't be.
      res.setHeader('Cache-Control', `public, s-maxage=${data.failed.length ? 120 : 900}, stale-while-revalidate=3600`);
      return res.status(200).json(data);
    }
    if (q.action === 'toptracks') {
      const name = String(q.artist || '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'artist is required' });
      const data = await topTracks(name);
      res.setHeader('Cache-Control', `public, s-maxage=${data.titles.length ? 86400 : 600}, stale-while-revalidate=604800`);
      return res.status(200).json(data);
    }
    if (q.action === 'web') {
      const text = String(q.q || '').trim().slice(0, 150);
      if (!text) return res.status(400).json({ error: 'q is required' });
      const data = await webFind(text);
      res.setHeader('Cache-Control', `public, s-maxage=${data.song ? 21600 : 600}, stale-while-revalidate=86400`);
      return res.status(200).json(data);
    }
    if (q.action === 'import') {
      const data = await importLink(String(q.url || '').slice(0, 400));
      // Short: a playlist that is synced has to show what was added to it a few minutes ago.
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      return res.status(200).json(data);
    }
    if (q.action === 'sfx') {
      const text = String(q.q || '').trim().slice(0, 60);
      if (!text) return res.status(400).json({ error: 'q is required' });
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      return res.status(200).json(await sfxSearch(text));
    }
    if (q.action === 'stream') {
      if (!q.title) return res.status(400).json({ error: 'title is required' });
      const found = await findStream({ title: String(q.title).slice(0, 200), artist: String(q.artist || '').slice(0, 200), duration: Math.max(0, Math.min(7200, Number(q.duration) || 0)) });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(found || { id: null });
    }
    if (q.action === 'genres') {
      const db = await getDb();
      if (!db) return res.status(503).json({ error: 'The music map is unavailable right now.' });
      const { data, error } = await db.from('genres').select('slug, name, family, year, parents').order('year', { ascending: true }).limit(500);
      if (error) throw error;
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return res.status(200).json(data);
    }
    if (q.action === 'signature') {
      const name = String(q.artist || '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'artist is required' });
      const data = await signatureOf(name).catch((err) => {
        console.warn('signature lookup failed:', err.message);
        return { found: false, error: true };
      });
      res.setHeader('Cache-Control', data.error ? 'no-store' : 'public, s-maxage=86400, stale-while-revalidate=604800');
      return res.status(200).json(data);
    }
    if (q.action === 'podcast') {
      try {
        return res.status(200).json(await podcast(q, res));
      } catch (err) {
        res.setHeader('Cache-Control', 'no-store');
        if (err.status) return res.status(err.status).json({ error: err.message });
        throw err;
      }
    }
    if (q.action === 'artistvideo') {
      const name = String(q.name || '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'name is required' });
      const data = await artistVideo(name).catch((err) => {
        console.warn('artist video lookup failed:', err.message);
        return { found: false, error: true };
      });
      res.setHeader('Cache-Control', data.error ? 'no-store' : `public, s-maxage=${data.found ? 86400 : 3600}, stale-while-revalidate=604800`);
      return res.status(200).json(data);
    }
    if (q.action === 'canvas') {
      if (!q.title || !q.artist) return res.status(400).json({ error: 'title and artist are required' });
      const data = await canvas({ title: String(q.title).slice(0, 200), artist: String(q.artist).slice(0, 200), album: String(q.album || '').slice(0, 200) }).catch((err) => {
        console.warn('canvas lookup failed:', err.message);
        return { found: false, error: true };
      });
      res.setHeader('Cache-Control', data.error ? 'no-store' : `public, s-maxage=${data.found ? 86400 : 3600}, stale-while-revalidate=604800`);
      return res.status(200).json(data);
    }
    if (q.action === 'resolve' && /^rb:[\w-]{8,48}$/.test(String(q.id || ''))) {
      const data = await radioStream(String(q.id).slice(3));
      res.setHeader('Cache-Control', 'public, s-maxage=600');
      return res.status(200).json(data);
    }
    if (q.action === 'resolve') {
      const m = /^ak:(\d{1,14})$/.exec(String(q.id || ''));
      if (!m) return res.status(400).json({ error: 'Not a song this server can find a file for' });
      const data = await akStream(m[1], q.hq !== '0');
      // The address is signed and runs out, so it is never kept by anything in between.
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(data);
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) {
    if (err.status === 400 || err.status === 404 || err.status === 429 || err.status === 502) return res.status(err.status).json({ error: err.message });
    return fail(res, err, 'That source is unavailable right now.');
  }
}
