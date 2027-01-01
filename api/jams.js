import { cors, fail, getDb, getUser, displayName, trackRow } from './_util.js';

// Saved Jam sessions: an instrumental upload + an acapella upload and how they are lined up.

function side(s) {
  const stem = trackRow(s?.stem);
  const song = trackRow(s?.song);
  if (!stem || !song) return null;
  const bpm = Number(s?.bpm);
  return { stem, song, bpm: Number.isFinite(bpm) && bpm > 30 && bpm < 260 ? Math.round(bpm * 100) / 100 : null };
}

const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const db = await getDb();
    if (!db) return res.status(503).json({ error: 'Jams are unavailable right now.' });
    const user = await getUser(req);

    if (req.method === 'GET') {
      const q = req.query || {};
      if (q.scope === 'community') {
        const { data, error } = await db.from('jams').select('*').eq('is_public', true).order('created_at', { ascending: false }).limit(24);
        if (error) throw error;
        return res.status(200).json(data);
      }
      if (!user) return res.status(401).json({ error: 'Sign in to see your jams.' });
      const { data, error } = await db.from('jams').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (!user) return res.status(401).json({ error: 'Sign in to save jams.' });
    const body = req.body || {};

    if (req.method === 'POST') {
      const title = String(body.title || '').trim().slice(0, 120);
      const inst = side(body.inst);
      const vocal = side(body.vocal);
      if (!title) return res.status(400).json({ error: 'Give the jam a name' });
      if (!inst || !vocal) return res.status(400).json({ error: 'A jam needs both an instrumental and an acapella' });
      const config = {
        inst,
        vocal,
        rate: num(body.rate, 0.5, 1.5, 1),
        instAnchor: num(body.instAnchor, 0, 3600, 0),
        vocalAnchor: num(body.vocalAnchor, 0, 3600, 0),
        instVol: num(body.instVol, 0, 1, 0.9),
        vocalVol: num(body.vocalVol, 0, 1, 1),
        // A mashup: song 1 plays as it is, and a part of song 2 is sung over its beat after one of its parts.
        ...(body.mash && typeof body.mash === 'object'
          ? { mash: { after: Math.round(num(body.mash.after, -1, 60, -1)), take: Math.round(num(body.mash.take, -1, 60, -1)), nudge: num(body.mash.nudge, -30, 30, 0), offset: num(body.mash.offset, -3, 3, 0), intro: body.mash.intro === true, phrase: body.mash.phrase === 8 || body.mash.phrase === 16 ? body.mash.phrase : 0 } }
          : {}),
      };
      const { data, error } = await db
        .from('jams')
        .insert({ user_id: user.id, owner_name: displayName(user).slice(0, 80), title, config, is_public: body.is_public !== false })
        .select()
        .single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    if (req.method === 'DELETE') {
      const { error } = await db.from('jams').delete().eq('id', String(body.id || '')).eq('user_id', user.id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
