// Bringing in a song, an album or a playlist from another service, by its link.
//
// Only what each service shows to anyone is read (no account is signed into), so a private playlist can't be
// brought in: it has to be made public, or shared by link, first.
//   Spotify        the list its own embedded player is given, and its web player's catalogue for long playlists
//   Apple Music    the list on the playlist's or album's public page
//   Tidal          the list its embedded player is given
//   YouTube Music  the playlist's own public listing, read through InnerTube (see ytPlaylist in yt.js)
// Nothing is copied but names: title, artist, album, length and cover. Each song is then played whole from the same
// recording on a source this app has (see "stream" in sources.js).

import { ytPlaylist } from './yt.js';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const page = async (url, what) => {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER, 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (res?.status === 404) throw bad(`${what} has nothing at that link. A private playlist has to be made public first.`, 404);
  if (!res?.ok) throw bad(`${what} isn’t answering right now.`, 502);
  return res.text();
};
const ENT = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const plain = (v) =>
  String(v || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
const track = (id, title, artist, duration, thumb, album) => ({ type: 'song', id, videoId: id, title: plain(title), artist: plain(artist), artists: [], album: album ? { name: plain(album) } : null, duration: Math.round(duration) || 0, thumb: /^https:\/\//.test(thumb || '') ? thumb : '' });

/* ----------------------------------- Spotify ----------------------------------- */

async function spotify(kind, id) {
  const html = await page(`https://open.spotify.com/embed/${kind}/${id}`, 'Spotify');
  const entity = JSON.parse(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1] || '{}')?.props?.pageProps?.state?.data?.entity;
  if (!entity?.name && !entity?.title) throw bad('Spotify has nothing at that link. A private playlist has to be made public first.', 404);
  const cover = (entity.visualIdentity?.image || entity.coverArt?.sources || []).slice().sort((a, b) => (b.maxWidth || b.width || 0) - (a.maxWidth || a.width || 0))[0]?.url || '';
  const base = { service: 'Spotify', kind, title: entity.name || entity.title, by: entity.subtitle || '', thumb: cover };
  if (kind === 'track') return { ...base, tracks: [track(`sp:${id}`, entity.name || entity.title, (entity.artists || []).map((a) => a.name).join(', ') || entity.subtitle, (entity.duration || 0) / 1000, cover)] };
  let tracks = (entity.trackList || []).filter((t) => t?.uri?.startsWith('spotify:track:') && t.title).map((t) => track(`sp:${t.uri.slice(14)}`, t.title, t.subtitle, (t.duration || 0) / 1000, cover, kind === 'album' ? base.title : ''));
  // The embedded player is given the first hundred songs. A longer playlist is read from the web player's catalogue,
  // which also knows each song's own cover.
  const token = /"accessToken":"([^"]+)"/.exec(html)?.[1];
  if (kind === 'playlist' && token) {
    const all = [];
    for (let offset = 0; offset < 1000; offset += 100) {
      const res = await fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}`, 'User-Agent': BROWSER, 'app-platform': 'WebPlayer', Origin: 'https://open.spotify.com', Referer: 'https://open.spotify.com/' },
        body: JSON.stringify({ variables: { uri: `spotify:playlist:${id}`, offset, limit: 100, enableWatchFeedEntrypoint: false }, operationName: 'fetchPlaylist', extensions: { persistedQuery: { version: 1, sha256Hash: 'cd2275433b29f7316176e7b5b5e098ae7744724e1a52d63549c76636b3257749' } } }),
        signal: AbortSignal.timeout(9000),
      }).catch(() => null);
      const content = res?.ok ? (await res.json().catch(() => null))?.data?.playlistV2?.content : null;
      if (!content?.items) break;
      for (const i of content.items) {
        const t = i?.itemV2?.data;
        const tid = /^spotify:track:([A-Za-z0-9]{22})$/.exec(t?.uri || '')?.[1];
        if (!tid || !t.name) continue;
        const art = (t.albumOfTrack?.coverArt?.sources || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
        all.push(track(`sp:${tid}`, t.name, (t.artists?.items || []).map((a) => a.profile?.name).filter(Boolean).join(', '), (t.trackDuration?.totalMilliseconds || t.duration?.totalMilliseconds || 0) / 1000, art || cover, t.albumOfTrack?.name));
      }
      if (offset + 100 >= (content.totalCount || 0)) break;
    }
    if (all.length >= tracks.length) tracks = all;
  }
  return { ...base, tracks };
}

/* --------------------------------- Apple Music --------------------------------- */

async function apple(url) {
  const html = await page(url, 'Apple Music');
  const data = JSON.parse(/<script type="application\/json" id="serialized-server-data">(.*?)<\/script>/s.exec(html)?.[1] || 'null');
  const rows = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (typeof o.title === 'string' && typeof o.duration === 'number' && String(o.id || '').startsWith('track-lockup')) rows.push(o);
    else Object.values(o).forEach(walk);
  };
  walk(data);
  const art = (a) => String(a?.dictionary?.url || '').replace('{w}', '600').replace('{h}', '600').replace('{f}', 'jpg').replace('{c}', 'bb');
  const head = /<meta property="og:title" content="([^"]*)"/.exec(html)?.[1] || '';
  const cover = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1] || '';
  const one = new URL(url).searchParams.get('i');
  const isAlbum = /\/album\//.test(url);
  const title = plain(head).replace(/ on Apple\s*Music$/i, '');
  const albumName = isAlbum ? title.replace(/ by .*$/, '') : '';
  let tracks = rows
    .map((r) => {
      const id = r.contentDescriptor?.identifiers?.storeAdamID || /(\d+)$/.exec(String(r.id))?.[1];
      return id ? track(`am:${id}`, r.title, r.artistName || (r.subtitleLinks || []).map((l) => l.title).join(', ') || (isAlbum ? plain(title.replace(/^.* by /, '')) : ''), r.duration / 1000, art(r.artwork) || cover, albumName) : null;
    })
    .filter(Boolean);
  if (one) tracks = tracks.filter((t) => t.videoId === `am:${one}`);
  if (!tracks.length) throw bad('Apple Music shows no songs at that link. A private playlist has to be shared publicly first.', 404);
  return { service: 'Apple Music', kind: one ? 'track' : isAlbum ? 'album' : 'playlist', title: one ? tracks[0].title : title, by: '', thumb: cover, tracks };
}

/* ------------------------------------ Tidal ------------------------------------ */

async function tidal(kind, id) {
  const html = await page(`https://embed.tidal.com/${kind}s/${id}`, 'Tidal');
  const meta = JSON.parse(/window\.tidalMediaSessionMetadata=(\{.*?\});?\s*(?:window\.|<\/script>)/s.exec(html)?.[1] || '{}');
  const seconds = (v) => String(v || '').split(':').reduce((n, x) => n * 60 + (Number(x) || 0), 0);
  const tracks = [];
  for (const m of html.matchAll(/<list-item[^>]*product-id="(\d+)"[^>]*product-type="track"[^>]*>(.*?)<\/list-item>/gs)) {
    const info = meta[m[1]] || {};
    const title = info.title || /<span slot="title">(.*?)<\/span>/s.exec(m[2])?.[1];
    const artist = info.artist || /<span slot="artist">(.*?)<\/span>/s.exec(m[2])?.[1];
    if (title) tracks.push(track(`td:${m[1]}`, title, artist, seconds(/<time slot="duration">([\d:]+)/.exec(m[2])?.[1]), (info.artwork || []).find((a) => a.sizes === '640x640')?.src || (info.artwork || []).slice(-1)[0]?.src, info.album));
  }
  // A single song has no list: it is the one thing the player holds.
  if (!tracks.length) for (const [tid, info] of Object.entries(meta)) if (info?.title) tracks.push(track(`td:${tid}`, info.title, info.artist, 0, (info.artwork || []).slice(-1)[0]?.src, info.album));
  if (!tracks.length) throw bad('Tidal shows no songs at that link. A private playlist has to be made public first.', 404);
  // The embedded player doesn't carry the playlist's name; its page on tidal.com does.
  const name = await fetch(`https://tidal.com/${kind}/${id}`, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(7000) }).then((r) => (r.ok ? r.text() : ''), () => '');
  const title = plain(/<meta property="og:title" content="([^"]*)"/.exec(name)?.[1] || '') || (kind === 'track' ? tracks[0].title : kind === 'album' ? tracks[0].album?.name || 'Tidal album' : 'Tidal playlist');
  return { service: 'Tidal', kind, title, by: '', thumb: tracks[0].thumb, tracks };
}

