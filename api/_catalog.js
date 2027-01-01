import crypto from 'node:crypto';
import { norm, cleanTitle } from './_util.js';

// The app's catalogue: charts, genres, artists, albums, playlists and search, from Audiomack.
// Audiomack streams whole songs to listeners who don't pay, so every song here plays in full, as an audio file.
// Requests are made the way Audiomack's own website makes them: signed (OAuth 1.0) with the public key pair its
// pages carry, which is read from those pages when first needed and kept in memory only.

const API = 'https://api.audiomack.com/v1';
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const gone = (message = 'That isn’t on Audiomack.', status = 404) => Object.assign(new Error(message), { status });

/* ---------------------------------- requests ---------------------------------- */

let web = null; // { key, secret, at }

/** The key pair Audiomack's website signs its own requests with, read from the site's scripts. */
async function webKeys(fresh = false) {
  if (!fresh && web && Date.now() - web.at < 6 * 3600 * 1000) return web;
  const html = await fetch('https://audiomack.com/premium', { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) }).then((r) => r.text());
  const chunks = [...new Set([...html.matchAll(/_next\/static\/chunks\/[^"\\ ]*\.js/g)].map((m) => m[0]))];
  const found = await Promise.all(
    chunks.map((c) =>
      fetch(`https://audiomack.com/${c}`, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) })
        .then((r) => r.text())
        .then((js) => {
          const key = /API_CONSUMER_KEY:"([^"]+)"/.exec(js)?.[1];
          const secret = /API_CONSUMER_SECRET:"([^"]+)"/.exec(js)?.[1];
          return key && secret ? { key, secret, at: Date.now() } : null;
        })
        .catch(() => null),
    ),
  );
  const hit = found.find(Boolean);
  if (!hit) throw gone('Audiomack isn’t answering right now.', 502);
  web = hit;
  return hit;
}

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

async function ak(path, params = {}, { timeout = 9000, retry = true } = {}) {
  const k = await webKeys();
  const url = `${API}/${path}`;
  const all = { ...params, oauth_consumer_key: k.key, oauth_nonce: crypto.randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_version: '1.0' };
  const pairs = (o) => Object.keys(o).sort().map((n) => `${enc(n)}=${enc(String(o[n]))}`).join('&');
  all.oauth_signature = crypto.createHmac('sha1', `${enc(k.secret)}&`).update(['GET', enc(url), enc(pairs(all))].join('&')).digest('base64');
  const res = await fetch(`${url}?${pairs(all)}`, { headers: { 'User-Agent': BROWSER, Accept: 'application/json', Origin: 'https://audiomack.com', Referer: 'https://audiomack.com/' }, signal: AbortSignal.timeout(timeout) }).catch(() => null);
  // A request that got no answer, or a passing server error, is made once more.
  if ((!res || res.status >= 500) && retry) {
    await new Promise((r) => setTimeout(r, 250));
    return ak(path, params, { timeout, retry: false });
  }
  if (!res) throw gone('Audiomack isn’t answering right now.', 502);
  if (res.status === 401 && retry) {
    // The site has changed its keys: read them again, once.
    await webKeys(true);
    return ak(path, params, { timeout, retry: false });
  }
  if (res.status === 404) throw gone();
  if (!res.ok) throw gone(res.status === 429 ? 'Audiomack is turning requests away for the moment. Try again shortly.' : 'Audiomack isn’t answering right now.', res.status === 429 ? 429 : 502);
  const data = await res.json().catch(() => null);
  if (data === null) throw gone('Audiomack isn’t answering right now.', 502);
  return data;
}
/** A request that answers with a list. Errors count as "nothing". */
const list = (path, params) => ak(path, params).then((d) => (Array.isArray(d?.results) ? d.results : Array.isArray(d) ? d : []), () => []);

/* ------------------------------------ items ------------------------------------ */

const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n || 0));
/** Audiomack's originals are several hundred kilobytes each; its image host renders the width asked for. */
const img = (u, w = 500) => (typeof u === 'string' && u.startsWith('https://') ? `${u.split('?')[0]}?width=${w}` : '');
const year = (v) => (Number(v) > 0 ? String(new Date(Number(v) * 1000).getUTCFullYear()) : '');
const official = (t) => t?.uploader?.verified === 'yes';
const playable = (t) => !!(t && t.type === 'song' && t.id && t.title && t.premium_user_only !== 'yes' && !t.geo_restricted && t.private !== 'yes' && Number(t.duration) >= 35);
// The featured artists are named once: some uploads already carry them in the artist line.
const who = (t) => [t.artist, t.featuring && !/\bfeat/i.test(t.artist || '') ? `feat. ${t.featuring}` : ''].filter(Boolean).join(' ');

