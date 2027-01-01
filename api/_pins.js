import { getDb } from './_util.js';
import { pin, pinimg, pins, searchAnswer, searchAsk, text, userOf } from './_pinparse.js';

/**
 * Pleeterest's source: Pinterest.
 *
 * What Pinterest gives anyone, with no account and no key, is what its own embed widgets use: the newest pins of a
 * public profile or board, and the details of a pin by its number. That is what the feed is made from: a list of
 * public profiles and boards kept in this app's database (pin_sources), read through those widget addresses.
 *
 * Searching all of Pinterest is another matter: its search answers its own website. It is tried the way the
 * website asks; when Pinterest says no, the search falls back on what can be had, which is the pins of the
 * profiles in the list, matched against the words. The answer says which of the two it was.
 */
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const WIDGET = 'https://widgets.pinterest.com/v3/pidgets';
const gone = (message, status = 502) => Object.assign(new Error(message), { status });


async function widget(path) {
  const r = await fetch(`${WIDGET}/${path}`, { headers: { 'User-Agent': BROWSER, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (r?.status === 404) throw gone('Pinterest has nothing at that address.', 404);
  const d = r?.ok ? await r.json().catch(() => null) : null;
  if (!d || d.status !== 'success') throw gone(`Pinterest isn’t answering right now${r ? ` (${r.status})` : ''}.`);
  return d.data;
}

const memo = new Map(); // key -> { at, value }
async function kept(key, ttl, get) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await get();
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 120) memo.delete(memo.keys().next().value);
  return value;
}

/** The public profiles and boards the feed is made from, in order, from the database. */
export async function sources() {
  return kept('sources', 10 * 60 * 1000, async () => {
    const db = await getDb();
    if (!db) throw gone('The list of sources is unavailable right now.', 503);
    const { data, error } = await db.from('pin_sources').select('label, kind, path, name, keywords, place').eq('enabled', true).order('place', { ascending: true }).limit(60);
    if (error) throw error;
    return data.filter((s) => (s.kind === 'user' ? /^[\w-]{2,40}$/.test(s.path) : /^[\w-]{2,40}\/[\w%-]{1,120}$/.test(s.path)));
  });
}
const ofSource = (s) =>
  kept(`${s.kind}:${s.path}`, 15 * 60 * 1000, async () => {
    const d = await widget(s.kind === 'user' ? `users/${s.path}/pins/` : `boards/${s.path}/pins/`);
    const who = d.user || {};
    // (A profile's own pins don't always repeat whose they are.)
    return pins(d.pins).map((p) => ({ ...p, by: p.by || text(who.full_name) || s.name, user: p.user || userOf(who.profile_url) || (s.kind === 'user' ? s.path : s.path.split('/')[0]), avatar: p.avatar || pinimg(who.image_small_url), topic: s.label }));
  });
/** Lists dealt into one like cards: the first of each, then the second of each, and so on. */
function deal(lists, max) {
  const out = [];
  const seen = new Set();
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const p = l[i];
      if (p && !seen.has(p.id) && !p.video) {
        seen.add(p.id);
        out.push(p);
      }
    }
  return out.slice(0, max);
}

export async function feed(topic, page = 1) {
  const all = await sources();
  const chosen = topic ? all.filter((s) => s.label === topic) : all;
  if (!chosen.length) throw gone('There is no topic by that name.', 404);
  // The pages after the first: the boards those profiles pin to.
  if (page > 1) {
    const more = await deeper(chosen, page, []);
    return { topics: [...new Set(all.map((s) => s.label))], pins: more.pins, from: [], next: more.next };
  }
  const got = await Promise.allSettled(chosen.map(ofSource));
  const lists = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
  if (!lists.length) throw gone('Pinterest isn’t answering right now.');
  return { topics: [...new Set(all.map((s) => s.label))], pins: deal(lists, topic ? 200 : 160), from: chosen.map((s) => ({ name: s.name, kind: s.kind, path: s.path })), next: '2' };
}

export async function profile(name) {
  if (!/^[\w-]{2,40}$/.test(name)) throw gone('That isn’t a Pinterest profile’s name.', 400);
  const d = await kept(`u:${name}`, 10 * 60 * 1000, () => widget(`users/${name}/pins/`));
  const u = d.user || {};
  return { name: text(u.full_name) || name, user: name, about: text(u.about), avatar: pinimg(u.image_small_url), followers: Number(u.follower_count) || 0, pinCount: Number(u.pin_count) || 0, pins: pins(d.pins).map((p) => ({ ...p, by: p.by || text(u.full_name), user: p.user || name })) };
}
export async function board(path) {
  if (!/^[\w-]{2,40}\/[\w%-]{1,120}$/.test(path)) throw gone('That isn’t a Pinterest board’s address.', 400);
  const d = await kept(`b:${path}`, 10 * 60 * 1000, () => widget(`boards/${path}/pins/`));
  const b = d.board || {};
  return { name: text(b.name) || path.split('/')[1], path, about: text(b.description), followers: Number(b.follower_count) || 0, pinCount: Number(b.pin_count) || 0, owner: path.split('/')[0], pins: pins(d.pins) };
}
export async function one(id) {
  if (!/^\d{5,24}$/.test(id)) throw gone('That isn’t a pin’s number.', 400);
  const d = await kept(`p:${id}`, 30 * 60 * 1000, () => widget(`pins/info/?pin_ids=${id}`));
  const p = pin(Array.isArray(d) ? d[0] : null);
  if (!p) throw gone('Pinterest has no pin by that number, or it has no picture.', 404);
  return p;
}

