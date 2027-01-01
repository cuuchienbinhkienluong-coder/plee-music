import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Shuffle, UserCheck, Users } from 'lucide-react';
import { engine } from '../lib/engine';
import { followMix, follows, newReleases, toggleFollow } from '../lib/follows';
import { toast, useStore } from '../lib/store';
import { sizedThumb } from '../lib/types';
import { ItemCard, Scroller } from '../components/Cards';
import { Empty, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';

/** The artists you follow, what they have brought out lately, and a mix of them. */
export default function FollowingPage() {
  const list = useStore(follows, (s) => s.list);
  const ids = list.map((a) => a.id).join('|');
  const { data: fresh, loading } = useAsync(() => (list.length ? newReleases(list) : Promise.resolve([])), [ids]);
  const [mixing, setMixing] = useState(false);
  const mix = async () => {
    setMixing(true);
    try {
      const songs = await followMix(list);
      if (!songs.length) return toast('None of their songs could be had right now', 'error');
      engine.playQueue(songs, 0);
      toast(`A mix of the artists you follow: ${songs.length} songs`, 'ok');
    } finally {
      setMixing(false);
    }
  };
  return (
    <>
      <TopBar kicker="Library" title="Following" />
      {!list.length ? (
        <Empty icon={<Users className="h-6 w-6" />} title="You follow nobody yet">
          Open an artist’s page and press Follow. What they bring out shows here and on the Home page.
        </Empty>
      ) : (
        <div className="space-y-9">
          <section aria-labelledby="fw-artists">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 id="fw-artists" className="mr-auto font-display text-2xl font-bold tracking-tight">
                {list.length} {list.length === 1 ? 'artist' : 'artists'}
              </h2>
              <button onClick={() => void mix()} disabled={mixing} className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-extrabold text-black disabled:opacity-60">
                {mixing ? <Spinner className="h-4 w-4" /> : <Shuffle className="h-4 w-4" />} Play a mix of them
              </button>
            </div>
            <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
              {list.map((a) => (
                <li key={a.id} className="min-w-0 text-center">
                  <Link to={`/artist/${a.id}`} className="group block">
                    <span className="mx-auto block aspect-square w-full max-w-[9rem] overflow-hidden rounded-full bg-raise">{a.thumb && <img src={sizedThumb(a.thumb, 300)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />}</span>
                    <span className="mt-2 block truncate text-[14px] font-bold">{a.name}</span>
                  </Link>
                  <button onClick={() => toggleFollow(a)} aria-label={`Stop following ${a.name}`} className="mt-1 inline-flex h-8 items-center gap-1 rounded-full bg-white/10 px-3 text-[12px] font-bold text-dim transition hover:bg-white/20 hover:text-fg">
                    <UserCheck className="h-3.5 w-3.5" /> Following
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="fw-new">
            <h2 id="fw-new" className="mb-1 font-display text-2xl font-bold tracking-tight">
              New from them
            </h2>
            <p className="mb-4 text-[14px] text-dim">Albums from this year and last, the newest first.{list.length > 12 ? ' The first twelve artists are looked at.' : ''}</p>
            {loading ? (
              <ShelfSkeleton />
            ) : fresh?.length ? (
              <Scroller>
                {fresh.map((item) => (
                  <ItemCard key={item.id} item={item} siblings={fresh} />
                ))}
              </Scroller>
            ) : (
              <p className="text-[14px] text-dim">Nothing from this year or last on their pages.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
