import { cors, fail, cacheGet, cacheSet, getDb, getUser, getJson, norm } from './_util.js';

// Artist vs Artist / Album vs Album / Song vs Song, scored with community ratings from Musicboard.

const MB = 'https://api.musicboard.app/v2';
/**
 * Ask Musicboard. It now and then drops a request or answers with a server error while the next one goes through,
 * so such an answer is asked for once more before it counts as a failure. "Not found" is final.
 */
async function mb(path) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getJson(`${MB}/${path}`, { timeout: attempt ? 9000 : 6500, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VerseHub/1.0)' } });
    } catch (err) {
      if ((err.status && err.status < 500 && err.status !== 429) || attempt >= 1) throw err;
      await new Promise((r) => setTimeout(r, 350));
    }
  }
}
/** A name for comparing letter for letter: lower case, no accents, nothing dropped (norm() drops "featuring …"). */
const plain = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const gone = (what) => Object.assign(new Error(`${what} isn’t on Musicboard any more. Pick it again from the search.`), { status: 404 });
/** A lookup by id: "not found" says which side is missing, in words. */
const one = (path, what) =>
  mb(path).catch((err) => {
    throw err.status === 404 ? gone(what) : err;
  });

const img = (o) => o?.cover_large || o?.cover_medium || o?.cover || o?.picture_large || o?.picture_medium || o?.picture || '';
const rating = (o) => (o?.ratings_count > 0 ? Math.round((o.average_rating || 0) * 100) / 100 : null);

const slimArtist = (a) => a && { id: a.id, type: 'artist', name: a.name, image: img(a), rating: rating(a), count: a.ratings_count || 0, url: a.url_slug ? `https://musicboard.app${a.url_slug}` : null };
const slimAlbum = (a) =>
  a && {
    id: a.id,
    type: 'album',
    name: a.title,
    artist: a.artist?.name || '',
    image: img(a),
    rating: rating(a),
    count: a.ratings_count || 0,
    year: a.release_date ? String(a.release_date).slice(0, 4) : '',
    recordType: a.record_type || '',
    url: a.url_slug ? `https://musicboard.app${a.url_slug}` : null,
  };
const slimTrack = (t) =>
  t && {
    id: t.id,
    type: 'track',
    name: t.title,
    artist: t.artist?.name || '',
    artistId: t.artist?.id,
    album: t.album?.title || '',
    albumId: t.album?.id,
    image: img(t.album),
    rating: rating(t),
    count: t.ratings_count || 0,
    featured: (t.track_artists || []).filter((x) => x.role === 'featured').map((x) => ({ id: x.artist?.id, name: x.artist?.name })),
    url: t.url_slug ? `https://musicboard.app${t.url_slug}` : null,
  };

const live = (list) => (list || []).filter((x) => !x.duplicate_of_id);

/** Same song released on several albums: keep the most-rated copy. */
function dedupe(tracks) {
  const seen = new Map();
  for (const t of tracks) {
    const k = norm(t.name);
    const cur = seen.get(k);
    if (!cur || t.count > cur.count) seen.set(k, t);
  }
  return [...seen.values()];
}

const floor = (list, pct, min) => Math.max(min, Math.round((list.reduce((m, x) => Math.max(m, x.count), 0) || 0) * pct));
const best = (list) => list.slice().sort((a, b) => b.rating - a.rating || b.count - a.count)[0] || null;
const worst = (list) => list.slice().sort((a, b) => a.rating - b.rating || b.count - a.count)[0] || null;
const biggest = (list) => list.slice().sort((a, b) => b.count - a.count)[0] || null;
const smallest = (list) => list.slice().sort((a, b) => a.count - b.count)[0] || null;

