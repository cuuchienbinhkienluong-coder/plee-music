// Music news for the News page, from two places:
//   Billboard  its own RSS feeds (the front page and Music News). Each article's picture is the one the article
//              itself names for sharing (og:image), read from the top of its page.
//   Genius     has no feed, and turns away requests that come from servers. Its articles are taken from Google
//              News's list of what genius.com has published: the headline, the date and a link that opens the article.
// Only headlines, a line of summary and links are kept: the articles are read on their own sites.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const decode = (s) =>
  String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
/** The words of a piece of a feed: no CDATA wrapper, no tags, entities turned into letters. */
const text = (s) =>
  decode(decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
const tag = (item, name) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(item)?.[1] ?? '';
const tags = (item, name) => [...item.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]);
const items = (xml) => xml.split(/<item[\s>]/).slice(1).map((x) => x.split('</item>')[0]);
const feed = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return r.text();
};
const iso = (d) => {
  const t = Date.parse(d);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** The picture an article names for sharing. Only the top of the page is read: the rest is not needed. */
async function picture(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok || !r.body) return '';
    const reader = r.body.getReader();
    const td = new TextDecoder();
    let head = '';
    // (Billboard's pages name it more than half a megabyte in, after their scripts.)
    while (head.length < 800000) {
      const { done, value } = await reader.read();
      if (done) break;
      const from = Math.max(0, head.length - 400);
      head += td.decode(value, { stream: true });
      const m = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(head.slice(from));
      if (m) {
        void reader.cancel().catch(() => {});
        const src = decode(m[1]);
        // Billboard's picture server draws any width that is asked for: a card needs far less than the original.
        return /^https:\/\/www\.billboard\.com\/wp-content\//.test(src) ? `${src.split('?')[0]}?w=640` : /^https:\/\//.test(src) ? src : '';
      }
      if (head.indexOf('</head>', from) >= 0) break;
    }
    void reader.cancel().catch(() => {});
  } catch {
    /* no picture, then */
  }
  return '';
}

async function billboardNews() {
  const feeds = await Promise.allSettled([feed('https://www.billboard.com/feed/'), feed('https://www.billboard.com/c/music/music-news/feed/')]);
  if (feeds.every((f) => f.status === 'rejected')) throw feeds[0].reason;
  const seen = new Set();
  const out = [];
  for (const f of feeds) {
    if (f.status !== 'fulfilled') continue;
    for (const it of items(f.value)) {
      const url = text(tag(it, 'link'));
      const title = text(tag(it, 'title'));
      if (!/^https:\/\/www\.billboard\.com\//.test(url) || !title || seen.has(url)) continue;
      seen.add(url);
      const topics = tags(it, 'category').map(text).filter((c) => c && !/^genre /i.test(c) && !/^(news|music)$/i.test(c));
      out.push({ id: `bb:${url}`, source: 'billboard', title, url, date: iso(text(tag(it, 'pubDate'))), by: text(tag(it, 'dc:creator')), excerpt: text(tag(it, 'description')).slice(0, 260), topic: topics[0] || '', image: '' });
    }
  }
  out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const top = out.slice(0, 18);
  // Pictures for the newest twelve: each one is a page to open.
  const pictures = await Promise.all(top.slice(0, 12).map((a) => picture(a.url)));
  pictures.forEach((src, i) => (top[i].image = src));
  return top;
}

/** What Google News lists for genius.com is mostly not articles: pages of lyrics, questions about a song, profiles. */
const NOT_ARTICLE = /\slyrics$|\s[–—]\s|^@|^(who (produced|wrote)|when (will|did)|what is the meaning of|where (was|can))\b|^song directory|^genius\b|translation|romanized|tracklist|\(ft\./i;
async function geniusNews() {
  const feeds = await Promise.allSettled([feed('https://news.google.com/rss/search?q=site:genius.com/a+when:30d&hl=en-US&gl=US&ceid=US:en'), feed('https://news.google.com/rss/search?q=site:genius.com+when:30d&hl=en-US&gl=US&ceid=US:en')]);
  if (feeds.every((f) => f.status === 'rejected')) throw feeds[0].reason;
  const since = Date.now() - 45 * 86400 * 1000;
  const seen = new Set();
  const out = [];
  for (const f of feeds) {
    if (f.status !== 'fulfilled') continue;
    for (const it of items(f.value)) {
      if (!/genius/i.test(text(tag(it, 'source')))) continue;
      const title = text(tag(it, 'title')).replace(/\s+[-–|]\s+Genius$/i, '');
      const url = text(tag(it, 'link'));
      const date = iso(text(tag(it, 'pubDate')));
      if (!title || !/^https:\/\/news\.google\.com\//.test(url) || !date || Date.parse(date) < since) continue;
      if (NOT_ARTICLE.test(title) || seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());
      out.push({ id: `gn:${text(tag(it, 'guid')).slice(0, 60) || title}`, source: 'genius', title, url, date, by: '', excerpt: '', topic: '', image: '' });
    }
  }
  out.sort((a, b) => b.date.localeCompare(a.date));
  return out.slice(0, 18);
}

export async function news() {
  const [bb, gn] = await Promise.allSettled([billboardNews(), geniusNews()]);
  const failed = [];
  if (bb.status === 'rejected') failed.push('billboard');
  if (gn.status === 'rejected') failed.push('genius');
  if (failed.length === 2) {
    const err = new Error('Neither Billboard nor Genius is answering right now.');
    err.status = 502;
    throw err;
  }
  const all = [...(bb.status === 'fulfilled' ? bb.value : []), ...(gn.status === 'fulfilled' ? gn.value : [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { items: all, failed, at: new Date().toISOString() };
}
