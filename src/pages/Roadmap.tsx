import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ListChecks } from 'lucide-react';
import { api } from '../lib/api';
import { Chip, Empty, ErrorBox, ShelfSkeleton, TopBar, useAsync } from '../components/ui';

/**
 * The Top 100: a list of a hundred features a music player can have, with the open-source work each could be
 * built on, and where Plee Music stands on every one of them: built, partly built, possible here but not built,
 * or out of a web app's reach. The list and its marks are kept in the database (the roadmap_features table).
 */
interface Feature {
  n: number;
  grp: string;
  title: string;
  tech: string | null;
  status: 'built' | 'partly' | 'web' | 'native';
  note: string | null;
  link: string | null;
}
const STATUS: Record<Feature['status'], { name: string; long: string; cls: string }> = {
  built: { name: 'Built', long: 'In the app now', cls: 'bg-[#30d158] text-black' },
  partly: { name: 'Partly', long: 'Part of it is in the app', cls: 'bg-[#ffd60a] text-black' },
  web: { name: 'Not built', long: 'Could be built in this app; isn’t yet', cls: 'bg-white/15 text-fg' },
  native: { name: 'Needs a native core', long: 'Out of a web app’s reach', cls: 'bg-[#ff453a] text-white' },
};
const ORDER: Feature['status'][] = ['built', 'partly', 'web', 'native'];

export default function RoadmapPage() {
  const { data, loading, error, reload } = useAsync(() => api<Feature[]>('/api/sources?action=roadmap'), []);
  const [only, setOnly] = useState<Feature['status'] | 'all'>('all');
  const features = (data || []).filter((f) => f.n <= 100);
  const stack = (data || []).filter((f) => f.n > 100);
  const count = (s: Feature['status']) => features.filter((f) => f.status === s).length;
  const groups = [...new Set(features.map((f) => f.grp))];
  return (
    <>
      <TopBar kicker="Features" title="Top 100" />
      <p className="mb-5 max-w-3xl text-[14px] leading-relaxed text-dim">
        A hundred features a music player can have (leaving out where the music comes from, and play and pause), each with the open-source work it could be built on, and where Plee Music stands on it today. Plee Music is a web app, so some of them are out of its reach: those are marked, and the stack they would need is at the end.
      </p>
      {loading ? (
        <ShelfSkeleton rows={3} />
      ) : error ? (
        <ErrorBox message={`The list couldn’t be loaded: ${error}`} onRetry={reload} />
      ) : !features.length ? (
        <Empty icon={<ListChecks className="h-6 w-6" />} title="The list is empty" />
      ) : (
        <>
          <section className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Where the hundred stand">
            {ORDER.map((s) => (
              <div key={s} className="glass-soft rounded-3xl p-4">
                <p className="font-display text-4xl font-extrabold tracking-tight">{count(s)}</p>
                <p className="text-[14px] font-bold">{STATUS[s].name}</p>
                <p className="text-[12px] leading-snug text-dim">{STATUS[s].long}</p>
              </div>
            ))}
          </section>
          <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="toolbar" aria-label="Show">
            <Chip active={only === 'all'} onClick={() => setOnly('all')}>
              All 100
            </Chip>
            {ORDER.map((s) => (
              <Chip key={s} active={only === s} onClick={() => setOnly(s)}>
                {STATUS[s].name} · {count(s)}
              </Chip>
            ))}
          </div>
          <div className="space-y-7">
            {groups.map((g) => {
              const rows = features.filter((f) => f.grp === g && (only === 'all' || f.status === only));
              if (!rows.length) return null;
              const all = features.filter((f) => f.grp === g);
              return (
                <section key={g} aria-label={g}>
                  <h2 className="mb-2 flex items-baseline gap-2 font-display text-xl font-extrabold tracking-tight">
                    {g}
                    <span className="font-mono text-[12px] font-medium text-faint">
                      {all[0].n}–{all[all.length - 1].n}
                    </span>
                  </h2>
                  <ul className="glass-soft divide-y divide-white/[0.08] rounded-3xl px-4">
                    {rows.map((f) => (
                      <li key={f.n} className="flex gap-3 py-3" data-status={f.status}>
                        <span className="w-7 shrink-0 pt-0.5 text-right font-mono text-[12px] text-faint">{f.n}</span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold leading-snug">
                            {f.title}
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${STATUS[f.status].cls}`}>{STATUS[f.status].name}</span>
                          </p>
                          {f.tech && f.tech !== '—' && <p className="font-mono text-[12px] text-dim">{f.tech}</p>}
                          {f.note && <p className="mt-0.5 text-[13px] leading-snug text-dim">{f.note}</p>}
                        </div>
                        {f.link && (
                          <Link to={f.link} aria-label={`Open: ${f.title}`} className="grid h-9 w-9 shrink-0 place-items-center self-center rounded-full bg-white/10 transition hover:bg-white/20">
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            {stack.length > 0 && only === 'all' && (
              <section aria-label="Recommended native stack">
                <h2 className="mb-1 font-display text-xl font-extrabold tracking-tight">The stack a native Plee Music would need</h2>
                <p className="mb-2 max-w-3xl text-[13px] leading-snug text-dim">Recommended for a 120 Hz custom UI over a C++/Rust core. It is not what this app is built on, and nothing has been built with it.</p>
                <ul className="glass-soft divide-y divide-white/[0.08] rounded-3xl px-4">
                  {stack.map((f) => (
                    <li key={f.n} className="py-3">
                      <p className="text-[15px] font-bold">{f.title}</p>
                      <p className="font-mono text-[12px] text-dim">{f.tech}</p>
                      {f.note && <p className="mt-0.5 text-[13px] leading-snug text-dim">{f.note}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
