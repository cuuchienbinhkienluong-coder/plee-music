import { useEffect, useState } from 'react';
import { ArrowUpRight, Star } from 'lucide-react';
import { boardRating, rate, ratingKey, ratings, type BoardRating } from '../lib/ratings';
import { useStore } from '../lib/store';

/** Five stars, filled as far as the value goes (to a tenth of a star). */
export function Stars({ value, className = 'h-4 w-4' }: { value: number; className?: string }) {
  return (
    <span className="inline-flex" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i));
        return (
          <span key={i} className={`relative ${className}`}>
            <Star className="absolute inset-0 h-full w-full text-white/25" fill="currentColor" strokeWidth={0} />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star className={`${className} max-w-none text-[#ffd60a]`} fill="currentColor" strokeWidth={0} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * The ratings of an album or a song: what Musicboard's members make of it, and the stars you give it yourself
 * (see lib/ratings). Pressing the star you have already given takes your rating away.
 */
export default function Rating({ kind, title, artist, thumb, to, className = '' }: { kind: 'album' | 'track'; title: string; artist: string; thumb: string; /** Its page in the app, for the list of your ratings. */ to: string; className?: string }) {
  const [board, setBoard] = useState<{ of: string; data: BoardRating | null; failed: boolean }>({ of: '', data: null, failed: false });
  const key = ratingKey(kind, title, artist);
  const mine = useStore(ratings, (s) => s.list.find((r) => r.key === key)?.stars || 0);
  const [hover, setHover] = useState(0);
  useEffect(() => {
    let alive = true;
    setBoard({ of: key, data: null, failed: false });
    boardRating(kind, title, artist).then(
      (data) => alive && setBoard({ of: key, data, failed: false }),
      () => alive && setBoard({ of: key, data: null, failed: true }),
    );
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = board.of === key ? board.data : null;
  const what = kind === 'album' ? 'album' : 'song';
  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 ${className}`} role="group" aria-label={`Ratings of this ${what}`}>
      <div className="flex min-h-9 items-center gap-2 text-[14px]">
        {board.of === key && board.failed ? (
          <span className="text-dim">Musicboard isn’t answering right now</span>
        ) : !b ? (
          <span className="skeleton block h-5 w-44 rounded" role="status" aria-label="Asking Musicboard" />
        ) : b.found && b.rating != null ? (
          <a href={b.url} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-2" aria-label={`Musicboard: ${b.rating} out of 5, from ${b.count?.toLocaleString()} ratings. Opens Musicboard`}>
            <Stars value={b.rating} />
            <span className="font-mono text-[15px] font-bold">{b.rating.toFixed(1)}</span>
            <span className="text-dim">
              {(b.count || 0).toLocaleString()} {b.count === 1 ? 'rating' : 'ratings'} on <span className="font-bold text-fg underline-offset-2 group-hover:underline">Musicboard</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-dim" />
          </a>
        ) : b.found ? (
          <a href={b.url} target="_blank" rel="noopener noreferrer" className="text-dim underline-offset-2 hover:underline">
            On Musicboard, not rated yet
          </a>
        ) : (
          <span className="text-dim">Musicboard doesn’t have this {what}</span>
        )}
      </div>
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label={`Your rating${mine ? `: ${mine} of 5` : ''}`} onMouseLeave={() => setHover(0)}>
        <span className="mr-1 text-[13px] font-bold text-dim">You</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} role="radio" aria-checked={mine === n} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}${mine === n ? ' (press to take your rating away)' : ''}`} onMouseEnter={() => setHover(n)} onFocus={() => setHover(0)} onClick={() => rate({ kind, title, artist, thumb, to }, mine === n ? 0 : n)} className="grid h-9 w-8 place-items-center transition active:scale-90">
            <Star className={`h-6 w-6 transition ${(hover || mine) >= n ? 'text-[#ffd60a]' : 'text-white/30'}`} fill={(hover || mine) >= n ? 'currentColor' : 'none'} strokeWidth={1.8} />
          </button>
        ))}
      </div>
    </div>
  );
}
