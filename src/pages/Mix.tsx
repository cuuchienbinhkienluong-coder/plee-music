import { useState } from 'react';
import { SmartMixButton } from '../components/MixPanel';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { BookmarkPlus, ListEnd, Play, RefreshCw, Share2, Shuffle } from 'lucide-react';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { library, refreshPlaylists } from '../lib/library';
import { buildMix } from '../lib/recs';
import { appUrl, share } from '../lib/share';
import { toast, useStore } from '../lib/store';
import { TrackRow } from '../components/Cards';
import PlaylistCover from '../components/PlaylistCover';
import { ErrorBox, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';

/** A playlist generated on the spot: from your listening, from one song, or from a mood. */
export default function MixPage() {
  const { kind = 'daily' } = useParams();
  const [sp] = useSearchParams();
  const loc = useLocation();
  const seed = sp.get('s') || '';
  const label = sp.get('t') || '';
  const artist = sp.get('a') || '';
  const userId = useStore(library, (s) => s.userId);
  const { data, loading, error, reload } = useAsync(() => buildMix(kind, seed, label, artist), [kind, seed, label]);
  const [saving, setSaving] = useState(false);

  if (loading)
    return (
      <>
        <div className="mb-10 flex flex-col gap-6 sm:flex-row sm:items-end">
          <div className="skeleton aspect-square w-56 rounded-3xl" />
          <div className="flex-1 space-y-3">
            <div className="skeleton h-10 w-2/3 rounded-xl" />
            <div className="skeleton h-5 w-1/3 rounded-lg" />
          </div>
        </div>
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-dim" role="status">
          <Spinner className="h-4 w-4" /> Putting a playlist together…
        </p>
        <ShelfSkeleton />
      </>
    );
  if (error || !data)
    return (
      <>
        <TopBar kicker="Made for you" title="Mix" />
        <ErrorBox message={error || 'This mix couldn’t be made.'} onRetry={reload} />
        <Link to="/" className="mt-4 inline-block text-sm font-bold underline">
          Back to Home
        </Link>
      </>
    );

  const { tracks } = data;
  const save = async () => {
    if (!userId) return toast('Sign in to save this as a playlist');
    setSaving(true);
    try {
      await api('/api/playlists', { method: 'POST', body: { title: data.title, description: data.subtitle, tracks } });
      await refreshPlaylists();
      toast(`Saved “${data.title}” to your playlists`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };
  const pill = 'glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50';

  return (
    <>
      <header className="rise mb-9 flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="mx-auto w-56 shrink-0 sm:mx-0 sm:w-64">
          <PlaylistCover cover={null} thumbs={[...new Set(tracks.map((t) => t.thumb).filter(Boolean))].slice(0, 4)} className="!rounded-3xl shadow-2xl" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-dim">Made {kind === 'daily' ? 'for you' : 'just now'}</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">{data.title}</h1>
          <p className="mt-3 text-[15px] font-semibold text-dim">
            {data.subtitle} · {tracks.length} songs
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button onClick={() => engine.playQueue(tracks, 0)} className="flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white transition hover:brightness-110">
              <Play className="h-5 w-5" fill="currentColor" /> Play
            </button>
            <button
              onClick={() => {
                if (!engine.getState().shuffle) engine.toggleShuffle();
                engine.playQueue(tracks, Math.floor(Math.random() * tracks.length));
              }}
              className={pill}
            >
              <Shuffle className="h-[18px] w-[18px]" /> Shuffle
            </button>
            <SmartMixButton tracks={tracks} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50" />
            <button onClick={() => engine.addToQueue(tracks)} className={pill}>
              <ListEnd className="h-[18px] w-[18px]" /> Queue
            </button>
            <button onClick={() => void save()} disabled={saving} className={pill}>
              {saving ? <Spinner className="h-[18px] w-[18px]" /> : <BookmarkPlus className="h-[18px] w-[18px]" />} Save as playlist
            </button>
            {kind !== 'daily' && (
              <button onClick={() => void share({ title: data.title, url: appUrl(loc.pathname + loc.search) })} className={pill}>
                <Share2 className="h-[18px] w-[18px]" /> Share
              </button>
            )}
            <button onClick={reload} className={pill} aria-label="Make this mix again">
              <RefreshCw className="h-[18px] w-[18px]" /> Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="rise" style={{ ['--i' as string]: 1 }}>
        {tracks.map((t, i) => (
          <TrackRow key={t.videoId} track={t} queue={tracks} index={i} number={i + 1} showAlbum />
        ))}
      </div>
    </>
  );
}
