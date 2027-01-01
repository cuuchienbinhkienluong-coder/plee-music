import { cors, fail, getDb, getUser, displayName, trackRow } from './_util.js';

// User playlists, their tracks, and photo covers stored in Supabase Storage.

const BUCKET = 'covers';
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

/** Song count and the first few covers of each playlist. Asked per playlist, so thousand-song playlists don't crowd the others out. */
async function decorate(db, lists) {
  return Promise.all(
    lists.map(async (p) => {
      const [count, first] = await Promise.all([
        db.from('playlist_tracks').select('id', { count: 'exact', head: true }).eq('playlist_id', p.id),
        db.from('playlist_tracks').select('thumb').eq('playlist_id', p.id).order('position', { ascending: true }).limit(12),
      ]);
      if (count.error) throw count.error;
      if (first.error) throw first.error;
      return { ...p, track_count: count.count || 0, thumbs: [...new Set((first.data || []).map((t) => t.thumb).filter(Boolean))].slice(0, 4) };
    }),
  );
}

const MAX_TRACKS = 1000;

/** Insert many rows without sending one enormous request to the database. */
async function insertTracks(db, rows) {
  for (let i = 0; i < rows.length; i += 250) {
    const ins = await db.from('playlist_tracks').insert(rows.slice(i, i + 250));
    if (ins.error) throw ins.error;
  }
}

async function owned(db, id, uid) {
  const { data, error } = await db.from('playlists').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== uid) return null;
  return data;
}

/** The link a playlist was imported from (Spotify, Apple Music, YouTube Music or Tidal), kept so it can be synced again. */
const cleanLink = (v) => (/^https:\/\/(open\.spotify\.com|music\.apple\.com|music\.youtube\.com|tidal\.com)\/[^\s]{1,380}$/.test(String(v || '')) ? String(v) : '');
async function linkOf(db, id) {
  const { data } = await db.from('playlist_links').select('source_url, synced_at').eq('playlist_id', id).maybeSingle();
  return data || null;
}

