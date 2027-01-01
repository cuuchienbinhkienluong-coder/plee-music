import { createStore } from './store';

/** Lyric font styles. "custom" uses a font file the listener picks from their own device. */
export const LYRIC_FONTS: { id: string; name: string; family: string; upper?: boolean; weight?: number; track?: string }[] = [
  // The look of Apple Music's lyrics: its own typeface (San Francisco) on Apple devices, Inter, the nearest match, elsewhere.
  { id: 'apple', name: 'Apple Music style', family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Helvetica Neue", sans-serif', weight: 800, track: '-0.03em' },
  // The look of Spotify's lyrics: bold lines on a block of the cover's colour, black until they are sung and white after.
  { id: 'spotify', name: 'Spotify style', family: '"Figtree", "Inter", sans-serif', weight: 800, track: '-0.01em' },
  { id: 'ytm', name: 'YouTube Music style', family: '"Figtree", "Roboto", sans-serif', weight: 700 },
  { id: 'focus', name: 'Focus', family: '"Funnel Display", sans-serif', weight: 800, track: '-0.02em' },
  { id: 'sketch', name: 'Sketch', family: '"Londrina Solid", sans-serif', upper: true },
  { id: 'serif', name: 'Serif', family: '"Instrument Serif", serif' },
  { id: 'marker', name: 'Marker', family: '"Permanent Marker", cursive' },
  { id: 'poster', name: 'Poster', family: '"Anton", sans-serif', upper: true },
  { id: 'type', name: 'Typewriter', family: '"Special Elite", monospace' },
  { id: 'clean', name: 'Clean', family: '"Funnel Display", sans-serif' },
];

export const customFont = createStore<{ name: string | null }>({ name: null });

const FAMILY = 'VerseCustom';
const DB = 'verse-fonts';
const STORE = 'fonts';
const KEY = 'lyric';
let face: FontFace | null = null;

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = run(d.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function use(data: ArrayBuffer) {
  const next = new FontFace(FAMILY, data);
  await next.load(); // rejects when the file is not a font the browser can read
  if (face) document.fonts.delete(face);
  document.fonts.add(next);
  face = next;
}

/** Load a .ttf / .otf / .woff / .woff2 file as the lyric font and keep it in this browser. */
export async function setCustomFont(file: File): Promise<void> {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('Choose a .ttf, .otf, .woff or .woff2 font file.');
  if (file.size > 8 * 1024 * 1024) throw new Error('That font file is over 8 MB. Choose a smaller one.');
  const data = await file.arrayBuffer();
  try {
    await use(data);
  } catch {
    throw new Error('This browser couldn’t read that file as a font.');
  }
  customFont.set({ name: file.name });
  // Remembering the file is a nicety; the font is already in use if this fails (e.g. private browsing).
  await tx('readwrite', (s) => s.put({ name: file.name, data }, KEY)).catch(() => {});
}

export async function removeCustomFont(): Promise<void> {
  if (face) document.fonts.delete(face);
  face = null;
  customFont.set({ name: null });
  await tx('readwrite', (s) => s.delete(KEY)).catch(() => {});
}

/** Called once at startup: bring back the font saved on this device, if there is one. */
export async function restoreCustomFont(): Promise<void> {
  try {
    const saved = await tx<{ name: string; data: ArrayBuffer } | undefined>('readonly', (s) => s.get(KEY));
    if (!saved?.data) return;
    await use(saved.data);
    customFont.set({ name: saved.name });
  } catch {
    /* nothing saved, or storage is unavailable */
  }
}
