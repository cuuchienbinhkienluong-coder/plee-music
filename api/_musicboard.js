// Ratings from Musicboard (musicboard.app), a site where listeners rate albums and songs. Its public catalogue is
// searched for the album or the song by title and artist; what comes back is the average of its members' ratings
// (they rate out of ten half-stars: it is given here out of five, as Musicboard shows it), how many there are, and
// the page on Musicboard. Nothing is written there: rating on Musicboard itself needs an account with them.
import { norm, cleanTitle } from './_util.js';

const API = 'https://api.musicboard.app/v2';
const first = (artist) => String(artist || '').split(/,|&| feat\.?| ft\.?| x /i)[0].trim();

export async function boardRating(kind, title, artist) {
  const path = kind === 'track' ? 'tracks' : 'albums';
  const who = first(artist);
  const res = await fetch(`${API}/${path}/?${new URLSearchParams({ search: `${cleanTitle(title)} ${who}`.trim(), limit: '10' })}`, { headers: { Accept: 'application/json', 'User-Agent': 'PleeMusic/4 (https://xojnek.vercel.app)' }, signal: AbortSignal.timeout(9000) });
  if (!res.ok) {
    const err = new Error(`Musicboard isn’t answering right now (${res.status}).`);
    err.status = 502;
    throw err;
  }
  const want = norm(cleanTitle(title));
  const by = norm(who);
  const hits = ((await res.json()).results || [])
    .map((r) => {
      const name = norm(cleanTitle(r.title || ''));
      const maker = norm(r.artist?.name || '');
      const exact = name === want;
      const near = exact || (want.length > 3 && (name.startsWith(want) || want.startsWith(name)));
      const same = !by || maker === by || maker.includes(by) || by.includes(maker);
      return { r, exact, ok: near && same && !!maker };
    })
    .filter((h) => h.ok)
    // The one called exactly that first; among those, the one most people have rated (the plain edition, as a rule).
    .sort((a, b) => Number(b.exact) - Number(a.exact) || (b.r.ratings_count || 0) - (a.r.ratings_count || 0));
  const hit = hits[0]?.r;
  if (!hit) return { found: false, kind };
  const count = Number(hit.ratings_count) || 0;
  return {
    found: true,
    kind,
    title: hit.title,
    artist: hit.artist?.name || '',
    // Out of five, to one place of decimals; null when nobody has rated it yet.
    rating: count && typeof hit.average_rating === 'number' ? Math.round(hit.average_rating * 5) / 10 : null,
    count,
    url: `https://musicboard.app${hit.url_slug || ''}`,
  };
}
