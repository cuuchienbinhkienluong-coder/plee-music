export interface Artist {
  name: string;
  id?: string;
}

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  artists?: Artist[];
  album?: { name: string; id?: string } | null;
  thumb: string;
  duration: number;
  type?: 'song' | 'video';
  videoType?: string;
  explicit?: boolean;
  /** The track's page on the service it came from. */
  url?: string;
}

export interface Item {
  type: 'song' | 'video' | 'album' | 'artist' | 'playlist';
  id: string;
  title: string;
  subtitle?: string;
  thumb: string;
  videoId?: string;
  artist?: string;
  artists?: Artist[];
  album?: { name: string; id?: string } | null;
  duration?: number;
  videoType?: string;
  explicit?: boolean;
  url?: string;
}

export interface Shelf {
  title: string;
  strapline?: string;
  items: Item[];
}

export interface DbTrackRow {
  id?: number;
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  thumb: string | null;
  duration: number | null;
}

export const isPlayable = (i: Item): boolean => !!i.videoId;

export function toTrack(i: Item | Track): Track {
  return {
    videoId: i.videoId as string,
    title: i.title,
    artist: i.artist || '',
    artists: i.artists,
    album: i.album || null,
    thumb: i.thumb,
    duration: i.duration || 0,
    type: i.type === 'video' ? 'video' : 'song',
    videoType: i.videoType,
    explicit: i.explicit,
    url: i.url,
  };
}

let thumbFor: (id: string) => string = () => '';
/** Lets a source supply artwork for saved rows that carry none (see sources.ts). */
export function setThumbResolver(fn: (id: string) => string) {
  thumbFor = fn;
}

export function rowToTrack(r: DbTrackRow): Track {
  return {
    videoId: r.video_id,
    title: r.title,
    artist: r.artist || '',
    album: r.album ? { name: r.album } : null,
    thumb: r.thumb || thumbFor(r.video_id),
    duration: r.duration || 0,
    type: 'song',
  };
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

let thumbScale = 1;
/** Ask for smaller (or full-size) artwork everywhere from now on. Used by the Lite performance mode. */
export const setThumbScale = (k: number) => void (thumbScale = k);
let pixelArt = false;
/** Ask for tiny artwork, to be drawn in big square pixels (the Pixelated Images extension). */
export const setPixelArt = (on: boolean) => void (pixelArt = on);

/** Small square thumbnails for list rows; the catalogue hands us 544px art. */
export function sizedThumb(url: string, size: number): string {
  if (!url) return '';
  size = Math.max(60, Math.round((size * thumbScale) / 20) * 20);
  if (pixelArt) size = Math.min(48, Math.max(16, Math.round(size / 40) * 4));
  if (/=w\d+-h\d+/.test(url)) return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);
  // Audiomack's image host renders any width asked for; its originals are far too heavy for a list row.
  if (/i\.audiomack\.com\//.test(url)) return `${url.split('?')[0]}?width=${Math.min(size, thumbScale > 1 ? 2000 : 1000)}`;
  // SoundCloud's covers come in set sizes, named in the address.
  if (/sndcdn\.com\//.test(url)) return url.replace(/-(?:large|t300x300|t500x500)(?=\.(?:jpe?g|png))/i, size <= 100 ? '-large' : size <= 300 ? '-t300x300' : '-t500x500');
  // Covers saved from JioSaavn come in three sizes, named in the address.
  if (/saavncdn\.com\//.test(url)) return url.replace(/(?:50x50|150x150|500x500)(?=\.(?:jpe?g|png|webp))/i, size <= 80 ? '150x150' : size <= 160 ? '150x150' : '500x500');
  // Songs saved from Deezer keep its covers; its image host renders any square size up to 1000px.
  if (/dzcdn\.net\/images\//.test(url)) return url.replace(/\/\d+x\d+-/, `/${Math.min(size, 1000)}x${Math.min(size, 1000)}-`);
  return url;
}
