import { cors, fail, getDb, getUser, displayName } from './_util.js';

// Sharing your listening activity. It is off until a listener turns it on; then anyone with their
// profile link can see what they played lately, and people who follow them see it on their home page.

const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));

/** What someone has played lately. Songs from a private Navidrome server are left out. */
async function recent(db, id, limit) {
  const { data, error } = await db.from('play_history').select('video_id, title, artist, album, thumb, duration, played_at').eq('user_id', id).not('video_id', 'like', 'nd:%').order('played_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data || [];
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const db = await getDb();
    if (!db) return res.status(503).json({ error: 'Sharing is unavailable right now.' });
    const user = await getUser(req);
    const q = req.query || {};

    if (req.method === 'GET') {
      if (q.action === 'profile') {
        if (!isUuid(q.id)) return res.status(404).json({ error: 'Profile not found' });
        const { data: row, error } = await db.from('profiles').select('*').eq('user_id', q.id).maybeSingle();
        if (error) throw error;
        const mine = user?.id === q.id;
        let following = false;
        if (user && !mine) {
          const f = await db.from('follows').select('id').eq('follower_id', user.id).eq('followee_id', q.id).limit(1);
          if (f.error) throw f.error;
          following = f.data.length > 0;
        }
        const sharing = !!row?.share_activity;
        return res.status(200).json({ id: q.id, name: row?.name || (mine ? displayName(user) : null), sharing, mine, following, recent: sharing ? await recent(db, q.id, 20) : [] });
      }

      if (q.action === 'me') {
        if (!user) return res.status(401).json({ error: 'Sign in to see your friends.' });
        const [me, follows] = await Promise.all([db.from('profiles').select('*').eq('user_id', user.id).maybeSingle(), db.from('follows').select('followee_id').eq('follower_id', user.id).limit(50)]);
        if (me.error) throw me.error;
        if (follows.error) throw follows.error;
        const ids = follows.data.map((f) => f.followee_id);
        let friends = [];
        if (ids.length) {
          const { data: rows, error } = await db.from('profiles').select('*').in('user_id', ids);
          if (error) throw error;
          friends = await Promise.all(
            ids.map(async (id) => {
              const p = rows.find((r) => r.user_id === id);
              const sharing = !!p?.share_activity;
              return { id, name: p?.name || 'Listener', sharing, last: sharing ? (await recent(db, id, 1))[0] || null : null };
            }),
          );
        }
        return res.status(200).json({ id: user.id, sharing: !!me.data?.share_activity, friends });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }

    if (!user) return res.status(401).json({ error: 'Sign in first.' });
    const body = req.body || {};

    if (req.method === 'PUT') {
      if (typeof body.share !== 'boolean') return res.status(400).json({ error: 'share must be true or false' });
      const { data, error } = await db
        .from('profiles')
        .upsert({ user_id: user.id, name: displayName(user).slice(0, 80), share_activity: body.share, updated_at: new Date().toISOString() })
        .select()
        .single();
      if (error) throw error;
      return res.status(200).json({ id: user.id, sharing: !!data.share_activity });
    }

    if (req.method === 'POST') {
      if (!isUuid(body.id) || body.id === user.id) return res.status(400).json({ error: 'Choose someone else to follow.' });
      if (body.action === 'follow') {
        const existing = await db.from('follows').select('id').eq('follower_id', user.id).eq('followee_id', body.id).limit(1);
        if (existing.error) throw existing.error;
        if (!existing.data.length) {
          const ins = await db.from('follows').insert({ follower_id: user.id, followee_id: body.id });
          if (ins.error) throw ins.error;
        }
        return res.status(200).json({ following: true });
      }
      if (body.action === 'unfollow') {
        const del = await db.from('follows').delete().eq('follower_id', user.id).eq('followee_id', body.id);
        if (del.error) throw del.error;
        return res.status(200).json({ following: false });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
