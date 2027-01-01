import { api, qs } from './api';
import type { Track } from './types';
import { onCellular } from './appearance';
import { settings } from './store';

/**
 * The animated canvas for a song: the looping motion artwork its album carries on Apple Music
 * (the same place BitChord looks first). Most albums have none; then this resolves to null.
 */
interface Found {
  found: boolean;
  square?: string | null;
  tall?: string | null;
}

const memo = new Map<string, Promise<string | null>>();

/** From an HLS master playlist, the H.264 rendition that fits this screen without wasting data or dropping frames. */
function pick(master: string, base: string, phone: boolean): string {
  // Sharp enough behind the player's shade, light enough to decode without dropping frames.
  const maxWidth = phone ? 500 : 800;
  const maxRate = phone ? 1_200_000 : 2_400_000;
  const lines = master.split(/\r?\n/);
  let best: { url: string; rate: number } | null = null;
  let smallest: { url: string; rate: number } | null = null;
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF') || !/CODECS="[^"]*avc1/.test(lines[i])) continue;
    const width = Number(/RESOLUTION=(\d+)x/.exec(lines[i])?.[1] || 0);
    const rate = Number(/AVERAGE-BANDWIDTH=(\d+)/.exec(lines[i])?.[1] || /BANDWIDTH=(\d+)/.exec(lines[i])?.[1] || 0);
    const url = new URL(lines[i + 1].trim(), base).href;
    if (!smallest || rate < smallest.rate) smallest = { url, rate };
    if (width <= maxWidth && rate <= maxRate && (!best || rate > best.rate)) best = { url, rate };
  }
  return (best || smallest)?.url || base;
}

async function find(track: Track): Promise<string | null> {
  const r = await api<Found>(`/api/sources?${qs({ action: 'canvas', title: track.title, artist: track.artist, album: track.album?.name })}`);
  if (!r.found) return null;
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const portrait = window.innerHeight > window.innerWidth * 1.15;
  const master = (portrait ? r.tall || r.square : r.square || r.tall) || null;
  if (!master) return null;
  try {
    const res = await fetch(master);
    return res.ok ? pick(await res.text(), master, phone) : master;
  } catch {
    return master;
  }
}

const loops = new Map<string, Promise<{ url: string; of: 'artist' | 'album'; album?: string } | null>>();
/**
 * The looping video for an artist's page: the moving portrait Apple Music shows for the artist, or failing that the
 * motion artwork of one of their albums. Null when there is neither (most lesser-known artists), or on mobile data
 * when clips aren't allowed there.
 */
export function getArtistLoop(name: string): Promise<{ url: string; of: 'artist' | 'album'; album?: string } | null> {
  if (!name || (!settings.get().canvasCell && onCellular())) return Promise.resolve(null);
  let p = loops.get(name);
  if (!p) {
    p = api<{ found: boolean; wide?: string | null; square?: string | null; of?: 'artist' | 'album'; album?: string }>(`/api/sources?${qs({ action: 'artistvideo', name })}`)
      .then(async (r) => {
        // The wide cut on a wide screen, the square one on a phone held upright.
        const portrait = window.innerHeight > window.innerWidth * 1.15;
        const master = (portrait ? r.square || r.wide : r.wide || r.square) || null;
        if (!r.found || !master) return null;
        const res = await fetch(master).catch(() => null);
        const url = res?.ok ? pick(await res.text(), master, window.matchMedia('(pointer: coarse)').matches) : master;
        return { url, of: r.of || 'artist', album: r.album };
      })
      .catch(() => null);
    loops.set(name, p);
  }
  return p;
}

/** Address of the looping video to show behind this song, or null when it has none. */
export function getCanvas(track: Track): Promise<string | null> {
  if (!track.artist || track.videoId.startsWith('pc:')) return Promise.resolve(null);
  // On mobile data the clip is skipped unless the listener allows it (it is a few megabytes a song).
  if (!settings.get().canvasCell && onCellular()) return Promise.resolve(null);
  let p = memo.get(track.videoId);
  if (!p) {
    p = find(track).catch(() => null);
    memo.set(track.videoId, p);
  }
  return p;
}