/* ------------------------------------ links ------------------------------------ */

/** Which service a link belongs to, and what it points at. Null when it is none of the four. */
export function readLink(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '');
  if (host === 'open.spotify.com') {
    const m = /^(?:\/intl-[a-z-]+)?\/(playlist|album|track)\/([A-Za-z0-9]{22})$/.exec(path);
    return m ? { service: 'spotify', kind: m[1], id: m[2], url: `https://open.spotify.com/${m[1]}/${m[2]}` } : null;
  }
  if (host === 'music.apple.com') {
    const m = /^\/[a-z]{2}\/(playlist|album|song)\/[^/]*\/?(pl\.[\w.-]+|\d+)$/.exec(path) || /^\/[a-z]{2}\/(playlist|album|song)\/(pl\.[\w.-]+|\d+)$/.exec(path);
    if (!m) return null;
    const i = /^\d+$/.test(u.searchParams.get('i') || '') ? `?i=${u.searchParams.get('i')}` : '';
    return { service: 'apple', kind: m[1], id: m[2], url: `https://music.apple.com${path}${i}` };
  }
  if (host === 'music.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
    const list = u.searchParams.get('list');
    return list && /^[\w-]{10,80}$/.test(list) ? { service: 'youtube', kind: 'playlist', id: list, url: `https://music.youtube.com/playlist?list=${list}` } : null;
  }
  if (host === 'tidal.com' || host === 'listen.tidal.com') {
    const m = /^(?:\/browse)?\/(playlist|album|track)\/([\w-]{1,40})$/.exec(path);
    return m ? { service: 'tidal', kind: m[1], id: m[2], url: `https://tidal.com/${m[1]}/${m[2]}` } : null;
  }
  return null;
}

/** What a link holds: its name and its songs (up to a thousand). */
export async function importLink(raw) {
  const link = readLink(raw);
  if (!link) throw bad('Paste a link to a song, an album or a playlist on Spotify, Apple Music, YouTube Music or Tidal.');
  const got = link.service === 'spotify' ? await spotify(link.kind, link.id) : link.service === 'apple' ? await apple(link.url) : link.service === 'youtube' ? await ytPlaylist(link.id) : await tidal(link.kind, link.id);
  const seen = new Set();
  const tracks = got.tracks.filter((t) => t.title && !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 1000);
  return { ...got, url: link.url, tracks };
}
