import { cors, fail } from './_util.js';

// Add-ons of the kind Echo Music's "Lossless Extension" is (github.com/EchoMusicApp/lossless-extension): a small server
// the listener runs themselves, which answers three addresses:
//   /manifest.json           what the add-on is called
//   /search?q=&quality=      songs for some words, as { tracks: [{ id, title, artist, album, duration, artworkURL, format }] }
//   /stream/<id>?quality=    where that song's audio is, as { url, format, quality, manifest, encrypted }
// This passes the app's requests on to the address the listener gave (a web page may not ask another server directly
// unless that server allows it). Nothing of the add-on is kept here, and no add-on comes with the app.

const gone = (message, status = 502) => Object.assign(new Error(message), { status });

/** The add-on's address, checked: https, a public host name, nothing that points back inside a network. */
function baseOf(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw gone('Paste the add-on’s address, starting with https://', 400);
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:') throw gone('The add-on’s address has to start with https://', 400);
  if (u.username || u.password || (u.port && u.port !== '443')) throw gone('That address can’t be used: it carries a login or an unusual port.', 400);
  // Numbers, and names that only mean something inside a network, are not public servers.
  if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|invalid|example)$/.test(host) || /^(metadata|169\.254)/.test(host)) throw gone('That address isn’t a public server.', 400);
  // The address may end in the name of one of the add-on's providers ("/a" to "/f"), and nothing else.
  const path = u.pathname.replace(/\/(manifest\.json|search|stream)?\/*$/, '');
  if (!/^(\/[\w.~-]{1,64}){0,3}$/.test(path)) throw gone('That doesn’t look like an add-on’s address.', 400);
  return `https://${host}${path}`;
}
async function ask(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'PleeMusic/3.26' }, redirect: 'error', signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res) throw gone('The add-on didn’t answer. Check its address, and that it is running.');
  if (res.status === 404) throw gone('The add-on has nothing at that address.', 404);
  if (!res.ok) throw gone(`The add-on answered with an error (${res.status}).`);
  const text = await res.text();
  if (text.length > 1500000) throw gone('The add-on’s answer was too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw gone('That address didn’t answer like an add-on.');
  }
}
const QUALITY = { lossless: 'LOSSLESS', high: 'HIGH', low: 'LOW' };

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = req.query || {};
  try {
    const base = baseOf(q.base);
    const quality = QUALITY[String(q.quality || 'lossless').toLowerCase()] || 'LOSSLESS';
    res.setHeader('Cache-Control', 'no-store');
    if (q.op === 'manifest') {
      const m = await ask(`${base}/manifest.json`);
      if (!m || typeof m !== 'object' || !m.name || !Array.isArray(m.resources) || !m.resources.includes('search') || !m.resources.includes('stream')) throw gone('That address didn’t answer like an add-on that can search and play.');
      return res.status(200).json({ base, id: String(m.id || '').slice(0, 80), name: String(m.name).slice(0, 40), version: String(m.version || '').slice(0, 20) });
    }
    if (q.op === 'search') {
      const text = String(q.q || '').trim().slice(0, 150);
      if (!text) return res.status(400).json({ error: 'q is required' });
      const data = await ask(`${base}/search?${new URLSearchParams({ q: text, quality })}`);
      const items = (Array.isArray(data?.tracks) ? data.tracks : [])
        .filter((t) => t && typeof t.id === 'string' && t.id.length <= 400 && t.title)
        .slice(0, 40)
        .map((t) => ({
          type: 'song',
          id: `ex:${t.id}`,
          videoId: `ex:${t.id}`,
          title: String(t.title).slice(0, 200),
          artist: String(t.artist || '').slice(0, 200),
          artists: t.artist ? [{ name: String(t.artist).slice(0, 200) }] : [],
          album: t.album ? { name: String(t.album).slice(0, 200) } : null,
          duration: Math.round(Number(t.duration) || 0),
          thumb: /^https:\/\//.test(t.artworkURL || '') ? t.artworkURL : '',
          quality: String(t.format || t.audioQuality || '').slice(0, 20),
        }));
      return res.status(200).json({ sections: items.length ? [{ title: 'Songs', items }] : [] });
    }
    if (q.op === 'stream') {
      const id = String(q.id || '');
      if (!id || id.length > 400) return res.status(400).json({ error: 'id is required' });
      const s = await ask(`${base}/stream/${encodeURIComponent(id)}?${new URLSearchParams({ quality })}`);
      if (!s?.url) throw gone('The add-on has no audio for this song right now.', 404);
      // What a web page can play is one plain file. Songs cut into segments, or locked, need the add-on's own app.
      if (s.encrypted || (s.manifest && s.manifest !== 'none') || /\.(m3u8|mpd)(\?|$)/i.test(s.url)) throw gone('This add-on sends this song as a segmented or locked stream, which a web page can’t play.');
      // The add-on may answer with an address of its own ("/play/…") that passes the audio on.
      const url = new URL(s.url, `${base}/`).toString();
      if (!/^https:\/\//.test(url)) throw gone('The add-on gave an address that can’t be played from here.');
      return res.status(200).json({ url, quality: String(s.format || s.codec || s.quality || '').toUpperCase().slice(0, 12) || null });
    }
    return res.status(400).json({ error: 'Unknown op' });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.status === 502) return res.status(502).json({ error: err.message });
    return fail(res, err, 'The add-on couldn’t be reached.');
  }
}
