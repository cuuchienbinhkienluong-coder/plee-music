import { cat, yt } from './api';
import { toTrack, type Item, type Track } from './types';

/**
 * Turns a written description into a long playlist (500 to 1,000 songs).
 *
 * There is no language model here. The description is split into phrases; each phrase is looked up on
 * YouTube Music (is it an artist? a song? a mood or genre with playlists?), and the songs behind those
 * answers are gathered, de-duplicated and, if still short, extended with song radios.
 */

export interface GenStep {
  text: string;
  status: 'run' | 'done' | 'skip';
}

export interface Generated {
  prompt: string;
  target: number;
  title: string;
  tracks: Track[];
  phrases: string[];
  excluded: string[];
  artists: string[];
  counts: { playlists: number; radios: number };
  seconds: number;
}

const FILLER = /^(?:(?:a|an|the|some|my|me|i|want|need|make|give|create|build|generate|please|playlist|playlists|mix|of|full|songs?|music|tracks?|tunes|for|to|that|which|is|are|sounds?|feels?|like|similar|by|from|kind|lots|lot|bunch|good|great|best|really|very)\s+)+/i;
const TRAILING = /\s+(?:songs?|music|tracks?|tunes|playlist|mix|stuff|please)$/i;
const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Split a description into things to look for and things to leave out. */
export function readPrompt(prompt: string): { phrases: string[]; excluded: string[]; clean: boolean } {
  let text = prompt.replace(/\s+/g, ' ').trim();
  const excluded: string[] = [];
  const extra: string[] = [];
  let clean = false;
  text = text.replace(/\b(?:no|without|except|excluding|minus|skip|avoid|not)\s+([^,.;]+?)(?=\s*(?:,|;|\.|$)|\s+(?:and|for|with|but)\s)/gi, (_m, what: string) => {
    for (const part of what.split(/\s+(?:or|nor)\s+/i)) {
      const v = plain(part).replace(/\b(?:any|versions?|songs?|music|tracks?|stuff)\b/g, '').replace(/\s+/g, ' ').trim().replace(/(?<=\w{3})e?s$/, '');
      if (!v) continue;
      if (/^(vocal|lyric|singing|word|voice)/.test(v)) extra.push('instrumental'); // can't be filtered out, but can be asked for
      else if (/^(explicit|swearing|profanit|curs)/.test(v)) clean = true;
      else excluded.push(v);
    }
    return ' , ';
  });
  const phrases: string[] = [];
  for (const raw of [...text.split(/,|;|\.(?:\s|$)|\s\+\s|\s&\s|\s+(?:and|with|plus|then|but)\s+/i), ...extra]) {
    const p = raw.trim().replace(FILLER, '').replace(TRAILING, '').replace(FILLER, '').trim();
    if (p.length >= 2 && !phrases.some((x) => plain(x) === plain(p))) phrases.push(p);
  }
  return { phrases: phrases.slice(0, 6), excluded: [...new Set(excluded)].slice(0, 8), clean };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const playable = (items: Item[]) => items.filter((i) => i.videoId && i.title).map(toTrack);
const songKey = (t: Track) => `${plain(t.title.replace(/\(.*?\)|\[.*?\]/g, ''))}|${plain(t.artist.split(/,|&/)[0])}`;

export async function generate(prompt: string, target: number, onStep: (steps: GenStep[]) => void, alive: () => boolean = () => true): Promise<Generated> {
  const started = performance.now();
  const steps: GenStep[] = [];
  const say = (text: string, status: GenStep['status'] = 'run') => {
    steps.push({ text, status });
    onStep([...steps]);
  };
  const settle = (text: string, status: GenStep['status'] = 'done') => {
    steps[steps.length - 1] = { text, status };
    onStep([...steps]);
  };

  const { phrases, excluded, clean } = readPrompt(prompt);
  if (!phrases.length) throw new Error('Describe the playlist with at least a genre, a mood or an artist.');
  const banned = excluded.map((x) => new RegExp(`(^|[^\\p{L}])${esc(x)}`, 'iu'));

  // What ends up in the playlist: unique songs, minus anything asked to be left out.
  const picked: Track[] = [];
  const seen = new Set<string>();
  const take = (t: Track): boolean => {
    const key = songKey(t);
    if (seen.has(t.videoId) || seen.has(key)) return false;
    if (clean && t.explicit) return false;
    // Community playlists also hold hour-long compilations and unlabelled uploads; a playlist of songs leaves those out.
    if (!t.artist || t.duration > 720) return false;
    if (!t.duration && /\b(\d+\s?hours?|full album|compilation|non[- ]?stop|playlist|mega ?mix|best of|collection|24\/7)\b/i.test(t.title)) return false;
    const hay = `${t.title} ${t.artist} ${t.album?.name || ''}`;
    if (banned.some((re) => re.test(hay))) return false;
    seen.add(t.videoId);
    seen.add(key);
    picked.push(t);
    return true;
  };
  /** Take turns from several lists so no single playlist or artist dominates. */
  const weave = (lists: Track[][]) => {
    for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) take(l[i]);
  };

  // 1. What is each phrase: an artist, a song, or a mood/genre?
  say(`Reading “${phrases.join('”, “')}”…`);
  const looked = await mapLimit(phrases, 4, (p) => cat.search(p).catch(() => null));
  const artists: { name: string; id: string }[] = [];
  const seedSongs: Track[] = [];
  const direct: Track[][] = [];
  looked.forEach((r, i) => {
    if (!r) return;
    const top = r.sections.find((s) => s.title === 'Top result')?.items[0];
    const want = plain(phrases[i]);
    if (top?.type === 'artist' && (plain(top.title) === want || want.includes(plain(top.title)))) artists.push({ name: top.title, id: top.id });
    else if (top?.videoId && plain(top.title) === want) seedSongs.push(toTrack(top));
    direct.push(playable(r.sections.filter((s) => s.title === 'Top result' || s.title === 'Songs').flatMap((s) => s.items)));
  });
  if (!alive()) throw new Error('Stopped');
  settle(artists.length || seedSongs.length ? `Recognised ${[...artists.map((a) => a.name), ...seedSongs.map((t) => `“${t.title}”`)].join(', ')}; everything else is treated as a mood or genre` : 'No artist or song names recognised, so every phrase is treated as a mood or genre');

  // 2. Artists and songs named in the description, and what YouTube Music's radio plays around them.
  let radios = 0;
  if (artists.length || seedSongs.length) {
    say('Collecting their songs and radios…');
    const fromArtists = await mapLimit(artists.slice(0, 5), 3, async (a) => {
      const page = await cat.artist(a.id).catch(() => null);
      const own = playable(page?.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'song'))?.items || []);
      const around = own[0] ? await cat.next(own[0]).then((r) => r.tracks, () => [] as Track[]) : [];
      if (around.length) radios++;
      return [...own, ...around];
    });
    const fromSongs = await mapLimit(seedSongs.slice(0, 4), 3, async (t) => {
      const around = await cat.next(t).then((r) => r.tracks, () => [] as Track[]);
      if (around.length) radios++;
      return [t, ...around];
    });
    weave([...fromArtists, ...fromSongs]);
    settle(`${picked.length} songs from the artists and songs you named`);
  }
  weave(direct);
  if (!alive()) throw new Error('Stopped');

  // 3. Playlists that match the description as a whole and phrase by phrase.
  const moods = phrases.filter((p) => !artists.some((a) => plain(a.name) === plain(p)));
  const queries = [...new Set([moods.length > 1 ? moods.join(' ') : '', ...moods, ...(moods.length ? [] : phrases)].filter(Boolean))];
  let used = 0;
  if (queries.length && picked.length < target) {
    say('Looking for playlists that match…');
    const found = await mapLimit(queries, 4, (q) => cat.search(q, 'playlists').then((r) => r.sections.flatMap((s) => s.items).filter((i) => i.type === 'playlist'), () => [] as Item[]));
    const perQuery = Math.max(3, Math.min(12, Math.ceil(((target - picked.length) * 1.7) / 70 / queries.length)));
    const ids: string[] = [];
    for (let i = 0; i < perQuery; i++) for (const list of found) if (list[i] && !ids.includes(list[i].id)) ids.push(list[i].id);
    settle(`Found ${ids.length} matching playlists`);
    if (ids.length) {
      say(`Reading ${ids.length} playlists…`);
      const pages = await mapLimit(ids, 5, (id) => cat.collection(id).then((c) => c.tracks.map(toTrack), () => [] as Track[]));
      used = pages.filter((p) => p.length).length;
      weave(pages);
      settle(`${picked.length} songs after reading ${used} playlists`);
    }
  }
  if (!alive()) throw new Error('Stopped');
  // With no artist, song or playlist behind it, whatever is left would be arbitrary.
  if (!picked.length || (!artists.length && !seedSongs.length && !used)) throw new Error('The catalogue has no playlists, artists or songs that match that description. Try naming a genre, a mood or an artist.');

  // 4. Still short: grow it with the radios of songs already chosen, spread evenly through the list.
  for (let round = 0; picked.length < target && round < 4 && radios < 40 && alive(); round++) {
    const before = picked.length;
    say(`Extending with song radios (${before} of ${target})…`);
    const want = Math.min(10, Math.max(3, Math.ceil((target - before) / 22)));
    const seedsNow = Array.from({ length: want }, (_v, i) => picked[Math.floor(((i + 0.5) * before) / want)]).filter(Boolean);
    const more = await mapLimit(seedsNow, 4, (t) => cat.next(t).then((r) => r.tracks, () => [] as Track[]));
    radios += more.filter((m) => m.length).length;
    weave(more);
    settle(`${picked.length} songs after ${radios} song radios`);
    if (picked.length - before < 8) break; // the radios have run dry
  }

  const title = prompt.trim().replace(/\s+/g, ' ').slice(0, 70).replace(/^./, (c) => c.toUpperCase());
  return { prompt, target, title, tracks: picked.slice(0, target), phrases, excluded: [...excluded, ...(clean ? ['explicit songs'] : [])], artists: artists.map((a) => a.name), counts: { playlists: used, radios }, seconds: Math.round((performance.now() - started) / 100) / 10 };
}
