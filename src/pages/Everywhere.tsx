import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Music2, Play, Search } from 'lucide-react';
import AppSwitch, { PinMark, TubeMark } from '../components/AppSwitch';
import { Spinner, useAsync } from '../components/ui';
import { engine } from '../lib/engine';
import { search as searchPins } from '../lib/pins';
import { searchSource } from '../lib/sources';
import { clock, count, search as searchTube, titleOf } from '../lib/tube';
import type { Track } from '../lib/types';

/** Everywhere: one box, and what it finds in all three: songs in Plee, videos in Pleetube, pictures in Pleeterest. */
function Part({ title, icon, to, state, children }: { title: string; icon: React.ReactNode; to: string; state: { loading: boolean; error: string | null; empty: boolean }; children: React.ReactNode }) {
  return (
    <section className="mb-9" aria-label={title}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
          {icon} {title}
        </h2>
        <Link to={to} className="shrink-0 text-[14px] font-bold text-dim hover:text-fg">
          See all
        </Link>
      </div>
      {state.loading ? <Spinner className="h-6 w-6" /> : state.error ? <p className="text-[14px] text-dim" role="alert">This couldn’t be searched just now: {state.error}</p> : state.empty ? <p className="text-[14px] text-dim">Nothing here for that.</p> : children}
    </section>
  );
}
export default function Everywhere() {
  const [sp, setSp] = useSearchParams();
  const q = (sp.get('q') || '').trim().slice(0, 120);
  const [text, setText] = useState(q);
  const [error, setError] = useState('');
  useEffect(() => setText(q), [q]);
  const songs = useAsync(() => (q ? searchSource('auto', q).then((r) => (r.sections.flatMap((s) => s.items).filter((i) => (i as Track).videoId && (i as { type?: string }).type !== 'artist') as Track[]).slice(0, 6)) : Promise.resolve([] as Track[])), [q]);
  const videos = useAsync(() => (q ? searchTube(q, 'videos').then((p) => p.videos.filter((v) => !v.short).slice(0, 6)) : Promise.resolve([])), [q]);
  const pins = useAsync(() => (q ? searchPins(q).then((p) => p.pins.slice(0, 12)) : Promise.resolve([])), [q]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return setError('Type what you are looking for.');
    setError('');
    setSp({ q: text.trim() });
  };
  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-5 flex items-center gap-3">
        <h1 className="min-w-0 flex-1 truncate font-display text-[1.8rem] font-extrabold leading-none tracking-tight sm:text-4xl">Everywhere</h1>
        <AppSwitch />
      </header>
      <form onSubmit={submit} role="search" noValidate className="relative mb-2">
        <label htmlFor="every-q" className="sr-only">
          Search Plee, Pleetube and Pleeterest
        </label>
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input id="every-q" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Songs, videos and pictures" enterKeyHint="search" autoComplete="off" maxLength={120} aria-invalid={!!error} aria-describedby={error ? 'every-q-error' : undefined} className="glass-soft h-13 w-full rounded-full py-3.5 pl-14 pr-5 text-[16px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]" />
      </form>
      {error && (
        <p id="every-q-error" role="alert" className="mb-3 px-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
      {!q ? (
        <p className="mt-8 text-center text-[15px] text-dim">One search, three places: songs in Plee, videos in Pleetube, pictures in Pleeterest.</p>
      ) : (
        <div className="mt-6">
          <Part title="Songs" icon={<Music2 className="h-6 w-6 text-[#ff2d8a]" />} to={`/search?${new URLSearchParams({ q })}`} state={{ loading: songs.loading, error: songs.error, empty: !songs.data?.length }}>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {songs.data?.map((t, i) => (
                <li key={t.videoId}>
                  <button onClick={() => engine.playQueue(songs.data!, i)} className="glass-soft flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-white/[0.12]" aria-label={`Play ${t.title} by ${t.artist}`}>
                    {t.thumb ? <img src={t.thumb} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-raise object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-xl bg-raise" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold">{t.title}</span>
                      <span className="block truncate text-[12px] text-dim">{t.artist}</span>
                    </span>
                    <Play className="mr-2 h-4 w-4 shrink-0" fill="currentColor" strokeWidth={0} />
                  </button>
                </li>
              ))}
            </ul>
          </Part>
          <Part title="Videos" icon={<span className="text-[#ff1f44]"><TubeMark className="h-6 w-6" /></span>} to={`/tube/search?${new URLSearchParams({ q })}`} state={{ loading: videos.loading, error: videos.error, empty: !videos.data?.length }}>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {videos.data?.map((v) => (
                <li key={v.id}>
                  <Link to={`/tube/watch?v=${v.id}`} className="block">
                    <span className="relative block aspect-video overflow-hidden rounded-2xl bg-raise">
                      <img src={v.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                      {v.duration > 0 && <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">{clock(v.duration)}</span>}
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-[13px] font-bold leading-snug">{titleOf(v)}</span>
                    <span className="block truncate text-[12px] text-dim">{[v.channel, v.views ? `${count(v.views)} views` : ''].filter(Boolean).join(' · ')}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Part>
          <Part title="Pictures" icon={<span className="text-[#ff6a1f]"><PinMark className="h-6 w-6" /></span>} to={`/pins/search?${new URLSearchParams({ q })}`} state={{ loading: pins.loading, error: pins.error, empty: !pins.data?.length }}>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {pins.data?.map((p) => (
                <li key={p.id}>
                  <Link to={`/pins/pin/${p.id}`} className="block aspect-square overflow-hidden rounded-2xl" style={{ background: p.color }} aria-label={p.title || `A picture by ${p.by}`}>
                    <img src={p.small} alt={p.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  </Link>
                </li>
              ))}
            </ul>
          </Part>
        </div>
      )}
    </div>
  );
}
