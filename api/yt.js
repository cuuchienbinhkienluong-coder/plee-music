import { cors, fail, norm, cleanTitle, getDb } from './_util.js';
import { ASK, PARSE, WEB, body as tubeBody } from './_tube.js';

// YouTube Music, read through InnerTube: the interface YouTube's own web player talks to (no API key, no sign-in).
//   playlist  a public playlist's name and songs (for importing, and for keeping an imported playlist in step)
//   account   a channel's name, picture and public playlists (what "Connect YouTube Music" brings into the library)
//   mv        the music video of a song
//   stems     the fan-made instrumental and acapella uploads of a song, which Remixy plays
// Only what YouTube shows to a visitor who isn't signed in can be read: public playlists, not private ones or Liked Music.

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function innertube(endpoint, body, gl = 'US', qs = '', visitor = '') {
  const res = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false${qs}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
      'User-Agent': UA,
      Cookie: 'SOCS=CAI',
      ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}),
    },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20241106.01.00', hl: 'en', gl, ...(visitor ? { visitorData: visitor } : {}) } },
      ...body,
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`YouTube Music responded ${res.status}`);
  return res.json();
}

/* ----------------------------- parsing ----------------------------- */

const txt = (o) => (o?.runs ? o.runs.map((r) => r.text).join('') : o?.simpleText || '');

function bigThumb(url, size = 544) {
  if (!url) return '';
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=w\d+-h\d+[^?]*$/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^?]*$/, `=s${size}`);
  return url;
}

function thumbOf(r) {
  const list =
    r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    r?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    r?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
    r?.thumbnail?.thumbnails ||
    r?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    [];
  return list.length ? bigThumb(list[list.length - 1].url) : '';
}

function toSeconds(s) {
  if (!s || !/^\d+(:\d\d){1,2}$/.test(s.trim())) return 0;
  return s.trim().split(':').reduce((a, n) => a * 60 + Number(n), 0);
}

const PAGE = {
  MUSIC_PAGE_TYPE_ARTIST: 'artist',
  MUSIC_PAGE_TYPE_USER_CHANNEL: 'artist',
  MUSIC_PAGE_TYPE_ALBUM: 'album',
  MUSIC_PAGE_TYPE_AUDIOBOOK: 'album',
  MUSIC_PAGE_TYPE_PLAYLIST: 'playlist',
};
const pageType = (ep) => ep?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
const videoType = (ep) => ep?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;

/** Pull artists / album / duration out of a subtitle run list. */
function readRuns(runs = []) {
  const artists = [];
  let album = null;
  let duration = 0;
  const plain = [];
  for (const run of runs) {
    const t = run.text;
    if (!t || /^\s*[•&,]\s*$/.test(t) || t.trim() === '') continue;
    const pt = pageType(run.navigationEndpoint);
    const id = run.navigationEndpoint?.browseEndpoint?.browseId;
    if (PAGE[pt] === 'artist') artists.push({ name: t, id });
    else if (PAGE[pt] === 'album') album = { name: t, id };
    else if (toSeconds(t)) duration = toSeconds(t);
    else plain.push(t.trim());
  }
  return { artists, album, duration, plain };
}

const KIND_WORDS = /^(song|video|album|single|ep|playlist|artist|episode|podcast|profile|station)$/i;