export function trackItem(t, parent) {
  const up = t.uploader || parent?.uploader;
  return {
    type: 'song',
    id: `ak:${t.id}`,
    videoId: `ak:${t.id}`,
    title: t.title || '',
    artist: who(t) || parent?.artist || up?.name || '',
    artists: up?.url_slug ? [{ name: up.name || t.artist || '', id: `ak-${up.url_slug}` }] : [],
    album: t.album || (parent?.type === 'album' && parent.title) ? { name: t.album || parent.title, id: parent?.type === 'album' ? `a${parent.id}` : t.album_details?.id ? `a${t.album_details.id}` : undefined } : null,
    duration: Number(t.duration) || 0,
    thumb: img(t.image || parent?.image || up?.image),
    explicit: t.explicit === 'yes' || t.explicit === true,
    url: up?.url_slug && t.url_slug ? `https://audiomack.com/${up.url_slug}/song/${t.url_slug}` : undefined,
  };
}
const albumItem = (a) => ({
  type: 'album',
  id: `a${a.id}`,
  title: a.title || '',
  subtitle: [Array.isArray(a.tracks) && a.tracks.length === 1 ? 'SINGLE' : '', a.artist, year(a.released)].filter(Boolean).join(' · '),
  artists: a.uploader?.url_slug ? [{ name: a.uploader.name || a.artist || '', id: `ak-${a.uploader.url_slug}` }] : [],
  thumb: img(a.image),
  explicit: a.explicit === 'yes',
});
const playlistItem = (p) => ({
  type: 'playlist',
  id: `p${p.id}`,
  title: p.title || '',
  subtitle: [typeof p.artist === 'object' ? p.artist?.name : p.artist, Number(p.track_count) ? `${p.track_count} songs` : ''].filter(Boolean).join(' · ') || 'Playlist',
  thumb: img(p.image),
});
const artistItem = (a) => ({ type: 'artist', id: `ak-${a.url_slug}`, title: a.name || '', subtitle: Number(a.followers_count) ? `${count(Number(a.followers_count))} followers` : 'Artist', thumb: img(a.image) });

const shelf = (title, items, strapline) => (items.length ? [{ title, items, ...(strapline ? { strapline } : {}) }] : []);
const hue = (i) => `hsl(${(i * 47 + 12) % 360} 78% 62%)`;
const songs = (rows) => rows.filter(playable).map((t) => trackItem(t));
const albums = (rows) => rows.filter((a) => a?.type === 'album' && a.id && a.title).map(albumItem);
const uniq = (items) => {
  const seen = new Set();
  return items.filter((i) => i.title && !seen.has(i.id) && seen.add(i.id));
};

/* ------------------------------ home and explore ------------------------------ */

/** The genres Audiomack keeps charts for. */
export const GENRES = [
  ['rap', 'Hip-Hop & Rap'],
  ['rnb', 'R&B'],
  ['pop', 'Pop'],
  ['afrobeats', 'Afrobeats'],
  ['latin', 'Latin'],
  ['electronic', 'Electronic'],
  ['dancehall', 'Reggae & Dancehall'],
  ['rock', 'Rock'],
  ['country', 'Country'],
  ['gospel', 'Gospel'],
  ['jazz', 'Jazz & Blues'],
  ['punjabi', 'Punjabi'],
  ['instrumental', 'Instrumental'],
];
const genreName = (g) => GENRES.find(([id]) => id === g)?.[1];

