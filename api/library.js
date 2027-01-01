import { cors, fail, getDb, getUser, trackRow, isMediaId } from './_util.js';

// Per-user library: liked songs, listening history, identified songs and synced settings. Every call needs a session token.

const SETTING_KEYS = ['rev', 'leveling', 'eqOn', 'eqGains', 'eqPresets', 'mixLength', 'mixOrder', 'mixBeatmatch', 'transition', 'crossfadeSec', 'lyricsLang', 'showTranslation', 'autoRadio', 'wordGlide', 'lyricFont', 'canvas', 'speed', 'qualityWifi', 'qualityCell', 'nerd', 'normalize', 'normalizeOffSpeaker', 'coverFx', 'miniCoverFx', 'automixPerf', 'skipSilence', 'sleepFade', 'widen', 'theme', 'appFont', 'reduceMotion', 'reduceGlass', 'tint', 'liquidGlass', 'coverFull', 'pageCoverFull', 'totalTime', 'canvasCell', 'signature', 'hideLyricLine', 'lyricBlur', 'lyricProviders'];

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to use your library.' });
    const db = await getDb();
    if (!db) return res.status(503).json({ error: 'The library is unavailable right now.' });
    const uid = user.id;

    if (req.method === 'GET' && (req.query || {}).type === 'counts') {
      // Every play on record, added up per song: what smart playlists count against.
      const { data, error } = await db.from('plays').select('video_id, title, artist, thumb, duration').eq('user_id', uid).order('played_at', { ascending: false }).limit(10000);
      if (error) throw error;
      const songs = new Map();
      for (const p of data || []) {
        const s = songs.get(p.video_id) || { video_id: p.video_id, title: p.title, artist: p.artist, album: '', thumb: p.thumb, duration: p.duration, plays: 0 };
        s.plays++;
        songs.set(p.video_id, s);
      }
      return res.status(200).json({ songs: [...songs.values()] });
    }
    if (req.method === 'GET' && (req.query || {}).type === 'smart') {
      const { data, error } = await db.from('smart_playlists').select('id, name, rules, updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(100);
      if (error) throw error;
      return res.status(200).json(data);
    }
    if ((req.method === 'POST' || req.method === 'DELETE') && (req.body || {}).type === 'smart') {
      const b = req.body;
      const id = Number(b.id);
      if (req.method === 'DELETE') {
        if (!Number.isInteger(id)) return res.status(400).json({ error: 'id is required' });
        const { error } = await db.from('smart_playlists').delete().eq('id', id).eq('user_id', uid);
        if (error) throw error;
        return res.status(200).json({ ok: true });
      }
      const name = String(b.name || '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'Give the smart playlist a name' });
      if (!b.rules || typeof b.rules !== 'object' || JSON.stringify(b.rules).length > 4000) return res.status(400).json({ error: 'The rules are missing or too long' });
      const row = { name, rules: b.rules, updated_at: new Date().toISOString() };
      const q = Number.isInteger(id) ? db.from('smart_playlists').update(row).eq('id', id).eq('user_id', uid) : db.from('smart_playlists').insert({ ...row, user_id: uid });
      const { data, error } = await q.select('id, name, rules, updated_at').maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'That smart playlist no longer exists' });
      return res.status(Number.isInteger(id) ? 200 : 201).json(data);
    }

    if (req.method === 'GET') {
      if ((req.query || {}).type === 'recognitions') {
        const { data, error } = await db.from('recognitions').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(300);
        if (error) throw error;
        return res.status(200).json(data);
      }
      if (req.query?.type === 'replay') {
        // The year so far: every play is one row in `plays`.
        const year = new Date().getUTCFullYear();
        // (The database hands rows over a thousand at a time: up to ten thousand of the year's plays are read.)
        const data = [];
        for (let from = 0; from < 10000; from += 1000) {
          const page = await db
            .from('plays')
            .select('video_id, title, artist, thumb, duration, played_at')
            .eq('user_id', uid)
            .gte('played_at', `${year}-01-01T00:00:00Z`)
            .order('played_at', { ascending: false })
            .range(from, from + 999);
          if (page.error) throw page.error;
          data.push(...(page.data || []));
          if ((page.data || []).length < 1000) break;
        }
        const songs = new Map();
        const artists = new Map();
        let seconds = 0;
        for (const p of data || []) {
          seconds += p.duration || 0;
          const s = songs.get(p.video_id) || { video_id: p.video_id, title: p.title, artist: p.artist, thumb: p.thumb, duration: p.duration, plays: 0 };
          s.plays++;
          songs.set(p.video_id, s);
          const lead = String(p.artist || '').split(/,|&| feat/i)[0].trim();
          if (lead) {
            const a = artists.get(lead.toLowerCase()) || { name: lead, plays: 0, thumb: p.thumb };
            a.plays++;
            artists.set(lead.toLowerCase(), a);
          }
        }
        const top = (m) => [...m.values()].sort((x, y) => y.plays - x.plays).slice(0, 25);
        return res.status(200).json({
          year,
          plays: (data || []).length,
          minutes: Math.round(seconds / 60),
          since: data?.length ? data[data.length - 1].played_at : null,
          songs: top(songs),
          artists: top(artists).slice(0, 10),
        });
      }
      const [likes, history, settings] = await Promise.all([
        db.from('liked_tracks').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(500),
        db.from('play_history').select('*').eq('user_id', uid).order('played_at', { ascending: false }).limit(60),
        db.from('user_settings').select('settings').eq('user_id', uid).maybeSingle(),
      ]);
      if (likes.error) throw likes.error;
      if (history.error) throw history.error;
      if (settings.error) throw settings.error;
      return res.status(200).json({ likes: likes.data, history: history.data, settings: settings.data?.settings || null });
    }

    const body = req.body || {};

    if (req.method === 'POST' && body.type === 'recognition') {
      // A song named by the Identify page. It may not be in the catalogue, so only a title is required.
      const title = String(body.title || '').trim().slice(0, 300);
      if (!title) return res.status(400).json({ error: 'A title is required' });
      const videoId = isMediaId(String(body.videoId || '')) ? String(body.videoId) : null;
      const { data, error } = await db
        .from('recognitions')
        .insert({
          user_id: uid,
          video_id: videoId,
          title,
          artist: String(body.artist || '').slice(0, 300),
          album: String(body.album || '').slice(0, 300),
          thumb: /^https:\/\//.test(String(body.thumb || '')) ? String(body.thumb).slice(0, 1000) : '',
          duration: Math.max(0, Math.min(86400, Math.round(Number(body.duration) || 0))),
          engine: ['Shazam', 'AudD'].includes(body.engine) ? body.engine : '',
        })
        .select()
        .single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    if (req.method === 'POST') {
      const row = trackRow(body.track);
      if (!row) return res.status(400).json({ error: 'A valid track is required' });
      if (body.type === 'like') {
        const existing = await db.from('liked_tracks').select('id').eq('user_id', uid).eq('video_id', row.video_id).limit(1);
        if (existing.error) throw existing.error;
        if (existing.data.length) return res.status(200).json(existing.data[0]);
        const { data, error } = await db.from('liked_tracks').insert({ ...row, user_id: uid }).select().single();
        if (error) throw error;
        return res.status(201).json(data);
      }
      if (body.type === 'history') {
        // Keep one row per song so "Listen again" never repeats itself.
        const del = await db.from('play_history').delete().eq('user_id', uid).eq('video_id', row.video_id);
        if (del.error) throw del.error;
        const { data, error } = await db.from('play_history').insert({ ...row, user_id: uid, played_at: new Date().toISOString() }).select().single();
        if (error) throw error;
        // And one row per play, which is what Replay counts.
        const play = await db.from('plays').insert({ user_id: uid, video_id: row.video_id, title: row.title, artist: row.artist, thumb: row.thumb, duration: row.duration });
        if (play.error) console.warn('play not counted:', play.error.message);
        return res.status(201).json(data);
      }
      return res.status(400).json({ error: 'Unknown type' });
    }

    if (req.method === 'PUT') {
      if (body.type !== 'settings' || typeof body.settings !== 'object' || !body.settings) return res.status(400).json({ error: 'settings is required' });
      const clean = {};
      for (const k of SETTING_KEYS) if (k in body.settings) clean[k] = body.settings[k];
      const { data, error } = await db
        .from('user_settings')
        .upsert({ user_id: uid, settings: clean, updated_at: new Date().toISOString() })
        .select()
        .single();
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      if (body.type === 'like') {
        const { error } = await db.from('liked_tracks').delete().eq('user_id', uid).eq('video_id', String(body.videoId || ''));
        if (error) throw error;
        return res.status(200).json({ ok: true });
      }
      if (body.type === 'recognition') {
        const q = db.from('recognitions').delete().eq('user_id', uid);
        const { error } = await (body.all ? q : q.eq('id', Number(body.id) || 0));
        if (error) throw error;
        return res.status(200).json({ ok: true });
      }
      if (body.type === 'history') {
        const { error } = await db.from('play_history').delete().eq('user_id', uid);
        if (error) throw error;
        const plays = await db.from('plays').delete().eq('user_id', uid);
        if (plays.error) throw plays.error;
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown type' });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