async function artistDossier(id) {
  const artist = await one(`artists/${id}/`, 'That artist');
  if (!artist?.id) throw gone('That artist');
  const [albumsR, tracksR, featR] = await Promise.allSettled([
    mb(`albums/?artist__id=${id}&order_by=-ratings_count&limit=60`),
    mb(`tracks/?artist__id=${id}&order_by=-ratings_count&limit=100`),
    mb(`tracks/?search=${encodeURIComponent(artist.name)}&order_by=-ratings_count&limit=100`),
  ]);
  const albums = live(albumsR.value?.results).map(slimAlbum).filter((a) => a.rating !== null);
  const proper = albums.filter((a) => !/single/i.test(a.recordType));
  const pool = proper.length >= 2 ? proper : albums;
  const tracks = dedupe(live(tracksR.value?.results).map(slimTrack).filter((t) => t.rating !== null));
  const feats = dedupe(
    live(featR.value?.results)
      .filter((t) => t.artist?.id !== artist.id && (t.track_artists || []).some((x) => x.artist?.id === artist.id && x.role === 'featured'))
      .map(slimTrack)
      .filter((t) => t.rating !== null),
  );
  const tMin = floor(tracks, 0.03, 5);
  const aMin = floor(pool, 0.01, 5);
  const rated = tracks.filter((t) => t.count >= tMin);
  const ratedAlbums = pool.filter((a) => a.count >= aMin);
  const fMin = floor(feats, 0.05, 3);
  return {
    // One of the three lists didn't arrive: the rounds built on it are empty this time, and the answer isn't kept.
    partial: [albumsR, tracksR, featR].some((r) => r.status === 'rejected'),
    subject: slimArtist(artist),
    picks: {
      overall: slimArtist(artist),
      biggest: biggest(pool),
      smallest: ratedAlbums.length > 1 ? smallest(ratedAlbums) : null,
      best_song: best(rated),
      worst_song: rated.length > 1 ? worst(rated) : null,
      best_feature: best(feats.filter((t) => t.count >= fMin)),
    },
    thresholds: { tracks: tMin, albums: aMin },
  };
}

function albumPicks(tracksRaw) {
  const tracks = dedupe(live(tracksRaw).map(slimTrack).filter((t) => t.rating !== null));
  const min = floor(tracks, 0.05, 3);
  const rated = tracks.filter((t) => t.count >= min);
  const pool = rated.length >= 2 ? rated : tracks;
  const feats = pool.filter((t) => t.featured.length);
  return {
    biggest: biggest(tracks),
    smallest: pool.length > 1 ? smallest(pool) : null,
    best_song: best(pool),
    worst_song: pool.length > 1 ? worst(pool) : null,
    best_feature: best(feats),
    min,
  };
}

async function albumDossier(id) {
  // The album itself is needed; its track list only fills the later rounds, so a battle can go ahead without it.
  const [album, tracks] = await Promise.all([one(`albums/${id}/`, 'That album'), mb(`tracks/?album__id=${id}&limit=100`).catch(() => null)]);
  if (!album?.id) throw gone('That album');
  const { min, ...picks } = albumPicks(tracks?.results);
  return { partial: !tracks, subject: slimAlbum(album), picks: { overall: slimAlbum(album), ...picks }, thresholds: { tracks: min } };
}

async function trackDossier(id) {
  const track = await one(`tracks/${id}/`, 'That song');
  if (!track?.id) throw gone('That song');
  let partial = false;
  let picks = { biggest: null, smallest: null, best_song: null, worst_song: null, best_feature: null, min: 0 };
  if (track.album?.id) {
    try {
      const tracks = await mb(`tracks/?album__id=${track.album.id}&limit=100`);
      picks = albumPicks(tracks?.results);
    } catch {
      // A song can still be compared on its own rating.
      partial = true;
    }
  }
  const { min, ...rest } = picks;
  return { partial, subject: slimTrack(track), picks: { overall: slimTrack(track), ...rest }, thresholds: { tracks: min }, context: track.album?.title || '' };
}

const ROUNDS = {
  artist: [
    ['overall', 'Head to head', 'Overall artist rating across every release'],
    ['biggest', 'Biggest vs Biggest', 'Each artist’s most-rated album, judged on its score'],
    ['smallest', 'Smallest', 'Each artist’s least-rated album that still clears the minimum'],
    ['best_song', 'Best Song', 'The highest-rated song in each catalogue'],
    ['worst_song', 'Worst Song', 'The lowest-rated song — the higher floor wins'],
    ['best_feature', 'Best Feature', 'The best-rated song each artist guests on'],
  ],
  album: [
    ['overall', 'Head to head', 'Overall album rating'],
    ['biggest', 'Biggest vs Biggest', 'The most-rated track on each album'],
    ['smallest', 'Smallest', 'The least-rated track that still clears the minimum'],
    ['best_song', 'Best Song', 'The highest-rated track on each album'],
    ['worst_song', 'Worst Song', 'The lowest-rated track — the higher floor wins'],
    ['best_feature', 'Best Feature', 'The best-rated track with a guest artist'],
  ],
  track: [
    ['overall', 'Head to head', 'The two songs, rating against rating'],
    ['biggest', 'Biggest vs Biggest', 'The most-rated track on each song’s parent album'],
    ['smallest', 'Smallest', 'The least-rated track on each parent album'],
    ['best_song', 'Best Song', 'The highest-rated track on each parent album'],
    ['worst_song', 'Worst Song', 'The lowest-rated track on each parent album — the higher floor wins'],
    ['best_feature', 'Best Feature', 'The best-rated guest track on each parent album'],
  ],
};

