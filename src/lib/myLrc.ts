import type { RawLine } from './lyrics';
import { createStore } from './store';

/**
 * Lyrics you have timed yourself (the LRC editor). They are kept on this device, by song, as LRC text: one line
 * of the words after the time it starts at, "[01:23.45] the words". A song that has one is shown with it in place
 * of what the lyric providers have.
 */
const KEY = 'plee.lrc';
function read(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
export const myLrc = createStore<{ by: Record<string, string> }>({ by: read() });
myLrc.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(myLrc.get().by));
  } catch {
    /* kept for this visit only */
  }
});
export function saveLrc(videoId: string, lrc: string | null) {
  const by = { ...myLrc.get().by };
  if (lrc) by[videoId] = lrc;
  else delete by[videoId];
  // (Room for some four hundred songs: the oldest go first.)
  const ids = Object.keys(by);
  for (const id of ids.slice(0, Math.max(0, ids.length - 400))) delete by[id];
  myLrc.set({ by });
}

const stamp = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
/** Lines and the times they start at, as LRC text. */
export function toLrc(lines: { t: number; text: string }[], head: { title?: string; artist?: string } = {}): string {
  const tags = [head.title ? `[ti:${head.title}]` : '', head.artist ? `[ar:${head.artist}]` : '', '[re:Plee Music]'].filter(Boolean);
  return `${[...tags, ...lines.map((l) => `[${stamp(l.t)}]${l.text}`)].join('\n')}\n`;
}
/** LRC text as timed lines, in order. Lines without a time, and the header tags, are left out. */
export function parseLrc(lrc: string): RawLine[] {
  const out: RawLine[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of times) out.push({ t: Number(m[1]) * 60 + Number(m[2].replace(':', '.')), text });
  }
  return out.filter((l) => Number.isFinite(l.t)).sort((a, b) => a.t - b.t);
}