function fromListItem(r) {
  if (!r) return null;
  const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text).filter(Boolean);
  const titleRun = cols[0]?.runs?.[0];
  const title = txt(cols[0]);
  if (!title) return null;
  const playEp = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;
  const videoId = r.playlistItemData?.videoId || playEp?.watchEndpoint?.videoId || titleRun?.navigationEndpoint?.watchEndpoint?.videoId;
  const subRuns = cols.slice(1).flatMap((c) => c.runs || []);
  const info = readRuns(subRuns);
  const fixed = txt(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
  const duration = toSeconds(fixed) || info.duration;
  const thumb = thumbOf(r);
  const explicit = !!r.badges?.some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE');

  if (videoId) {
    const vt = videoType(playEp) || videoType(titleRun?.navigationEndpoint) || '';
    let artists = info.artists;
    if (!artists.length) {
      const guess = info.plain.find((p) => !KIND_WORDS.test(p) && !/views|plays|likes|subscribers|\d{4}$/i.test(p));
      if (guess) artists = [{ name: guess }];
    }
    return {
      type: vt && vt !== 'MUSIC_VIDEO_TYPE_ATV' ? 'video' : 'song',
      id: videoId,
      videoId,
      title,
      artists,
      artist: artists.map((a) => a.name).join(', '),
      album: info.album,
      duration,
      thumb,
      explicit,
      videoType: vt.replace('MUSIC_VIDEO_TYPE_', ''),
    };
  }
  const ep = r.navigationEndpoint;
  const kind = PAGE[pageType(ep)];
  const id = ep?.browseEndpoint?.browseId;
  if (!kind || !id) return null;
  const sub = info.plain.filter((p) => !KIND_WORDS.test(p));
  return {
    type: kind,
    id,
    title,
    subtitle: kind === 'artist' ? sub.join(' · ') || 'Artist' : [...info.artists.map((a) => a.name), ...sub].join(' · '),
    artists: info.artists,
    thumb,
    explicit,
  };
}

function fromTwoRow(r) {
  if (!r) return null;
  const title = txt(r.title);
  const ep = r.navigationEndpoint;
  const info = readRuns(r.subtitle?.runs);
  const thumb = thumbOf(r);
  const subtitle = txt(r.subtitle);
  if (ep?.watchEndpoint?.videoId) {
    const vt = videoType(ep) || '';
    let artists = info.artists;
    if (!artists.length) {
      const guess = info.plain.find((p) => !KIND_WORDS.test(p) && !/views|plays/i.test(p));
      if (guess) artists = [{ name: guess }];
    }
    return {
      type: vt && vt !== 'MUSIC_VIDEO_TYPE_ATV' ? 'video' : 'song',
      id: ep.watchEndpoint.videoId,
      videoId: ep.watchEndpoint.videoId,
      title,
      artists,
      artist: artists.map((a) => a.name).join(', '),
      album: info.album,
      duration: info.duration,
      thumb,
      videoType: vt.replace('MUSIC_VIDEO_TYPE_', ''),
    };
  }
  const kind = PAGE[pageType(ep)];
  const id = ep?.browseEndpoint?.browseId;
  if (!kind || !id) return null;
  return { type: kind, id, title, subtitle, artists: info.artists, thumb };
}

function fromPanelVideo(r) {
  if (!r?.videoId) return null;
  const info = readRuns(r.longBylineText?.runs);
  const vt = videoType(r.navigationEndpoint) || '';
  let artists = info.artists;
  if (!artists.length && r.shortBylineText) artists = [{ name: txt(r.shortBylineText) }];
  return {
    type: vt && vt !== 'MUSIC_VIDEO_TYPE_ATV' ? 'video' : 'song',
    id: r.videoId,
    videoId: r.videoId,
    title: txt(r.title),
    artists,
    artist: artists.map((a) => a.name).join(', '),
    album: info.album,
    duration: toSeconds(txt(r.lengthText)),
    thumb: thumbOf(r),
    videoType: vt.replace('MUSIC_VIDEO_TYPE_', ''),
  };
}

function parseItem(node) {
  if (!node) return null;
  if (node.musicResponsiveListItemRenderer) return fromListItem(node.musicResponsiveListItemRenderer);
  if (node.musicTwoRowItemRenderer) return fromTwoRow(node.musicTwoRowItemRenderer);
  if (node.playlistPanelVideoRenderer) return fromPanelVideo(node.playlistPanelVideoRenderer);
  if (node.musicMultiRowListItemRenderer) return null;
  return null;
}

const items = (list) => (list || []).map(parseItem).filter(Boolean);

function shelfTitle(header) {
  const h = header?.musicCarouselShelfBasicHeaderRenderer;
  return { title: txt(h?.title), strapline: txt(h?.strapline), more: h?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint || null };
}