/** The charts, for everything or for one genre. */
async function chartShelves(genre) {
  const g = genre ? { genre } : {};
  const [top, trending, topAlbums, lists] = await Promise.all([
    list('chart/songs/weekly', { limit: '40', page: '1', ...g }),
    list(genre ? `music/${genre}/trending/page/1` : 'music/trending/page/1'),
    list('chart/albums/weekly', { limit: '24', page: '1', ...g }),
    list('chart/playlists/weekly', { limit: '20', page: '1', ...g }),
  ]);
  const topSongs = songs(top);
  const artists = uniq(top.concat(trending).filter(official).map((t) => artistItem({ ...t.uploader, followers_count: t.uploader.followers_count })));
  return [
    ...shelf('Top songs', topSongs),
    ...shelf('Trending now', uniq(songs(trending)).filter((t) => !topSongs.slice(0, 12).some((x) => x.id === t.id))),
    ...shelf('New releases', uniq(albums(trending))),
    ...shelf('Top albums', uniq(albums(topAlbums))),
    ...shelf('Top playlists', uniq(lists.filter((p) => p?.type === 'playlist' && p.id && p.title).map(playlistItem))),
    ...shelf('Top artists', artists.slice(0, 24)),
  ];
}

async function home(params) {
  const genre = genreName(String(params || '')) ? String(params) : '';
  const shelves = await chartShelves(genre);
  if (!shelves.length) throw gone('Audiomack has no charts right now.', 502);
  return { chips: GENRES.map(([id, title]) => ({ title, params: id })), shelves };
}

async function explore() {
  const shelves = await chartShelves('');
  const charts = ['Top songs', 'Top playlists', 'Top artists'];
  return {
    // New releases first: Home shows the first shelf that holds albums.
    shelves: [...shelves.filter((s) => s.title === 'New releases'), ...shelves.filter((s) => s.title !== 'New releases' && !charts.includes(s.title))],
    charts: shelves.filter((s) => charts.includes(s.title)),
    moods: GENRES.map(([id, title], i) => ({ title, params: id, color: hue(i) })),
  };
}

async function mood(params) {
  const genre = String(params || '').toLowerCase();
  const title = genreName(genre);
  if (!title) throw gone('That isn’t a genre Audiomack keeps charts for.');
  return { title, shelves: await chartShelves(genre) };
}

/* ----------------------------------- search ----------------------------------- */

const find = (q, show, n) => list('search', { q, show, limit: String(n), page: '1', sort: 'popular' });
/** Songs for the words, with the artists' own uploads ahead of other people's copies of them. */
const songsFor = async (q, n = 40) => {
  const rows = (await find(q, 'songs', n)).filter(playable);
  return [...rows.filter(official), ...rows.filter((t) => !official(t))].map((t) => trackItem(t));
};
const albumsFor = (q, n = 30) => find(q, 'albums', n).then(albums);
const artistsFor = (q, n = 30) => find(q, 'artists', n).then((rows) => rows.filter((a) => a?.url_slug && a.name).map(artistItem));
const playlistsFor = (q, n = 30) => find(q, 'playlists', n).then((rows) => rows.filter((p) => p?.id && p.title).map(playlistItem));

async function search(q, filter) {
  if (filter === 'songs') return { sections: shelf('Songs', await songsFor(q, 50)) };
  if (filter === 'artists') return { sections: shelf('Artists', await artistsFor(q)) };
  if (filter === 'albums') return { sections: shelf('Albums', await albumsFor(q)) };
  if (filter === 'playlists') return { sections: shelf('Playlists', await playlistsFor(q)) };
  const [tracks, artists, albs, lists] = await Promise.all([songsFor(q, 30), artistsFor(q, 8), albumsFor(q, 12), playlistsFor(q, 12)]);
  const want = norm(q);
  const named = artists.find((a) => norm(a.title) === want);
  const top = named ? [named, ...tracks.filter((s) => s.artists.some((a) => a.id === named.id)).slice(0, 3)] : tracks.slice(0, 4);
  return { sections: [...shelf('Top result', top), ...shelf('Songs', tracks), ...shelf('Artists', artists), ...shelf('Albums', albs), ...shelf('Playlists', lists)] };
}

async function suggest(q) {
  // What the catalogue itself finds for the words so far: the artists first, then the songs by name.
  const rows = await find(q, 'songs', 12).catch(() => []);
  const out = [];
  const seen = new Set();
  const add = (v) => {
    const k = norm(v);
    if (k && !seen.has(k) && seen.add(k)) out.push(v);
  };
  rows.slice(0, 3).forEach((t) => add(lead(t.artist || '')));
  rows.forEach((t) => add(`${cleanTitle(t.title || '')} ${lead(t.artist || '')}`.trim()));
  return { suggestions: out.slice(0, 8) };
}

const lead = (artist) => String(artist || '').split(/,|&| x | feat/i)[0].trim();

