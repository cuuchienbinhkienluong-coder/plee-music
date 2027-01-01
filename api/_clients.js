// The sources beside the main catalogue (Audiomack, see _catalog.js) that are read here, with no account and no key:
//   SoundCloud      an add-on, off until it is switched on. Read the way the Mopidy-SoundCloud extension reads it
//                   (github.com/mopidy/mopidy-soundcloud): the site's public search, with the public key the site's own
//                   pages carry. Tracks are played in SoundCloud's own player (it no longer hands out the plain files
//                   that extension was written for). The ones SoundCloud keeps for SoundCloud Go+, which everyone
//                   else gets as a 30-second sample, are played whole from Audiomack instead.
//   Radio Browser   the community's list of internet radio stations (radio-browser.info): live streams, played as they are.

import { cacheGet, cacheSet, norm } from './_util.js';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const gone = (message, status = 502) => Object.assign(new Error(message), { status });
const song = (id, title, artist, album, seconds, thumb, url, explicit) => ({ type: 'song', id, videoId: id, title: String(title || '').trim(), artist: String(artist || '').trim(), artists: String(artist || '').trim() ? [{ name: String(artist).trim() }] : [], album: album ? { name: String(album) } : null, duration: Math.round(Number(seconds) || 0), thumb: thumb || '', url: url || '', explicit: !!explicit });

/* ------------------------------------ SoundCloud ------------------------------------ */

const AGENT = 'PleeMusic/3.26 (https://xojnek.vercel.app)';
let scKey = null; // { id, at } — the public key SoundCloud's own site uses, read from its scripts; kept in memory only
async function soundcloudKey(fresh = false) {
  if (!fresh && scKey && Date.now() - scKey.at < 6 * 3600 * 1000) return scKey.id;
  const html = await fetch('https://soundcloud.com/', { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(8000) }).then((r) => r.text());
  const scripts = [...html.matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map((m) => m[1]).reverse();
  for (const src of scripts) {
    const js = await fetch(src, { signal: AbortSignal.timeout(8000) }).then((r) => r.text()).catch(() => '');
    const m = /client_id\s*[:=]\s*"([a-zA-Z0-9]{16,})"/.exec(js);
    if (m) {
      scKey = { id: m[1], at: Date.now() };
      return m[1];
    }
  }
  throw gone('SoundCloud isn’t answering right now.');
}
async function soundcloud(q) {
  const ask = async (key) => fetch(`https://api-v2.soundcloud.com/search/tracks?${new URLSearchParams({ q, limit: '40', client_id: key })}`, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) }).catch(() => null);
  let res = await ask(await soundcloudKey());
  if (res && (res.status === 401 || res.status === 403)) res = await ask(await soundcloudKey(true));
  const data = res?.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(data?.collection)) throw gone(`SoundCloud isn’t answering right now${res ? ` (${res.status})` : ''}.`);
  return data.collection
    .filter((t) => t?.id && t.title && t.user?.username && t.streamable !== false && t.policy !== 'BLOCK' && t.sharing === 'public')
    .map((t) => {
      // A track SoundCloud keeps for SoundCloud Go+ is given to everyone else as a 30-second sample. Those are listed
      // too, under ids that start "sg:", and are played whole from the same recording on Audiomack instead (see
      // "stream" in sources.js). They are the labels' own uploads, so the artist is the one the label names, not the account.
      const sample = t.policy === 'SNIP' || (t.duration || 0) < (t.full_duration || 0) - 2000;
      const artist = (sample && t.publisher_metadata?.artist) || t.user.username;
      return song(`${sample ? 'sg' : 'sc'}:${t.id}`, t.title, artist, t.publisher_metadata?.album_title || '', (t.full_duration || t.duration || 0) / 1000, String(t.artwork_url || t.user.avatar_url || '').replace('-large.', '-t500x500.'), t.permalink_url, !!t.publisher_metadata?.explicit);
    });
}

/* ---------------------------------- Radio Browser ---------------------------------- */

const RB = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];
async function rb(path) {
  for (const base of RB) {
    const res = await fetch(`${base}${path}`, { headers: { 'User-Agent': AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (data) return data;
  }
  throw gone('Radio Browser isn’t answering right now.');
}
const SOUND = /^(mp3|aac|aac\+|ogg|opus|flac)$/i;
const station = (s) => {
  // Stations a web page can play: over https, and as one stream rather than a list of segments.
  if (!s?.stationuuid || !String(s.name || '').trim() || s.hls || !SOUND.test(s.codec || '') || !/^https:\/\//.test(s.url_resolved || '')) return null;
  const tags = String(s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).join(', ');
  const about = [s.country, tags, s.bitrate ? `${s.codec} ${s.bitrate}k` : s.codec].filter(Boolean).join(' · ');
  return { ...song(`rb:${s.stationuuid}`, String(s.name).trim().slice(0, 90), about || 'Radio station', 'Live radio', 0, /^https:\/\//.test(s.favicon || '') ? s.favicon : '', /^https?:\/\//.test(s.homepage || '') ? s.homepage : '', false), live: true };
};
/** Stations whose name holds the words; when few do, stations tagged with them as well (a genre, say). */
async function radio(q) {
  const ask = (by) => rb(`/json/stations/search?${new URLSearchParams({ [by]: q, limit: '40', hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true' })}`).catch(() => []);
  let rows = await ask('name');
  if (rows.length < 8) rows = [...rows, ...(await ask('tag'))];
  const seen = new Set();
  return rows.map(station).filter((s) => s && !seen.has(s.videoId) && seen.add(s.videoId)).slice(0, 30);
}
/** Where a station's stream is now (stations move). Asking this way also counts the listen, as Radio Browser asks its users to. */
export async function radioStream(uuid) {
  const hit = await rb(`/json/url/${encodeURIComponent(uuid)}`).catch(() => null);
  const url = hit?.ok && /^https:\/\//.test(hit.url || '') ? hit.url : (await rb(`/json/stations/byuuid/${encodeURIComponent(uuid)}`))?.[0]?.url_resolved;
  if (!/^https:\/\//.test(url || '')) throw gone('This station has no stream a web page can play any more.', 404);
  return { url, readable: false, quality: null, live: true };
}

export const CLIENTS = { sc: 'SoundCloud', rb: 'Radio Browser' };

/** Songs for some words. Kept for six hours, so the same search isn't asked twice. */
export async function clientSearch(source, q) {
  if (!CLIENTS[source]) throw gone('Unknown source', 400);
  const key = `cl8:${source}:${norm(q)}`;
  const hit = await cacheGet(key, 6 * 3600);
  if (hit?.sections) return hit;
  const items = await (source === 'rb' ? radio(q) : soundcloud(q));
  const seen = new Set();
  const songs = items.filter((t) => !seen.has(t.videoId) && seen.add(t.videoId));
  const data = { sections: songs.length ? [{ title: source === 'rb' ? 'Stations' : 'Songs', items: songs }] : [] };
  if (songs.length) await cacheSet(key, data);
  return data;
}