function judge(kind, a, b) {
  const rounds = ROUNDS[kind].map(([key, label, desc]) => {
    const pa = a.picks[key] || null;
    const pb = b.picks[key] || null;
    let winner = null;
    if (pa?.rating != null && pb?.rating != null) winner = Math.abs(pa.rating - pb.rating) < 0.005 ? 'tie' : pa.rating > pb.rating ? 'a' : 'b';
    return { key, label, desc, a: pa, b: pb, winner };
  });
  const score = { a: rounds.filter((r) => r.winner === 'a').length, b: rounds.filter((r) => r.winner === 'b').length };
  return { rounds, score, winner: score.a === score.b ? 'tie' : score.a > score.b ? 'a' : 'b' };
}

const DOSSIER = { artist: artistDossier, album: albumDossier, track: trackDossier };

async function dossier(kind, id) {
  const key = `mb:${kind}:${id}`;
  const hit = await cacheGet(key, 60 * 60 * 24);
  if (hit) return hit;
  try {
    const { partial, ...data } = await DOSSIER[kind](id);
    // Only a whole answer is kept: one with a list missing would leave its rounds empty for a day.
    if (!partial) await cacheSet(key, data);
    return { ...data, partial: partial || undefined };
  } catch (err) {
    // Musicboard is down or slow: the last answer it gave, however old, is better than no battle.
    const old = err.status === 404 ? null : await cacheGet(key, 0);
    if (old) return { ...old, stale: true };
    throw err;
  }
}

