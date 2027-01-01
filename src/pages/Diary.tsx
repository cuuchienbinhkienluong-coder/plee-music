import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { NotebookPen, Play } from 'lucide-react';
import { engine } from '../lib/engine';
import { plus, type Played } from '../lib/plus';
import { useStore } from '../lib/store';
import type { Track } from '../lib/types';
import { TrackRow } from '../components/Cards';
import { Empty, TopBar } from '../components/ui';

/**
 * The listening diary: what was played on this device, day by day, with the time of each play. It is read from the
 * listening log (the last six hundred plays, each written down once twenty seconds of it have been heard).
 */
const dayKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
const toTrack = (p: Played): Track => ({ videoId: p.id, title: p.title, artist: p.artist, thumb: p.thumb, duration: p.d });
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function dayName(at: number): string {
  const today = new Date();
  const d = new Date(at);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function DiaryPage() {
  const log = useStore(plus, (p) => p.log);
  const days = useMemo(() => {
    const by = new Map<string, Played[]>();
    for (const p of log) by.set(dayKey(p.at), [...(by.get(dayKey(p.at)) || []), p]);
    return [...by.values()].map((plays) => ({ at: plays[0].at, plays, minutes: Math.round(plays.reduce((a, p) => a + (p.d || 0), 0) / 60) }));
  }, [log]);
  // The last seven days, oldest first, for the row of bars at the top.
  const week = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
      const hit = days.find((x) => dayKey(x.at) === dayKey(d.getTime()));
      return { label: d.toLocaleDateString(undefined, { weekday: 'short' }), minutes: hit?.minutes || 0, plays: hit?.plays.length || 0 };
    });
  }, [days]);
  const most = Math.max(1, ...week.map((d) => d.minutes));
  return (
    <>
      <TopBar kicker="Library" title="Listening diary" />
      {!log.length ? (
        <Empty icon={<NotebookPen className="h-6 w-6" />} title="Nothing written down yet">
          Every song you hear for twenty seconds or more is written here, with the time.{' '}
          <Link to="/" className="font-bold text-fg underline">
            Find something to play
          </Link>
          .
        </Empty>
      ) : (
        <>
          <section className="glass-soft mb-7 rounded-3xl p-4 sm:p-5" aria-label="The last seven days">
            <p className="mb-3 text-[14px] font-bold">
              The last seven days: {week.reduce((a, d) => a + d.minutes, 0)} minutes, {week.reduce((a, d) => a + d.plays, 0)} plays
            </p>
            <ol className="flex h-28 items-end gap-2">
              {week.map((d, i) => (
                <li key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" aria-label={`${d.label}: ${d.minutes} minutes, ${d.plays} plays`}>
                  <span className="font-mono text-[11px] text-dim">{d.minutes || ''}</span>
                  <span className={`w-full rounded-lg ${d.minutes ? 'bg-art' : 'bg-white/10'}`} style={{ height: `${Math.max(4, (d.minutes / most) * 64)}px` }} />
                  <span className="text-[11px] font-semibold text-dim">{d.label}</span>
                </li>
              ))}
            </ol>
          </section>
          <div className="space-y-4">
            {days.map((day, n) => {
              const songs = [...day.plays].reverse().map(toTrack);
              const queue = songs.filter((t, i) => songs.findIndex((x) => x.videoId === t.videoId) === i);
              return (
                <details key={day.at} open={n < 2} className="glass-soft rounded-3xl p-3 sm:p-4">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-1">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-xl font-extrabold tracking-tight">{dayName(day.at)}</span>
                      <span className="block text-[13px] text-dim">
                        {day.plays.length} {day.plays.length === 1 ? 'play' : 'plays'} · {day.minutes} min · {clock(day.plays[day.plays.length - 1].at)} to {clock(day.plays[0].at)}
                      </span>
                    </span>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        engine.playQueue(queue, 0);
                      }}
                      aria-label={`Play the songs of ${dayName(day.at)}, in the order you played them`}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-black"
                    >
                      <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />
                    </button>
                  </summary>
                  <div className="mt-2">
                    {day.plays.map((p) => (
                      <TrackRow key={`${p.id}-${p.at}`} track={toTrack(p)} dense trailing={<span className="shrink-0 font-mono text-[12px] text-dim">{clock(p.at)}</span>} />
                    ))}
                  </div>
                </details>
              );
            })}
          </div>
          <p className="mt-6 max-w-2xl text-[13px] leading-relaxed text-faint">Kept on this device: the last six hundred plays. Extras has a button to save the log as a spreadsheet.</p>
        </>
      )}
    </>
  );
}