const touch = (db, id) => db.from('playlists').update({ updated_at: new Date().toISOString() }).eq('id', id);
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const db = await getDb();
    if (!db) return res.status(503).json({ error: 'Playlists are unavailable right now.' });
    const user = await getUser(req);
    const q = req.query || {};

    if (req.method === 'GET') {
      if (q.id) {
        if (!isUuid(q.id)) return res.status(404).json({ error: 'Playlist not found' });
        const { data: pl, error } = await db.from('playlists').select('*').eq('id', q.id).maybeSingle();
        if (error) throw error;
        if (!pl || (!pl.is_public && pl.user_id !== user?.id)) return res.status(404).json({ error: 'Playlist not found' });
        const tracks = await db.from('playlist_tracks').select('*').eq('playlist_id', pl.id).order('position', { ascending: true }).order('id', { ascending: true });
        if (tracks.error) throw tracks.error;
        const pins = await db.from('playlist_pins').select('video_id').eq('playlist_id', pl.id).order('id', { ascending: true }).limit(3);
        const link = user && pl.user_id === user.id ? await linkOf(db, pl.id) : null;
        if (pins.error) throw pins.error;
        return res.status(200).json({ ...pl, mine: pl.user_id === user?.id, tracks: tracks.data, pins: pins.data.map((p) => p.video_id), source_url: link?.source_url || null, synced_at: link?.synced_at || null });
      }
      if (q.scope === 'community') {
        const { data, error } = await db.from('playlists').select('*').eq('is_public', true).order('updated_at', { ascending: false }).limit(24);
        if (error) throw error;
        const full = (await decorate(db, data)).filter((p) => p.track_count > 0);
        return res.status(200).json(full);
      }
      if (!user) return res.status(401).json({ error: 'Sign in to see your playlists.' });
      const { data, error } = await db.from('playlists').select('*').eq('user_id', user.id).order('updated_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json(await decorate(db, data));
    }

    if (!user) return res.status(401).json({ error: 'Sign in to edit playlists.' });
    const body = req.body || {};

    if (req.method === 'POST') {
      if (body.action === 'add') {
        const pl = isUuid(body.playlistId) ? await owned(db, body.playlistId, user.id) : null;
        if (!pl) return res.status(404).json({ error: 'Playlist not found' });
        const rows = (Array.isArray(body.tracks) ? body.tracks : [body.track]).map(trackRow).filter(Boolean).slice(0, MAX_TRACKS);
        if (!rows.length) return res.status(400).json({ error: 'A valid track is required' });
        const existing = await db.from('playlist_tracks').select('video_id, position').eq('playlist_id', pl.id);
        if (existing.error) throw existing.error;
        const have = new Set(existing.data.map((r) => r.video_id));
        let pos = existing.data.reduce((m, r) => Math.max(m, r.position || 0), 0);
        const room = MAX_TRACKS - existing.data.length;
        if (room <= 0) return res.status(400).json({ error: `A playlist holds up to ${MAX_TRACKS} songs, and this one is full.` });
        const fresh = rows
          .filter((r) => !have.has(r.video_id) && have.add(r.video_id))
          .slice(0, room)
          .map((r) => ({ ...r, playlist_id: pl.id, position: ++pos }));
        if (fresh.length) {
          await insertTracks(db, fresh);
          await touch(db, pl.id);
        }
        return res.status(200).json({ added: fresh.length, skipped: rows.length - fresh.length });
      }

      // Sync an imported playlist: its songs become exactly the ones its link holds now, in that order.
      if (body.action === 'mirror') {
        const pl = isUuid(body.playlistId) ? await owned(db, body.playlistId, user.id) : null;
        if (!pl) return res.status(404).json({ error: 'Playlist not found' });
        if (!(await linkOf(db, pl.id))) return res.status(400).json({ error: 'This playlist wasn’t imported from a link.' });
        const seen = new Set();
        const rows = (Array.isArray(body.tracks) ? body.tracks : []).map(trackRow).filter((r) => r && !seen.has(r.video_id) && seen.add(r.video_id)).slice(0, MAX_TRACKS);
        if (!rows.length) return res.status(400).json({ error: 'The link holds no songs right now, so the playlist was left as it is.' });
        const had = await db.from('playlist_tracks').select('video_id').eq('playlist_id', pl.id);
        if (had.error) throw had.error;
        const before = new Set(had.data.map((r) => r.video_id));
        const del = await db.from('playlist_tracks').delete().eq('playlist_id', pl.id);
        if (del.error) throw del.error;
        await insertTracks(db, rows.map((r, i) => ({ ...r, playlist_id: pl.id, position: i + 1 })));
        const at = new Date().toISOString();
        await db.from('playlist_links').update({ synced_at: at }).eq('playlist_id', pl.id);
        await touch(db, pl.id);
        return res.status(200).json({ added: rows.filter((r) => !before.has(r.video_id)).length, removed: [...before].filter((id) => !seen.has(id)).length, total: rows.length, synced_at: at });
      }

      if (body.action === 'cover') {
        const pl = isUuid(body.playlistId) ? await owned(db, body.playlistId, user.id) : null;
        if (!pl) return res.status(404).json({ error: 'Playlist not found' });
        if (typeof body.fileBase64 !== 'string' || !body.fileBase64) return res.status(400).json({ error: 'Choose a photo to upload' });
        const buffer = Buffer.from(body.fileBase64, 'base64');
        if (buffer.length > 4 * 1024 * 1024) return res.status(400).json({ error: 'That photo is too large (4 MB max).' });
        const type = sniff(buffer);
        if (!type) return res.status(400).json({ error: 'Covers must be JPEG, PNG or WebP images.' });
        const path = `${user.id}/${pl.id}-${Date.now()}.${TYPES[type]}`;
        const up = await db.storage.from(BUCKET).upload(path, buffer, { contentType: type, upsert: true, cacheControl: '31536000' });
        if (up.error) throw up.error;
        const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        const old = pl.cover_url?.split(`/${BUCKET}/`)[1];
        const { data, error } = await db.from('playlists').update({ cover_url: url, updated_at: new Date().toISOString() }).eq('id', pl.id).select().single();
        if (error) throw error;
        if (old && old.startsWith(`${user.id}/`)) await db.storage.from(BUCKET).remove([old]).catch(() => {});
        return res.status(200).json(data);
      }

      const title = String(body.title || '').trim().slice(0, 120);
      if (!title) return res.status(400).json({ error: 'Give the playlist a name' });
      const { data, error } = await db
        .from('playlists')
        .insert({
          user_id: user.id,
          owner_name: displayName(user).slice(0, 80),
          title,
          description: String(body.description || '').slice(0, 500),
          is_public: !!body.is_public,
        })
        .select()
        .single();
      if (error) throw error;
      const rows = (Array.isArray(body.tracks) ? body.tracks : []).map(trackRow).filter(Boolean).slice(0, MAX_TRACKS);
      if (rows.length) {
        try {
          await insertTracks(db, rows.map((r, i) => ({ ...r, playlist_id: data.id, position: i + 1 })));
        } catch (err) {
          // Don't leave a half-filled playlist behind.
          await db.from('playlist_tracks').delete().eq('playlist_id', data.id);
          await db.from('playlists').delete().eq('id', data.id);
          throw err;
        }
      }
      // An imported playlist remembers the link it came from, so it can be synced again.
      const from = cleanLink(body.source_url);
      if (from) await db.from('playlist_links').insert({ playlist_id: data.id, user_id: user.id, source_url: from, synced_at: new Date().toISOString() });
      return res.status(201).json(data);
    }

    if (req.method === 'PUT') {
      const id = body.id || body.playlistId;
      const pl = isUuid(id) ? await owned(db, id, user.id) : null;
      if (!pl) return res.status(404).json({ error: 'Playlist not found' });
      if (body.action === 'pin') {
        // Up to three songs can be pinned to the top of a playlist.
        const videoId = String(body.videoId || '').slice(0, 300);
        if (!videoId) return res.status(400).json({ error: 'videoId is required' });
        const have = await db.from('playlist_pins').select('id, video_id').eq('playlist_id', pl.id).order('id', { ascending: true });
        if (have.error) throw have.error;
        const mine = have.data.find((p) => p.video_id === videoId);
        if (body.on === false) {
          if (mine) {
            const del = await db.from('playlist_pins').delete().eq('id', mine.id);
            if (del.error) throw del.error;
          }
        } else if (!mine) {
          if (have.data.length >= 3) return res.status(400).json({ error: 'Three songs are pinned already. Unpin one first.' });
          const inList = await db.from('playlist_tracks').select('id').eq('playlist_id', pl.id).eq('video_id', videoId).limit(1);
          if (inList.error) throw inList.error;
          if (!inList.data.length) return res.status(404).json({ error: 'That song is not in this playlist' });
          const ins = await db.from('playlist_pins').insert({ playlist_id: pl.id, user_id: user.id, video_id: videoId });
          if (ins.error) throw ins.error;
        }
        return res.status(200).json({ ok: true });
      }
      if (body.action === 'reorder') {
        const order = Array.isArray(body.order) ? body.order.map(Number).filter(Number.isInteger).slice(0, 500) : [];
        const results = await Promise.all(order.map((trackId, i) => db.from('playlist_tracks').update({ position: i + 1 }).eq('id', trackId).eq('playlist_id', pl.id)));
        const bad = results.find((r) => r.error);
        if (bad) throw bad.error;
        await touch(db, pl.id);
        return res.status(200).json({ ok: true });
      }
      const patch = { updated_at: new Date().toISOString() };
      if ('title' in body) {
        const title = String(body.title || '').trim().slice(0, 120);
        if (!title) return res.status(400).json({ error: 'Give the playlist a name' });
        patch.title = title;
      }
      if ('description' in body) patch.description = String(body.description || '').slice(0, 500);
      if ('is_public' in body) patch.is_public = !!body.is_public;
      const { data, error } = await db.from('playlists').update(patch).eq('id', pl.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const id = body.id || body.playlistId;
      const pl = isUuid(id) ? await owned(db, id, user.id) : null;
      if (!pl) return res.status(404).json({ error: 'Playlist not found' });
      if (body.action === 'removeTrack') {
        const gone = await db.from('playlist_tracks').select('video_id').eq('id', Number(body.trackId)).eq('playlist_id', pl.id).maybeSingle();
        const { error } = await db.from('playlist_tracks').delete().eq('id', Number(body.trackId)).eq('playlist_id', pl.id);
        if (error) throw error;
        if (gone.data?.video_id) await db.from('playlist_pins').delete().eq('playlist_id', pl.id).eq('video_id', gone.data.video_id);
        await touch(db, pl.id);
        return res.status(200).json({ ok: true });
      }
      if (body.action === 'cover') {
        const old = pl.cover_url?.split(`/${BUCKET}/`)[1];
        const { data, error } = await db.from('playlists').update({ cover_url: null, updated_at: new Date().toISOString() }).eq('id', pl.id).select().single();
        if (error) throw error;
        if (old && old.startsWith(`${user.id}/`)) await db.storage.from(BUCKET).remove([old]).catch(() => {});
        return res.status(200).json(data);
      }
      const delTracks = await db.from('playlist_tracks').delete().eq('playlist_id', pl.id);
      if (delTracks.error) throw delTracks.error;
      await db.from('playlist_pins').delete().eq('playlist_id', pl.id);
      await db.from('playlist_links').delete().eq('playlist_id', pl.id);
      const { error } = await db.from('playlists').delete().eq('id', pl.id);
      if (error) throw error;
      const old = pl.cover_url?.split(`/${BUCKET}/`)[1];
      if (old && old.startsWith(`${user.id}/`)) await db.storage.from(BUCKET).remove([old]).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
