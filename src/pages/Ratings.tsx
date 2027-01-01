import { Link } from 'react-router-dom';
import { Star, Trash2 } from 'lucide-react';
import { rate, ratings } from '../lib/ratings';
import { useStore } from '../lib/store';
import { sizedThumb } from '../lib/types';
import { Stars } from '../components/Rating';
import { Empty, TopBar } from '../components/ui';

/** Everything you have given stars to, the latest first. Kept on this device. */
export default function RatingsPage() {
  const list = useStore(ratings, (s) => s.list);
  const mean = list.length ? list.reduce((a, r) => a + r.stars, 0) / list.length : 0;
  return (
    <>
      <TopBar kicker="Library" title="My ratings" />
      {!list.length ? (
        <Empty icon={<Star className="h-6 w-6" />} title="Nothing rated yet">
          Open an album, or a song’s page, and give it one to five stars. Beside your stars is what Musicboard’s members make of it.
        </Empty>
      ) : (
        <>
          <p className="mb-4 text-[14px] text-dim">
            {list.length} rated, {mean.toFixed(1)} stars on average. Your ratings are kept on this device; they aren’t sent to Musicboard.
          </p>
          <ul>
            {list.map((r) => (
              <li key={r.key} className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/[0.07]">
                <Link to={r.to} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={`h-12 w-12 shrink-0 overflow-hidden bg-raise ${r.kind === 'album' ? 'rounded-xl' : 'rounded-full'}`}>{r.thumb && <img src={sizedThumb(r.thumb, 120)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{r.title}</span>
                    <span className="block truncate text-[13px] text-dim">
                      {r.kind === 'album' ? 'Album' : 'Song'} · {r.artist}
                    </span>
                  </span>
                  <span className="shrink-0" role="img" aria-label={`${r.stars} of 5 stars`}>
                    <Stars value={r.stars} />
                  </span>
                </Link>
                <button onClick={() => rate(r, 0)} aria-label={`Take away your rating of ${r.title}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-dim transition hover:bg-white/10 hover:text-fg">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
