import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownUp, Info, Pause, Play, RotateCcw, Save, Search, Send, Shuffle, Trash2, Undo2, Volume1, Volume2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api, cat, qs, yt, type StemCandidate } from '../lib/api';
import { foldBpm, keyDistance, keyName, tempoMatch } from '../lib/bpm';
import { engine, useEngine } from '../lib/engine';
import { EMPTY_SNAPSHOT, JamSession, type JamSnapshot, type SavedJam } from '../lib/jam';
import { MACROS, MashupSession, cleanMacro, followable, hasIntro, partName, planMashup, songParts, takeable, type Macro, type MashPlan, type MashSnapshot, type Part } from '../lib/mashup';
import { findStream, needsStream } from '../lib/sources';
import { Deck } from '../lib/yt';
import { library } from '../lib/library';
import type { Lyrics } from '../lib/lyrics';
import { appUrl, share } from '../lib/share';
import { settings, toast, useStore } from '../lib/store';
import { moments, momentsOf } from '../lib/moments';
import { getLyrics, getTempo } from '../lib/trackinfo';
import { fmtTime, rowToTrack, sizedThumb, toTrack, type Track } from '../lib/types';
import { ErrorBox, Sheet, Spinner, useAsync, useDebounced } from '../components/ui';

/* Remixy: one song's vocals over another song's beat. The screen follows remixy.app: a wheel of covers for the
   vocals, a wheel for the beat, a level for each, and five buttons between them. The sound comes from fan-made
   acapella and instrumental uploads on YouTube, kept in step by two players.
   It works two ways. Remix: the vocals run over the beat from start to end. Mashup: the beat's song plays as it
   is, and after one of its parts a verse of the other song is sung over its next part (see lib/mashup.ts). */

type Mode = 'remix' | 'mashup';
/** What the listener chose for a mashup; null means "the usual place". */
interface Pick {
  after: number | null;
  take: number | null;
  /** Seconds the verse's first word is moved by. */
  nudge: number;
  /** Seconds the instrumental upload runs ahead of the song. */
  offset: number;
  /** "Acapella over beat": sing the part over song 1's intro. */
  intro: boolean;
  /** Fit the mix to phrases of 8 or 16 bars (0: leave it where the parts fall). */
  phrase: 0 | 8 | 16;
}
const NO_PICK: Pick = { after: null, take: null, nudge: 0, offset: 0, intro: false, phrase: 0 };

/** The listener's own transition macros, and the one in use, kept on this device. */
const MACRO_KEY = 'plee.remixy.macros';
function loadMacros(): { mine: Macro[]; use: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(MACRO_KEY) || 'null');
    return { mine: Array.isArray(raw?.mine) ? raw.mine.slice(0, 12).map(cleanMacro) : [], use: typeof raw?.use === 'string' ? raw.use : MACROS[0].name };
  } catch {
    return { mine: [], use: MACROS[0].name };
  }
}
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

/** The pairs made lately on this device (the vocals' song and the beat's), newest first, to go back to in one press. */
const RECENT_KEY = 'plee.remixy.recent';
interface RecentPair {
  v: Track;
  b: Track;
}
const slimSong = (t: Track): Track => ({ videoId: t.videoId, title: t.title, artist: t.artist, thumb: t.thumb, duration: t.duration });
function loadRecent(): RecentPair[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((p) => p?.v?.videoId && p?.b?.videoId).slice(0, 8) : [];
  } catch {
    return [];
  }
}

type Which = 'inst' | 'vocal';

interface Side {
  song: Track | null;
  stems: StemCandidate[];
  stemIdx: number;
  loading: boolean;
  error: string | null;
  bpm: number | null;
  bpmSource: string | null;
  lyrics: Lyrics | null;
}

const EMPTY: Side = { song: null, stems: [], stemIdx: 0, loading: false, error: null, bpm: null, bpmSource: null, lyrics: null };
const KIND = { inst: 'instrumental', vocal: 'acapella' } as const;
const NOT_A_SONG = /\b(instrumental|a\s?cappella|acapella|karaoke|remix|live|sped up|slowed|cover|mashup)\b/i;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Songs the wheels start with: what is queued, what you played and liked, and today's Quick picks. */
async function gatherPool(): Promise<Track[]> {
  const s = engine.getState();
  const lib = library.get();
  const pool: Track[] = [...s.queue.slice(s.index, s.index + 8), ...lib.history.slice(0, 8), ...lib.likes.slice(0, 8)];
  try {
    const home = await cat.home();
    const shelf = home.shelves.find((sh) => sh.items.length > 3 && sh.items.every((i) => i.type === 'song'));
    pool.push(...(shelf?.items.filter((i) => i.videoId).map(toTrack) ?? []).slice(0, 12));
  } catch {
    /* the pool can still come from the queue and library */
  }
  const seen = new Set<string>();
  return pool
    .filter((t) => {
      const key = t.title.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').trim();
      if (!t.artist || NOT_A_SONG.test(t.title) || seen.has(t.videoId) || seen.has(key)) return false;
      seen.add(t.videoId);
      seen.add(key);
      return true;
    })
    .slice(0, 16);
}

/** The band of repeated words that runs across the top and bottom of the stage. */
function Band({ word, back }: { word: string; back?: boolean }) {
  return (
    <div className="rx-band" data-back={back} aria-hidden>
      <div className="rx-band-run">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i}>{word}</span>
        ))}
      </div>
    </div>
  );
}

/** A wheel of covers. The one in the middle is the song in use; swipe, or tap a neighbour, to change it. */
function Wheel({ which, list, idx, onStep, onToggle, playing, busy, ready }: { which: Which; list: Track[]; idx: number; onStep: (d: number) => void; onToggle: () => void; playing: boolean; busy: boolean; ready: boolean }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const what = which === 'vocal' ? 'vocals' : 'beat';
  const n = list.length;
  const onTouchStart = (e: TouchEvent) => (start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY });
  const onTouchEnd = (e: TouchEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.2) onStep(dx < 0 ? 1 : -1);
  };
  // Two covers either side of the middle are kept, so they slide rather than pop when the wheel turns.
  const offsets = n >= 5 ? [-2, -1, 0, 1, 2] : n >= 3 ? [-1, 0, 1] : n === 2 ? [0, 1] : n === 1 ? [0] : [];
  return (
    <div className="rx-wheel" data-which={which} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {!n && <div className="rx-cover rx-cover-empty" data-at="0" aria-hidden />}
      {offsets.map((o) => {
        const t = list[(((idx + o) % n) + n) % n];
        const img = t.thumb ? <img referrerPolicy="no-referrer" src={sizedThumb(t.thumb, o ? 300 : 600)} alt="" draggable={false} /> : null;
        if (o === 0)
          return (
            <button key={t.videoId} className="rx-cover" data-at="0" onClick={onToggle} disabled={!ready && !busy} aria-label={playing ? 'Pause the remix' : `Play the remix. ${which === 'vocal' ? 'Vocals' : 'Beat'}: ${t.title} by ${t.artist}`}>
              {img}
              {(busy || !playing) && <span className="rx-cover-glyph">{busy ? <Spinner className="h-7 w-7" /> : ready ? <Play className="h-8 w-8 translate-x-0.5" fill="currentColor" /> : null}</span>}
            </button>
          );
        return (
          <button key={t.videoId} className="rx-cover" data-at={o} onClick={() => onStep(o)} tabIndex={Math.abs(o) === 1 ? 0 : -1} aria-hidden={Math.abs(o) > 1} aria-label={`Use the ${what} of ${t.title} by ${t.artist}`}>
            {img}
          </button>
        );
      })}
    </div>
  );
}