/** Pinterest's own search, asked the way its website asks. It answers some callers and refuses others. */
/** Pinterest's own search, asked the way its website asks. It answers some callers and refuses others. */
async function pinterestSearch(q, bookmark) {
  const [url, headers] = searchAsk(q, bookmark);
  const r = await fetch(url, { headers: { ...headers, 'User-Agent': BROWSER, 'Accept-Language': 'en-US,en;q=0.9', Referer: 'https://www.pinterest.com/' }, signal: AbortSignal.timeout(7000) }).catch(() => null);
  if (!r?.ok) return null;
  const got = searchAnswer(await r.json().catch(() => null));
  return got.pins.length ? got : null;
}
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const stem = (w) => (w.length > 4 ? w.replace(/(ies|es|s)$/, '') : w);
const ofBoard = (path, topic) => kept(`b:${path}`, 15 * 60 * 1000, () => widget(`boards/${path}/pins/`)).then((d) => pins(d.pins).map((p) => ({ ...p, topic })));
/**
 * Past the first fifty. A profile's widget gives its newest fifty pins and no more; but every pin says which
 * board it is on, and each board gives fifty of its own. So the pages after the first are those boards, four
 * at a time: the ones whose names match the words first.
 */
async function deeper(chosen, page, words) {
  const got = await Promise.allSettled(chosen.map(ofSource));
  const boards = new Map();
  for (const g of got) if (g.status === 'fulfilled') for (const p of g.value) if (p.boardPath && !boards.has(p.boardPath)) boards.set(p.boardPath, { path: p.boardPath, name: p.board, topic: p.topic });
  const fits = (b) => words.filter((w) => fold(`${b.name} ${b.path}`).includes(stem(w))).length;
  const order = [...boards.values()].sort((a, b) => fits(b) - fits(a));
  const batch = order.slice((page - 2) * 4, (page - 1) * 4);
  const lists = (await Promise.allSettled(batch.map((b) => ofBoard(b.path, b.topic)))).filter((g) => g.status === 'fulfilled').map((g) => g.value);
  return { pins: deal(lists, 200), next: order.length > (page - 1) * 4 ? String(page + 1) : null, boards: batch.map((b) => b.name) };
}
/**
 * `next` is what the page before handed back: one of Pinterest's own bookmarks (when its search answered), or
 * the number of a page of boards.
 */
export async function search(q, next = '') {
  const words = fold(q).split(' ').filter((w) => w.length > 1);
  if (!words.length) throw gone('Type what you are looking for.', 400);
  const all = await sources();
  const fits = (hay) => words.filter((w) => hay.includes(stem(w))).length;
  const near = all.filter((s) => fits(fold(`${s.label} ${s.name} ${s.keywords}`)) > 0);
  if (/^\d{1,3}$/.test(next)) {
    const more = await deeper(near.length ? near : all, Number(next), words);
    // On these pages too, the pins whose own words match come first.
    const hit = (p) => fits(fold(`${p.title} ${p.description} ${p.board}`));
    return { pins: [...more.pins].sort((a, b) => hit(b) - hit(a)), all: false, from: [], next: more.next };
  }
  const whole = await kept(`s:${words.join(' ')}:${next}`, 15 * 60 * 1000, () => pinterestSearch(q, next)).catch(() => null);
  if (whole) return { pins: whole.pins, all: true, from: [], next: whole.next };
  if (next) return { pins: [], all: true, from: [], next: null };
  // Pinterest said no. What can be searched is what the feed is made of: the profiles in the list.
  const got = await Promise.allSettled((near.length ? near : all).map(ofSource));
  const lists = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
  if (!lists.length) throw gone('Pinterest isn’t answering right now.');
  // Pins whose own words match come first; then the rest of the profiles that are about the subject.
  const scored = lists.map((l) => l.map((p) => ({ p, n: fits(fold(`${p.title} ${p.description} ${p.board}`)) })));
  const exact = deal(scored.map((l) => l.filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.p)), 120);
  const rest = near.length ? deal(scored.map((l) => l.filter((x) => x.n === 0).map((x) => x.p)), 120 - exact.length) : [];
  return { pins: [...exact, ...rest], all: false, from: (near.length ? near : []).map((s) => ({ name: s.name, kind: s.kind, path: s.path })), next: '2' };
}

/** A picture, to be saved: the original where Pinterest has it, else the largest size it makes. Only its own picture host is read. */
export async function image(u) {
  const m = /^https:\/\/i\.pinimg\.com\/(?:originals|\d+x(?:\d+)?(?:_RS)?)\/([\w/-]+)\.(jpg|jpeg|png|gif|webp)$/.exec(String(u || ''));
  if (!m) throw gone('That isn’t a picture from Pinterest.', 400);
  for (const tryUrl of [`https://i.pinimg.com/originals/${m[1]}.${m[2]}`, `https://i.pinimg.com/736x/${m[1]}.jpg`, u]) {
    const r = await fetch(tryUrl, { headers: { 'User-Agent': BROWSER }, signal: AbortSignal.timeout(9000) }).catch(() => null);
    if (!r?.ok || !/^image\//.test(r.headers.get('content-type') || '')) continue;
    const bytes = Buffer.from(await r.arrayBuffer());
    // (A function's answer can't be larger than this; the next size down is tried instead.)
    if (bytes.length > 4_200_000) continue;
    return { bytes, type: r.headers.get('content-type'), ext: tryUrl.split('.').pop() };
  }
  throw gone('The picture couldn’t be fetched from Pinterest.');
}