/** Any section list -> [{ title, items }] */
function parseSections(contents = []) {
  const out = [];
  const loose = [];
  for (const s of contents) {
    if (s.itemSectionRenderer) {
      loose.push(...items(s.itemSectionRenderer.contents));
    } else if (s.musicCarouselShelfRenderer) {
      const h = shelfTitle(s.musicCarouselShelfRenderer.header);
      const list = items(s.musicCarouselShelfRenderer.contents);
      if (list.length) out.push({ title: h.title, strapline: h.strapline, items: list });
    } else if (s.musicShelfRenderer) {
      const list = items(s.musicShelfRenderer.contents);
      if (list.length) out.push({ title: txt(s.musicShelfRenderer.title), items: list });
    } else if (s.musicPlaylistShelfRenderer) {
      const list = items(s.musicPlaylistShelfRenderer.contents);
      if (list.length) out.push({ title: '', items: list });
    } else if (s.gridRenderer) {
      const list = items(s.gridRenderer.items);
      if (list.length) out.push({ title: txt(s.gridRenderer.header?.gridHeaderRenderer?.title), items: list });
    } else if (s.musicCardShelfRenderer) {
      const c = s.musicCardShelfRenderer;
      const list = items(c.contents);
      const ep = c.title?.runs?.[0]?.navigationEndpoint;
      const info = readRuns(c.subtitle?.runs);
      let top = null;
      if (ep?.watchEndpoint?.videoId) {
        const vt = videoType(ep) || '';
        top = {
          type: vt && vt !== 'MUSIC_VIDEO_TYPE_ATV' ? 'video' : 'song',
          id: ep.watchEndpoint.videoId,
          videoId: ep.watchEndpoint.videoId,
          title: txt(c.title),
          artists: info.artists,
          artist: info.artists.map((a) => a.name).join(', '),
          album: info.album,
          duration: info.duration,
          thumb: thumbOf(c),
          videoType: vt.replace('MUSIC_VIDEO_TYPE_', ''),
        };
      } else if (PAGE[pageType(ep)]) {
        top = { type: PAGE[pageType(ep)], id: ep.browseEndpoint.browseId, title: txt(c.title), subtitle: txt(c.subtitle), thumb: thumbOf(c), artists: info.artists };
      }
      if (top) out.push({ title: 'Top result', items: [top, ...list] });
    }
  }
  // The un-filtered search answers with one flat list; group it by kind.
  const groups = [['song', 'Songs'], ['video', 'Videos'], ['album', 'Albums'], ['artist', 'Artists'], ['playlist', 'Playlists']];
  for (const [type, title] of groups) {
    const list = loose.filter((i) => i.type === type);
    if (list.length) out.push({ title, items: list });
  }
  return out;
}

/* ----------------------------- music videos ----------------------------- */

const MV_BAD = /\b(lyrics?|lyric video|audio|visuali[sz]er|live|cover|reaction|karaoke|instrumental|slowed|sped up|nightcore|8d|remix|behind the scenes|teaser|trailer|shorts?|fan ?made|dance practice|performance)\b/i;
/** The music video of a song: YouTube Music's videos for it, the official one first. */
async function musicVideo(gl, { title, artist, duration }) {
  const base = cleanTitle(title);
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const found = await search(gl, `${first} ${base}`, 'videos');
  const tokens = norm(base).split(' ').filter(Boolean);
  const who = norm(first);
  const out = [];
  for (const it of found.sections.flatMap((sec) => sec.items)) {
    if (!/^[\w-]{11}$/.test(it.videoId || '') || out.some((x) => x.videoId === it.videoId)) continue;
    const name = norm(it.title.replace(/[()[\]]/g, ' '));
    const hit = tokens.filter((t) => name.includes(t)).length / Math.max(1, tokens.length);
    if (hit < 0.7) continue;
    const byThem = !!who && (norm(it.artist || '').includes(who) || name.includes(who));
    // A word that marks it as something else (a lyric video, a live take, a remix) counts against it, unless the song's own title has that word.
    const other = MV_BAD.test(it.title) && !MV_BAD.test(title);
    const delta = duration && it.duration ? Math.abs(it.duration - Number(duration)) : null;
    let score = hit * 40 + (byThem ? 25 : 0) - (other ? 30 : 0);
    if (it.videoType === 'OMV') score += 30; // YouTube Music's own mark for an official music video
    if (/official (music )?video|\bM\/?V\b/i.test(it.title)) score += 12;
    if (delta !== null) score += delta <= 5 ? 10 : delta <= 45 ? 4 : delta > 240 ? -25 : 0;
    out.push({ videoId: it.videoId, title: it.title, artist: it.artist, duration: it.duration || 0, official: it.videoType === 'OMV', score: Math.round(score) });
  }
  out.sort((a, b) => b.score - a.score);
  const best = out[0];
  return best && best.score >= 55 ? { found: true, video: best, others: out.slice(1, 4).filter((x) => x.score >= 55) } : { found: false };
}

