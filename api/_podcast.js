// Podcast mode, after AntennaPod (github.com/AntennaPod/AntennaPod), the open-source podcast player for Android.
// AntennaPod is an Android app and can't run in a web page; this reads podcasts the way it does:
//   top      Apple's public chart of podcasts for a country (what AntennaPod's "Discover" shows)
//   search   Apple's public podcast search (AntennaPod's default search)
//   feed     a podcast's own RSS feed, fetched and read here: its name, its picture and its episodes
// No account and no key. Episodes are played from the address the podcast's feed gives, as AntennaPod plays them.

const AGENT = 'PleeMusic/3.28 (podcast mode; https://xojnek.vercel.app)';
const gone = (message, status = 502) => Object.assign(new Error(message), { status });

async function json(url) {
  const res = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!res?.ok) throw gone(`Apple’s podcast directory isn’t answering right now${res ? ` (${res.status})` : ''}.`);
  return res.json().catch(() => {
    throw gone('Apple’s podcast directory gave an answer that couldn’t be read.');
  });
}
const big = (u) => String(u || '').replace(/\/\d+x\d+(bb)?(-\d+)?\.(jpg|png|webp)$/i, '/600x600bb.jpg');

async function top(country) {
  const cc = /^[a-z]{2}$/.test(country || '') ? country : 'us';
  const data = await json(`https://itunes.apple.com/${cc}/rss/toppodcasts/limit=40/json`);
  const list = [].concat(data?.feed?.entry || []);
  return {
    country: cc,
    podcasts: list
      .map((e) => ({ id: String(e?.id?.attributes?.['im:id'] || ''), title: e?.['im:name']?.label || '', author: e?.['im:artist']?.label || '', image: big([].concat(e?.['im:image'] || []).pop()?.label), genre: e?.category?.attributes?.label || '' }))
      .filter((p) => /^\d+$/.test(p.id) && p.title),
  };
}
async function search(q) {
  const data = await json(`https://itunes.apple.com/search?${new URLSearchParams({ media: 'podcast', term: q, limit: '30' })}`);
  return {
    podcasts: (data?.results || [])
      .filter((r) => r?.collectionId && r.collectionName && r.feedUrl)
      .map((r) => ({ id: String(r.collectionId), title: r.collectionName, author: r.artistName || '', image: big(r.artworkUrl600 || r.artworkUrl100), genre: r.primaryGenreName || '', episodes: r.trackCount || 0 })),
  };
}

