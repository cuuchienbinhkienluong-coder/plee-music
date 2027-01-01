import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark, Play, Radar, Square, Trash2 } from 'lucide-react';
import { cat, qs } from '../lib/api';
import { foldBpm, keyDistance, keyName, tempoMatch } from '../lib/bpm';
import { engine, useEngine } from '../lib/engine';
import { MOMENT_LABELS, addMoment, moments, momentsOf, removeMoment } from '../lib/moments';
import { resolveMedia, sourceOf } from '../lib/sources';
import { toast, ui, useStore } from '../lib/store';
import { getTempo } from '../lib/trackinfo';
import { fmtTime, sizedThumb, type Track } from '../lib/types';
import { Spinner } from './ui';

/* ------------------------------------ Remix Radar ------------------------------------ */

interface Blip {
  track: Track;
  bpm: number;
  key: number | null;
  /** The speed the song would be played at to sit on this one's tempo, and how far apart the keys are (0 same, 1 mixes, 2 clashes, null unknown). */
  rate: number;
  gap: number | null;
  score: number;
}

/** The hand-over being heard: the other song's audio, and how to stop it. */
let hearing: { el: HTMLAudioElement; timers: number[] } | null = null;
function stopHearing() {
  if (!hearing) return;
  hearing.timers.forEach((t) => clearTimeout(t));
  hearing.el.pause();
  hearing.el.removeAttribute('src');
  hearing = null;
  engine.duckTo(1, 600);
}

/**
 * Hear the hand-over: the other song comes in from its start, at the speed that puts it on this song's tempo, while
 * this one is turned down under it over four seconds; six seconds later it fades away and this song comes back.
 */
async function hear(b: Blip, done: () => void) {
  stopHearing();
  const media = await resolveMedia(b.track.videoId);
  const el = new Audio(media.url);
  el.preservesPitch = true;
  el.playbackRate = b.rate;
  el.volume = 0;
  const top = engine.getState().volume;
  const timers: number[] = [];
  hearing = { el, timers };
  await el.play();
  const fade = (to: number, ms: number) => {
    const from = el.volume;
    const t0 = performance.now();
    const id = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / ms);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * p));
      if (p >= 1) clearInterval(id);
    }, 40);
    timers.push(id);
  };
  fade(top, 4000);
  engine.duckTo(0.12, 4000);
  timers.push(window.setTimeout(() => (fade(0, 2000), engine.duckTo(1, 2000)), 10000));
  timers.push(
    window.setTimeout(() => {
      if (hearing?.el === el) stopHearing();
      done();
    }, 12200),
  );
}