/**
 * Audiomack songs that could be this recording, for the stream finder: each with the title and artist it goes by.
 * Fans upload songs too, often titled "Artist - Song"; those are read as the song and artist they name.
 */
export async function akCandidates(title, artist) {
  const found = await ak('search', { q: `${cleanTitle(title)} ${lead(artist)}`.trim(), show: 'songs', limit: '20', page: '1', sort: 'popular' });
  const rows = (Array.isArray(found?.results) ? found.results : []).filter(playable);
  return rows.map((t) => {
    const item = trackItem(t);
    const m = /^(.{2,60}?)\s+[-–—]\s+(.{2,})$/.exec(t.title || '');
    const named = m && norm(m[1]) && norm(lead(artist)) && norm(m[1]).includes(norm(lead(artist)));
    return { ...item, title: named ? m[2] : item.title, artist: named ? `${m[1]} ${item.artist}` : item.artist, official: official(t) };
  });
}

/** The Audiomack song for a title and artist, as the artist put it out, or failing that a copy of it. Null when there is none. */
export async function findTrack(title, artist) {
  const want = norm(cleanTitle(title));
  const by = norm(lead(artist));
  if (!want) return null;
  const hits = await akCandidates(title, artist).catch(() => []);
  const same = (c) => !by || norm(c.artist).includes(by);
  const exact = hits.filter((c) => norm(cleanTitle(c.title)) === want && same(c));
  return exact.find((c) => c.official) || exact[0] || null;
}

/* ------------------------------------ radio ------------------------------------ */

/** Radio: more by the song's artist, then its genre's chart, then what is trending. */
async function next({ id, title, artist }) {
  let seed = null;
  const m = /^ak:(\d{1,14})$/.exec(String(id || ''));
  if (m) seed = await ak(`music/${m[1]}`).then((d) => d?.results || d, () => null);
  let slug = seed?.uploader?.url_slug || '';
  if (!slug && title) slug = (await findTrack(title, artist).catch(() => null))?.artists?.[0]?.id?.slice(3) || '';
  if (!slug && artist) slug = (await find(lead(artist), 'artists', 3))[0]?.url_slug || '';
  const genre = genreName(seed?.genre) ? seed.genre : '';
  const [own, chart, trending] = await Promise.all([
    slug ? list(`artist/${slug}/uploads`, { limit: '30', page: '1', sort: 'rank' }) : [],
    genre ? list('chart/songs/weekly', { limit: '40', page: '1', genre }) : [],
    list('music/trending/page/1'),
  ]);
  const seen = new Set(seed ? [`ak:${seed.id}`] : []);
  const out = [];
  const take = (rows, max) => {
    let n = 0;
    for (const t of songs(rows)) {
      if (n >= max) break;
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      n++;
    }
  };
  take(own, 10);
  take(chart, 20);
  take(trending, 40 - out.length);
  return { tracks: out.slice(0, 40) };
}

/* ------------------------------------ pages ------------------------------------ */

async function artist(id) {
  const m = /^ak-([\w.-]{1,80})$/.exec(String(id));
  if (!m) throw gone('Artist not found');
  const [a, uploads, lists] = await Promise.all([ak(`artist/${m[1]}`).then((d) => d?.results || d), list(`artist/${m[1]}/uploads`, { limit: '50', page: '1', sort: 'rank' }), list(`artist/${m[1]}/playlists`, { limit: '20', page: '1' })]);
  if (!a?.name) throw gone('Artist not found');
  const followers = Number(a.followers_count) || 0;
  const facts = [
    ['Followers', followers ? followers.toLocaleString('en-US') : ''],
    ['Genre', genreName(a.genre) || ''],
    ['Label', a.label || ''],
    ['Uploads', Number(a.upload_count_excluding_reups || a.upload_count) ? String(a.upload_count_excluding_reups || a.upload_count) : ''],
  ].filter(([, v]) => v);
  return {
    id: `ak-${a.url_slug || m[1]}`,
    name: a.name,
    description: String(a.bio || '').trim().slice(0, 2000),
    subscribers: followers ? count(followers) : '',
    thumb: img(a.image_banner || a.image, 1400),
    avatar: img(a.image),
    source: 'Audiomack',
    verified: a.verified === 'yes',
    facts,
    url: a.url_slug ? `https://audiomack.com/${a.url_slug}` : '',
    shelves: [...shelf('Top songs', songs(uploads)), ...shelf('Albums', uniq(albums(uploads))), ...shelf('Playlists', lists.filter((p) => p?.id && p.title).map(playlistItem))],
  };
}

