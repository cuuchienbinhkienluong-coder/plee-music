import { cors, fail, cacheGet, cacheSet, getJson, norm, cleanTitle, mediaKey } from './_util.js';

// Tempo (BPM) for a track. Deezer publishes a BPM for much of its catalogue; when it has none we hand the
// browser a 30-second preview clip to measure, and store what it finds.

async function deezer({ title, artist, duration }) {
  const track = cleanTitle(title);
  const first = String(artist || '').split(/,|&| x | feat/i)[0].trim();
  const d = Number(duration) || 0;
  const queries = [first ? `artist:"${first}" track:"${track}"` : null, `${track} ${first}`.trim()].filter(Boolean);
  const want = norm(track);
  for (const q of queries) {
    let list = [];
    try {
      list = (await getJson(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=8`, { timeout: 6000 }))?.data || [];
    } catch {
      continue;
    }
    const scored = list
      .filter((r) => {
        const t = norm(r.title_short || r.title || '');
        return t === want || t.includes(want) || want.includes(t);
      })
      .map((r) => ({ r, cost: (d && r.duration ? Math.abs(r.duration - d) : 8) + (norm(r.title_short || '') === want ? 0 : 5) }))
      .sort((a, b) => a.cost - b.cost);
    if (!scored.length) continue;
    const pick = scored[0].r;
    let bpm = 0;
    let gain = null;
    let preview = pick.preview || null;
    try {
      const full = await getJson(`https://api.deezer.com/track/${pick.id}`, { timeout: 6000 });
      bpm = Number(full?.bpm) || 0;
      // Deezer's loudness figure for the track, in dB (more negative = louder master). Used for volume normalization.
      if (typeof full?.gain === 'number' && Number.isFinite(full.gain)) gain = full.gain;
      preview = full?.preview || preview;
    } catch {
      /* keep search data */
    }
    return {
      matched: true,
      bpm: bpm > 30 ? Math.round(bpm * 100) / 100 : null,
      source: bpm > 30 ? 'deezer' : null,
      gain,
      preview,
      deezerId: pick.id,
      matchedTitle: pick.title,
      matchedArtist: pick.artist?.name || '',
      durationDelta: d && pick.duration ? pick.duration - d : null,
    };
  }
  return { matched: false, bpm: null, source: null, gain: null, preview: null };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method === 'GET' && req.query?.years) {
      // The year each song came out, for smart playlists. Deezer songs are asked about directly; songs from other
      // sources are known only once their tempo lookup has matched them to a Deezer recording.
      const ids = String(req.query.years).split(',').map((s) => s.trim()).filter((s) => mediaKey('bpm', s)).slice(0, 20);
      const years = {};
      const one = async (id) => {
        const key = `yr:${id}`;
        const hit = await cacheGet(key);
        if (hit && (hit.year || Date.now() - (hit.at || 0) < 7 * 86400000)) return (years[id] = hit.year || null);
        const dz = id.startsWith('dz:') ? id.slice(3) : (await cacheGet(`bpm:${id}`))?.deezerId;
        let year = null;
        if (dz && /^\d{1,14}$/.test(String(dz))) {
          const full = await getJson(`https://api.deezer.com/track/${dz}`, { timeout: 6000 }).catch(() => null);
          // Over Deezer's rate limit: say "not yet" rather than recording that the song has no year.
          if (full?.error?.code === 4) return (years[id] = undefined);
          const y = Number(String(full?.release_date || full?.album?.release_date || '').slice(0, 4));
          if (y > 1900 && y < 2100) year = y;
        }
        await cacheSet(key, { year, at: Date.now() });
        years[id] = year;
      };
      for (let i = 0; i < ids.length; i += 5) await Promise.all(ids.slice(i, i + 5).map(one));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ years });
    }

    if (req.method === 'GET') {
      const { videoId, title, artist, duration } = req.query || {};
      if (!title) return res.status(400).json({ error: 'title is required' });
      const key = mediaKey('bpm', videoId);
      if (key) {
        const hit = await cacheGet(key);
        if (hit?.bpm) {
          // Answers stored before loudness was kept: look it up once and remember it.
          if (hit.gain === undefined && hit.deezerId) {
            const full = await getJson(`https://api.deezer.com/track/${hit.deezerId}`, { timeout: 5000 }).catch(() => null);
            hit.gain = typeof full?.gain === 'number' && Number.isFinite(full.gain) ? full.gain : null;
            if (full) await cacheSet(key, hit);
          }
          // Asked for the key and none is on file: hand back a fresh preview clip for the browser to measure it from.
          if (req.query.key === '1' && typeof hit.key !== 'number' && hit.deezerId) {
            const full = await getJson(`https://api.deezer.com/track/${hit.deezerId}`, { timeout: 5000 }).catch(() => null);
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ ...hit, preview: full?.preview || null, cached: true });
          }
          res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
          return res.status(200).json({ ...hit, cached: true });
        }
      }
      const data = await deezer({ title: String(title), artist: String(artist || ''), duration });
      const before = key ? await cacheGet(key) : null;
      const known = typeof before?.key === 'number' ? { key: before.key } : {};
      if (key && data.bpm) await cacheSet(key, { bpm: data.bpm, source: data.source, gain: data.gain, deezerId: data.deezerId, matched: true, ...known });
      else if (key && data.matched) await cacheSet(key, { bpm: null, pending: true, gain: data.gain, deezerId: data.deezerId, matched: true, ...known });
      // Preview links are short-lived, so never let the CDN keep an answer that still needs measuring.
      res.setHeader('Cache-Control', data.bpm && req.query.key !== '1' ? 'public, s-maxage=86400' : 'no-store');
      return res.status(200).json({ ...data, ...known });
    }

    if (req.method === 'POST') {
      // The browser reports what it measured from the preview clip: a tempo, a key, or both.
      const { videoId, bpm, key: k } = req.body || {};
      const value = Number(bpm);
      const hasBpm = Number.isFinite(value) && value >= 50 && value <= 220;
      const hasKey = Number.isInteger(k) && k >= 0 && k < 24;
      if (!mediaKey('bpm', videoId) || (!hasBpm && !hasKey)) {
        return res.status(400).json({ error: 'videoId and a bpm between 50 and 220, or a key from 0 to 23, are required' });
      }
      const key = `bpm:${videoId}`;
      const hit = await cacheGet(key);
      if (!hit) return res.status(200).json({ ok: true, stored: false });
      // Only fill gaps the server itself recorded; never overwrite a published tempo or a key already on file.
      const next = { ...hit };
      if (hasBpm && hit.pending && !hit.bpm) Object.assign(next, { bpm: Math.round(value * 10) / 10, source: 'measured', pending: false });
      if (hasKey && typeof hit.key !== 'number') next.key = k;
      const stored = next.bpm !== hit.bpm || next.key !== hit.key;
      if (stored) await cacheSet(key, next);
      return res.status(200).json({ ok: true, stored });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err, 'Tempo lookup failed.');
  }
}