/** Remix Radar: songs whose tempo and key fit the one that is playing. */
export function RemixRadar() {
  const track = useEngine((s) => s.current);
  const [state, setState] = useState<{ id: string; mine: { bpm: number | null; key: number | null } | null; blips: Blip[]; busy: boolean; note: string }>({ id: '', mine: null, blips: [], busy: false, note: '' });
  const [playing, setPlaying] = useState('');
  useEffect(() => () => stopHearing(), []);
  useEffect(() => {
    stopHearing();
    setPlaying('');
  }, [track?.videoId]);

  const scan = async () => {
    if (!track) return;
    const id = track.videoId;
    setState({ id, mine: null, blips: [], busy: true, note: '' });
    try {
      const mine = await getTempo(track, true);
      if (!mine.bpm) return setState({ id, mine, blips: [], busy: false, note: 'This song has no tempo on record, so there is nothing to match others against.' });
      // Songs to try: the ones that go with this song, and what is waiting in the queue.
      const st = engine.getState();
      const seen = new Set([id]);
      const pool = [...((await cat.next(track).catch(() => null))?.tracks || []), ...st.queue.slice(st.index + 1, st.index + 9)].filter((t) => t.videoId && !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 14);
      const tempos = await Promise.all(pool.map((t) => getTempo(t, true).catch(() => null)));
      if (engine.getState().current?.videoId !== id) return;
      const blips: Blip[] = [];
      pool.forEach((t, i) => {
        const bpm = tempos[i]?.bpm;
        if (!bpm) return;
        const m = tempoMatch(foldBpm(mine.bpm as number), foldBpm(bpm));
        if (!m.ok) return;
        const key = tempos[i]?.key ?? null;
        const gap = mine.key != null && key != null ? keyDistance(mine.key, key) : null;
        blips.push({ track: t, bpm, key, rate: m.rate, gap, score: (gap ?? 1.5) * 10 + Math.abs(m.rate - 1) * 100 + m.residual * 100 });
      });
      blips.sort((a, b) => a.score - b.score);
      setState({ id, mine, blips: blips.slice(0, 6), busy: false, note: blips.length ? '' : `None of the ${pool.length} songs tried sits within 10% of this tempo. Add songs to the queue and scan again.` });
    } catch (err) {
      setState({ id, mine: null, blips: [], busy: false, note: `The scan failed: ${(err as Error).message}` });
    }
  };

  if (!track) return null;
  const fresh = state.id === track.videoId;
  const verdict = (g: number | null) => (g === 0 ? 'same key' : g === 1 ? 'keys mix' : g === 2 ? 'keys clash' : 'key unknown');
  return (
    <section className="rounded-3xl bg-black/30 p-4" aria-label="Remix Radar">
      <div className="flex items-center gap-3">
        <Radar className="h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-extrabold">Remix Radar</h3>
          <p className="truncate text-[12px] text-white/60">
            {fresh && state.mine?.bpm ? `This song: ${foldBpm(state.mine.bpm).toFixed(0)} BPM${state.mine.key != null ? ` · ${keyName(state.mine.key)}` : ''}` : 'Songs whose tempo and key fit this one'}
          </p>
        </div>
        <button onClick={() => void scan()} disabled={state.busy} className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-extrabold text-black disabled:opacity-60">
          {state.busy && <Spinner className="h-4 w-4" />} {fresh && state.blips.length ? 'Scan again' : 'Scan'}
        </button>
      </div>
      {state.busy && <p className="mt-3 text-[13px] text-white/60" role="status">Reading the tempo and key of the songs that go with this one. The key takes a short clip of each, so this can take half a minute…</p>}
      {fresh && state.note && <p className="mt-3 text-[13px] font-semibold text-amber" role="status">{state.note}</p>}
      {fresh && state.blips.length > 0 && (
        <ul className="mt-3 space-y-2">
          {state.blips.map((b) => {
            const canHear = sourceOf(b.track.videoId) === 'ak';
            const on = playing === b.track.videoId;
            return (
              <li key={b.track.videoId} className="rounded-2xl bg-white/[0.06] p-2.5">
                <div className="flex items-center gap-3">
                  {b.track.thumb ? <img referrerPolicy="no-referrer" src={sizedThumb(b.track.thumb, 120)} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" /> : <span className="h-11 w-11 shrink-0 rounded-xl bg-white/10" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold">{b.track.title}</p>
                    <p className="truncate text-[12px] text-white/60">{b.track.artist}</p>
                  </div>
                </div>
                <p className="mt-2 text-[12px] font-semibold">
                  <span className="font-mono">{foldBpm(b.bpm).toFixed(0)} BPM</span>
                  {b.rate !== 1 ? ` (played at ×${b.rate.toFixed(2)})` : ''} · {b.key != null ? `${keyName(b.key)} · ` : ''}
                  <span className={b.gap === 2 ? 'text-amber' : b.gap == null ? 'text-white/60' : 'text-lime'}>{verdict(b.gap)}</span>
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    disabled={!canHear}
                    title={canHear ? undefined : 'Only songs that play as files can be heard this way'}
                    onClick={() => {
                      if (on) return stopHearing(), setPlaying('');
                      if (!engine.getState().playing) engine.toggle();
                      setPlaying(b.track.videoId);
                      hear(b, () => setPlaying((p) => (p === b.track.videoId ? '' : p))).catch((err: Error) => (setPlaying(''), stopHearing(), toast(`It couldn’t be played: ${err.message}`, 'error')));
                    }}
                    className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-full text-[13px] font-bold transition disabled:opacity-40 ${on ? 'bg-lime text-black' : 'bg-white/10 hover:bg-white/20'}`}
                  >
                    {on ? <Square className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="h-3.5 w-3.5" fill="currentColor" />} {on ? 'Stop' : 'Hear the hand-over'}
                  </button>
                  <Link
                    to={`/remixy?${qs({ b: track.videoId, bt: track.title, ba: track.artist, bd: track.duration || undefined, bth: track.thumb, v: b.track.videoId, vt: b.track.title, va: b.track.artist, vd: b.track.duration || undefined, vth: b.track.thumb, m: 1 })}`}
                    onClick={() => (stopHearing(), ui.set({ np: false }))}
                    className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-white/10 text-[13px] font-bold transition hover:bg-white/20"
                  >
                    Make the mashup <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------ Song moments ------------------------------------ */

/** Mark moments in the song that is playing, and go back to them. */
export function MomentsCard() {
  const track = useEngine((s) => s.current);
  const all = useStore(moments, (s) => s.list);
  const [own, setOwn] = useState('');
  const [error, setError] = useState('');
  if (!track) return null;
  const mine = momentsOf(all, track.videoId);
  const mark = (label: string) => {
    const m = addMoment(engine.lookupTrack() || track, engine.now(), label);
    if (m) toast(`Marked “${m.label}” at ${fmtTime(m.t)}`, 'ok');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!own.trim()) return setError('Type a name for the moment first.');
    setError('');
    mark(own);
    setOwn('');
  };
  return (
    <section className="rounded-3xl bg-black/30 p-4" aria-label="Song moments">
      <h3 className="flex items-center gap-2 text-[15px] font-extrabold">
        <Bookmark className="h-5 w-5" /> Moments
      </h3>
      <p className="mb-2.5 mt-0.5 text-[12px] text-white/60">Mark where the song is right now. Remixy offers these as cue points.</p>
      <div className="flex flex-wrap gap-2">
        {MOMENT_LABELS.map((l) => (
          <button key={l} onClick={() => mark(l)} className="h-9 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20">
            {l}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate className="mt-2.5 flex gap-2">
        <label htmlFor="moment-own" className="sr-only">
          A name of your own for this moment
        </label>
        <input id="moment-own" value={own} onChange={(e) => setOwn(e.target.value)} maxLength={40} placeholder="Or name it yourself" aria-invalid={!!error} aria-describedby={error ? 'moment-error' : undefined} className="h-10 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm font-semibold outline-none placeholder:text-white/45 focus:bg-white/15" />
        <button type="submit" className="h-10 shrink-0 rounded-full bg-white px-4 text-[13px] font-extrabold text-black">
          Mark
        </button>
      </form>
      {error && (
        <p id="moment-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="mt-3 divide-y divide-white/[0.07]">
          {mine.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <button onClick={() => engine.seek(m.t)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left" aria-label={`Go to ${m.label} at ${fmtTime(m.t)}`}>
                <span className="w-11 shrink-0 font-mono text-[13px] font-bold text-lime">{fmtTime(m.t)}</span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{m.label}</span>
              </button>
              <button onClick={() => removeMoment(m.id)} aria-label={`Delete the moment ${m.label} at ${fmtTime(m.t)}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/50 hover:text-white">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
