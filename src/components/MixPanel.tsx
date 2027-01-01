import { useEffect, useState } from 'react';
import { Blend, BookmarkPlus, Sparkles, Telescope, Waves, Wand2 } from 'lucide-react';
import { engine, KIND_LABEL, useEngine, usePosition, type Plan } from '../lib/engine';
import { settings, toast, useStore, type TransitionMode } from '../lib/store';
import { onInfo, peekInfo } from '../lib/trackinfo';
import { foldBpm, keyName } from '../lib/bpm';
import { api } from '../lib/api';
import { library, refreshPlaylists } from '../lib/library';
import { fmtTime, type Track } from '../lib/types';
import { Spinner } from './ui';

/* eslint-disable react-refresh/only-export-components */

export const MODES: { id: TransitionMode; name: string; blurb: string; icon: typeof Blend }[] = [
  { id: 'smartmix', name: 'Smart Mix', blurb: 'Plays the best part of each song and mixes into the next at the end of a phrase', icon: Sparkles },
  { id: 'crossfade', name: 'AutoCrossfade', blurb: 'Whole songs, with an equal-power fade from one into the next', icon: Blend },
  { id: 'off', name: 'Off', blurb: 'Songs play back to back', icon: Waves },
];

const LENGTHS: [25 | 35 | 50 | 100, string][] = [
  [25, '25%'],
  [35, '35%'],
  [50, '50%'],
  [100, 'Whole'],
];

/** Start a Smart Mix of a list of songs: the button for playlist, album and mix pages. */
export function SmartMixButton({ tracks, className }: { tracks: Track[]; className: string }) {
  return (
    <button onClick={() => engine.smartMix(tracks)} disabled={tracks.length < 2} className={className} title="Shortens each song to its best part, puts them in an order that flows, and mixes them together">
      <Sparkles className="h-[18px] w-[18px]" /> Smart Mix
    </button>
  );
}

export function ModePicker() {
  const mode = useStore(settings, (s) => s.transition);
  const xf = useStore(settings, (s) => s.crossfadeSec);
  const pct = useStore(settings, (s) => s.mixLength);
  const beat = useStore(settings, (s) => s.mixBeatmatch);
  return (
    <div>
      <div className="grid gap-2" role="radiogroup" aria-label="Transition between songs">
        {MODES.map((m) => {
          const on = mode === m.id;
          return (
            <button
              key={m.id}
              role="radio"
              aria-checked={on}
              onClick={() => settings.set({ transition: m.id })}
              className={`flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition ${on ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.14]'}`}
            >
              <m.icon className={`h-5 w-5 shrink-0 ${on ? 'text-accent' : 'text-white/70'}`} />
              <span className="min-w-0">
                <span className="block text-[15px] font-extrabold leading-tight">{m.name}</span>
                <span className={`block text-[13px] leading-snug ${on ? 'text-black/65' : 'text-white/60'}`}>{m.blurb}</span>
              </span>
            </button>
          );
        })}
      </div>
      {mode === 'smartmix' && (
        <div className="mt-4">
          <p className="mb-1.5 flex items-center justify-between text-sm font-bold">
            Song length <span className="font-mono text-white/70">{pct === 100 ? 'Long outros trimmed' : `Best ${pct}% of each song`}</span>
          </p>
          <div className="segmented" role="radiogroup" aria-label="How much of each song Smart Mix plays">
            {LENGTHS.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={pct === v} onClick={() => settings.set({ mixLength: v })}>
                {label}
              </button>
            ))}
          </div>
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-white/[0.08] px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-bold">Beatmatch</span>
              <span className="block text-[12px] leading-snug text-white/60">When two songs are within 8% in tempo, the next one comes in at this one’s tempo, then eases back to its own</span>
            </span>
            <input type="checkbox" role="switch" checked={beat} onChange={(e) => settings.set({ mixBeatmatch: e.target.checked })} className="h-5 w-5 shrink-0 accent-[var(--color-accent)]" aria-label="Beatmatch" />
          </label>
        </div>
      )}
      {mode !== 'off' && (
        <label className="mt-4 block">
          <span className="flex items-center justify-between text-sm font-bold">
            {mode === 'smartmix' ? 'Mix length' : 'Crossfade length'}{' '}
            <span className="font-mono text-white/70">{mode === 'smartmix' ? `${Math.min(12, Math.max(2, xf))}s` : xf === 0 ? 'Gapless · no fade' : `${xf}s`}</span>
          </span>
          <input
            type="range"
            className="bar thumb"
            min={mode === 'smartmix' ? 2 : 0}
            max={12}
            step={1}
            value={mode === 'smartmix' ? Math.max(2, xf) : xf}
            style={{ ['--fill' as string]: `${(((mode === 'smartmix' ? Math.max(2, xf) : xf) - (mode === 'smartmix' ? 2 : 0)) / (mode === 'smartmix' ? 10 : 12)) * 100}%` }}
            onChange={(e) => settings.set({ crossfadeSec: Number(e.target.value) })}
          />
        </label>
      )}
    </div>
  );
}