async function tally(matchup) {
  const db = await getDb();
  if (!db) return { a: 0, b: 0 };
  const { data } = await db.from('versus_votes').select('side').eq('matchup', matchup).limit(5000);
  const out = { a: 0, b: 0 };
  for (const r of data || []) if (r.side === 'a' || r.side === 'b') out[r.side]++;
  return out;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const q = req.query || {};
    if (req.method === 'GET') {
      const kind = ['artist', 'album', 'track'].includes(q.kind) ? q.kind : 'artist';

      if (q.action === 'search') {
        const term = String(q.q || '').trim().slice(0, 80);
        if (term.length < 2) return res.status(200).json({ results: [] });
        const path = { artist: 'artists', album: 'albums', track: 'tracks' }[kind];
        const slim = { artist: slimArtist, album: slimAlbum, track: slimTrack }[kind];
        const find = async (words) => live((await mb(`${path}/?search=${encodeURIComponent(words)}&order_by=-ratings_count&limit=${kind === 'artist' ? 12 : 24}`))?.results).map(slim).filter((r) => r.count > 0);
        // Musicboard matches letter for letter, accents included: "beyonce" finds nothing and "sơn tùng" finds nothing.
        // So the words are tried as typed, then without accents, then (for an artist) as Deezer's catalogue spells the name.
        let found = await find(term);
        const bare = term.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
        if (!found.length && bare !== term) found = await find(bare).catch(() => []);
        if (!found.length && kind === 'artist') {
          const dz = await getJson(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: term, limit: '3' })}`, { timeout: 6000 }).catch(() => null);
          const name = (dz?.data || []).map((x) => x.name).find((n) => n && norm(n) !== norm(term) ? norm(n).includes(norm(bare)) || norm(bare).includes(norm(n)) : n && n !== term);
          if (name) found = await find(name).catch(() => []);
        }
        const want = norm(term);
        // The same song or album is often listed several times (a single, the album, a deluxe edition): the most-rated one stands for all.
        const seen = new Map();
        for (const r of found) {
          const k = kind === 'artist' ? String(r.id) : `${norm(r.name)}|${norm(r.artist)}`;
          if (!seen.has(k) || r.count > seen.get(k).count) seen.set(k, r);
        }
        const top = Math.max(0, ...[...seen.values()].map((r) => r.count));
        const results = [...seen.values()]
          // Pages with a rating or two beside one with thousands are stray duplicates ("Beyoncé featuring …").
          .filter((r) => r.count >= 3 || r.count >= top * 0.01 || top < 3 || (kind === 'artist' && plain(r.name) === plain(term)))
          .sort((x, y) => Number(norm(y.name) === want) - Number(norm(x.name) === want) || y.count - x.count)
          .slice(0, 12);
        // "Nothing" is only kept briefly: it may be Musicboard having a bad minute.
        if (!results.length) {
          res.setHeader('Cache-Control', 'public, s-maxage=120');
          return res.status(200).json({ results });
        }
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json({ results });
      }

      if (q.action === 'recent') {
        const db = await getDb();
        if (!db) return res.status(200).json({ battles: [] });
        const { data, error } = await db.from('versus_matchups').select('*').order('updated_at', { ascending: false }).limit(12);
        if (error) throw error;
        return res.status(200).json({ battles: data || [] });
      }

      if (q.action === 'compare') {
        const a = Number(q.a);
        const b = Number(q.b);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0) return res.status(400).json({ error: 'Pick two sides to compare' });
        if (a === b) return res.status(400).json({ error: 'Pick two different sides' });
        // Each side is fetched on its own, so that when one can't be read the answer says which.
        const sides = await Promise.allSettled([dossier(kind, a), dossier(kind, b)]);
        const bad = sides.findIndex((x) => x.status === 'rejected');
        if (bad >= 0) {
          const err = sides[bad].reason;
          const which = bad === 0 ? 'left' : 'right';
          if (err.status === 404) return res.status(404).json({ error: `The ${which} side: ${err.message}`, side: bad === 0 ? 'a' : 'b' });
          const slow = err.name === 'TimeoutError' || err.name === 'AbortError';
          return res.status(slow ? 504 : 502).json({ error: `Musicboard ${slow ? 'took too long over' : 'couldn’t be read for'} the ${which} side. Try again in a moment.`, side: bad === 0 ? 'a' : 'b' });
        }
        const [da, dbb] = sides.map((x) => x.value);
        const result = judge(kind, da, dbb);
        const matchup = `${kind}:${Math.min(a, b)}:${Math.max(a, b)}`;
        const votesRaw = await tally(matchup);
        // Votes are stored against the lower id as "a"; flip them to match the order asked for.
        const votes = a < b ? votesRaw : { a: votesRaw.b, b: votesRaw.a };
        const db = await getDb();
        if (db) {
          const lo = a < b ? da : dbb;
          const hi = a < b ? dbb : da;
          const score = a < b ? result.score : { a: result.score.b, b: result.score.a };
          await db
            .from('versus_matchups')
            .upsert({ key: matchup, kind, a: lo.subject, b: hi.subject, score, updated_at: new Date().toISOString() })
            .then(() => {}, () => {});
        }
        // A battle scored on part of the picture is not kept by the CDN; a whole one is, for a few minutes.
        const whole = !da.partial && !dbb.partial && !da.stale && !dbb.stale;
        res.setHeader('Cache-Control', whole ? 'public, s-maxage=300, stale-while-revalidate=3600' : 'no-store');
        return res.status(200).json({ kind, matchup, a: da, b: dbb, ...result, votes, partial: !!(da.partial || dbb.partial), stale: !!(da.stale || dbb.stale) });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }

    if (req.method === 'POST') {
      const { matchup, side, flipped, device } = req.body || {};
      if (!/^(artist|album|track):\d+:\d+$/.test(String(matchup || '')) || !['a', 'b'].includes(side)) {
        return res.status(400).json({ error: 'matchup and side are required' });
      }
      const user = await getUser(req);
      const voter = user ? `user:${user.id}` : /^[a-z0-9-]{12,64}$/i.test(String(device || '')) ? `device:${device}` : null;
      if (!voter) return res.status(400).json({ error: 'A voter id is required' });
      const db = await getDb();
      if (!db) return res.status(503).json({ error: 'Voting is unavailable right now.' });
      const stored = flipped ? (side === 'a' ? 'b' : 'a') : side;
      // The vote is written first and older ones by the same voter removed after, so a failure can't lose a vote that was there.
      const ins = await db.from('versus_votes').insert({ matchup, side: stored, voter }).select('id').single();
      if (ins.error) throw ins.error;
      await db.from('versus_votes').delete().eq('matchup', matchup).eq('voter', voter).neq('id', ins.data.id);
      const raw = await tally(matchup);
      return res.status(200).json({ votes: flipped ? { a: raw.b, b: raw.a } : raw, mine: side });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err, 'Musicboard is unavailable right now.');
  }
}