function Level({ which, value, onChange }: { which: Which; value: number; onChange: (v: number) => void }) {
  const what = which === 'vocal' ? 'Vocals' : 'Beat';
  return (
    <div className="rx-level">
      <button onClick={() => onChange(0)} aria-label={`Mute the ${what.toLowerCase()}`}>
        <Volume1 className="h-5 w-5" />
      </button>
      <input type="range" className="rx-range" min={0} max={1} step={0.02} value={value} style={{ ['--fill' as string]: `${value * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} aria-label={`${what} level`} aria-valuetext={`${Math.round(value * 100)} percent`} />
      <button onClick={() => onChange(1)} aria-label={`${what} at full level`}>
        <Volume2 className="h-5 w-5" />
      </button>
    </div>
  );
}

function Name({ song, fallback, role }: { song: Track | null | undefined; fallback: string; /** What the song is used for, said before its title. */ role?: string }) {
  return (
    <p className="rx-name">
      {song ? (
        <>
          {role && <em>{role}</em>}
          <b>{song.title}</b> <span>{song.artist}</span>
        </>
      ) : (
        <span>{fallback}</span>
      )}
    </p>
  );
}

/** Find any song and put its vocals or its beat on a wheel. */
function SearchSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (which: Which, t: Track) => void }) {
  const [which, setWhich] = useState<Which>('vocal');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const { data, loading, error } = useAsync(() => (q.length >= 2 ? cat.search(q, 'songs') : Promise.resolve(null)), [q]);
  const results = (data?.sections.flatMap((s) => s.items).filter((i) => i.videoId) ?? []).slice(0, 12);
  return (
    <Sheet open={open} onClose={onClose} title="Find a song">
      <div className="segmented" role="radiogroup" aria-label="Use the song for">
        <button role="radio" aria-checked={which === 'vocal'} onClick={() => setWhich('vocal')}>
          Its vocals
        </button>
        <button role="radio" aria-checked={which === 'inst'} onClick={() => setWhich('inst')}>
          Its beat
        </button>
      </div>
      <div className="relative mt-3">
        <label htmlFor="rx-search" className="sr-only">
          Search for a song to take the {which === 'inst' ? 'beat' : 'vocals'} from
        </label>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
        <input id="rx-search" value={text} onChange={(e) => setText(e.target.value)} autoFocus autoComplete="off" placeholder={which === 'inst' ? 'Song to take the beat from' : 'Song to take the vocals from'} className="h-12 w-full rounded-full bg-white/10 pl-11 pr-10 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
        {loading && q.length >= 2 && <Spinner className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />}
      </div>
      <ul className="mt-2 min-h-[12rem]" aria-label="Songs" aria-busy={loading}>
        {q.length < 2 ? (
          <li className="px-2 py-3 text-sm font-semibold text-dim">Type a title or an artist. The song goes onto the {which === 'inst' ? 'beat' : 'vocals'} wheel.</li>
        ) : error ? (
          <li className="px-2 py-3 text-sm font-semibold text-amber">Search failed: {error}</li>
        ) : !loading && !results.length ? (
          <li className="px-2 py-3 text-sm font-semibold text-dim">No songs match “{q}”.</li>
        ) : (
          results.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => {
                  onPick(which, toTrack(r));
                  setText('');
                  onClose();
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition hover:bg-white/10"
              >
                <img referrerPolicy="no-referrer" src={sizedThumb(r.thumb, 120)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{r.title}</span>
                  <span className="block truncate text-[13px] text-dim">{r.artist}</span>
                </span>
                {!!r.duration && <span className="font-mono text-xs text-faint">{fmtTime(r.duration)}</span>}
              </button>
            </li>
          ))
        )}
      </ul>
    </Sheet>
  );
}

function Timeline({
  snap,
  inst,
  vocal,
  rate,
  instAnchor,
  vocalAnchor,
  onSeek,
}: {
  snap: JamSnapshot;
  inst: Side;
  vocal: Side;
  rate: number;
  instAnchor: number;
  vocalAnchor: number;
  onSeek: (t: number) => void;
}) {
  const total = snap.duration || inst.stems[inst.stemIdx]?.duration || inst.song?.duration || 0;
  const vDur = snap.vocalDuration || vocal.stems[vocal.stemIdx]?.duration || vocal.song?.duration || 0;
  if (!total) return <div className="hatch h-28 rounded-2xl opacity-40" aria-hidden />;
  // Wall-clock second (on the instrumental's timeline) at which the acapella video's zero sits.
  const start = instAnchor - vocalAnchor / rate;
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / total) * 100))}%`;
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(((e.clientX - r.left) / r.width) * total);
  };
  const vLines = (vocal.lyrics?.lines ?? []).filter((l) => l.kind === 'line');
  const iLines = (inst.lyrics?.lines ?? []).filter((l) => l.kind === 'line');
  return (
    <div
      className="relative cursor-pointer select-none"
      onClick={seek}
      role="slider"
      tabIndex={0}
      aria-label="Remix position"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(snap.pos)}
      aria-valuetext={`${fmtTime(snap.pos)} of ${fmtTime(total)}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(snap.pos + 5);
        if (e.key === 'ArrowLeft') onSeek(snap.pos - 5);
      }}
    >
      <div className="relative h-12 overflow-hidden rounded-xl bg-amber/20">
        <div className="hatch absolute inset-y-0 left-0 bg-black/45" style={{ width: pct(instAnchor) }} title="Intro" />
        {iLines.map((l, i) => (
          <span key={i} className="absolute bottom-0 h-1.5 bg-amber/45" style={{ left: pct(l.t), width: `${Math.max(0.15, ((l.end - l.t) / total) * 100)}%` }} />
        ))}
        <span className="absolute left-2 top-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber">Beat</span>
      </div>
      <div className="relative mt-1.5 h-12 overflow-hidden rounded-xl bg-white/[0.05]">
        <div className="absolute inset-y-0 rounded-xl bg-ice/20" style={{ left: pct(Math.max(0, start)), width: `${Math.max(0, Math.min(100, ((Math.min(total, start + vDur / rate) - Math.max(0, start)) / total) * 100))}%` }} />
        {vLines.map((l, i) => {
          const at = start + l.t / rate;
          if (at < 0 || at > total) return null;
          return <span key={i} className="absolute inset-y-2.5 rounded-sm bg-ice" style={{ left: pct(at), width: `${Math.max(0.2, ((l.end - l.t) / rate / total) * 100)}%` }} />;
        })}
        <span className="absolute left-2 top-1.5 text-[10px] font-extrabold uppercase tracking-wider text-ice">Vocals</span>
      </div>
      {/* Where the first verse meets the beat */}
      <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-lime" style={{ left: pct(instAnchor) }}>
        <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-lime px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-black">Verse hits</span>
      </div>
      <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]" style={{ left: pct(snap.pos) }} />
    </div>
  );
}

/** The mashup laid out: song 1 with its parts, the stretch where its instrumental takes over, and song 2's part on top of it. */
function MashTimeline({ snap, plan, parts, total, rate, onSeek }: { snap: JamSnapshot; plan: MashPlan; parts: Part[]; total: number; rate: number; onSeek: (t: number) => void }) {
  if (!total) return <div className="hatch h-28 rounded-2xl opacity-40" aria-hidden />;
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / total) * 100))}%`;
  const wide = (a: number, b: number) => `${Math.max(0.3, ((Math.min(total, b) - Math.max(0, a)) / total) * 100)}%`;
  return (
    <div
      className="relative cursor-pointer select-none"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onSeek(((e.clientX - r.left) / r.width) * total);
      }}
      role="slider"
      tabIndex={0}
      aria-label="Mashup position"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(snap.pos)}
      aria-valuetext={`${fmtTime(snap.pos)} of ${fmtTime(total)}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(snap.pos + 5);
        if (e.key === 'ArrowLeft') onSeek(snap.pos - 5);
      }}
    >
      <div className="relative h-12 overflow-hidden rounded-xl bg-amber/20">
        {parts.map((p, i) => (
          <span key={i} className={`absolute inset-y-0 border-l border-black/40 ${p.kind === 'hook' ? 'bg-amber/35' : p.kind === 'verse' ? 'bg-amber/10' : 'hatch bg-black/40'}`} style={{ left: pct(p.start), width: wide(p.start, p.end) }} title={`${cap(partName(p))} · ${fmtTime(p.start)}`} />
        ))}
        {/* Where the song gives way to its instrumental */}
        <span className="hatch absolute inset-y-0 bg-black/55" style={{ left: pct(plan.cutIn), width: wide(plan.cutIn, plan.cutOut) }} />
        <span className="absolute left-2 top-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber">Song</span>
      </div>
      <div className="relative mt-1.5 h-12 overflow-hidden rounded-xl bg-white/[0.05]">
        <span className="absolute inset-y-0 rounded-xl bg-ice/25" style={{ left: pct(plan.cutIn), width: wide(plan.cutIn, plan.cutOut) }} />
        <span className="absolute inset-y-2.5 rounded-sm bg-ice" style={{ left: pct(plan.landAt), width: wide(plan.landAt, Math.min(plan.cutOut, plan.landAt + (plan.vocalEnd - plan.vocalStart) / (rate || 1))) }} />
        <span className="absolute left-2 top-1.5 text-[10px] font-extrabold uppercase tracking-wider text-ice">Verse</span>
      </div>
      <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-lime" style={{ left: pct(plan.cutIn) }}>
        <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-lime px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-black">Comes in</span>
      </div>
      <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-amber" style={{ left: pct(plan.cutOut) }} />
      <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]" style={{ left: pct(snap.pos) }} />
    </div>
  );
}

function RemixList({ title, scope, onLoad, mine, refreshKey }: { title: string; scope: 'mine' | 'community'; onLoad: (j: SavedJam) => void; mine?: boolean; refreshKey: number }) {
  const { data, loading, error, reload } = useAsync(() => api<SavedJam[]>(`/api/jams?scope=${scope}`), [scope, refreshKey]);
  const remove = async (id: string) => {
    try {
      await api('/api/jams', { method: 'DELETE', body: { id } });
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  return (
    <section>
      <h3 className="mb-2 text-sm font-extrabold">{title}</h3>
      {loading ? (
        <div className="skeleton h-20 rounded-3xl" aria-busy="true" />
      ) : error ? (
        <ErrorBox message={`Remixes couldn’t be loaded: ${error}`} onRetry={reload} />
      ) : !data?.length ? (
        <p className="rounded-2xl bg-white/[0.07] px-4 py-3 text-[13px] font-semibold text-dim">{mine ? 'Remixes you save appear here.' : 'Nobody has shared a remix yet. Save one as public and it shows up here.'}</p>
      ) : (
        <ul className="grid gap-2">
          {data.map((j) => (
            <li key={j.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.07] p-2.5">
              <button onClick={() => onLoad(j)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Load the remix ${j.title}`}>
                <span className="relative h-14 w-20 shrink-0">
                  <img referrerPolicy="no-referrer" src={j.config.inst.song.thumb || ''} alt="" className="absolute left-0 top-0 h-14 w-14 rounded-xl object-cover" />
                  <img referrerPolicy="no-referrer" src={j.config.vocal.song.thumb || ''} alt="" className="absolute right-0 top-0 h-14 w-14 rounded-xl object-cover ring-2 ring-black" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-bold">{j.title}</span>
                  <span className="block truncate text-[13px] text-dim">
                    {j.config.mash ? 'Mashup · ' : ''}
                    {j.config.inst.song.title} × {j.config.vocal.song.title}
                    {!mine && j.owner_name ? ` · ${j.owner_name}` : ''}
                  </span>
                </span>
              </button>
              {mine && (
                <button onClick={() => void remove(j.id)} aria-label={`Delete the remix ${j.title}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-accent">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface WheelState {
  list: Track[];
  idx: number;
}
type Note = { text: string; tone: 'run' | 'ok' | 'warn' | 'dim' };

const mediaId = (v: string | null) => (v && /^[\w:.\-/]{3,300}$/.test(v) ? v : null);

export default function Remixy() {
  const loc = useLocation();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [inst, setInst] = useState<Side>(EMPTY);
  const [vocal, setVocal] = useState<Side>(EMPTY);
  const [wheels, setWheels] = useState<Record<Which, WheelState>>({ vocal: { list: [], idx: 0 }, inst: { list: [], idx: 0 } });
  const [pool, setPool] = useState<Track[] | null>(null);
  const [instAnchor, setInstAnchor] = useState(0);
  const [vocalAnchor, setVocalAnchor] = useState(0);
  const [sync, setSync] = useState(true);
  const [instVol, setInstVol] = useState(0.8);
  const [vocalVol, setVocalVol] = useState(0.8);
  const [snap, setSnap] = useState<JamSnapshot & { phase?: MashSnapshot['phase'] }>(EMPTY_SNAPSHOT);
  const [mode, setMode] = useState<Mode>('remix');
  const [pick, setPick] = useState<Pick>(NO_PICK);
  // Verse Switch: every change to how the two are joined can be undone, one step at a time.
  const verseLab = useStore(settings, (x) => x.labs.verse);
  const momentsLab = useStore(settings, (x) => x.labs.moments);
  const allMoments = useStore(moments, (x) => x.list);
  const history = useRef<Pick[]>([]);
  const lastPick = useRef(pick);
  const undoing = useRef(false);
  const [steps, setSteps] = useState(0);
  useEffect(() => {
    if (lastPick.current === pick) return;
    if (!undoing.current) history.current = [...history.current, lastPick.current].slice(-30);
    undoing.current = false;
    lastPick.current = pick;
    setSteps(history.current.length);
  }, [pick]);
  const undo = () => {
    const back = history.current.pop();
    if (!back) return;
    undoing.current = true;
    setPick(back);
  };
  /** Song 1 as it is, for a mashup: the id to play it from, or null when nothing can play it. */
  const [orig, setOrig] = useState<{ of: string; id: string | null } | null>(null);
  const [origError, setOrigError] = useState<string | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [finding, setFinding] = useState(false);
  const [sheet, setSheet] = useState<'search' | 'info' | null>(null);
  const [title, setTitle] = useState('');
  const [isPublic, setPublic] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(0);

  const session = useRef<JamSession | null>(null);
  const sheetRef = useRef<'search' | 'info' | null>(null);
  const mash = useRef<MashupSession | null>(null);
  const origMount = useRef<HTMLDivElement>(null);
  const modeRef = useRef<Mode>(mode);
  modeRef.current = mode;
  sheetRef.current = sheet;
  /** The pair a saved mashup was loaded for: its choices are kept rather than reset. */
  const keepPick = useRef('');
  const instMount = useRef<HTMLDivElement>(null);
  const vocalMount = useRef<HTMLDivElement>(null);
  const tokens = useRef({ inst: 0, vocal: 0 });
  const timers = useRef({ inst: 0, vocal: 0 });
  const keepAnchors = useRef(false);
  /** The listener pressed play, so a new pair starts by itself once it has loaded. */
  const wantPlay = useRef(false);

  // The two players live for as long as this page is open.
  useEffect(() => {
    const mk = (host: HTMLDivElement) => {
      host.innerHTML = '';
      const inner = document.createElement('div');
      host.appendChild(inner);
      return inner;
    };
    if (!instMount.current || !vocalMount.current || !origMount.current) return;
    const s = new JamSession(mk(instMount.current), mk(vocalMount.current));
    // A mashup uses the same two players, and a third for the song as it is.
    const m = new MashupSession(new Deck(mk(origMount.current)), s.inst, s.vocal);
    session.current = s;
    mash.current = m;
    let alive = true;
    Promise.all([s.init(), m.orig.init()]).then(
      () => alive && setPlayerReady(true),
      (e: Error) => alive && setPlayerError(e.message),
    );
    // An upload that refuses to embed: move on to the next candidate for that side.
    const nextUpload = (which: 'inst' | 'vocal') => {
      const set = which === 'inst' ? setInst : setVocal;
      set((cur) =>
        cur.stemIdx + 1 < cur.stems.length
          ? { ...cur, stemIdx: cur.stemIdx + 1 }
          : { ...cur, stems: [], error: 'YouTube wouldn’t play any of the uploads found for this song here. If it is asking you to sign in (it does on some networks), nothing from YouTube can play; otherwise try a different song.' },
      );
    };
    s.onError = nextUpload;
    m.onError = (which) => {
      if (which !== 'orig') return nextUpload(which);
      m.pause();
      setOrigError(m.orig.lastError || 'The song itself couldn’t be played here, so there is nothing to put the verse into. Try another song on the lower wheel.');
    };
    // The page is only drawn again when something it shows has changed: the clock once a second (four times a
    // second while the timeline is open), not seven times a second whatever happens. Drawing the whole stage that
    // often took time away from keeping the players in step.
    const id = window.setInterval(() => {
      const next = (modeRef.current === 'mashup' ? m : s).snapshot() as JamSnapshot & { phase?: MashSnapshot['phase'] };
      const grain = sheetRef.current === 'info' ? 4 : 1;
      setSnap((prev) =>
        prev.ready === next.ready &&
        prev.loading === next.loading &&
        prev.playing === next.playing &&
        prev.phase === next.phase &&
        prev.vocalLive === next.vocalLive &&
        Math.floor(prev.pos * grain) === Math.floor(next.pos * grain) &&
        Math.round(prev.duration) === Math.round(next.duration) &&
        Math.round(prev.vocalDuration) === Math.round(next.vocalDuration) &&
        Math.abs(prev.drift) > 0.2 === Math.abs(next.drift) > 0.2
          ? prev
          : next,
      );
    }, 200);
    // The main player and the remix never play over each other.
    const off = engine.subscribe(() => {
      if (engine.getState().playing && (s.playing || m.playing)) {
        wantPlay.current = false;
        s.pause();
        m.pause();
      }
    });
    const pending = timers.current;
    return () => {
      alive = false;
      clearInterval(id);
      clearTimeout(pending.inst);
      clearTimeout(pending.vocal);
      off();
      m.destroy();
      s.destroy();
      session.current = null;
      mash.current = null;
    };
  }, []);

  const pickSong = useCallback(async (which: Which, song: Track, preset?: StemCandidate) => {
    const set = which === 'inst' ? setInst : setVocal;
    const token = ++tokens.current[which];
    set({ ...EMPTY, song, loading: true });
    let stemError: string | null = null;
    const [stems, tempo, lyrics] = await Promise.all([
      preset
        ? Promise.resolve([preset])
        : yt.stems(song, KIND[which]).then(
            (r) => r.candidates,
            (e: Error) => {
              stemError = e.message;
              return [] as StemCandidate[];
            },
          ),
      getTempo(song),
      getLyrics(song).catch(() => null),
    ]);
    if (token !== tokens.current[which]) return;
    set({
      song,
      stems,
      stemIdx: 0,
      loading: false,
      error: stems.length ? null : stemError ? `The search failed: ${stemError}` : `No ${which === 'inst' ? 'instrumental' : 'acapella'} upload of “${song.title}” was found on YouTube. Try another song.`,
      bpm: tempo.bpm,
      bpmSource: tempo.source,
      lyrics,
    });
  }, []);

  /** Put a song in the middle of a wheel (adding it if it isn't on the wheel yet) and fetch what it needs. */
  const choose = useCallback(
    (which: Which, song: Track, preset?: StemCandidate) => {
      clearTimeout(timers.current[which]);
      setWheels((w) => {
        const cur = w[which];
        const at = cur.list.findIndex((t) => t.videoId === song.videoId);
        if (at >= 0) return { ...w, [which]: { list: cur.list, idx: at } };
        const list = cur.list.slice();
        const pos = list.length ? cur.idx + 1 : 0;
        list.splice(pos, 0, song);
        return { ...w, [which]: { list, idx: pos } };
      });
      return pickSong(which, song, preset);
    },
    [pickSong],
  );

  /** Turn a wheel. The cover moves at once; the search for its stems waits a moment in case the wheel is still turning. */
  const step = (which: Which, d: number) => {
    const cur = wheels[which];
    const n = cur.list.length;
    if (n < 2) return;
    const idx = (((cur.idx + d) % n) + n) % n;
    const song = cur.list[idx];
    setWheels((w) => ({ ...w, [which]: { list: w[which].list, idx } }));
    keepAnchors.current = false;
    setNote(null);
    tokens.current[which]++;
    (which === 'inst' ? setInst : setVocal)({ ...EMPTY, song, loading: true });
    clearTimeout(timers.current[which]);
    timers.current[which] = window.setTimeout(() => void pickSong(which, song), 380);
  };

  // The wheels start with songs from the queue, the library and today's picks.
  useEffect(() => {
    let alive = true;
    void gatherPool().then((p) => {
      if (!alive) return;
      setPool(p);
      setWheels((w) => {
        const merge = (cur: WheelState, start: number): WheelState => (cur.list.length ? { list: [...cur.list, ...p.filter((t) => !cur.list.some((x) => x.videoId === t.videoId))], idx: cur.idx } : { list: p, idx: Math.min(start, Math.max(0, p.length - 1)) });
        return { vocal: merge(w.vocal, 0), inst: merge(w.inst, Math.floor(p.length / 2)) };
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const loadJam = useCallback(
    async (j: SavedJam) => {
      session.current?.pause();
      keepAnchors.current = true;
      setTitle(j.title);
      setInstVol(j.config.instVol);
      setVocalVol(j.config.vocalVol);
      setInstAnchor(j.config.instAnchor);
      setVocalAnchor(j.config.vocalAnchor);
      setSync(true);
      setNote(null);
      setSheet(null);
      const saved = j.config.mash;
      wantPlay.current = false;
      session.current?.pause();
      mash.current?.pause();
      setMode(saved ? 'mashup' : 'remix');
      keepPick.current = `${j.config.inst.song.video_id}|${j.config.vocal.song.video_id}`;
      setPick(saved ? { after: saved.after >= 0 ? saved.after : null, take: saved.take >= 0 ? saved.take : null, nudge: saved.nudge || 0, offset: saved.offset || 0, intro: !!saved.intro, phrase: saved.phrase === 8 || saved.phrase === 16 ? saved.phrase : 0 } : NO_PICK);
      await Promise.all([
        choose('inst', rowToTrack(j.config.inst.song), { ...rowToTrack(j.config.inst.stem), score: 100, durationDelta: null }),
        choose('vocal', rowToTrack(j.config.vocal.song), { ...rowToTrack(j.config.vocal.stem), score: 100, durationDelta: null }),
      ]);
    },
    [choose],
  );

  // Arriving with songs: from a shared link, from a track's menu, or from a saved remix in the library.
  useEffect(() => {
    const st = loc.state as { inst?: Track; vocal?: Track; jam?: SavedJam } | null;
    const linked = (k: 'v' | 'b'): Track | null => {
      const id = mediaId(params.get(k));
      const name = params.get(`${k}t`);
      if (!id || !name) return null;
      const thumb = params.get(`${k}th`) || '';
      return { videoId: id, title: name.slice(0, 200), artist: (params.get(`${k}a`) || '').slice(0, 200), thumb: /^https:\/\//.test(thumb) ? thumb : '', duration: Math.max(0, Math.min(7200, Number(params.get(`${k}d`)) || 0)), album: null, type: 'song' };
    };
    const lv = linked('v');
    const lb = linked('b');
    if (!st && !lv && !lb) return;
    if (params.get('m') === '1') setMode('mashup');
    keepAnchors.current = false;
    if (st?.jam) void loadJam(st.jam);
    if (st?.inst) void choose('inst', st.inst);
    if (st?.vocal) void choose('vocal', st.vocal);
    if (lv) void choose('vocal', lv);
    if (lb) void choose('inst', lb);
    nav('/remixy', { replace: true, state: null });
  }, [loc.state, params, loadJam, choose, nav]);

  // Default alignment: the acapella's first verse lands where the instrumental's intro ends.
  const iStart = inst.lyrics?.vocalStart ?? null;
  const vStart = vocal.lyrics?.vocalStart ?? null;
  const pairKey = `${inst.song?.videoId}|${vocal.song?.videoId}`;
  useEffect(() => {
    if (keepAnchors.current || !inst.song || !vocal.song) return;
    setInstAnchor(iStart ?? 0);
    setVocalAnchor(vStart ?? 0);
  }, [pairKey, iStart, vStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const iStem = inst.stems[inst.stemIdx];
  const vStem = vocal.stems[vocal.stemIdx];
  const match = inst.bpm && vocal.bpm ? tempoMatch(foldBpm(inst.bpm), foldBpm(vocal.bpm)) : null;
  const rate = sync && match?.ok ? match.rate : 1;
  const beat = inst.bpm ? 60 / foldBpm(inst.bpm) : 0.5;

  const keyLockRef = useRef(false);
  const cfgRef = useRef({ rate, instAnchor, vocalAnchor, instVol, vocalVol });
  cfgRef.current = { rate, instAnchor, vocalAnchor, instVol, vocalVol };

  // A new pair is loaded as soon as both uploads are known. New vocals over the same beat come in without
  // stopping the beat; a new beat starts the remix again from the top (and plays, if it was playing).
  useEffect(() => {
    const s = session.current;
    if (mode !== 'remix' || !s || !playerReady || !iStem || !vStem) return;
    // Coming back from a mashup, the remix takes its two players back.
    mash.current?.pause();
    s.bind();
    const cfg = { instId: iStem.videoId, vocalId: vStem.videoId, ...cfgRef.current };
    void (s.playing && s.cfg?.instId === cfg.instId ? s.swapVocal(cfg) : s.load(cfg)).then((ok) => {
      if (!ok || session.current !== s || s.playing || !wantPlay.current || modeRef.current !== 'remix') return;
      engine.pause();
      s.play();
    });
  }, [mode, iStem?.videoId, vStem?.videoId, playerReady]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode === 'remix') session.current?.update({ rate, instAnchor, vocalAnchor, instVol, vocalVol });
  }, [mode, rate, instAnchor, vocalAnchor, instVol, vocalVol]);

  /* ------------------------------- mashup ------------------------------- */

  // A new pair starts from the usual layout, unless it is a saved mashup being opened.
  useEffect(() => {
    if (keepPick.current === pairKey) return;
    keepPick.current = '';
    // Another pair of songs: the steps taken on the last pair no longer mean anything.
    history.current = [];
    lastPick.current = NO_PICK;
    setSteps(0);
    setPick(NO_PICK);
  }, [pairKey]);

  // Song 1 is played as it is. A song saved from a source that is gone is played from wherever the same recording is.
  const one = inst.song;
  useEffect(() => {
    setOrigError(null);
    if (mode !== 'mashup' || !one) return;
    if (!needsStream(one.videoId)) return setOrig({ of: one.videoId, id: one.videoId });
    let alive = true;
    setOrig(null);
    findStream(one).then(
      (st) => alive && setOrig({ of: one.videoId, id: st?.id ?? null }),
      () => alive && setOrig({ of: one.videoId, id: null }),
    );
    return () => {
      alive = false;
    };
  }, [mode, one?.videoId]); // eslint-disable-line react-hooks/exhaustive-deps
  const origId = orig && orig.of === one?.videoId ? orig.id : undefined;

  const dur1 = one?.duration || iStem?.duration || 0;
  const dur2 = vStem?.duration || vocal.song?.duration || 0;
  const parts1 = useMemo(() => songParts(inst.lyrics, dur1), [inst.lyrics, dur1]);
  const parts2 = useMemo(() => songParts(vocal.lyrics, dur2), [vocal.lyrics, dur2]);
  const plan = useMemo(
    () => (mode === 'mashup' && one && vocal.song && !inst.loading && !vocal.loading ? planMashup(parts1.parts, parts2.parts, dur1, rate, { after: pick.after ?? undefined, take: pick.take ?? undefined, nudge: pick.nudge, intro: pick.intro, phrase: pick.phrase, beat: inst.bpm ? beat : undefined }) : null),
    [mode, one, vocal.song, inst.loading, vocal.loading, parts1, parts2, dur1, rate, pick.after, pick.take, pick.nudge, pick.intro, pick.phrase, beat, inst.bpm],
  );
  // The transition macro in use: one of the built-in ones, or one the listener made.
  const [macros, setMacros] = useState(loadMacros);
  const [draft, setDraft] = useState<Macro | null>(null);
  const [macroName, setMacroName] = useState('');
  const [macroError, setMacroError] = useState('');
  const macro = draft || [...MACROS, ...macros.mine].find((m) => m.name === macros.use) || MACROS[0];
  const macroRef = useRef(macro);
  macroRef.current = macro;
  const beatRef = useRef(beat);
  beatRef.current = beat;
  const keepMacros = (next: { mine: Macro[]; use: string }) => {
    setMacros(next);
    try {
      localStorage.setItem(MACRO_KEY, JSON.stringify(next));
    } catch {
      /* private mode: it lasts until the page is closed */
    }
  };
  const pickMacro = (name: string) => {
    setDraft(null);
    keepMacros({ ...macros, use: name });
  };
  const saveMacro = () => {
    const name = macroName.trim().slice(0, 24);
    if (!name) return setMacroError('Give the macro a name.');
    if (MACROS.some((m) => m.name.toLowerCase() === name.toLowerCase())) return setMacroError('That name belongs to a built-in macro. Choose another.');
    if (macros.mine.length >= 12 && !macros.mine.some((m) => m.name === name)) return setMacroError('All twelve slots are full. Delete one first.');
    keepMacros({ mine: [...macros.mine.filter((m) => m.name !== name), { ...macro, name }], use: name });
    setDraft(null);
    setMacroName('');
    setMacroError('');
  };

  // The musical keys of the two songs, on the Camelot wheel DJs mix by. Each takes a download of the song's 30-second
  // preview to work out, so they are only asked for in a mashup.
  const [keys, setKeys] = useState<{ pair: string; one: number | null; two: number | null; done: boolean }>({ pair: '', one: null, two: null, done: false });
  const [keyLock, setKeyLock] = useState(() => localStorage.getItem('plee.remixy.keylock') === '1');
  useEffect(() => {
    if (mode !== 'mashup' || !inst.song || !vocal.song) return;
    const pair = `${inst.song.videoId}|${vocal.song.videoId}`;
    if (keys.pair === pair) return;
    setKeys({ pair, one: null, two: null, done: false });
    let alive = true;
    void Promise.all([getTempo(inst.song, true), getTempo(vocal.song, true)]).then(([a, b]) => alive && setKeys({ pair, one: a.key, two: b.key, done: true }));
    return () => {
      alive = false;
    };
  }, [mode, inst.song?.videoId, vocal.song?.videoId]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyGap = keys.one != null && keys.two != null ? keyDistance(keys.one, keys.two) : null;
  keyLockRef.current = keyLock;

  const mashRef = useRef({ plan, offset: pick.offset });
  mashRef.current = { plan, offset: pick.offset };

  // All three are loaded as soon as they are known: the song, its instrumental and the other song's acapella.
  useEffect(() => {
    const m = mash.current;
    const p = mashRef.current.plan;
    if (mode !== 'mashup' || !m || !playerReady || !iStem || !vStem || !origId || !p) return;
    session.current?.pause();
    m.bind();
    const c = cfgRef.current;
    void m.load({ origId, instId: iStem.videoId, vocalId: vStem.videoId, rate: c.rate, cutIn: p.cutIn, cutOut: p.cutOut, landAt: p.landAt, vocalStart: p.vocalStart, vocalEnd: p.vocalEnd, instOffset: mashRef.current.offset, macro: macroRef.current, beat: beatRef.current, songVol: c.instVol, vocalVol: c.vocalVol }).then((ok) => {
      if (!ok || mash.current !== m || m.playing || !wantPlay.current || modeRef.current !== 'mashup') return;
      engine.pause();
      m.play();
    });
  }, [mode, iStem?.videoId, vStem?.videoId, origId, playerReady, !!plan]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode !== 'mashup' || !plan) return;
    mash.current?.update({ rate, cutIn: plan.cutIn, cutOut: plan.cutOut, landAt: plan.landAt, vocalStart: plan.vocalStart, vocalEnd: plan.vocalEnd, instOffset: pick.offset, songVol: instVol, vocalVol, macro, beat });
  }, [mode, plan, rate, pick.offset, instVol, vocalVol, macro, beat]);

  const active = () => (modeRef.current === 'mashup' ? mash.current : session.current);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    wantPlay.current = false;
    session.current?.pause();
    mash.current?.pause();
    setNote(null);
    setMode(next);
  };

  const toggle = () => {
    const s = active();
    if (!s?.ready) return;
    if (s.playing) {
      wantPlay.current = false;
      s.pause();
    } else {
      wantPlay.current = true;
      engine.pause();
      s.play();
    }
  };

  /**
   * Shuffle: find two songs that share a tempo and both have stems on YouTube, a different pair each time.
   * With `keep`, that side's song stays and only a partner is looked for.
   */
  /** Counts the searches for a pair: one that is overtaken (a pair was loaded by hand meanwhile) doesn't put its find on the wheels. */
  const findRun = useRef(0);
  const findPair = async (keep?: Which) => {
    if (finding) return;
    const mine = ++findRun.current;
    setFinding(true);
    const say = (text: string, tone: Note['tone'] = 'run') => setNote({ text, tone });
    const kept = keep ? (keep === 'inst' ? inst.song : vocal.song) : null;
    // Whatever happens, the cover in the middle of each wheel ends up being the song in use.
    const settle = () => {
      for (const which of ['vocal', 'inst'] as const) {
        const side = which === 'inst' ? inst : vocal;
        const mid = wheels[which].list[wheels[which].idx];
        if (!side.song && mid && which !== keep) void choose(which, mid);
      }
    };
    try {
      say('Collecting songs to choose from…');
      const seen = new Set<string>();
      const songs = [...(pool && pool.length ? pool : await gatherPool()), ...wheels.vocal.list, ...wheels.inst.list].filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 22);
      if (songs.length < 2) throw new Error('There are no songs to choose from yet. Use the magnifier to pick a song for the vocals and one for the beat.');

      say(`Reading the tempo of ${songs.length} songs…`);
      const lock = modeRef.current === 'mashup' && keyLockRef.current;
      if (lock) say(`Reading the tempo and the key of ${songs.length} songs…`);
      const tempos = await mapLimit(songs, lock ? 3 : 4, (t) => getTempo(t, lock).catch(() => null));
      const known = songs.map((t, i) => ({ t, bpm: tempos[i]?.bpm ?? null, key: tempos[i]?.key ?? null })).filter((x): x is { t: Track; bpm: number; key: number | null } => !!x.bpm);

      // Every beat × vocal pairing whose tempos can be synced, the tightest first; then a random one of the best dozen.
      const pairs: { i: { t: Track; bpm: number; key: number | null }; v: { t: Track; bpm: number; key: number | null }; residual: number; rate: number }[] = [];
      for (const i of known)
        for (const v of known) {
          if (v.t.videoId === i.t.videoId || (i.t.videoId === inst.song?.videoId && v.t.videoId === vocal.song?.videoId)) continue;
          if (kept && (keep === 'inst' ? i.t : v.t).videoId !== kept.videoId) continue;
          const m = tempoMatch(foldBpm(i.bpm), foldBpm(v.bpm));
          // Key lock: only songs whose keys mix (the same key, its relative, or one step round the Camelot wheel).
          if (lock && (i.key == null || v.key == null || keyDistance(i.key, v.key) > 1)) continue;
          if (m.ok) pairs.push({ i, v, residual: m.residual, rate: m.rate });
        }
      pairs.sort((x, y) => x.residual + Math.abs(x.rate - 1) * 0.05 - (y.residual + Math.abs(y.rate - 1) * 0.05));
      const best = pairs.slice(0, 12);
      for (let k = best.length - 1; k > 0; k--) {
        const j = Math.floor(Math.random() * (k + 1));
        [best[k], best[j]] = [best[j], best[k]];
      }

      for (const p of best.slice(0, 5)) {
        say(`Looking for stems: ${p.v.t.title} over ${p.i.t.title}…`);
        const [si, sv] = await Promise.all([yt.stems(p.i.t, 'instrumental').catch(() => null), yt.stems(p.v.t, 'acapella').catch(() => null)]);
        if (!si?.candidates.length || !sv?.candidates.length) continue;
        if (mine !== findRun.current) return;
        keepAnchors.current = false;
        setSync(true);
        setTitle('');
        await Promise.all([keep === 'inst' ? null : choose('inst', p.i.t), keep === 'vocal' ? null : choose('vocal', p.v.t)]);
        if (mine !== findRun.current) return;
        return say(`${p.v.t.title} over ${p.i.t.title}: ${foldBpm(p.v.bpm).toFixed(0)} and ${foldBpm(p.i.bpm).toFixed(0)} BPM, ${(p.residual * 100).toFixed(1)}% apart once synced.`, 'ok');
      }
      if (mine !== findRun.current) return;
      settle();
      say(
        kept
          ? `Nothing on the wheels fits the tempo of ${kept.title}${known.some((k) => k.t.videoId === kept.videoId) ? '' : ' (it has no tempo on record)'}, so this pairing is a guess. Turn the other wheel, or use the magnifier.`
          : best.length
            ? 'The pairs that share a tempo have no acapella or instrumental uploads on YouTube, so this pairing is a guess. Shuffle again, or use the magnifier to pick songs.'
            : `No two of these ${songs.length} songs share a tempo closely enough to mix, so this pairing is a guess. Use the magnifier to add songs, or turn the wheels yourself.`,
        'warn',
      );
    } catch (err) {
      settle();
      say((err as Error).message, 'warn');
    } finally {
      setFinding(false);
    }
  };

  // On arrival the first pair is found for you; a song that was handed in keeps its place and gets a partner.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !pool || !playerReady) return;
    started.current = true;
    if (!inst.song && !vocal.song) void findPair();
    else if (!inst.song || !vocal.song) void findPair(inst.song ? 'inst' : 'vocal');
  }, [pool, playerReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pair that has been heard is remembered, so that it can be had again from the list of recent pairs.
  const [recent, setRecent] = useState(loadRecent);
  const heardPair = snap.playing && vocal.song && inst.song ? `${vocal.song.videoId}|${inst.song.videoId}` : '';
  useEffect(() => {
    if (!heardPair || !vocal.song || !inst.song) return;
    const next = [{ v: slimSong(vocal.song), b: slimSong(inst.song) }, ...loadRecent().filter((p) => `${p.v.videoId}|${p.b.videoId}` !== heardPair)].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* private mode: remembered until the page is closed */
    }
  }, [heardPair]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadPair = (p: RecentPair) => {
    findRun.current++;
    keepAnchors.current = false;
    setNote(null);
    setSheet(null);
    void choose('vocal', p.v);
    void choose('inst', p.b);
  };
  const forget = (p: RecentPair) => {
    const next = recent.filter((x) => x !== p);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };

  const swap = () => {
    if (!inst.song || !vocal.song) return toast('Choose vocals and a beat first');
    const a = inst.song;
    const b = vocal.song;
    keepAnchors.current = false;
    setNote(null);
    void choose('vocal', a);
    void choose('inst', b);
  };

  const shareIt = () => {
    const v = vocal.song;
    const b = inst.song;
    if (!v || !b) return toast('Choose vocals and a beat first');
    if ([v, b].some((t) => /^(nd|lf|bx):/.test(t.videoId))) return toast('Songs from your own server or device can’t be shared: nobody else can reach them.');
    const side = (k: string, t: Track) => ({ [k]: t.videoId, [`${k}t`]: t.title, [`${k}a`]: t.artist, [`${k}th`]: /^https:\/\//.test(t.thumb) ? t.thumb : undefined, [`${k}d`]: t.duration || undefined });
    void share({ title: `${v.title} × ${b.title}`, text: mode === 'mashup' ? `A mashup: ${b.title} with a verse of ${v.title}` : `The vocals of ${v.title} over the beat of ${b.title}`, url: appUrl(`/remixy?${qs({ ...side('v', v), ...side('b', b), m: mode === 'mashup' ? 1 : undefined })}`) });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setSaveError('Give the remix a name.');
    if (!iStem || !vStem || !inst.song || !vocal.song) return setSaveError('Choose both vocals and a beat first.');
    setSaving(true);
    setSaveError('');
    try {
      await api('/api/jams', {
        method: 'POST',
        body: {
          title: title.trim(),
          is_public: isPublic,
          inst: { stem: iStem, song: inst.song, bpm: inst.bpm },
          vocal: { stem: vStem, song: vocal.song, bpm: vocal.bpm },
          rate,
          instAnchor,
          vocalAnchor,
          instVol,
          vocalVol,
          mash: mode === 'mashup' && plan ? { after: plan.after, take: plan.take, nudge: pick.nudge, offset: pick.offset, intro: plan.intro, phrase: pick.phrase } : undefined,
        },
      });
      toast(`Saved “${title.trim()}”`, 'ok');
      setSaved((n) => n + 1);
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // The main mini player sits above the tabs when something is loaded in it: the stage makes room.
  const mini = useEngine((e) => !!e.current);
  const both = !!iStem && !!vStem;
  const startsAt = instAnchor - vocalAnchor / rate;
  const vSong = wheels.vocal.list[wheels.vocal.idx] ?? vocal.song;
  const iSong = wheels.inst.list[wheels.inst.idx] ?? inst.song;
  const busy = snap.loading || vocal.loading || inst.loading;

  const mashing = mode === 'mashup';
  const total1 = snap.duration || dur1;
  // What a mashup is doing, or why it can't be made.
  const mashStatus: Note | null = !mashing || !inst.song || !vocal.song || vocal.loading || inst.loading || vocal.error || inst.error
    ? null
    : origError
      ? { text: origError, tone: 'warn' }
      : origId === null
        ? { text: `No source can play ${inst.song.title} as it is, so there is nothing to put the verse into. Try another song on the lower wheel.`, tone: 'warn' }
        : !plan
          ? origId === undefined
            ? { text: `Finding ${inst.song.title}…`, tone: 'run' }
            : { text: `${inst.song.title} is too short to fit a verse of another song into. Try another song on the lower wheel.`, tone: 'warn' }
          : snap.loading || !snap.ready
            ? { text: 'Loading the song, its instrumental and the verse…', tone: 'run' }
            : snap.playing
              ? {
                  text: `${fmtTime(snap.pos)} / ${fmtTime(total1)} · ${
                    snap.phase === 'mix' ? `${vocal.song.title} over the beat of ${inst.song.title}` : snap.phase === 'after' ? `${inst.song.title}, as it is` : `${vocal.song.title} comes in at ${fmtTime(plan.cutIn)}`
                  }`,
                  tone: 'dim',
                }
              : { text: `Tap a cover to play. ${cap(partName(parts2.parts[plan.take]))} of ${vocal.song.title} comes in at ${fmtTime(plan.landAt)}, ${plan.intro ? 'over the intro' : `after ${partName(parts1.parts[plan.after])}`} of ${inst.song.title}.`, tone: 'dim' };

  // One line that always says what is going on.
  const status: Note = playerError
    ? { text: `${playerError} Check that youtube.com isn’t blocked, then reload.`, tone: 'warn' }
    : finding && note
      ? note
      : vocal.loading || inst.loading
        ? { text: vocal.loading ? `Searching YouTube for an acapella of ${vocal.song?.title}…` : `Searching YouTube for an instrumental of ${inst.song?.title}…`, tone: 'run' }
        : vocal.error || inst.error
          ? { text: vocal.error ? `Vocals: ${vocal.error}` : `Beat: ${inst.error}`, tone: 'warn' }
          : !vocal.song || !inst.song
            ? { text: pool === null || !playerReady ? 'Loading songs…' : 'Swipe the covers to choose, or press shuffle for a pair that fits.', tone: 'dim' }
            : mashStatus
              ? mashStatus
              : snap.loading || !snap.ready
              ? { text: 'Loading both uploads…', tone: 'run' }
              : snap.playing
                ? { text: `${fmtTime(snap.pos)} / ${fmtTime(snap.duration)}${rate !== 1 ? ` · vocals at ×${rate.toFixed(2)}` : ''}${Math.abs(snap.drift) > 0.2 ? ' · re-aligning' : ''}`, tone: 'dim' }
                : match && !match.ok
                  ? { text: `${foldBpm(vocal.bpm!).toFixed(0)} and ${foldBpm(inst.bpm!).toFixed(0)} BPM are too far apart to sync, so the vocals will wander off the beat. Tap a cover to hear it anyway.`, tone: 'warn' }
                  : note && note.tone !== 'run'
                    ? note
                    : { text: 'Tap a cover to play.', tone: 'dim' };

  return (
    <div className="rx dark-scope" data-mini={mini}>
      <h1 className="sr-only">Remixy: one song’s vocals over another song’s beat, or a verse of one song dropped into another</h1>
      <Band word={mashing ? 'VERSE' : 'VOCALS'} />
      <div className="rx-mode" role="radiogroup" aria-label="How the two songs are joined">
        <button role="radio" aria-checked={!mashing} onClick={() => switchMode('remix')} title="The vocals of one song over the beat of the other, from start to end">
          Remix
        </button>
        <button role="radio" aria-checked={mashing} onClick={() => switchMode('mashup')} title="The lower song plays as it is; after its hook, a verse of the upper song is sung over its beat">
          Mashup
        </button>
      </div>
      <Wheel which="vocal" list={wheels.vocal.list} idx={wheels.vocal.idx} onStep={(d) => step('vocal', d)} onToggle={toggle} playing={snap.playing} busy={busy} ready={snap.ready} />
      <Level which="vocal" value={vocalVol} onChange={setVocalVol} />
      <Name song={vSong} fallback={mashing ? 'Verse from' : 'Vocals'} role={mashing ? 'Verse of' : undefined} />

      <div className="rx-buttons" role="toolbar" aria-label="Remix">
        <button className="rx-btn" onClick={() => setSheet('search')} aria-label="Find a song" title="Find a song">
          <Search />
        </button>
        <button className="rx-btn" onClick={swap} aria-label="Swap: the vocals’ song becomes the beat, and the beat’s song the vocals" title="Swap vocals and beat">
          <ArrowDownUp />
        </button>
        <button className="rx-btn rx-btn-main" onClick={shareIt} aria-label="Share this remix" title="Share this remix">
          <Send />
        </button>
        <button className="rx-btn" onClick={() => void findPair()} disabled={finding || !playerReady} aria-label="Shuffle: find another pair that fits" title="Shuffle">
          {finding ? <Spinner className="h-6 w-6" /> : <Shuffle />}
        </button>
        <button className="rx-btn" onClick={() => setSheet('info')} aria-label={mashing ? 'This mashup: where the verse comes in, tempo, saving and how it works' : 'This remix: timing, tempo, saving and how it works'} title={mashing ? 'This mashup' : 'This remix'}>
          <Info />
        </button>
      </div>

      <Name song={iSong} fallback={mashing ? 'Song' : 'Beat'} role={mashing ? 'Into' : undefined} />
      <Level which="inst" value={instVol} onChange={setInstVol} />
      <Wheel which="inst" list={wheels.inst.list} idx={wheels.inst.idx} onStep={(d) => step('inst', d)} onToggle={toggle} playing={snap.playing} busy={busy} ready={snap.ready} />
      <p className="rx-status" data-tone={status.tone} role="status">
        {status.text}
      </p>
      <Band word={mashing ? 'SONG' : 'BEATS'} back />

      {/* The players: the acapella, the instrumental and, for a mashup, the song as it is. They are heard, not seen. */}
      <div className="rx-decks" aria-hidden>
        <div ref={vocalMount} />
        <div ref={instMount} />
        <div ref={origMount} />
      </div>

      <SearchSheet
        open={sheet === 'search'}
        onClose={() => setSheet(null)}
        onPick={(which, t) => {
          keepAnchors.current = false;
          setNote(null);
          void choose(which, t);
        }}
      />

      <Sheet open={sheet === 'info'} onClose={() => setSheet(null)} title={mashing ? 'This mashup' : 'This remix'} wide>
        <div className="space-y-7">
          <section>
            <div className="mb-6 flex flex-wrap items-center gap-3">
              <button onClick={toggle} disabled={!snap.ready} aria-label={snap.playing ? 'Pause the remix' : 'Play the remix'} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white text-black transition hover:scale-105 disabled:opacity-40">
                {snap.loading ? <Spinner className="h-5 w-5" /> : snap.playing ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" />}
              </button>
              <button onClick={() => active()?.seek(0)} disabled={!snap.ready} aria-label="Back to the start" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40">
                <RotateCcw className="h-4 w-4" />
              </button>
              <p className="font-mono text-sm text-dim">
                {fmtTime(snap.pos)} / {fmtTime(mashing ? total1 : snap.duration)}
              </p>
              <p className="ml-auto text-right text-[13px] font-semibold text-dim">{both ? 'Tap the timeline to jump around.' : mashing ? 'Choose two songs to see them here.' : 'Choose vocals and a beat to see them here.'}</p>
            </div>
            {mashing ? (
              plan ? (
                <MashTimeline snap={snap} plan={plan} parts={parts1.parts} total={total1} rate={rate} onSeek={(t) => active()?.seek(t)} />
              ) : (
                <div className="hatch h-28 rounded-2xl opacity-40" aria-hidden />
              )
            ) : (
              <Timeline snap={snap} inst={inst} vocal={vocal} rate={rate} instAnchor={instAnchor} vocalAnchor={vocalAnchor} onSeek={(t) => active()?.seek(t)} />
            )}
          </section>

          {mashing && (
            <section>
              <h3 className="text-sm font-extrabold">How the two are joined</h3>
              {plan && inst.song && vocal.song ? (
                <>
                  {plan.intro ? (
                    <p className="mb-3 mt-1 text-[13px] leading-relaxed text-dim">
                      Acapella over beat: {partName(parts2.parts[plan.take])} of <b className="text-fg">{vocal.song.title}</b> is sung over the intro of <b className="text-fg">{inst.song.title}</b>, from <span className="font-mono text-fg">{fmtTime(plan.landAt)}</span>
                      {plan.whole ? '' : ', cut short when the song’s own words begin'}. At <span className="font-mono text-fg">{fmtTime(plan.cutOut)}</span> {inst.song.title} takes over as it is.
                    </p>
                  ) : (
                    <p className="mb-3 mt-1 text-[13px] leading-relaxed text-dim">
                      <b className="text-fg">{inst.song.title}</b> plays as it is until <span className="font-mono text-fg">{fmtTime(plan.cutIn)}</span>, the end of {partName(parts1.parts[plan.after])}. Then {partName(parts2.parts[plan.take])} of{' '}
                      <b className="text-fg">{vocal.song.title}</b> is sung over the beat of {partName(parts1.parts[plan.after + 1])}
                      {plan.whole ? '' : ', cut short when the song comes back'}. At <span className="font-mono text-fg">{fmtTime(plan.cutOut)}</span> {inst.song.title} carries on as it is.
                    </p>
                  )}

                  {/* The song's structure, and the cues set on it. */}
                  <ol className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1" aria-label={`Parts of ${inst.song.title}`}>
                    {parts1.parts.map((pt, i) => {
                      const on = plan.intro ? i === 0 : i === plan.after + 1;
                      return (
                        <li key={i} className={`shrink-0 rounded-xl px-2.5 py-1.5 text-center ${on ? 'bg-lime text-black' : 'bg-white/[0.07]'}`}>
                          <span className="block text-[11px] font-extrabold uppercase tracking-wide">{cap(partName(pt).replace(/^the /, ''))}</span>
                          <span className={`block font-mono text-[11px] ${on ? '' : 'text-dim'}`}>{fmtTime(pt.start)}</span>
                        </li>
                      );
                    })}
                  </ol>
                  <p className="mb-3 text-[13px] font-semibold">
                    Cue in <span className="font-mono">{fmtTime(plan.cutIn)}</span> · cue out <span className="font-mono">{fmtTime(plan.cutOut)}</span>
                    {plan.bars != null && inst.bpm ? ` · ${plan.bars} bars at ${foldBpm(inst.bpm).toFixed(0)} BPM` : ''}
                    {plan.phrase ? ` (fitted to ${plan.phrase}-bar phrases)` : ''}
                  </p>
                  {verseLab && (
                    <VerseSwitch
                      parts={parts1.parts}
                      dur={dur1}
                      plan={plan}
                      beat={beat}
                      steps={steps}
                      onUndo={undo}
                      cues={momentsLab ? momentsOf(allMoments, inst.song.videoId) : []}
                      onMove={(t) => {
                        // The verse lands at t: it follows the last part that begins by then, moved by what is left over.
                        const can = followable(parts1.parts);
                        const after = [...can].reverse().find((i) => parts1.parts[i + 1].start <= t + 0.5) ?? can[0];
                        if (after == null) return;
                        const nudge = Math.max(-30, Math.min(30, Math.round((t - parts1.parts[after + 1].first) * 100) / 100));
                        setPick((v) => ({ ...v, intro: false, after, nudge }));
                      }}
                    />
                  )}
                  <div className="mb-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1 block text-xs font-bold text-dim">Where the vocals go</span>
                      <div className="flex gap-1.5" role="radiogroup" aria-label="Where the vocals go">
                        <button role="radio" aria-checked={!plan.intro} onClick={() => setPick((v) => ({ ...v, intro: false, nudge: 0 }))} className={`h-10 flex-1 rounded-full text-[13px] font-bold transition ${!plan.intro ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                          After a part
                        </button>
                        <button role="radio" aria-checked={plan.intro} disabled={!hasIntro(parts1.parts)} title={hasIntro(parts1.parts) ? undefined : 'This song starts singing within eight seconds: there is no intro to sing over'} onClick={() => setPick((v) => ({ ...v, intro: true, nudge: 0 }))} className={`h-10 flex-1 rounded-full text-[13px] font-bold transition disabled:opacity-40 ${plan.intro ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                          Over the intro
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="mb-1 block text-xs font-bold text-dim">Fit to phrases{inst.bpm ? '' : ' (needs the tempo, which isn’t known)'}</span>
                      <div className="flex gap-1.5" role="radiogroup" aria-label="Fit the mix to phrases">
                        {([0, 8, 16] as const).map((n) => (
                          <button key={n} role="radio" aria-checked={pick.phrase === n} disabled={!inst.bpm && n > 0} onClick={() => setPick((v) => ({ ...v, phrase: n }))} className={`h-10 flex-1 rounded-full text-[13px] font-bold transition disabled:opacity-40 ${pick.phrase === n ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                            {n ? `${n} bars` : 'Off'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={`block min-w-0 ${plan.intro ? 'opacity-40' : ''}`}>
                      <span className="mb-1 block text-xs font-bold text-dim">The verse comes in after</span>
                      <select disabled={plan.intro} value={plan.intro ? followable(parts1.parts)[0] : plan.after} onChange={(e) => setPick((v) => ({ ...v, after: Number(e.target.value), nudge: 0 }))} className="w-full rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-semibold outline-none">
                        {followable(parts1.parts).map((i) => (
                          <option key={i} value={i} className="bg-raise">
                            {cap(partName(parts1.parts[i]))} of {inst.song!.title.slice(0, 28)} · at {fmtTime(parts1.parts[i].end)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block min-w-0">
                      <span className="mb-1 block text-xs font-bold text-dim">What is taken from {vocal.song.title.slice(0, 28)}</span>
                      <select value={plan.take} onChange={(e) => setPick((v) => ({ ...v, take: Number(e.target.value) }))} className="w-full rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-semibold outline-none">
                        {takeable(parts2.parts).map((i) => (
                          <option key={i} value={i} className="bg-raise">
                            {cap(partName(parts2.parts[i]))} · {fmtTime(parts2.parts[i].first)} to {fmtTime(parts2.parts[i].end)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <p className="mb-2 mt-4 text-xs font-bold text-dim">
                    Where its first word lands: <span className="font-mono text-fg">{fmtTime(plan.landAt)}</span>
                    {pick.nudge ? ` (moved ${pick.nudge > 0 ? '+' : ''}${pick.nudge.toFixed(2)}s)` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        [-1, '−1 beat'],
                        [-0.25, '−¼'],
                        [0.25, '+¼'],
                        [1, '+1 beat'],
                      ] as const
                    ).map(([n, label]) => (
                      <button key={label} onClick={() => setPick((v) => ({ ...v, nudge: Math.max(-30, Math.min(30, Math.round((v.nudge + n * beat) * 1000) / 1000)) }))} className="rounded-full bg-white/10 px-4 py-2 font-mono text-sm font-medium transition hover:bg-white/20">
                        {label}
                      </button>
                    ))}
                    <button onClick={() => setPick(NO_PICK)} className="rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-black transition hover:brightness-110">
                      Back to the usual place
                    </button>
                  </div>
                  <p className="mb-2 mt-4 text-xs font-bold text-dim">
                    If the beat jumps when the instrumental takes over, the upload starts a moment early or late. It now runs <span className="font-mono text-fg">{pick.offset === 0 ? 'level' : `${Math.abs(pick.offset).toFixed(2)}s ${pick.offset > 0 ? 'ahead' : 'behind'}`}</span>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        [-0.05, 'Beat 0.05s earlier'],
                        [0.05, 'Beat 0.05s later'],
                      ] as const
                    ).map(([n, label]) => (
                      <button key={label} onClick={() => setPick((v) => ({ ...v, offset: Math.max(-3, Math.min(3, Math.round((v.offset - n) * 100) / 100)) }))} className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/20">
                        {label}
                      </button>
                    ))}
                  </div>
                  <h4 className="mt-6 text-sm font-extrabold">Keys</h4>
                  <p className="mt-1 text-[13px] leading-relaxed text-dim" role="status">
                    {!keys.done || keys.pair !== `${inst.song.videoId}|${vocal.song.videoId}` ? (
                      'Working out the two keys…'
                    ) : keys.one == null || keys.two == null ? (
                      'The key of one of these songs couldn’t be worked out (it has no preview clip to measure).'
                    ) : (
                      <>
                        Beat: <b className="font-mono text-fg">{keyName(keys.one)}</b> · vocals: <b className="font-mono text-fg">{keyName(keys.two)}</b>.{' '}
                        <b className={keyGap === 2 ? 'text-amber' : 'text-lime'}>{keyGap === 0 ? 'The same key.' : keyGap === 1 ? 'Neighbours on the Camelot wheel: they mix.' : 'These keys clash.'}</b>
                        {keyGap === 2 ? ' The vocals will sound out of tune over this beat; Shuffle, with Key lock on, finds a pair that fits.' : ''}
                      </>
                    )}
                  </p>
                  <label className="mt-2 flex items-center justify-between gap-3 rounded-2xl bg-white/[0.06] px-4 py-3">
                    <span className="min-w-0">
                      <span className="block text-[14px] font-bold">Key lock</span>
                      <span className="block text-[12px] leading-snug text-dim">When Shuffle picks a pair for you, only songs whose keys mix are paired. (A page can’t change the pitch of YouTube’s players, so clashing keys can’t be shifted into tune; they are avoided instead.)</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={keyLock}
                      onChange={(e) => {
                        setKeyLock(e.target.checked);
                        localStorage.setItem('plee.remixy.keylock', e.target.checked ? '1' : '0');
                      }}
                      className="h-5 w-5 shrink-0 accent-[#c8f53a]"
                    />
                  </label>

                  <h4 className="mt-6 text-sm font-extrabold">Transition macro</h4>
                  <p className="mb-2 mt-1 text-[13px] leading-relaxed text-dim">How the song hands over to its instrumental and back, and how the vocals come in. A macro is made of levels and timing: YouTube’s players give a page their volume and nothing else, so filters and echoes can’t be put on them.</p>
                  <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Transition macro">
                    {[...MACROS, ...macros.mine].map((mc) => (
                      <button key={mc.name} role="radio" aria-checked={!draft && macro.name === mc.name} onClick={() => pickMacro(mc.name)} className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${!draft && macro.name === mc.name ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                        {mc.name}
                      </button>
                    ))}
                    {draft && <span className="shrink-0 rounded-full bg-lime px-3.5 py-2 text-[13px] font-bold text-black">Edited</span>}
                  </div>
                  <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
                    {(
                      [
                        ['fade', 'Hand-over', 0, 16, 0.5, (v: number) => (macro.curve === 'cut' ? 'a cut' : `${v} beats`)],
                        ['vocalIn', 'Vocals come up over', 0, 8, 0.25, (v: number) => (v ? `${v} beats` : 'at once')],
                        ['vocalOut', 'Vocals fade away over', 0, 8, 0.25, (v: number) => `${v} beats`],
                        ['duck', 'Beat under the vocals', 0, 0.6, 0.05, (v: number) => (v ? `${Math.round(v * 100)}% quieter` : 'full')],
                      ] as const
                    ).map(([field, label, min, max, step, show]) => (
                      <label key={field} className="block min-w-0">
                        <span className="mb-1 flex justify-between text-xs font-bold text-dim">
                          {label} <span className="font-mono text-fg">{show(macro[field])}</span>
                        </span>
                        <input type="range" min={min} max={max} step={step} value={macro[field]} disabled={field === 'fade' && macro.curve === 'cut'} onChange={(e) => setDraft({ ...macro, [field]: Number(e.target.value) })} className="range w-full disabled:opacity-40" style={{ ['--fill' as string]: `${((macro[field] - min) / (max - min)) * 100}%` }} />
                      </label>
                    ))}
                  </div>
                  <div className="mt-3 flex gap-1.5" role="radiogroup" aria-label="Shape of the hand-over">
                    {(
                      [
                        ['smooth', 'Even'],
                        ['linear', 'Dip'],
                        ['cut', 'Cut'],
                      ] as const
                    ).map(([id, label]) => (
                      <button key={id} role="radio" aria-checked={macro.curve === id} onClick={() => setDraft({ ...macro, curve: id })} className={`h-10 flex-1 rounded-full text-[13px] font-bold transition ${macro.curve === id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <label htmlFor="macro-name" className="sr-only">
                      Name for this macro
                    </label>
                    <input id="macro-name" value={macroName} onChange={(e) => setMacroName(e.target.value)} maxLength={24} placeholder="Save these as… (a name)" aria-invalid={!!macroError} aria-describedby={macroError ? 'macro-error' : undefined} className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
                    <button onClick={saveMacro} className="h-11 shrink-0 rounded-full bg-white px-4 text-sm font-extrabold text-black">
                      Save macro
                    </button>
                  </div>
                  {macroError && (
                    <p id="macro-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
                      {macroError}
                    </p>
                  )}
                  {macros.mine.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Your macros">
                      {macros.mine.map((mc) => (
                        <li key={mc.name} className="flex items-center rounded-full bg-white/10 pl-3.5 text-[13px] font-bold">
                          {mc.name}
                          <button onClick={() => keepMacros({ mine: macros.mine.filter((x) => x.name !== mc.name), use: macros.use === mc.name ? MACROS[0].name : macros.use })} aria-label={`Delete the macro ${mc.name}`} className="grid h-9 w-9 place-items-center rounded-full text-dim hover:text-fg">
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {(parts1.from === 'length' || parts2.from === 'length') && (
                    <p className="mt-4 text-[13px] font-semibold leading-snug text-amber">
                      {parts1.from === 'length' && parts2.from === 'length' ? 'Neither song has' : `${(parts1.from === 'length' ? inst.song : vocal.song).title} has no`} synced lyrics to read the verses and hooks from, so where{' '}
                      {parts1.from === 'length' && parts2.from === 'length' ? 'their' : 'its'} parts begin is a guess from the length. Use the two lists and the buttons above to set it by ear.
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1 text-[13px] text-dim">{mashStatus?.text || 'Choose a song on each wheel: the lower one plays as it is, and a verse of the upper one is dropped into it.'}</p>
              )}
            </section>
          )}

          {!mashing && (
          <section>
            <h3 className="text-sm font-extrabold">Where the verse lands</h3>
            <p className="mb-3 text-[13px] text-dim">
              First verse at <span className="font-mono text-fg">{fmtTime(instAnchor)}</span> of the beat. {startsAt >= 0 ? `The vocal upload starts ${startsAt.toFixed(1)}s after the beat.` : `The vocal upload skips its first ${(-startsAt * rate).toFixed(1)}s.`}
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  [-1, '−1 beat'],
                  [-0.25, '−¼'],
                  [0.25, '+¼'],
                  [1, '+1 beat'],
                ] as const
              ).map(([n, label]) => (
                <button
                  key={label}
                  disabled={!both}
                  onClick={() => {
                    keepAnchors.current = true;
                    setInstAnchor((v) => Math.max(0, Math.round((v + n * beat) * 1000) / 1000));
                  }}
                  className="rounded-full bg-white/10 px-4 py-2 font-mono text-sm font-medium transition hover:bg-white/20 disabled:opacity-40"
                >
                  {label}
                </button>
              ))}
              <button
                disabled={!both}
                onClick={() => {
                  keepAnchors.current = false;
                  setInstAnchor(iStart ?? 0);
                  setVocalAnchor(vStart ?? 0);
                }}
                className="rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-black transition hover:brightness-110 disabled:opacity-40"
              >
                Snap verse to the beat
              </button>
            </div>
          </section>
          )}

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold">Tempo sync</h3>
              <button role="switch" aria-checked={sync} aria-label="Tempo sync" onClick={() => setSync((v) => !v)} className={`relative h-7 w-12 shrink-0 rounded-full transition ${sync ? 'bg-accent' : 'bg-white/25'}`}>
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-[#fff] transition-all ${sync ? 'left-6' : 'left-1'}`} />
              </button>
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-dim">
              {!inst.bpm || !vocal.bpm ? (
                both ? (
                  'One of these songs has no tempo on record, so the vocals play at their own speed.'
                ) : (
                  'Shows how well the two tempos match once both songs are chosen.'
                )
              ) : !match?.ok ? (
                <span className="text-amber">
                  {foldBpm(inst.bpm).toFixed(1)} and {foldBpm(vocal.bpm).toFixed(1)} BPM are too far apart to sync, so the vocals will wander off the beat.
                </span>
              ) : (
                <>
                  Beat <span className="font-mono text-fg">{foldBpm(inst.bpm).toFixed(1)}</span>, vocals <span className="font-mono text-fg">{foldBpm(vocal.bpm).toFixed(1)}</span> BPM
                  {sync ? (
                    <>
                      {' '}
                      → vocals at <span className="font-mono text-fg">×{match.rate.toFixed(2)}</span>, leaving <span className={`font-mono ${match.residual > 0.012 ? 'text-amber' : 'text-lime'}`}>{(match.residual * 100).toFixed(1)}%</span>.{' '}
                      {match.residual > 0.012 ? 'YouTube only allows 5% speed steps, so this pair will slowly drift; nudge when it does.' : 'That is tight enough to hold for a full song.'}
                    </>
                  ) : (
                    '. Sync is off, so the vocals play at their own speed.'
                  )}
                </>
              )}
            </p>
          </section>

          {(vocal.stems.length > 0 || inst.stems.length > 0) && (
            <section className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['vocal', vocal, 'Acapella upload in use'],
                  ['inst', inst, 'Instrumental upload in use'],
                ] as const
              ).map(([which, side, label]) =>
                side.stems.length ? (
                  <label key={which} className="block min-w-0">
                    <span className="mb-1 block text-xs font-bold text-dim">{label}</span>
                    <select value={side.stemIdx} onChange={(e) => (which === 'inst' ? setInst : setVocal)((s) => ({ ...s, stemIdx: Number(e.target.value) }))} className="w-full rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-semibold outline-none">
                      {side.stems.map((c, i) => (
                        <option key={c.videoId} value={i} className="bg-raise">
                          {c.title.slice(0, 60)} · {fmtTime(c.duration)}
                          {c.durationDelta != null && c.durationDelta > 3 ? ` (${c.durationDelta}s off)` : ''}
                        </option>
                      ))}
                    </select>
                    {side.stems[side.stemIdx]?.durationDelta != null && side.stems[side.stemIdx].durationDelta! > 3 && <span className="mt-1 block text-[12px] font-semibold text-amber">This upload is {side.stems[side.stemIdx].durationDelta}s different from the original, so the alignment is an estimate.</span>}
                  </label>
                ) : null,
              )}
            </section>
          )}

          <section>
            <h3 className="mb-2 text-sm font-extrabold">Save this {mashing ? 'mashup' : 'remix'}</h3>
            {user ? (
              <form onSubmit={save} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <label htmlFor="rx-title" className="sr-only">
                  Remix name
                </label>
                <input
                  id="rx-title"
                  value={title}
                  maxLength={120}
                  onChange={(e) => setTitle(e.target.value)}
                  aria-invalid={!!saveError}
                  aria-describedby={saveError ? 'rx-save-error' : undefined}
                  placeholder={inst.song && vocal.song ? (mashing ? `${inst.song.title} with a verse of ${vocal.song.title}` : `${vocal.song.title} over ${inst.song.title}`) : 'Name your remix'}
                  className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]"
                />
                <label className="flex shrink-0 items-center gap-2 text-sm font-semibold text-dim">
                  <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" /> Share with everyone
                </label>
                <button type="submit" disabled={saving} className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-extrabold text-white disabled:opacity-60">
                  {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} Save
                </button>
              </form>
            ) : (
              <p className="text-sm text-dim">
                <Link to="/login" className="font-bold text-fg underline">
                  Sign in
                </Link>{' '}
                to save remixes. The paper-plane button shares a link without an account.
              </p>
            )}
            {saveError && (
              <p id="rx-save-error" className="mt-2 text-sm font-semibold text-amber" role="alert">
                {saveError}
              </p>
            )}
          </section>

          <section aria-labelledby="rx-half">
            <h3 id="rx-half" className="mb-1 text-[15px] font-extrabold">
              Change one half
            </h3>
            <p className="mb-2.5 text-[13px] leading-snug text-dim">Keep the beat and find other vocals that fit it, or keep the vocals and find them another beat. (Shuffle, on the main screen, changes both.)</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => {
                  setSheet(null);
                  void findPair('inst');
                }}
                disabled={finding || !playerReady || !inst.song}
                className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-40"
              >
                <Shuffle className="h-4 w-4" /> New vocals for this beat
              </button>
              <button
                onClick={() => {
                  setSheet(null);
                  void findPair('vocal');
                }}
                disabled={finding || !playerReady || !vocal.song}
                className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-40"
              >
                <Shuffle className="h-4 w-4" /> New beat for these vocals
              </button>
            </div>
          </section>

          {recent.length > 0 && (
            <section aria-labelledby="rx-recent">
              <h3 id="rx-recent" className="mb-2 text-[15px] font-extrabold">
                Recent pairs
              </h3>
              <ul className="space-y-1.5">
                {recent.map((p) => (
                  <li key={`${p.v.videoId}|${p.b.videoId}`} className="flex items-center gap-2 rounded-2xl bg-white/[0.06] p-1.5 pl-2">
                    <button onClick={() => loadPair(p)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-label={`Load the vocals of ${p.v.title} over the beat of ${p.b.title}`}>
                      <span className="flex shrink-0 -space-x-3">
                        {[p.v, p.b].map((t, i) => (
                          <span key={i} className="h-10 w-10 overflow-hidden rounded-lg bg-raise ring-2 ring-black/40">
                            {t.thumb && <img src={sizedThumb(t.thumb, 120)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
                          </span>
                        ))}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-bold">
                          {p.v.title} × {p.b.title}
                        </span>
                        <span className="block truncate text-[12px] text-dim">
                          {p.v.artist} over {p.b.artist}
                        </span>
                      </span>
                    </button>
                    <button onClick={() => forget(p)} aria-label={`Forget ${p.v.title} × ${p.b.title}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-dim transition hover:bg-white/10 hover:text-fg">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {user && <RemixList title="Your remixes" scope="mine" mine onLoad={(j) => void loadJam(j)} refreshKey={saved} />}
          <RemixList title="Shared by others" scope="community" onLoad={(j) => void loadJam(j)} refreshKey={saved} />

          <p className="text-xs leading-relaxed text-faint">
            How this works: the vocals and the beat are fan-made acapella and instrumental uploads found on YouTube, so quality varies and some songs have none. Tempos come from Deezer or a measured preview clip, and the
            intro is measured from each song’s synced lyrics. Nothing is separated or re-rendered: two YouTube players are kept in step. A mashup adds a third player for the song as it is, and reads where each song’s verses and hooks are from its synced lyrics: the lines that come back are
            the hook. The switch to the instrumental is a quick crossfade between two players, so a small bump can be heard there. The layout follows remixy.app, which is a separate service with its own songs.
          </p>
        </div>
      </Sheet>
    </div>
  );
}

/**
 * Verse Switch: the song's timeline, with the stretch the verse is sung over marked on it. Drag the handle (or use
 * the arrow keys, a beat at a time) to move where the verse starts; Undo takes back the last move. Moments marked
 * in the song are offered as cue points.
 */
function VerseSwitch({ parts, dur, plan, beat, steps, onUndo, cues, onMove }: { parts: Part[]; dur: number; plan: MashPlan; beat: number; steps: number; onUndo: () => void; cues: { id: string; t: number; label: string }[]; onMove: (t: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  if (!(dur > 0)) return null;
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / dur) * 100))}%`;
  const at = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(dur - 4, ((x - r.left) / r.width) * dur));
  };
  const shown = drag ?? plan.landAt;
  return (
    <div className="mb-4 rounded-2xl bg-white/[0.06] p-3.5" data-verse-switch>
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-xs font-bold text-dim">
          Verse Switch: drag where the verse starts · <span className="font-mono text-fg">{fmtTime(shown)}.{Math.floor((shown % 1) * 10)}</span>
        </p>
        <button onClick={onUndo} disabled={!steps} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20 disabled:opacity-40" aria-label={steps ? `Undo the last change (${steps} to undo)` : 'Nothing to undo'}>
          <Undo2 className="h-4 w-4" /> Undo
        </button>
      </div>
      <div
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label="Where the verse starts in the song"
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={fmtTime(shown)}
        className="relative h-12 cursor-ew-resize touch-none select-none overflow-hidden rounded-xl bg-black/40 outline-none focus-visible:ring-2 focus-visible:ring-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(at(e.clientX));
        }}
        onPointerMove={(e) => drag != null && setDrag(at(e.clientX))}
        onPointerUp={(e) => {
          if (drag == null) return;
          onMove(at(e.clientX));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          onMove(Math.max(0, Math.min(dur - 4, plan.landAt + step * beat * (e.shiftKey ? 4 : 1))));
        }}
      >
        {parts.map((p, i) => (
          <span key={i} className={`absolute inset-y-0 border-l border-white/15 ${p.kind === 'hook' ? 'bg-white/[0.09]' : ''}`} style={{ left: pct(p.start), width: pct(p.end - p.start) }}>
            <span className="absolute left-1 top-0.5 truncate text-[9px] font-extrabold uppercase tracking-wide text-white/45">{p.kind === 'intro' || p.kind === 'outro' ? p.kind : `${p.kind[0]}${p.n}`}</span>
          </span>
        ))}
        {/* The stretch the verse is sung over. */}
        {drag == null && <span className="absolute inset-y-0 bg-lime/30" style={{ left: pct(plan.cutIn), width: pct(plan.cutOut - plan.cutIn) }} />}
        {cues.map((c) => (
          <span key={c.id} className="absolute bottom-0 h-2.5 w-0.5 bg-amber" style={{ left: pct(c.t) }} />
        ))}
        <span className="absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-lime shadow-[0_0_0_3px_rgb(0_0_0/0.35)]" style={{ left: pct(shown) }} />
      </div>
      <p className="mt-1.5 flex justify-between font-mono text-[11px] text-dim">
        <span>0:00</span>
        <span>{fmtTime(dur)}</span>
      </p>
      {cues.length > 0 && (
        <div className="mt-2">
          <p className="mb-1.5 text-xs font-bold text-dim">Cue points from your moments</p>
          <div className="flex flex-wrap gap-2">
            {cues.map((c) => (
              <button key={c.id} onClick={() => onMove(c.t)} className="h-9 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
                <span className="font-mono text-amber">{fmtTime(c.t)}</span> {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
