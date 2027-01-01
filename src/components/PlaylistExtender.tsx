import { useState } from 'react';
import { Check, ListPlus, Plus, Wand2 } from 'lucide-react';
import { api, cat } from '../lib/api';
import { toast } from '../lib/store';
import type { Track } from '../lib/types';
import { TrackRow } from './Cards';
import { Spinner } from './ui';

/**
 * "Extend this playlist", after the Playlist Expander of rendyhd/audiomuse-ai-playlist-extender.
 * There, the songs of a playlist are seeds, each with an influence (Normal, Boost, Strong, Focus); their analysed
 * sound is averaged by weight into one point, and the songs nearest that point are suggested, with duplicates
 * put aside for review. Here there is no analysis of the sound to average. The same shape is kept with what this
 * app can ask: every seed's "songs that go with this one" are looked up, each suggestion is scored by the weight of
 * the seeds that led to it and how high it stood in their lists, and the ones several seeds agree on come first.
 */
const LEVELS = [
  ['Normal', 1],
  ['Boost', 2],
  ['Strong', 4],
  ['Focus', 8],
  ['Off', 0],
] as const;
const MAX_SEEDS = 8;
// The same recording under two ids: the title without what is in brackets, and the first artist named.
const same = (t: Pick<Track, 'title' | 'artist'>) => `${t.title.toLowerCase().replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}|${t.artist.split(/,|&| feat\.? | ft\.? /i)[0].toLowerCase().trim()}`;

/** Up to eight seeds: the pinned songs first, then songs spread evenly through the playlist. */
function pickSeeds(tracks: Track[], pins: string[]): Track[] {
  const out = tracks.filter((t) => pins.includes(t.videoId));
  const rest = tracks.filter((t) => !pins.includes(t.videoId) && t.title && !/^(rb|pc|lf):/.test(t.videoId));
  const want = Math.min(MAX_SEEDS - out.length, rest.length);
  for (let i = 0; i < want; i++) out.push(rest[Math.floor(((i + 0.5) * rest.length) / want)]);
  return out.slice(0, MAX_SEEDS);
}

interface Found {
  track: Track;
  score: number;
  from: string[];
}

