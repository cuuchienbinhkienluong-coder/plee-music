import { createStore, toast } from './store';
import type { Track } from './types';

/**
 * Music kept in this browser (IndexedDB): files added from the device ("lf:" ids) and copies of songs
 * saved from a source (kept under the song's own id). Nothing here is uploaded anywhere.
 */
export interface DeviceTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  thumb: string;
  size: number;
  type: string;
  kind: 'local' | 'saved';
  addedAt: number;
}

export const device = createStore<{ ready: boolean; tracks: DeviceTrack[] }>({ ready: false, tracks: [] });
const ids = new Set<string>();
export const onDevice = (id: string) => ids.has(id);

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('verse-device', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('meta', { keyPath: 'id' });
      open.result.createObjectStore('blobs');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error || new Error('This browser has no storage for saved music.'));
  });
  return dbp;
}
const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));

async function refresh() {
  try {
    const all = await done((await db()).transaction('meta').objectStore('meta').getAll() as IDBRequest<DeviceTrack[]>);
    ids.clear();
    all.forEach((t) => ids.add(t.id));
    device.set({ ready: true, tracks: all.sort((a, b) => b.addedAt - a.addedAt) });
  } catch {
    device.set({ ready: true, tracks: [] });
  }
}
void refresh();

async function put(meta: DeviceTrack, blob: Blob) {
  const tx = (await db()).transaction(['meta', 'blobs'], 'readwrite');
  tx.objectStore('meta').put(meta);
  tx.objectStore('blobs').put(blob, meta.id);
  await new Promise<void>((resolve, reject) => ((tx.oncomplete = () => resolve()), (tx.onerror = tx.onabort = () => reject(tx.error || new Error('Not enough storage on this device.')))));
  await refresh();
}

const urls = new Map<string, string>();
/** A playable address for a track kept on this device. */
export async function deviceUrl(id: string): Promise<{ url: string; type: string }> {
  const blob = await done((await db()).transaction('blobs').objectStore('blobs').get(id) as IDBRequest<Blob | undefined>);
  if (!blob) throw new Error('This song is no longer on this device.');
  let url = urls.get(id);
  if (!url) urls.set(id, (url = URL.createObjectURL(blob)));
  return { url, type: blob.type };
}

export async function removeFromDevice(id: string) {
  const tx = (await db()).transaction(['meta', 'blobs'], 'readwrite');
  tx.objectStore('meta').delete(id);
  tx.objectStore('blobs').delete(id);
  await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
  await refresh();
}

const lengthOf = (blob: Blob) =>
  new Promise<number>((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    const end = (v: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(v) ? Math.round(v) : 0);
    };
    a.onloadedmetadata = () => end(a.duration);
    a.onerror = () => end(NaN);
    window.setTimeout(() => end(NaN), 8000);
    a.src = url;
  });

/** Add audio files from the device. "Artist - Title.mp3" file names are split into artist and title. */
export async function addFiles(files: File[]): Promise<number> {
  let added = 0;
  for (const f of files) {
    const playable = f.type.startsWith('audio/') || /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|webm)$/i.test(f.name);
    if (!playable || !new Audio().canPlayType(f.type || 'audio/mpeg')) continue;
    const name = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/^\d+[\s.-]+/, '').replace(/_/g, ' ').trim();
    const cut = name.indexOf(' - ');
    const duration = await lengthOf(f);
    if (!duration) continue; // the browser couldn't read it as audio
    await put({ id: `lf:${crypto.randomUUID()}`, title: cut > 0 ? name.slice(cut + 3) : name, artist: cut > 0 ? name.slice(0, cut) : '', album: '', duration, thumb: '', size: f.size, type: f.type, kind: 'local', addedAt: Date.now() + added }, f);
    added++;
  }
  return added;
}

/** Keep a copy of a song in this browser. `url` is the stream it plays from; the host has to allow copies (CORS). */
export async function saveCopy(track: Track, url: string) {
  let blob: Blob;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch {
    throw new Error('This source doesn’t let a copy be saved from the browser.');
  }
  if (blob.size < 20000) throw new Error('The file that came back is not a whole song.');
  await put({ id: track.videoId, title: track.title, artist: track.artist, album: track.album?.name || '', duration: track.duration, thumb: track.thumb, size: blob.size, type: blob.type, kind: 'saved', addedAt: Date.now() }, blob);
  toast(`Saved “${track.title}” on this device`, 'ok');
}

export const deviceTrack = (t: DeviceTrack): Track => ({ videoId: t.id, title: t.title, artist: t.artist, album: t.album ? { name: t.album } : null, thumb: t.thumb, duration: t.duration, type: 'song' });