/** An address that may be fetched from here: http or https, a public host name, nothing that points back inside a network. */
function publicUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw gone('That isn’t an address. Paste the podcast’s RSS feed address, starting with https://', 400);
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw gone('A feed’s address starts with https:// or http://', 400);
  if (u.username || u.password) throw gone('That address carries a login, so it can’t be read from here.', 400);
  if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|invalid)$/.test(host) || /^(metadata|169\.254)/.test(host)) throw gone('That address isn’t a public server.', 400);
  return u;
}
/** Fetch a feed, following its redirects by hand so each stop is checked, and reading no more than eight megabytes of it. */
async function fetchFeed(address) {
  let url = publicUrl(address);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/rss+xml, application/xml, text/xml, */*' }, redirect: 'manual', signal: AbortSignal.timeout(12000) }).catch(() => null);
    if (!res) throw gone('The podcast’s feed didn’t answer.');
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = publicUrl(new URL(res.headers.get('location'), url).toString());
      continue;
    }
    if (res.status === 404 || res.status === 410) throw gone('There is no feed at that address any more.', 404);
    if (!res.ok) throw gone(`The podcast’s feed answered with an error (${res.status}).`);
    const reader = res.body.getReader();
    const parts = [];
    let size = 0;
    while (size < 8 * 1024 * 1024) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    return { xml: new TextDecoder('utf-8').decode(Buffer.concat(parts)), url: url.toString() };
  }
  throw gone('The podcast’s feed sends its readers round in circles.');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m));
const cdata = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
/** The words inside a tag: CDATA opened, entities read, any HTML taken out. */
function text(xml, name, max = 300) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  if (!m) return '';
  let s = decode(cdata(m[1]));
  // Notes are often written in HTML (and sometimes escaped twice): the tags go, the words stay.
  s = decode(s.replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
  return s.replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, max);
}
const attr = (tag, name) => decode((new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag || '') || []).slice(2).find((x) => x != null) || '');
const https = (u) => String(u || '').trim().replace(/^http:\/\//i, 'https://');
function seconds(raw) {
  const s = String(raw || '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const p = s.split(':').map(Number);
  if (p.length < 2 || p.length > 3 || p.some((n) => !Number.isFinite(n))) return 0;
  return Math.round(p.reduce((a, n) => a * 60 + n, 0));
}

export function readFeed(xml, feedUrl) {
  const start = xml.search(/<item[\s>]/i);
  const head = start < 0 ? xml : xml.slice(0, start);
  if (!/<rss[\s>]|<channel[\s>]/i.test(xml)) throw gone('That address isn’t a podcast’s RSS feed.', 400);
  const image = https(attr(/<itunes:image\b[^>]*>/i.exec(head)?.[0], 'href') || text(/<image>[\s\S]*?<\/image>/i.exec(head)?.[0] || '', 'url', 600));
  const show = { feed: feedUrl, title: text(head, 'title', 200), author: text(head, 'itunes:author', 200) || text(head, 'managingEditor', 200), image, about: text(head, 'itunes:summary', 1200) || text(head, 'description', 1200), link: https(text(head, 'link', 400)) };
  if (!show.title) throw gone('That feed has no title, so it can’t be shown.', 400);
  const episodes = [];
  for (const raw of xml.slice(Math.max(0, start)).split(/<item[\s>]/i).slice(1, 301)) {
    const item = raw.split(/<\/item>/i)[0];
    const enc = /<enclosure\b[^>]*>/i.exec(item)?.[0];
    const url = https(attr(enc, 'url'));
    const type = attr(enc, 'type').toLowerCase();
    // Audio only: a web page plays one audio file. Video episodes and anything without a file are left out.
    if (!/^https:\/\/\S+$/.test(url) || url.length > 470 || type.startsWith('video/') || (!type.startsWith('audio/') && !/\.(mp3|m4a|aac|ogg|opus|oga|wav|flac)(\?|$)/i.test(url))) continue;
    const date = Date.parse(text(item, 'pubDate', 80));
    episodes.push({
      id: `pc:${url}`,
      url,
      title: text(item, 'title', 240) || 'Untitled episode',
      date: Number.isFinite(date) ? new Date(date).toISOString() : null,
      duration: seconds(text(item, 'itunes:duration', 20)),
      about: text(item, 'itunes:summary', 700) || text(item, 'description', 700) || text(item, 'content:encoded', 700),
      image: https(attr(/<itunes:image\b[^>]*>/i.exec(item)?.[0], 'href')) || '',
    });
    if (episodes.length >= 200) break;
  }
  return { ...show, episodes };
}

async function feed(q) {
  let address = String(q.url || '').trim();
  let id = /^\d{1,12}$/.test(q.id || '') ? String(q.id) : '';
  if (!address) {
    if (!id) throw gone('id or url is required', 400);
    const data = await json(`https://itunes.apple.com/lookup?${new URLSearchParams({ id, entity: 'podcast' })}`);
    address = data?.results?.[0]?.feedUrl;
    if (!address) throw gone('This podcast has no public feed (it may be one that only plays inside Apple Podcasts or Spotify).', 404);
  }
  const { xml, url } = await fetchFeed(address);
  return { id, ...readFeed(xml, url) };
}

/** action=podcast in sources.js: op=top | search | feed. */
export async function podcast(q, res) {
  const op = String(q.op || '');
  if (op === 'top') {
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return top(String(q.country || '').toLowerCase());
  }
  if (op === 'search') {
    const text = String(q.q || '').trim().slice(0, 120);
    if (!text) throw gone('q is required', 400);
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
    return search(text);
  }
  if (op === 'feed') {
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    return feed(q);
  }
  throw gone('Unknown op', 400);
}
