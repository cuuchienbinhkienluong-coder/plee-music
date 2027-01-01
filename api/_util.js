// Shared helpers for the serverless routes. Files prefixed with "_" are not exposed as routes.

export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

let dbPromise;
/** The catalogue routes keep working (uncached) even if the database is unreachable. */
export function getDb() {
  dbPromise ??= import('./db-client.js').then((m) => m.default).catch(() => null);
  return dbPromise;
}

export async function cacheGet(key, maxAgeSec) {
  const db = await getDb();
  if (!db) return null;
  try {
    const { data } = await db.from('cache').select('payload, created_at').eq('key', key).maybeSingle();
    if (!data) return null;
    if (maxAgeSec && Date.now() - new Date(data.created_at).getTime() > maxAgeSec * 1000) return null;
    return data.payload;
  } catch {
    return null;
  }
}

export async function cacheSet(key, payload) {
  const db = await getDb();
  if (!db) return;
  try {
    await db.from('cache').upsert({ key, payload, created_at: new Date().toISOString() });
  } catch {
    /* cache writes are best effort */
  }
}

export async function getUser(req) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return null;
  const db = await getDb();
  if (!db) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

export function displayName(user) {
  return (
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (user?.email ? user.email.split('@')[0] : 'Listener')
  );
}

export async function getJson(url, { timeout = 8000, headers = {}, ...rest } = {}) {
  const res = await fetch(url, {
    ...rest,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VerseHub/1.0)', Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    const err = new Error(`Upstream responded ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export function fail(res, err, fallback = 'Something went wrong') {
  console.error('API error:', err?.message || err);
  const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
  res.status(timedOut ? 504 : 500).json({ error: timedOut ? 'The music source took too long to answer.' : err?.message || fallback });
}

/** Lower-case, strip accents, brackets and punctuation so titles from different catalogues can be compared. */
export function norm(s = '') {
  return String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat|ft|featuring|with)\b.*$/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** "Song (feat. X) [Official Video]" -> "Song" */
export function cleanTitle(s = '') {
  return String(s)
    .replace(/\s*[([](feat\.?|ft\.?|featuring|with|official|lyric|audio|video|visuali[sz]er|remaster|explicit|clean|from |prod)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(remaster(ed)?( \d{4})?|\d{4} remaster|single version|radio edit)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** A YouTube video id, or an id from another source such as "ia:item/file.mp3" or "sc:123". */
export function isMediaId(id) {
  return /^[\w-]{11}$/.test(id) || /^(ak|pc|mb|rb|js|qb|sc|sg|ex|fm|pp|ht|am|td|bc|ia|fw|au|sp|dz|pd|nc|sz):[^\r\n]{1,480}$/.test(id) || /^nd:[\w-]{1,80}$/.test(id);
}

/** Cache key for facts about a track that are the same for everyone. Private-server (Navidrome) tracks are never cached. */
export function mediaKey(prefix, id) {
  const v = String(id || '');
  return isMediaId(v) && !v.startsWith('nd:') ? `${prefix}:${v}` : null;
}

/** Validate + trim a track coming from the browser before it is stored. */
export function trackRow(t) {
  const videoId = String(t?.videoId || t?.video_id || '');
  if (!isMediaId(videoId)) return null;
  const title = String(t?.title || '').trim().slice(0, 300);
  if (!title) return null;
  const album = typeof t?.album === 'string' ? t.album : t?.album?.name || '';
  return {
    video_id: videoId,
    title,
    artist: String(t?.artist || '').slice(0, 300),
    album: String(album || '').slice(0, 300),
    // Navidrome artwork addresses hold a login token for a private server: never store them.
    thumb: /^https:\/\//.test(String(t?.thumb || '')) && !videoId.startsWith('nd:') && !String(t.thumb).includes('/rest/') ? String(t.thumb).slice(0, 1000) : '',
    duration: Math.max(0, Math.min(86400, Math.round(Number(t?.duration) || 0))),
  };
}