const span = (sec) => (sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` : `${Math.round(sec / 60)} min`);
const lengthOf = (tracks) => tracks.reduce((n, t) => n + (t.duration || 0), 0);

async function collection(id) {
  const m = /^([ap])(\d{1,14})$/.exec(String(id));
  if (!m) throw gone('This album or playlist is unavailable.');
  if (m[1] === 'a') {
    const a = await ak(`music/${m[2]}`).then((d) => d?.results || d);
    if (!a?.id || a.type !== 'album') throw gone('This album is unavailable.');
    const tracks = (Array.isArray(a.tracks) ? a.tracks : []).map((t) => ({ ...t, type: 'song', id: t.song_id || t.id })).filter(playable).map((t) => trackItem(t, a));
    return {
      kind: 'album',
      id,
      title: a.title,
      subtitle: [tracks.length === 1 ? 'Single' : 'Album', year(a.released)].filter(Boolean).join(' · '),
      info: tracks.length ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'} · ${span(lengthOf(tracks))}` : 'Audiomack doesn’t offer this album’s songs here',
      description: String(a.description || '').slice(0, 600),
      artists: a.uploader?.url_slug ? [{ name: a.uploader.name || a.artist, id: `ak-${a.uploader.url_slug}` }] : [],
      thumb: img(a.image, 800),
      tracks,
      more: [],
    };
  }
  const p = await ak(`playlist/${m[2]}`).then((d) => d?.results || d);
  if (!p?.id || !p.title) throw gone('This playlist is unavailable.');
  const tracks = songs((Array.isArray(p.tracks) ? p.tracks : []).slice(0, 300));
  return {
    kind: 'playlist',
    id,
    title: p.title,
    subtitle: `Playlist${p.artist?.name ? ` · ${p.artist.name}` : ''}`,
    info: `${tracks.length} songs · ${span(lengthOf(tracks))}`,
    description: String(p.description || '').slice(0, 600),
    artists: [],
    thumb: img(p.image, 800),
    tracks,
    more: [],
  };
}

async function resolve(q) {
  return { track: (await songsFor(q, 5))[0] || null };
}

/* ----------------------------------- streams ----------------------------------- */

/** The address of a song's audio file. It is signed and runs out after a while, so it is asked for when the song is about to play. */
export async function akStream(id, hq = true) {
  const d = await ak(`music/play/${id}`, { environment: 'desktop-web', ...(hq ? { hq: 'true' } : {}), section: '/search' });
  const url = typeof d?.signedUrl === 'string' && d.signedUrl.startsWith('https://') ? d.signedUrl : '';
  if (!url) throw gone('Audiomack doesn’t stream this song here.');
  return { url };
}

const TTL = { home: 900, explore: 1800, mood: 1800, search: 1800, suggest: 3600, next: 300, artist: 21600, collection: 3600, resolve: 86400 };

/** One catalogue request. Returns [data, seconds it may be cached]. */
export async function catalog(q) {
  const op = String(q.op || '');
  const need = (v, what) => {
    if (!v || !String(v).trim()) throw Object.assign(new Error(`${what} is required`), { status: 400 });
    return String(v).trim().slice(0, 200);
  };
  let data;
  if (op === 'home') data = await home(q.params);
  else if (op === 'explore') data = await explore();
  else if (op === 'mood') data = await mood(q.params);
  else if (op === 'search') data = await search(need(q.q, 'q'), String(q.filter || ''));
  else if (op === 'suggest') data = q.q ? await suggest(String(q.q).slice(0, 100)) : { suggestions: [] };
  else if (op === 'next') data = await next({ id: q.id, title: String(q.title || '').slice(0, 200), artist: String(q.artist || '').slice(0, 200) });
  else if (op === 'artist') data = await artist(need(q.id, 'id'));
  else if (op === 'collection') data = await collection(need(q.id, 'id'));
  else if (op === 'resolve') data = await resolve(need(q.q, 'q'));
  else throw Object.assign(new Error('Unknown catalogue request'), { status: 400 });
  return [data, TTL[op] || 600];
}
