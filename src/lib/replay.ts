import type { Track } from './types';

/** Play counts kept in this browser, one tally per year. Signed-in listeners are also counted in their account. */
export interface Tally {
  video_id: string;
  title: string;
  artist: string;
  thumb: string;
  duration: number;
  plays: number;
}

const key = (year = new Date().getFullYear()) => `verse.plays.${year}`;

function read(): Record<string, Tally> {
  try {
    const raw = JSON.parse(localStorage.getItem(key()) || '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, Tally>) : {};
  } catch {
    return {};
  }
}

export function countPlay(t: Track) {
  const all = read();
  const cur = all[t.videoId];
  // Artwork addresses of a private Navidrome server carry its login, so they are never written down.
  all[t.videoId] = { video_id: t.videoId, title: t.title, artist: t.artist, thumb: t.videoId.startsWith('nd:') ? '' : t.thumb, duration: t.duration || 0, plays: (cur?.plays || 0) + 1 };
  const ids = Object.keys(all);
  if (ids.length > 3000) for (const id of ids.sort((a, b) => all[a].plays - all[b].plays).slice(0, ids.length - 3000)) delete all[id];
  try {
    localStorage.setItem(key(), JSON.stringify(all));
  } catch {
    /* storage full or blocked */
  }
}

export interface Replay {
  year: number;
  plays: number;
  minutes: number;
  since: string | null;
  songs: Tally[];
  artists: { name: string; plays: number; thumb: string }[];
}

/** This year's listening as counted on this device. */
export function deviceReplay(): Replay {
  const songs = Object.values(read()).sort((a, b) => b.plays - a.plays);
  const artists = new Map<string, { name: string; plays: number; thumb: string }>();
  let plays = 0;
  let seconds = 0;
  for (const s of songs) {
    plays += s.plays;
    seconds += s.plays * (s.duration || 0);
    const lead = s.artist.split(/,|&| feat/i)[0].trim();
    if (!lead) continue;
    const a = artists.get(lead.toLowerCase()) || { name: lead, plays: 0, thumb: s.thumb };
    a.plays += s.plays;
    artists.set(lead.toLowerCase(), a);
  }
  return { year: new Date().getFullYear(), plays, minutes: Math.round(seconds / 60), since: null, songs: songs.slice(0, 25), artists: [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 10) };
}
