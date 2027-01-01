import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cat } from '../lib/api';
import { ShelfRow } from '../components/Cards';
import { ErrorBox, ShelfSkeleton, TopBar, useAsync } from '../components/ui';

function Mood({ params }: { params: string }) {
  const { data, loading, error, reload } = useAsync(() => cat.mood(params), [params]);
  return (
    <>
      <TopBar kicker="Genre" title={data?.title || 'Genre'}>
        <Link to="/explore" aria-label="Back to Explore" className="glass-soft grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14]">
          <ChevronLeft className="h-5 w-5" />
        </Link>
      </TopBar>
      {loading ? (
        <ShelfSkeleton rows={3} />
      ) : error ? (
        <ErrorBox message={`This page couldn’t be loaded: ${error}`} onRetry={reload} />
      ) : (
        <div className="space-y-11">
          {data?.shelves.map((s, i) => (
            <ShelfRow key={`${s.title}-${i}`} shelf={s} index={i} />
          ))}
          {!data?.shelves.length && <ErrorBox message="Nothing is listed for this genre right now." onRetry={reload} />}
        </div>
      )}
    </>
  );
}

export default function Explore() {
  const { params } = useParams();
  const { data, loading, error, reload } = useAsync(() => cat.explore(), []);
  if (params) return <Mood params={params} />;

  return (
    <>
      <TopBar kicker="New, trending, charts" title="Explore" />
      <nav aria-label="Tools" className="no-scrollbar -mx-4 mb-7 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
        {[
          ['/remixy', 'Remixy'],
          ['/versus', 'Versus'],
          ['/generate', 'Playlist generator'],
          ['/replay', 'Replay'],
          ['/device', 'On this device'],
        ].map(([to, label]) => (
          <Link key={to} to={to} className="glass-soft shrink-0 rounded-full px-4 py-2 text-sm font-bold transition hover:bg-white/[0.13]">
            {label}
          </Link>
        ))}
      </nav>
      {loading ? (
        <ShelfSkeleton rows={3} />
      ) : error ? (
        <ErrorBox message={`Explore couldn’t be loaded: ${error}`} onRetry={reload} />
      ) : (
        <div className="space-y-11">
          {data?.shelves.slice(0, 1).map((s, i) => (
            <ShelfRow key={s.title} shelf={s} index={i} />
          ))}

          {data?.moods.length ? (
            <section className="rise" style={{ ['--i' as string]: 1 }}>
              <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight sm:text-[1.75rem]">Genres</h2>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                {data.moods.slice(0, 20).map((m) => (
                  <Link
                    key={m.params}
                    to={`/mood/${encodeURIComponent(m.params)}`}
                    className="glass-soft relative overflow-hidden rounded-2xl py-4 pl-5 pr-3 text-[15px] font-extrabold transition hover:bg-white/[0.13]"
                  >
                    <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: m.color || 'var(--color-accent)' }} />
                    {m.title}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {data?.shelves.slice(1).map((s, i) => (
            <ShelfRow key={s.title} shelf={s} index={i + 2} />
          ))}
          {data?.charts.map((s, i) => (
            <ShelfRow key={`chart-${s.title}`} shelf={{ ...s, strapline: 'Charts' }} index={i + 4} />
          ))}
        </div>
      )}
    </>
  );
}