export default function PlaylistExtender({ playlistId, tracks, pins, onAdded }: { playlistId: string; tracks: Track[]; pins: string[]; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [left, setLeft] = useState({ here: 0, twice: 0, failed: 0 });
  const [adding, setAdding] = useState('');
  const seeds = pickSeeds(tracks, pins);
  const level = (id: string) => levels[id] ?? 0;
  const active = seeds.filter((s) => LEVELS[level(s.videoId)][1] > 0);

  const run = async () => {
    if (!active.length) return setError('Every seed is switched off. Leave at least one on.');
    setBusy(true);
    setError('');
    try {
      const lists = await Promise.allSettled(active.map((s) => cat.next(s)));
      const have = new Set(tracks.map((t) => t.videoId));
      const haveSame = new Set(tracks.map(same));
      const byKey = new Map<string, Found>();
      let here = 0;
      let twice = 0;
      lists.forEach((r, n) => {
        if (r.status !== 'fulfilled') return;
        const weight = LEVELS[level(active[n].videoId)][1];
        const list = r.value.tracks.filter((t) => t.videoId && t.title);
        list.forEach((t, rank) => {
          if (have.has(t.videoId) || haveSame.has(same(t))) return void here++;
          const k = same(t);
          const hit = byKey.get(k);
          // Standing first in a seed's list counts for most; every further seed that names it adds its own weight.
          const points = weight * (1 - rank / (list.length + 4));
          if (hit) {
            if (hit.track.videoId !== t.videoId) twice++;
            hit.score += points;
            if (!hit.from.includes(active[n].title)) hit.from.push(active[n].title);
          } else byKey.set(k, { track: t, score: points, from: [active[n].title] });
        });
      });
      const failed = lists.filter((r) => r.status === 'rejected').length;
      if (failed === lists.length) throw new Error((lists[0] as PromiseRejectedResult).reason?.message || 'nothing came back');
      setLeft({ here, twice, failed });
      setFound([...byKey.values()].sort((a, b) => b.from.length - a.from.length || b.score - a.score).slice(0, 30));
    } catch (err) {
      setError(`Songs to go with these couldn’t be looked up: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const add = async (list: Found[]) => {
    if (!list.length) return;
    setAdding(list.length === 1 ? list[0].track.videoId : 'all');
    try {
      const r = await api<{ added: number; skipped: number }>('/api/playlists', { method: 'POST', body: { action: 'add', playlistId, tracks: list.map((f) => f.track) } });
      const ids = new Set(list.map((f) => f.track.videoId));
      setFound((f) => (f ? f.filter((x) => !ids.has(x.track.videoId)) : f));
      toast(r.added === 1 ? `Added “${list[0].track.title}”` : `Added ${r.added} songs${r.skipped ? ` (${r.skipped} were already there)` : ''}`, 'ok');
      onAdded();
    } catch (err) {
      toast(`Couldn’t add to the playlist: ${(err as Error).message}`, 'error');
    } finally {
      setAdding('');
    }
  };

  if (!seeds.length) return null;
  const queue = (found || []).map((f) => f.track);
  return (
    <section className="glass-soft mb-5 rounded-3xl p-4" aria-labelledby="px-title">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
          <Wand2 className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="px-title" className="text-[16px] font-extrabold leading-tight">
            Extend this playlist
          </h2>
          <p className="text-[13px] leading-snug text-dim">Songs that go with the ones here, to listen to and add.</p>
        </div>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="h-10 shrink-0 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20">
          {open ? 'Close' : 'Extend'}
        </button>
      </div>
      {open && (
        <div className="mt-4">
          <p className="mb-2 text-[13px] font-bold">
            Seeds <span className="font-semibold text-dim">· tap one to change how much it counts</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {seeds.map((s) => {
              const [name, weight] = LEVELS[level(s.videoId)];
              return (
                <button
                  key={s.videoId}
                  onClick={() => setLevels((l) => ({ ...l, [s.videoId]: (level(s.videoId) + 1) % LEVELS.length }))}
                  aria-label={`${s.title} by ${s.artist}: ${name}. Change its influence`}
                  className={`flex max-w-full items-center gap-2 rounded-full py-1.5 pl-3 pr-1.5 text-left text-[13px] font-semibold transition ${weight ? 'bg-white/[0.12] hover:bg-white/20' : 'bg-white/[0.05] text-faint line-through decoration-white/30'}`}
                >
                  <span className="min-w-0 truncate">{s.title}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold no-underline ${weight >= 8 ? 'bg-accent text-white' : weight >= 2 ? 'bg-white text-black' : 'bg-white/15'}`}>{name}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => void run()} disabled={busy} className="flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-white transition disabled:opacity-60">
              {busy ? <Spinner className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />} {busy ? 'Looking…' : found ? 'Look again' : 'Find songs'}
            </button>
            {!!found?.length && (
              <button onClick={() => void add(found)} disabled={!!adding} className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-bold transition hover:bg-white/20 disabled:opacity-60">
                {adding === 'all' ? <Spinner className="h-4 w-4" /> : <ListPlus className="h-4 w-4" />} Add all {found.length}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-[13px] font-semibold text-amber">
              {error}
            </p>
          )}
          {found && !error && (
            <div className="mt-3">
              <p role="status" className="mb-1 text-[13px] text-dim">
                {found.length ? `${found.length} songs, the ones most seeds agree on first.` : 'Nothing new turned up for these seeds. Try other influences.'}
                {left.here > 0 && ` Left out: ${left.here} already in the playlist`}
                {left.twice > 0 && `${left.here ? ',' : ' Left out:'} ${left.twice} that were the same recording twice`}
                {(left.here > 0 || left.twice > 0) && '.'}
                {left.failed > 0 && ` ${left.failed} of the seeds couldn’t be looked up.`}
              </p>
              {found.map((f, i) => (
                <TrackRow
                  key={f.track.videoId}
                  track={f.track}
                  queue={queue}
                  index={i}
                  dense
                  trailing={
                    <span className="flex shrink-0 items-center gap-1.5">
                      {f.from.length > 1 && (
                        <span className="hidden rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-dim sm:inline" title={`Goes with: ${f.from.join(', ')}`}>
                          {f.from.length} seeds
                        </span>
                      )}
                      <button onClick={() => void add([f])} disabled={!!adding} aria-label={`Add ${f.track.title} to this playlist`} className="grid h-9 w-9 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 disabled:opacity-50">
                        {adding === f.track.videoId ? <Spinner className="h-4 w-4" /> : adding === 'all' ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      </button>
                    </span>
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
