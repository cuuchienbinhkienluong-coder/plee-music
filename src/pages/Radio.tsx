import { Link } from 'react-router-dom';
import { Radio as RadioIcon } from 'lucide-react';
import { cat } from '../lib/api';
import { library } from '../lib/library';
import { seeds } from '../lib/recs';
import { useStore } from '../lib/store';
import { sizedThumb } from '../lib/types';
import { ErrorBox, TopBar, useAsync } from '../components/ui';

const link = (kind: string, o: Record<string, string>) => `/mix/${kind}?${new URLSearchParams(o)}`;

/** Stations: endless mixes started from a song you played, or from a genre. */
export default function Radio() {
  useStore(library, (s) => s.history);
  const from = seeds(8);
  const { data, loading, error, reload } = useAsync(() => cat.explore(), []);
  return (
    <>
      <TopBar kicker="Stations that keep going" title="Radio" />
      <div className="space-y-10">
        <section className="rise">
          <h2 className="mb-4 font-display text-2xl font-bold tracking-tight">Your stations</h2>
          {from.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <Link to="/mix/daily" className="dark-scope relative flex aspect-[5/4] flex-col justify-end overflow-hidden rounded-3xl bg-gradient-to-br from-[#2f6df6] to-[#7b2ff7] p-4">
                <RadioIcon className="absolute right-4 top-4 h-6 w-6 text-white/85" />
                <span className="font-display text-xl font-bold leading-tight">Your mix</span>
                <span className="truncate text-[13px] font-medium text-white/75">Built around what you play</span>
              </Link>
              {from.map((t) => (
                <Link key={t.videoId} to={link('song', { s: t.videoId, t: t.title, a: t.artist })} className="dark-scope group relative flex aspect-[5/4] flex-col justify-end overflow-hidden rounded-3xl bg-raise p-4">
                  {t.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(t.thumb, 400)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />}
                  <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                  <span className="relative line-clamp-2 font-display text-lg font-bold leading-tight">{t.title} radio</span>
                  <span className="relative truncate text-[13px] font-medium text-white/75">{t.artist}</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="glass-soft rounded-3xl p-5 text-[15px] text-dim">Play a few songs and a station for each of them appears here.</p>
          )}
        </section>

        <section className="rise">
          <h2 className="mb-4 font-display text-2xl font-bold tracking-tight">Genre stations</h2>
          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-busy="true">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="skeleton h-20 rounded-3xl" />
              ))}
            </div>
          ) : error ? (
            <ErrorBox message={`Stations couldn’t be loaded: ${error}`} onRetry={reload} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {data?.moods.map((m) => (
                <Link key={m.params} to={link('mood', { s: m.params, t: m.title })} className="relative flex h-20 items-end overflow-hidden rounded-3xl p-4 text-[15px] font-bold text-[#000]" style={{ background: m.color || 'var(--color-accent)' }}>
                  <RadioIcon className="absolute right-3.5 top-3.5 h-5 w-5 opacity-60" />
                  <span className="truncate">{m.title}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
