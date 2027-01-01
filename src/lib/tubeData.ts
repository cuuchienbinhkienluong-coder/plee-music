import { clock, readKept, tube, type Cue, type Note } from './tube';

/**
 * The person's own data, as files they hold.
 *
 * Everything Pleetube knows about someone (history, likes, subscriptions, playlists, the queue, notes, settings)
 * is in this browser's storage and nowhere else. It can be saved as one JSON file and read back in on another
 * device. With a passphrase the file is encrypted here, before it is saved (AES-256-GCM, the key made from the
 * passphrase with PBKDF2): put that file in a folder that Syncthing, a WebDAV drive or anything else keeps in
 * step between devices, and nobody who carries it can read it.
 */
const KIND = 'pleetube-data';
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyFrom(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** The data as the text of a file. With a passphrase, encrypted. */
export async function exportData(pass = ''): Promise<string> {
  const { instance: _i, ...mine } = tube.get();
  void _i;
  const plain = JSON.stringify({ kind: KIND, version: 1, saved: new Date().toISOString(), data: mine });
  if (!pass) return plain;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, await keyFrom(pass, salt), new TextEncoder().encode(plain));
  return JSON.stringify({ kind: KIND, version: 1, encrypted: 'AES-256-GCM, PBKDF2-SHA256 ×250000', salt: b64(salt), iv: b64(iv), sealed: b64(sealed) });
}
/** Read a file back in. What is in it takes the place of what is here. Says what it brought. */
export async function importData(text: string, pass = ''): Promise<string> {
  let file: { kind?: string; data?: unknown; sealed?: string; salt?: string; iv?: string };
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('That isn’t a Pleetube data file.');
  }
  if (file.kind !== KIND) throw new Error('That isn’t a Pleetube data file.');
  if (file.sealed) {
    if (!pass) throw new Error('This file is encrypted: type its passphrase first.');
    try {
      const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv || '') as BufferSource }, await keyFrom(pass, unb64(file.salt || '')), unb64(file.sealed) as BufferSource);
      file = JSON.parse(new TextDecoder().decode(opened));
    } catch {
      throw new Error('The passphrase doesn’t open this file.');
    }
  }
  if (!file.data || typeof file.data !== 'object') throw new Error('The file has nothing in it.');
  // It goes through the same checks as what is read from storage when the app opens.
  localStorage.setItem('plee.tube', JSON.stringify({ ...(file.data as object), instance: tube.get().instance }));
  const got = readKept();
  tube.set(got);
  return `${got.subs.length} subscriptions, ${got.history.length} videos of history, ${got.likes.length} likes, ${got.playlists.length} playlists, ${got.notes.length} notes`;
}
export function saveText(text: string, name: string, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
/** Notes as Markdown: a heading for each video, a line for each note with a link that opens the video at that moment. Notion and Obsidian take it as it is. */
export function notesMarkdown(notes: Note[], site: string): string {
  const by = new Map<string, Note[]>();
  for (const n of notes) by.set(n.video, [...(by.get(n.video) || []), n]);
  const out = ['# Notes from Pleetube', ''];
  for (const [id, list] of by) {
    out.push(`## ${list[0].title}`, `${list[0].channel}`, '');
    for (const n of [...list].sort((a, b) => a.t - b.t)) out.push(`- **[${clock(n.t)}](${site}#/tube/watch?v=${id}&t=${Math.floor(n.t)})** ${n.text.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  return out.join('\n');
}

/* ------------------------------------------------ what was said, kept for searching ------------------------------------------------ */

/** The transcripts of the videos opened here are kept in this browser (the last eighty), so that what was said can be searched across them. */
export interface Said {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  at: number;
  cues: Cue[];
}
const db = (): Promise<IDBDatabase> =>
  new Promise((ok, no) => {
    const r = indexedDB.open('pleetube', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('said', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const all = async (): Promise<Said[]> => {
  const d = await db();
  return new Promise((ok, no) => {
    const r = d.transaction('said').objectStore('said').getAll();
    r.onsuccess = () => ok(r.result as Said[]);
    r.onerror = () => no(r.error);
  });
};
export async function keepSaid(s: Omit<Said, 'at'>) {
  try {
    const d = await db();
    const store = d.transaction('said', 'readwrite').objectStore('said');
    store.put({ ...s, at: Date.now() });
    const old = (await all()).sort((a, b) => b.at - a.at).slice(80);
    if (old.length) {
      const st = d.transaction('said', 'readwrite').objectStore('said');
      old.forEach((o) => st.delete(o.id));
    }
  } catch {
    /* a browser that keeps nothing: the search is of this video only */
  }
}
export interface Hit {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  /** The moments the words are said: [seconds, the line]. */
  at: Cue[];
}
const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** The lines of a transcript that have every word asked for (a line is read with the one after it, as a phrase often runs over two). */
export function find(cues: Cue[], q: string): Cue[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: Cue[] = [];
  cues.forEach(([t, text], i) => {
    const here = fold(text);
    const both = fold(`${text} ${cues[i + 1]?.[1] || ''}`);
    if (words.every((w) => both.includes(w)) && words.some((w) => here.includes(w)) && (!out.length || t - out[out.length - 1][0] > 2)) out.push([t, cues[i + 1] && !words.every((w) => here.includes(w)) ? `${text} ${cues[i + 1][1]}` : text]);
  });
  return out;
}
/** Every kept transcript that says the words, newest first, and how many transcripts were searched. */
export async function searchSaid(q: string): Promise<{ hits: Hit[]; searched: number }> {
  const kept = await all().catch(() => [] as Said[]);
  const hits = kept
    .sort((a, b) => b.at - a.at)
    .map((s) => ({ id: s.id, title: s.title, channel: s.channel, thumb: s.thumb, at: find(s.cues, q) }))
    .filter((h) => h.at.length);
  return { hits, searched: kept.length };
}
