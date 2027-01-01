import { plus, type Played } from './plus';
import type { Replay, Tally } from './replay';
import type { Track } from './types';

/**
 * What the Replay page makes out of the year's listening, beyond the plain counts: the Replay collection, playlists
 * drawn from when and how often songs were played, each with a cover of its own.
 * Two records feed it. The year's tally (how many times each song was played: kept in the account, or on this device)
 * gives the top songs and the top artist. The listening log (this device's last six hundred
 * plays, each with its time) gives everything that needs a date or an hour. Nothing here is made up: what the
 * records can't tell is left empty.
 */
const lead = (artist: string) => artist.split(/,|&| feat/i)[0].trim();
const toTrack = (p: Played): Track => ({ videoId: p.id, title: p.title, artist: p.artist, thumb: p.thumb, duration: p.d });
const tallyTrack = (s: Tally): Track => ({ videoId: s.video_id, title: s.title, artist: s.artist, thumb: s.thumb, duration: s.duration });
const DAY = 86400 * 1000;

/** The log, by song: how often, when first and last, and at what hours. Only plays of this year are counted. */
function bySong(log: Played[], year: number) {
  const from = new Date(year, 0, 1).getTime();
  const map = new Map<string, { track: Track; n: number; first: number; last: number; hours: number[] }>();
  for (const p of log) {
    if (!p.id || p.at < from || /^(pc|rb):/.test(p.id)) continue;
    const e = map.get(p.id) || { track: toTrack(p), n: 0, first: p.at, last: p.at, hours: [] };
    e.n++;
    e.first = Math.min(e.first, p.at);
    e.last = Math.max(e.last, p.at);
    e.hours.push(new Date(p.at).getHours());
    map.set(p.id, e);
  }
  return [...map.values()];
}

export type CollectionId = 'top' | 'repeat' | 'discoveries' | 'afterdark' | 'morning' | 'rewind' | 'artist';
export interface Collection {
  id: CollectionId;
  title: string;
  about: string;
  tracks: Track[];
}
/** The Replay collection. A playlist is only there when it has at least three songs to its name. */
export function collections(r: Replay | null, now = Date.now()): Collection[] {
  const year = r?.year || new Date(now).getFullYear();
  const songs = bySong(plus.get().log, year);
  const top = (list: typeof songs, n = 25) => [...list].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, n).map((e) => e.track);
  const inHours = (lo: number, hi: number) =>
    songs
      .map((e) => ({ ...e, n: e.hours.filter((h) => (lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi)).length }))
      .filter((e) => e.n > 0);
  const star = r?.artists[0]?.name || '';
  const out: Collection[] = [
    { id: 'top', title: 'Top Songs', about: `The songs you have played most in ${year}, most played first.`, tracks: (r?.songs || []).map(tallyTrack) },
    { id: 'repeat', title: 'On Repeat', about: 'What you have kept coming back to over the last thirty days.', tracks: top(songs.filter((e) => e.n >= 2 && e.last > now - 30 * DAY).map((e) => e)) },
    { id: 'discoveries', title: 'Discoveries', about: 'Songs you met in the last thirty days and went back to.', tracks: top(songs.filter((e) => e.n >= 2 && e.first > now - 30 * DAY && songs.some((o) => o.first < now - 30 * DAY))) },
    { id: 'afterdark', title: 'After Dark', about: 'What you play between ten at night and five in the morning.', tracks: top(inHours(22, 4)) },
    { id: 'morning', title: 'First Light', about: 'What you play between five and eleven in the morning.', tracks: top(inHours(5, 10)) },
    { id: 'rewind', title: 'Rewind', about: 'Songs you played more than once this year and haven’t heard for a month.', tracks: top(songs.filter((e) => e.n >= 2 && e.last < now - 30 * DAY)) },
    { id: 'artist', title: star ? `All ${star}` : 'Your Artist', about: star ? `Everything by ${star}, your most played artist, that you have played this year.` : '', tracks: star ? [...(r?.songs || []).map(tallyTrack), ...top(songs, 200)].filter((t, i, all) => lead(t.artist).toLowerCase() === star.toLowerCase() && all.findIndex((x) => x.videoId === t.videoId) === i).slice(0, 25) : [] },
  ];
  return out.filter((c) => c.tracks.length >= 3);
}
