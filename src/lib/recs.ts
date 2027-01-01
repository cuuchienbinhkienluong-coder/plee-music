import { cat } from './api';
import { library } from './library';
import { toTrack, type Track } from './types';

/** A playlist put together on the spot from what you play, one song, or a mood. */
export interface Mix {
  title: string;
  subtitle: string;
  tracks: Track[];
}

const firstArtist = (t: Track) => t.artist.split(/,|&/)[0].trim().toLowerCase();
const sameSong = (t: Track) => `${t.title.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').trim()}|${firstArtist(t)}`;

/** Take turns from several lists, skipping repeats, until there are `limit` songs. */
function interleave(lists: Track[][], limit: number, skip: Track[] = []): Track[] {
  const seen = new Set(skip.flatMap((t) => [t.videoId, sameSong(t)]));
  const out: Track[] = [];
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const t = list[i];
      if (!t || seen.has(t.videoId) || seen.has(sameSong(t))) continue;
      seen.add(t.videoId);
      seen.add(sameSong(t));
      out.push(t);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Songs that go with this one, from the catalogue's radio. */
async function radio(seed: Track | string, title = '', artist = ''): Promise<Track[]> {
  const t = typeof seed === 'string' ? { videoId: seed, title, artist } : seed;
  return (await cat.next(t)).tracks.filter((x) => x.videoId !== t.videoId);
}

/** The songs recommendations start from: recent plays first, then likes, one per artist. */
export function seeds(max = 4): Track[] {
  const { history, likes } = library.get();
  const out: Track[] = [];
  for (const t of [...history, ...likes]) {
    if (!t.artist || out.some((s) => firstArtist(s) === firstArtist(t))) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export async function buildMix(kind: string, seed: string, label: string, artist = ''): Promise<Mix> {
  if (kind === 'song') {
    if (!seed) throw new Error('This link is missing its song.');
    const from = { videoId: seed, title: label, artist, thumb: '', duration: 0 } as Track;
    const tracks = (await radio(from)).slice(0, 30);
    if (!tracks.length) throw new Error('The catalogue has no radio for that song.');
    return { title: label ? `Because you played ${label}` : 'Song radio', subtitle: 'Songs that go with it', tracks };
  }

  if (kind === 'mood') {
    if (!seed) throw new Error('This link is missing its mood.');
    // The genre's own page lists playlists; a mix takes turns from the first few.
    const home = await cat.home(seed);
    const lists = home.shelves.flatMap((s) => s.items).filter((i) => i.type === 'playlist').slice(0, 4);
    const pages = await Promise.allSettled(lists.map((l) => cat.collection(l.id)));
    const tracks = interleave(pages.flatMap((p) => (p.status === 'fulfilled' ? [p.value.tracks.map(toTrack)] : [])), 30);
    if (!tracks.length) throw new Error('The catalogue has nothing for that genre right now.');
    return { title: `${label || 'Mood'} mix`, subtitle: `From the catalogue’s ${label ? `“${label}” ` : ''}charts`, tracks };
  }

  const from = seeds();
  if (!from.length) throw new Error('Play a few songs first. Your mix is built from what you have listened to.');
  const radios = await Promise.allSettled(from.map((t) => radio(t)));
  // Leave out what you already played lately: a mix is for the songs around them.
  const tracks = interleave(radios.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])), 30, library.get().history.slice(0, 30));
  if (!tracks.length) throw new Error('Recommendations couldn’t be loaded. Try again in a moment.');
  return { title: 'Your mix', subtitle: `Built around ${from.map((t) => t.artist.split(',')[0]).join(', ')}`, tracks };
}