/* ----------------------------- actions ----------------------------- */

const FILTERS = {
  songs: 'EgWKAQIIAWoMEAMQBBAJEA4QChAF',
  videos: 'EgWKAQIQAWoMEAMQBBAJEA4QChAF',
  albums: 'EgWKAQIYAWoMEAMQBBAJEA4QChAF',
  artists: 'EgWKAQIgAWoMEAMQBBAJEA4QChAF',
  playlists: 'EgeKAQQoAEABagwQAxAEEAkQDhAKEAU%3D',
};

async function search(gl, q, filter) {
  const body = { query: q };
  if (filter && FILTERS[filter]) body.params = decodeURIComponent(FILTERS[filter]);
  const json = await innertube('search', body, gl);
  const tab = json?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer;
  return { query: q, filter: filter || 'all', sections: parseSections(tab?.contents) };
}

const STEM_WORDS = {
  instrumental: /\b(instrumental|karaoke|backing track|no vocals|off vocal|inst\.?)\b/i,
  acapella: /\b(a\s?cc?app?ella|vocals? only|isolated vocals?|studio vocals?|vocal stem|vocal track|only vocals?)\b/i,
};
const STEM_BAD = /\b(cover|reaction|tutorial|lesson|how to|slowed|sped up|speed up|nightcore|8d|mashup|remix|type beat|piano version|guitar|drum cover|live at|live from|reverb|bass boosted|1 hour|10 hours|loop)\b/i;

/** Find instrumental / acapella uploads of a song on YouTube and rank them. */
async function stems(gl, { title, artist, kind, duration }) {
  const want = STEM_WORDS[kind];
  if (!want) throw new Error('kind must be instrumental or acapella');
  const base = cleanTitle(title);
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const word = kind === 'acapella' ? 'acapella' : 'instrumental';
  const queries = [`${base} ${first} ${word}`, kind === 'acapella' ? `${base} ${first} vocals only` : `${base} ${first} official instrumental`];
  const results = await Promise.allSettled([
    search(gl, queries[0], 'videos'),
    search(gl, queries[0], 'songs'),
    search(gl, queries[1], 'videos'),
  ]);
  const tokens = norm(base).split(' ').filter(Boolean);
  const artistTokens = norm(first).split(' ').filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const sec of r.value.sections) {
      for (const it of sec.items) {
        if (!it.videoId || seen.has(it.videoId)) continue;
        seen.add(it.videoId);
        const raw = `${it.title} ${it.album?.name || ''}`;
        if (!want.test(raw)) continue;
        const hay = ` ${norm(it.title.replace(/[()[\]]/g, ' '))} ${norm(it.artist || '')} `;
        const hit = tokens.filter((t) => hay.includes(` ${t} `) || hay.includes(t)).length / Math.max(1, tokens.length);
        if (hit < 0.6) continue;
        const artistHit = artistTokens.length ? artistTokens.filter((t) => hay.includes(t)).length / artistTokens.length : 0;
        const delta = duration && it.duration ? Math.abs(it.duration - Number(duration)) : null;
        let score = hit * 40 + artistHit * 25;
        if (STEM_BAD.test(raw)) score -= 35;
        if (delta !== null) score += delta <= 2 ? 30 : delta <= 6 ? 20 : delta <= 15 ? 8 : delta > 60 ? -25 : -5;
        if (/official|studio/i.test(raw)) score += 6;
        if (it.duration && (it.duration < 60 || it.duration > 600)) score -= 30;
        out.push({ ...it, score: Math.round(score), durationDelta: delta });
      }
    }
  }
  out.sort((a, b) => b.score - a.score);
  return { kind, query: queries[0], candidates: out.filter((c) => c.score >= 30).slice(0, 6) };
}

/* ----------------------------- the source, playlists and accounts ----------------------------- */

const gone = (message, status = 404) => Object.assign(new Error(message), { status });