function useInfoTick() {
  const [, setN] = useState(0);
  useEffect(() => onInfo(() => setN((n) => n + 1)), []);
}

function Tempo({ videoId, label, title }: { videoId?: string; label: string; title?: string }) {
  const info = videoId ? peekInfo(videoId) : undefined;
  return (
    <div className="min-w-0 flex-1 rounded-2xl bg-white/[0.08] p-3">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/55">{label}</p>
      <p className="truncate text-sm font-bold">{title || '—'}</p>
      <p className="mt-1 font-mono text-2xl font-medium leading-none">
        {info?.bpm ? foldBpm(info.bpm).toFixed(1) : info ? '—' : '…'}
        <span className="ml-1 text-xs text-white/55">BPM</span>
      </p>
      <p className="mt-1 truncate text-[11px] font-semibold text-white/55">
        {!videoId ? 'Nothing queued' : !info ? 'Reading…' : info.source === 'deezer' ? 'Published tempo (Deezer)' : info.source === 'measured' ? 'Measured from a preview clip' : 'No tempo available'}
      </p>
      {info?.key != null && (
        <p className="mt-1 truncate font-mono text-[12px] font-medium text-white/75" title="Estimated from a preview clip. The number and letter are the key’s place on the Camelot wheel">
          Key {keyName(info.key)}
        </p>
      )}
    </div>
  );
}

/** A to-scale picture of the song: the part that is played, and where the next one comes in. */
function PlanStrip({ plan, duration, pos }: { plan: Plan; duration: number; pos: number }) {
  const x = (t: number) => `${Math.min(100, Math.max(0, (t / duration) * 100))}%`;
  const from = plan.window?.start ?? 0;
  const to = plan.startAt + plan.length;
  return (
    <div className="mt-3" aria-hidden>
      <div className="relative h-6 overflow-hidden rounded-lg bg-white/[0.07]">
        <div className="absolute inset-y-0 rounded-lg bg-white/35" style={{ left: x(from), width: `calc(${x(to)} - ${x(from)})` }} />
        <div className="absolute inset-y-0 rounded-r-lg bg-gradient-to-r from-accent/20 to-accent" style={{ left: x(plan.startAt), width: `calc(${x(to)} - ${x(plan.startAt)})` }} />
        <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: x(pos) }} />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[11px] text-white/55">
        <span>{fmtTime(from)}</span>
        <span>
          mix {fmtTime(plan.startAt)} – {fmtTime(to)}
        </span>
        <span>{fmtTime(duration)}</span>
      </div>
    </div>
  );
}

const tool = 'flex items-center justify-center gap-2 rounded-2xl bg-white/[0.08] px-3 py-3 text-[13px] font-bold transition hover:bg-white/[0.15] disabled:opacity-45';

