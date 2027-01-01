import { useState, type FormEvent } from 'react';
import { ExternalLink, Megaphone, Play, Search } from 'lucide-react';
import { useEngine } from '../lib/engine';
import { FX_SOUNDS, featNow, featfx, playFx, searchSounds, type FxSound } from '../lib/featfx';
import { useStore } from '../lib/store';
import { fmtTime } from '../lib/types';
import { Spinner } from './ui';

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
      <span className={`absolute top-1 h-6 w-8 rounded-full bg-[#fff] shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-all ${on ? 'left-[18px]' : 'left-1'}`} />
    </button>
  );
}

/** One sound: a button to hear it, and its name to choose it. */
function Sound({ s, chosen }: { s: FxSound; chosen: string }) {
  const on = chosen === s.url;
  return (
    <span className={`flex items-center rounded-full text-[13px] font-bold transition ${on ? 'bg-white text-black' : 'bg-white/10'}`}>
      <button type="button" onClick={() => playFx(s)} aria-label={`Hear ${s.name}`} className={`grid h-9 w-9 place-items-center rounded-full ${on ? 'hover:bg-black/10' : 'hover:bg-white/15'}`}>
        <Play className="h-3.5 w-3.5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />
      </button>
      <button type="button" role="radio" aria-checked={on} onClick={() => featfx.set({ sound: s })} className="max-w-[13rem] truncate py-2 pr-3.5">
        {s.name}
      </button>
    </span>
  );
}

/** The sound effect that is played when a featured artist's verse comes on: which sound, how loud, and what is known about this song. */
export default function FeatFxCard() {
  const f = useStore(featfx, (s) => s);
  const n = useStore(featNow, (s) => s);
  const current = useEngine((s) => s.current);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<FxSound[] | null>(null);
  const search = (e: FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (v.length < 2) return setError('Type what the sound is: “air horn”, “applause”, “wow”…');
    setError('');
    setBusy(true);
    searchSounds(v).then(
      (s) => setFound(s),
      (err: Error) => {
        setFound(null);
        setError(`myinstants.com couldn’t be searched: ${err.message}`);
      },
    ).finally(() => setBusy(false));
  };
  const status = !f.on
    ? ''
    : !current
      ? 'Nothing is playing.'
      : n.status === 'solo'
        ? 'This song credits one artist, so nothing is looked for.'
        : n.status === 'looking'
          ? 'Reading who sings each line of this song…'
          : n.status === 'none'
            ? 'The lyrics of this song don’t say who sings each line, so no sound is played in it.'
            : n.status === 'ready'
              ? `In this song a featured voice comes in at ${n.moments.slice(0, 6).map((m) => fmtTime(m)).join(', ')}${n.moments.length > 6 ? '…' : ''}.${n.fired ? ` Played ${n.fired === 1 ? 'once' : `${n.fired} times`} so far.` : ''}`
              : '';
  return (
    <section className="glass-soft mb-7 rounded-3xl p-4 sm:p-5" aria-labelledby="fx-title">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent/25 text-fg">
          <Megaphone className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="fx-title" className="text-[17px] font-extrabold leading-tight">
            Sound effect on a featured verse
          </h2>
          <p className="mt-1 text-[13px] leading-snug text-dim">
            When the featured artist’s verse comes on, a sound effect is played over the song: an air horn for the guest. The moment is read from the lyrics, which for many songs say which voice sings each line; a song whose lyrics don’t say gets no sound. Sounds come from{' '}
            <a href="https://www.myinstants.com/en/" target="_blank" rel="noopener noreferrer" className="font-bold text-fg underline-offset-2 hover:underline">
              myinstants.com <ExternalLink className="inline h-3 w-3 align-[-1px]" />
            </a>
            , where anyone may upload one.
          </p>
        </div>
        <Switch on={f.on} onChange={(v) => featfx.set({ on: v })} label="Sound effect on a featured verse" />
      </div>
      {f.on && (
        <div className="mt-4 grid gap-4">
          {status && (
            <p role="status" className={`rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold leading-snug ${n.status === 'ready' ? 'bg-[#30d158]/15 text-[#7ee2a0]' : 'bg-white/[0.06] text-dim'}`}>
              {status}
            </p>
          )}
          <div>
            <p className="mb-2 text-[13px] font-bold">
              The sound <span className="font-semibold text-dim">· {f.sound.name}</span>
            </p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sound effect">
              {FX_SOUNDS.map((s) => (
                <Sound key={s.url} s={s} chosen={f.sound.url} />
              ))}
              {!FX_SOUNDS.some((s) => s.url === f.sound.url) && <Sound s={f.sound} chosen={f.sound.url} />}
            </div>
          </div>
          <form onSubmit={search} role="search" noValidate>
            <div className="flex gap-2">
              <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-white/10 px-4">
                <Search className="h-4 w-4 shrink-0 text-dim" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find another sound on myinstants" aria-label="Find a sound on myinstants" aria-invalid={!!error} aria-describedby={error ? 'fx-err' : undefined} maxLength={60} autoCorrect="off" className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:text-faint" />
              </label>
              <button type="submit" disabled={busy} className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-60">
                {busy && <Spinner className="h-4 w-4" />} Find
              </button>
            </div>
            {error && (
              <p id="fx-err" role="alert" className="mt-1.5 px-2 text-[13px] font-semibold text-amber">
                {error}
              </p>
            )}
            {found &&
              (found.length ? (
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Sounds found">
                  {found.map((s) => (
                    <Sound key={s.url} s={s} chosen={f.sound.url} />
                  ))}
                </div>
              ) : (
                <p className="mt-2 px-2 text-[13px] text-dim">myinstants has no sound by that name.</p>
              ))}
          </form>
          <label className="block">
            <span className="flex items-center justify-between text-sm font-bold">
              How loud <span className="font-mono text-white/70">{Math.round(f.volume * 100)}%</span>
            </span>
            <input type="range" className="bar thumb" min={0.05} max={1} step={0.05} value={f.volume} style={{ ['--fill' as string]: `${((f.volume - 0.05) / 0.95) * 100}%` }} onChange={(e) => featfx.set({ volume: Number(e.target.value) })} aria-label="How loud the sound effect is" />
          </label>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold">Every time, not only the first</p>
              <p className="text-[12px] leading-snug text-dim">Off: once for each featured voice, the first time it is heard. On: whenever a featured voice takes over again.</p>
            </div>
            <Switch on={f.every} onChange={(v) => featfx.set({ every: v })} label="Every time a featured voice takes over" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold">Turn the music down under it</p>
              <p className="text-[12px] leading-snug text-dim">The song steps back while the sound plays, and comes up again after.</p>
            </div>
            <Switch on={f.duck} onChange={(v) => featfx.set({ duck: v })} label="Turn the music down under the sound" />
          </div>
        </div>
      )}
    </section>
  );
}
