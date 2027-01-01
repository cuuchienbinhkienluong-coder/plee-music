/**
 * Reading what Pinterest sends: a pin, from either of the shapes it comes in (its widgets, its search), as the
 * app uses it. Shared: the app's server uses it, and so does the app itself when the Plee Bridge extension asks
 * Pinterest from the person's own browser.
 */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const text = (v) =>
  String(v || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
export const pinimg = (u) => (typeof u === 'string' && /^https:\/\/i\.pinimg\.com\/[\w./-]+$/.test(u) ? u : '');
export const userOf = (url) => /pinterest\.[a-z.]+\/([\w-]{2,40})\/?$/.exec(String(url || ''))?.[1] || '';

/** A pin, from either of the shapes Pinterest sends (its widgets, its search), as the app uses it. */
export function pin(p) {
  const im = p?.images || {};
  const big = im['564x'] || im['736x'] || im['474x'] || im.orig || im['236x'];
  const small = im['236x'] || im['237x'] || big;
  const large = pinimg(big?.url);
  if (!p?.id || !large) return null;
  const description = text(p.description);
  const title = text(p.grid_title || p.title) || description.split(/(?<=[.!?])\s/)[0].slice(0, 120);
  const who = p.pinner || p.native_creator || {};
  const link = /^https?:\/\//.test(p.link || '') && !/pinterest\.[a-z.]+\//.test(p.link) ? text(p.link) : '';
  return {
    id: String(p.id),
    title,
    description: description.slice(0, 1200),
    link,
    domain: link ? text(p.domain).replace(/^www\./, '') : '',
    color: /^#[0-9a-f]{6}$/i.test(p.dominant_color || '') ? p.dominant_color : '#2a2a2e',
    small: pinimg(small?.url) || large,
    large,
    w: Number(big?.width) || 564,
    h: Number(big?.height) || 752,
    by: text(who.full_name || who.username),
    user: who.username || userOf(who.profile_url),
    avatar: pinimg(who.image_small_url || who.image_medium_url),
    board: text(p.board?.name),
    boardPath: /^\/[\w-]{2,40}\/[\w%-]{1,120}\/$/.test(p.board?.url || '') ? p.board.url.slice(1, -1) : '',
    saves: Number(p.aggregated_pin_data?.aggregated_stats?.saves) || Number(p.repin_count) || 0,
    video: !!p.is_video,
  };
}
// (Video pins are left out: the widgets give no address for the video, only a still.)
export const pins = (list) => (Array.isArray(list) ? list.map(pin).filter((p) => p && !p.video) : []);

/** What Pinterest's own search is asked: [the address, the headers that go with it]. `bookmark` is where the page before left off. */
export function searchAsk(q, bookmark) {
  const data = JSON.stringify({ options: { query: q, scope: 'pins', page_size: 50, rs: 'typed', ...(bookmark ? { bookmarks: [bookmark] } : {}) }, context: {} });
  return [`https://www.pinterest.com/resource/BaseSearchResource/get/?${new URLSearchParams({ source_url: `/search/pins/?q=${encodeURIComponent(q)}&rs=typed`, data })}`, { Accept: 'application/json, text/javascript, */*, q=0.01', 'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active', 'X-Pinterest-PWS-Handler': 'www/search/[scope].js' }];
}
/** Its answer: the pins, and where the next page begins (null at the end). */
export function searchAnswer(d) {
  const mark = d?.resource_response?.bookmark || d?.resource?.options?.bookmarks?.[0] || '';
  return { pins: pins(d?.resource_response?.data?.results), next: mark && mark !== '-end-' ? mark : null };
}