/** A public playlist (or album) on YouTube Music: its name, whose it is, and its songs, read page by page (up to a thousand). */
export async function ytPlaylist(id, gl = 'US') {
  const none = () => gone('YouTube Music has nothing public at that link. A private playlist has to be made public first.');
  const first = await innertube('browse', { browseId: `VL${id}` }, gl).catch(() => null);
  const two = first?.contents?.twoColumnBrowseResultsRenderer;
  const head = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0];
  const h = head?.musicResponsiveHeaderRenderer || head?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer;
  const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer;
  if (!h || !shelf) throw none();
  const tracks = [];
  let nodes = shelf.contents || [];
  for (let page = 0; page < 12 && nodes.length; page++) {
    let next = '';
    for (const n of nodes) {
      if (n.continuationItemRenderer) next = n.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || '';
      const t = fromListItem(n.musicResponsiveListItemRenderer);
      if (t?.videoId && /^[\w-]{11}$/.test(t.videoId)) tracks.push({ videoId: t.videoId, title: t.title, artist: t.artist, album: t.album ? { name: t.album.name } : null, duration: t.duration || 0, thumb: t.thumb });
    }
    if (!next || tracks.length >= 1000) break;
    const more = await innertube('browse', { continuation: next }, gl).catch(() => null);
    nodes = more?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems || more?.continuationContents?.musicPlaylistShelfContinuation?.contents || [];
  }
  const by = (h.straplineTextOne?.runs || []).map((r) => r.text).join('').trim() || (h.facepile?.avatarStackViewModel?.text?.content || '').trim();
  return { service: 'YouTube Music', kind: 'playlist', title: txt(h.title) || 'Playlist', by, thumb: thumbOf(h), tracks: tracks.slice(0, 1000) };
}

/** The same InnerTube, as youtube.com's own pages use it: it knows handles, and lists every public playlist of a channel. */
async function www(endpoint, body, gl = 'US') {
  const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Cookie: 'SOCS=CAI' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20241106.01.00', hl: 'en', gl } }, ...body }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`YouTube responded ${res.status}`);
  return res.json();
}

