import { useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Minus, Play, Shuffle, Trophy } from 'lucide-react';
import { api, qs } from '../lib/api';
import { engine } from '../lib/engine';
import type { Track } from '../lib/types';
import { TrackRow } from '../components/Cards';
import { Chip, ErrorBox, Spinner, TopBar, useAsync } from '../components/ui';

/**
 * The leaderboard: Billboard's weekly song charts, in Billboard's order, with each song's move since last week,
 * its best place and how long it has been on the chart. The rankings are read from billboard.com; the songs are
 * played from the app's own sources, found by title and artist.
 */
interface Entry extends Track {
  rank: number;
  /** Last week's place; null for a song that wasn't on the chart. */
  last: number | null;
  peak: number;
  weeks: number;
}
interface Chart {
  chart: string;
  name: string;
  week: string;
  via: string;
  charts: { id: string; name: string }[];
  entries: Entry[];
}
const FALLBACK = [{ id: 'hot-100', name: 'Hot 100' }];

function Move({ e }: { e: Entry }) {
  if (e.last == null)
    return e.weeks > 1 ? (
      <span className="w-12 shrink-0 text-center text-[10px] font-extrabold uppercase tracking-wide text-ice" title="Back on the chart">
        Back
      </span>
    ) : (
      <span className="w-12 shrink-0 text-center text-[10px] font-extrabold uppercase tracking-wide text-amber" title="New on the chart this week">
        New
      </span>
    );
  const by = e.last - e.rank;
  if (!by)
    return (
      <span className="grid w-12 shrink-0 place-items-center text-faint" title="The same place as last week">
        <Minus className="h-4 w-4" />
      </span>
    );
  return (
    <span className={`flex w-12 shrink-0 items-center justify-center gap-0.5 font-mono text-[12px] font-bold ${by > 0 ? 'text-[#30d158]' : 'text-[#ff453a]'}`} title={`${by > 0 ? 'Up' : 'Down'} ${Math.abs(by)} from number ${e.last} last week`}>
      {by > 0 ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
      {Math.abs(by)}
    </span>
  );
}

export default function BillboardPage() {
  const [sp, setSp] = useSearchParams();
  const which = sp.get('chart') || 'hot-100';
  const { data, loading, error, reload } = useAsync<Chart>(() => api<Chart>(`/api/sources?${qs({ action: 'billboard', chart: which })}`), [which]);
  const charts = data?.charts?.length ? data.charts : FALLBACK;
  const tracks = data?.entries ?? [];
  return (
    <>
      <TopBar kicker="Leaderboard" title="Billboard charts" />
      <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="toolbar" aria-label="Which chart">
        {charts.map((c) => (
          <Chip key={c.id} active={which === c.id} onClick={() => setSp(c.id === 'hot-100' ? {} : { chart: c.id })}>
            {c.name}
          </Chip>
        ))}
      </div>

      {loading ? (
        <div className="grid place-items-center gap-3 py-20 text-dim" role="status" aria-busy="true">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-semibold">Reading this week’s chart…</p>
        </div>
      ) : error || !data ? (
        <ErrorBox message={error || 'The chart couldn’t be read.'} onRetry={reload} />
      ) : (
        <section className="rise">
          <div className="glass-soft mb-5 flex flex-wrap items-center gap-4 rounded-[28px] p-4 sm:p-5">
            <span className="hidden h-14 w-14 shrink-0 place-items-center rounded-2xl bg-accent text-white sm:grid">
              <Trophy className="h-7 w-7" />
            </span>
            <div className="min-w-[13rem] flex-1">
              <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Billboard {data.name}</h2>
              <p className="text-[13px] text-dim">
                {data.week ? `Week of ${data.week} · ` : ''}
                {tracks.length} songs · rankings from {data.via}
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => engine.playQueue(tracks, 0)} className="flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[15px] font-extrabold text-white">
                <Play className="h-5 w-5" fill="currentColor" /> Play
              </button>
              <button
                onClick={() => {
                  if (!engine.getState().shuffle) engine.toggleShuffle();
                  engine.playQueue(tracks, Math.floor(Math.random() * tracks.length));
                }}
                aria-label={`Shuffle the ${data.name}`}
                className="glass grid h-12 w-12 place-items-center rounded-full transition hover:bg-white/15"
              >
                <Shuffle className="h-5 w-5" />
              </button>
            </div>
          </div>
          {/* The order runs down the first column and then down the second. */}
          <ol className="lg:columns-2 lg:gap-x-8" aria-label={`Billboard ${data.name}, in order`}>
            {tracks.map((e, i) => (
              <li key={e.videoId} className="flex min-w-0 break-inside-avoid items-center gap-1">
                <span className={`w-8 shrink-0 text-right font-mono text-[15px] font-bold ${e.rank <= 3 ? 'text-accent' : 'text-dim'}`} aria-label={`Number ${e.rank}`}>
                  {e.rank}
                </span>
                <div className="min-w-0 flex-1">
                <TrackRow
                  track={e}
                  queue={tracks}
                  index={i}
                  trailing={
                    <>
                      <Move e={e} />
                      <span className="hidden w-[5.5rem] shrink-0 text-right font-mono text-[11px] leading-tight text-dim sm:block" title={`Best place: number ${e.peak}. ${e.weeks} week${e.weeks === 1 ? '' : 's'} on the chart.`}>
                        peak {e.peak}
                        <br />
                        {e.weeks} wk{e.weeks === 1 ? '' : 's'}
                      </span>
                    </>
                  }
                />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-xs leading-relaxed text-faint">
            The rankings are Billboard’s, read from billboard.com each week; “peak” is a song’s best place and “wks” how many weeks it has been on the chart. The songs are played from this app’s own sources, found by title and artist, so now and then a song isn’t
            there to play or a different recording of it turns up.
          </p>
        </section>
      )}
    </>
  );
}