/** What Smart Mix can do to the queue: put it in order, grow it, keep it. */
function MixTools() {
  const ordering = useEngine((s) => s.ordering);
  const queue = useEngine((s) => s.queue);
  const index = useEngine((s) => s.index);
  const userId = useStore(library, (s) => s.userId);
  const [growing, setGrowing] = useState(false);
  const [saving, setSaving] = useState(false);
  const waiting = queue.length - index - 1;

  const grow = async () => {
    setGrowing(true);
    try {
      const n = await engine.expand();
      toast(n ? `Added ${n} similar ${n === 1 ? 'song' : 'songs'} to the queue` : 'No new similar songs were found', n ? 'ok' : undefined);
    } catch (err) {
      toast(`Couldn’t find similar songs: ${(err as Error).message}`, 'error');
    } finally {
      setGrowing(false);
    }
  };
  const save = async () => {
    if (!userId) return toast('Sign in to save this mix as a playlist');
    setSaving(true);
    try {
      const title = `Smart Mix · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
      await api('/api/playlists', { method: 'POST', body: { title, description: 'A Smart Mix, in the order it was played', tracks: queue.slice(0, 500) } });
      await refreshPlaylists();
      toast(`Saved “${title}” to your playlists`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-3 gap-2">
      <button onClick={() => void engine.optimizeOrder(true)} disabled={ordering || waiting < 3} className={tool} title="Puts the songs that are waiting in an order that flows by tempo. Press again for a different order">
        {ordering ? <Spinner className="h-4 w-4" /> : <Wand2 className="h-4 w-4 shrink-0" />} {ordering ? 'Ordering…' : 'Mix order'}
      </button>
      <button onClick={() => void grow()} disabled={growing || !queue.length} className={tool} title="Adds songs similar to what is queued">
        {growing ? <Spinner className="h-4 w-4" /> : <Telescope className="h-4 w-4 shrink-0" />} Discover
      </button>
      <button onClick={() => void save()} disabled={saving || !queue.length} className={tool} title="Saves the queue, in this order, as a playlist">
        {saving ? <Spinner className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4 shrink-0" />} Save mix
      </button>
    </div>
  );
}

export default function MixPanel() {
  useInfoTick();
  const plan = useEngine((s) => s.plan);
  const transition = useEngine((s) => s.transition);
  const current = useEngine((s) => s.current);
  const duration = useEngine((s) => s.duration);
  const queue = useEngine((s) => s.queue);
  const index = useEngine((s) => s.index);
  const mode = useStore(settings, (s) => s.transition);
  const pos = usePosition(2);
  const next = queue[index + 1] ?? engine.peekNext();
  const wait = plan ? plan.startAt - pos : 0;

  return (
    <div className="space-y-5 pb-6">
      <section className="rounded-3xl bg-black/30 p-4">
        {transition ? (
          <>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-accent">Mixing now</p>
            <h3 className="font-display text-2xl font-extrabold tracking-tight">{KIND_LABEL[transition.kind]}</h3>
            <p className="mt-1 text-sm font-semibold text-white/75">
              {transition.from.title} → {transition.to.title}
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-accent" style={{ width: `${transition.progress * 100}%` }} />
            </div>
          </>
        ) : plan ? (
          <>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/55">{`Coming up ${wait > 0 ? `in ${fmtTime(wait)}` : 'now'}`}</p>
            <h3 className="font-display text-2xl font-extrabold tracking-tight">{KIND_LABEL[plan.kind]}</h3>
            <p className="mt-1 text-sm font-semibold leading-snug text-white/75">{plan.reason}</p>
            {plan.fallbackFrom && <p className="mt-1 text-[13px] font-semibold text-amber">You asked for {KIND_LABEL[plan.fallbackFrom]}; this pair of songs can’t use it.</p>}
            {duration > 0 && <PlanStrip plan={plan} duration={duration} pos={pos} />}
          </>
        ) : (
          <>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/55">Coming up</p>
            <h3 className="font-display text-2xl font-extrabold tracking-tight">{mode === 'off' ? 'Transitions are off' : next ? 'Working it out…' : 'Nothing queued'}</h3>
            <p className="mt-1 text-sm font-semibold text-white/65">
              {mode === 'off' ? 'Pick a mode below to blend songs together.' : next ? 'A plan appears once the song is playing.' : 'Add another song and a transition will be planned.'}
            </p>
          </>
        )}
      </section>

      <MixTools />

      <div className="flex gap-2">
        <Tempo videoId={current?.videoId} label="This song" title={current?.title} />
        <Tempo videoId={next?.videoId} label="Next song" title={next?.title} />
      </div>

      <ModePicker />

      <p className="text-xs font-medium leading-relaxed text-white/55">
        How this works: a song’s best part is placed around its hook, the first time its most repeated lyric line is sung, and songs are left and entered at the ends of lyric lines. Songs without synced
        lyrics skip the opening and play the same share from there. Song order goes by tempo and key: tempo comes from Deezer or is measured from a 30-second preview clip, and the key is estimated from that clip. Beatmatching lines up tempos, not the beats themselves. A song you pick yourself plays from the
        top; move past the mix point and it plays to the end.
      </p>
    </div>
  );
}