/** The channel a link, a handle or an id names. Null when it names none. */
async function channelId(input, gl) {
  const v = String(input || '').trim();
  const direct = /(?:^|\/channel\/)(UC[\w-]{22})(?:[/?#]|$)/.exec(v)?.[1];
  if (direct) return direct;
  const handle = /(?:^|youtube\.com\/)(@[\w.\-\u00c0-\uffff%]{2,60})(?:[/?#]|$)/i.exec(v)?.[1] || (/^[\w.-]{3,40}$/.test(v) ? `@${v}` : '');
  if (!handle) return null;
  const r = await www('navigation/resolve_url', { url: `https://www.youtube.com/${handle}` }, gl).catch(() => null);
  const id = r?.endpoint?.browseEndpoint?.browseId || '';
  return /^UC[\w-]{22}$/.test(id) ? id : null;
}

const PLAYLISTS_TAB = 'EglwbGF5bGlzdHPyBgQKAkIA';
/** One entry of a channel's "Playlists" tab, in either of the two shapes YouTube sends. */
function playlistCard(item) {
  const l = item.lockupViewModel;
  if (l) {
    if (l.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST' || !/^PL[\w-]{10,60}$/.test(l.contentId || '')) return null;
    const image = l.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel;
    const badge = image?.overlays?.flatMap((o) => o.thumbnailOverlayBadgeViewModel?.thumbnailBadges || []).map((b) => b.thumbnailBadgeViewModel?.text || '').find((t) => /\d/.test(t)) || '';
    return { id: l.contentId, title: l.metadata?.lockupMetadataViewModel?.title?.content || 'Playlist', thumb: image?.image?.sources?.at(-1)?.url || '', count: Number(badge.replace(/[^\d]/g, '')) || 0 };
  }
  const g = item.gridPlaylistRenderer;
  if (g && /^PL[\w-]{10,60}$/.test(g.playlistId || '')) return { id: g.playlistId, title: txt(g.title) || 'Playlist', thumb: g.thumbnail?.thumbnails?.at(-1)?.url || '', count: Number(String(txt(g.videoCountShortText) || txt(g.videoCountText)).replace(/[^\d]/g, '')) || 0 };
  return null;
}

/**
 * A YouTube Music account, as a visitor sees it: the channel's name, its picture and its public playlists (up to sixty).
 * `who` is the channel's link (music.youtube.com/channel/UC… or youtube.com/@handle), its handle, or its id.
 */
async function account(gl, who) {
  const id = await channelId(who, gl);
  if (!id) throw gone('No YouTube channel was found for that. Paste the link to your channel (music.youtube.com/channel/UC…) or your handle (@name).');
  const page = await www('browse', { browseId: id, params: PLAYLISTS_TAB }, gl).catch(() => null);
  const meta = page?.metadata?.channelMetadataRenderer;
  if (!meta?.title) throw gone('That channel couldn’t be opened. It may have been closed, or the link may be mistyped.');
  const tab = (page.contents?.twoColumnBrowseResultsRenderer?.tabs || []).map((t) => t.tabRenderer).find((t) => t?.selected && t?.content);
  const playlists = [];
  const seen = new Set();
  const take = (items) => {
    let next = '';
    for (const item of items || []) {
      if (item.continuationItemRenderer) next = item.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || '';
      const card = playlistCard(item);
      if (card && !seen.has(card.id) && seen.add(card.id)) playlists.push(card);
    }
    return next;
  };
  // Only when the Playlists tab itself came back: a channel without one answers with its home tab, which is not a list of its playlists.
  if (/playlists/i.test(tab?.title || '')) {
    const grid = (tab.content?.sectionListRenderer?.contents || []).flatMap((x) => x.itemSectionRenderer?.contents || []).map((x) => x.gridRenderer).find(Boolean);
    const next = take(grid?.items);
    if (next) {
      const more = await www('browse', { continuation: next }, gl).catch(() => null);
      take(more?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems);
    }
  }
  const avatar = String(meta.avatar?.thumbnails?.[0]?.url || '').replace(/=s\d+[^?]*$/, '=s400-c-k-c0x00ffffff-no-rj');
  return { id, name: meta.title, avatar, handle: /@[^/]+$/.exec(meta.vanityChannelUrl || '')?.[0] || '', url: `https://music.youtube.com/channel/${id}`, playlists: playlists.slice(0, 60) };
}

/* ----------------------------- Pleetube ----------------------------- */

// Pleetube's source is YouTube, asked as its own pages ask it. Here the app's server does the asking and boils
// the answer down (see _tube.js); with the Plee Bridge extension the person's own browser does it instead.
const TUBE_TTL = { search: 900, watch: 600, comments: 600, channel: 900, transcript: 86400, feed: 600, setup: 600 };
async function tubeAsk(op, a, gl) {
  const [endpoint, rest] = ASK[op](a);
  const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Cookie: 'SOCS=CAI', Origin: 'https://www.youtube.com' },
    body: JSON.stringify(tubeBody(WEB, gl, rest)),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw Object.assign(new Error(`The video service answered ${res.status}.`), { status: 502 });
  return PARSE[op](await res.json(), a);
}
/** The newest videos of some channels (twelve at most), from the feed each channel publishes: newest first. */
async function tubeFeed(ids) {
  const got = await Promise.allSettled(
    ids.slice(0, 12).map(async (id) => {
      const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) }).catch(() => null);
      // The feed is refused to some servers: the channel's own page of videos is read instead.
      if (!r?.ok) return (await tubeAsk('channel', { id, tab: 'videos' }, 'US')).videos.map((v) => ({ ...v, channelId: v.channelId || id }));
      const xml = await r.text();
      const un = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      const channel = un(/<author>\s*<name>([^<]*)<\/name>/.exec(xml)?.[1] || '');
      return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
        const vid = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(e)?.[1] || '';
        const at = Date.parse(/<published>([^<]+)<\/published>/.exec(e)?.[1] || '') || 0;
        return { id: vid, title: un(/<title>([^<]*)<\/title>/.exec(e)?.[1] || ''), channel, channelId: id, avatar: '', duration: 0, views: Number(/<media:statistics views="(\d+)"/.exec(e)?.[1]) || 0, when: '', live: false, short: /\/shorts\//.test(e), at, thumb: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` };
      }).filter((v) => v.id && v.title);
    }),
  );
  const ok = got.filter((g) => g.status === 'fulfilled');
  if (!ok.length) throw Object.assign(new Error('The channels’ feeds couldn’t be read.'), { status: 502 });
  return ok.flatMap((g) => g.value.slice(0, 15)).sort((a, b) => b.at - a.at).slice(0, 120);
}
async function tube(q, gl) {
  const op = String(q.op || '');
  const str = (k, max) => String(q[k] || '').slice(0, max);
  const token = str('next', 6000);
  if (token && !/^[\w%=.~-]+$/.test(token)) throw Object.assign(new Error('That isn’t a page that can be asked for.'), { status: 400 });
  if (op === 'setup') {
    // The topics Pleetube's lists are gathered from: kept in the database, so they can be changed without a new build.
    const db = await getDb();
    const { data } = db ? await db.from('tube_topics').select('label, query, place').eq('enabled', true).order('place', { ascending: true }).limit(20) : { data: [] };
    return { topics: (data || []).map((t) => ({ label: t.label, query: t.query })) };
  }
  if (op === 'search') {
    const text = str('q', 150).trim();
    const sp = str('sp', 40);
    if (!token && text.length < 2) throw Object.assign(new Error('Type what you are looking for.'), { status: 400 });
    if (sp && !/^[\w%=-]+$/.test(sp)) throw Object.assign(new Error('That filter isn’t one of YouTube’s.'), { status: 400 });
    return tubeAsk('search', { q: text, sp, next: token }, gl);
  }
  const id = str('id', 30);
  if (op === 'watch' && /^[\w-]{11}$/.test(id)) return tubeAsk('watch', { id }, gl);
  if (op === 'comments' && token) return tubeAsk('comments', { next: token }, gl);
  if (op === 'channel' && (/^UC[\w-]{22}$/.test(id) || token)) return tubeAsk('channel', { id, tab: str('tab', 10), next: token }, gl);
  if (op === 'transcript' && /^[\w%=-]{8,400}$/.test(str('params', 400))) return tubeAsk('transcript', { params: decodeURIComponent(str('params', 400)) }, gl);
  if (op === 'feed') {
    const ids = str('ids', 400).split(',').filter((x) => /^UC[\w-]{22}$/.test(x));
    if (ids.length) return tubeFeed(ids);
  }
  throw Object.assign(new Error('That isn’t something Pleetube asks.'), { status: 400 });
}

