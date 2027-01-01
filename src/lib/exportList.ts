import { trackLink } from './share';
import { permalink } from './sources';
import { fmtTime, type Track } from './types';

/**
 * A playlist or an album written out as a file other players and tools can read (M3U8, XSPF, JSPF), or set out
 * as a sheet to print or save as a PDF. A file names each song (title, artist, length) and where it is: its own
 * page on the service it comes from where there is one, otherwise the link that opens it in Plee Music.
 * They are lists of songs, not the songs themselves.
 */
const where = (t: Track) => permalink(t) || trackLink(t) || '';
const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'playlist'}.${ext}`;

export function toM3u8(title: string, tracks: Track[]): string {
  return ['#EXTM3U', `#PLAYLIST:${title}`, ...tracks.flatMap((t) => [`#EXTINF:${Math.round(t.duration || 0) || -1},${t.artist} - ${t.title}`, where(t)]), ''].join('\n');
}
export function toXspf(title: string, tracks: Track[]): string {
  const row = (t: Track) =>
    ['    <track>', where(t) && `      <location>${xml(where(t))}</location>`, `      <title>${xml(t.title)}</title>`, `      <creator>${xml(t.artist)}</creator>`, t.album?.name && `      <album>${xml(t.album.name)}</album>`, t.duration ? `      <duration>${Math.round(t.duration * 1000)}</duration>` : '', t.thumb && /^https:/.test(t.thumb) ? `      <image>${xml(t.thumb)}</image>` : '', '    </track>'].filter(Boolean).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<playlist version="1" xmlns="http://xspf.org/ns/0/">\n  <title>${xml(title)}</title>\n  <creator>Plee Music</creator>\n  <date>${new Date().toISOString()}</date>\n  <trackList>\n${tracks.map(row).join('\n')}\n  </trackList>\n</playlist>\n`;
}
export function toJspf(title: string, tracks: Track[]): string {
  return JSON.stringify(
    {
      playlist: {
        title,
        creator: 'Plee Music',
        date: new Date().toISOString(),
        track: tracks.map((t) => ({ ...(where(t) ? { location: [where(t)] } : {}), title: t.title, creator: t.artist, ...(t.album?.name ? { album: t.album.name } : {}), ...(t.duration ? { duration: Math.round(t.duration * 1000) } : {}), ...(t.thumb && /^https:/.test(t.thumb) ? { image: t.thumb } : {}) })),
      },
    },
    null,
    2,
  );
}
export type ListFormat = 'm3u8' | 'xspf' | 'jspf';
const MAKERS: Record<ListFormat, [(title: string, tracks: Track[]) => string, string]> = { m3u8: [toM3u8, 'audio/x-mpegurl'], xspf: [toXspf, 'application/xspf+xml'], jspf: [toJspf, 'application/json'] };
/** Save the list as a file of that kind. Returns the file's name. */
export function saveList(format: ListFormat, title: string, tracks: Track[]): string {
  const [make, type] = MAKERS[format];
  const name = fileName(title, format);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([make(title, tracks)], { type: `${type};charset=utf-8` }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return name;
}

/**
 * The track sheet: the list set out for paper (a title, how many songs and how long, and every song with its
 * number, artist and length), then handed to the browser's own Print, which is also where "Save as PDF" is.
 * Only the sheet is printed: the rest of the page is hidden for as long as the print box is open (see index.css).
 */
export function printSheet(title: string, by: string, tracks: Track[]) {
  document.getElementById('print-sheet')?.remove();
  const sheet = document.createElement('section');
  sheet.id = 'print-sheet';
  const add = (tag: string, text: string, cls = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    sheet.appendChild(el);
    return el;
  };
  const total = tracks.reduce((a, t) => a + (t.duration || 0), 0);
  add('p', 'PLEE MUSIC · TRACK SHEET', 'ps-kicker');
  add('h1', title);
  add('p', [by, `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`, total ? `${Math.round(total / 60)} minutes` : '', new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join(' · '), 'ps-meta');
  const list = document.createElement('ol');
  for (const t of tracks) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'ps-song';
    const strong = document.createElement('strong');
    strong.textContent = t.title;
    const who = document.createElement('em');
    who.textContent = t.artist;
    name.append(strong, who);
    const len = document.createElement('span');
    len.className = 'ps-len';
    len.textContent = t.duration ? fmtTime(t.duration) : '';
    li.append(name, len);
    list.appendChild(li);
  }
  sheet.appendChild(list);
  add('p', 'Made with Plee Music', 'ps-foot');
  document.body.appendChild(sheet);
  const done = () => {
    sheet.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