/* ----------------------------- handler ----------------------------- */

const TTL = { stems: 43200, mv: 43200, playlist: 300, account: 300 };

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = req.query || {};
  const action = String(q.action || '');
  const gl = /^[A-Z]{2}$/.test(String(q.gl || '')) ? q.gl : String(req.headers['x-vercel-ip-country'] || 'US').toUpperCase();
  try {
    let data;
    if (action === 'mv') {
      if (!q.title) return res.status(400).json({ error: 'title is required' });
      data = await musicVideo(gl, { title: String(q.title).slice(0, 200), artist: String(q.artist || '').slice(0, 200), duration: Number(q.duration) || 0 });
    } else if (action === 'stems') {
      if (!q.title) return res.status(400).json({ error: 'title is required' });
      data = await stems(gl, q);
    } else if (action === 'playlist') {
      const id = String(q.id || '');
      if (!/^[\w-]{10,80}$/.test(id)) return res.status(400).json({ error: 'id is required' });
      data = await ytPlaylist(id, gl);
    } else if (action === 'account') {
      const who = String(q.who || '').trim().slice(0, 200);
      if (!who) return res.status(400).json({ error: 'Paste the link to your YouTube Music channel, or your handle.' });
      data = await account(gl, who);
    } else if (action === 'tube') {
      data = await tube(q, gl);
      res.setHeader('Cache-Control', `public, s-maxage=${TUBE_TTL[q.op] || 600}, stale-while-revalidate=${(TUBE_TTL[q.op] || 600) * 6}`);
      return res.status(200).json(data);
    } else {
      return res.status(400).json({ error: 'Unknown action' });
    }
    res.setHeader('Cache-Control', `public, s-maxage=${TTL[action] || 600}, stale-while-revalidate=86400`);
    return res.status(200).json(data);
  } catch (err) {
    if (err.status === 404 || err.status === 400 || err.status === 502) return res.status(err.status).json({ error: err.message });
    return fail(res, err, 'YouTube is unavailable right now.');
  }
}
