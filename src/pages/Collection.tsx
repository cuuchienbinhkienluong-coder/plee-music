import ExportMenu from '../components/ExportMenu';
import Rating from '../components/Rating';
import { useState } from 'react';
import { SmartMixButton } from '../components/MixPanel';
import { Link, useParams } from 'react-router-dom';
import { BookmarkPlus, ListEnd, Play, Share2, Shuffle } from 'lucide-react';
import { api, cat } from '../lib/api';
import { engine } from '../lib/engine';
import { library, refreshPlaylists } from '../lib/library';
import { toast, useStore, settings } from '../lib/store';
import { appUrl, share } from '../lib/share';
import { sizedThumb, toTrack } from '../lib/types';
import CoverArt from '../components/CoverArt';
import { ShelfRow, TrackRow } from '../components/Cards';
import WikiInfo from '../components/WikiInfo';
import { ErrorBox, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';

/** An album, single or playlist. Albums and singles carry a note about them from Wikipedia. */
export default function CollectionPage() {
  const wideCover = useStore(settings, (x) => x.pageCoverFull);
  const { id = '' } = useParams();
  const { data, loading, error, reload } = useAsync(() => cat.collection(id), [id]);
  const userId = useStore(library, (s) => s.userId);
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
        <ShelfSkeleton />
      </>
    );
  if (error || !data)
    return (
      <>
        <TopBar title="Not available" />
        <ErrorBox message={error || 'This album or playlist is unavailable.'} onRetry={reload} />
      </>
    );

  const tracks = data.tracks.map(toTrack);
  const save = async () => {
    if (!userId) return toast('Sign in to save this to your library');
    setSaving(true);
    try {
      await api('/api/playlists', { method: 'POST', body: { title: data.title, description: data.artists.map((a) => a.name).join(', '), tracks } });
      await refreshPlaylists();
      toast(`Saved “${data.title}” to your playlists`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {wideCover && data.thumb && (
        <div className="page-hero" aria-hidden>
          <img referrerPolicy="no-referrer" src={sizedThumb(data.thumb, 1000)} alt="" />
        </div>
      )}
      <header className="rise mb-9 flex flex-col gap-6 sm:flex-row sm:items-end">
        {!(wideCover && data.thumb) && <CoverArt src={data.thumb} alt="" className="mx-auto aspect-square w-56 shrink-0 shadow-2xl sm:mx-0 sm:w-64" radius="rounded-3xl" />}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-dim">{data.subtitle || data.kind}</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">{data.title}</h1>
          <p className="mt-3 text-[15px] font-semibold text-dim">
            {data.artists.map((a, i) => (
              <span key={a.name}>
                {i > 0 && ', '}
                {a.id ? (
                  <Link to={`/artist/${a.id}`} className="text-fg hover:underline">
                    {a.name}
                  </Link>
                ) : (
                  <span className="text-fg">{a.name}</span>
                )}
              </span>
            ))}
            {data.artists.length > 0 && data.info ? ' · ' : ''}
            {data.info}
          </p>
          {data.kind === 'album' && <Rating kind="album" title={data.title} artist={data.artists[0]?.name || tracks[0]?.artist || ''} thumb={data.thumb || tracks[0]?.thumb || ''} to={`/album/${id}`} className="mt-3 justify-center sm:justify-start" />}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button onClick={() => engine.playQueue(tracks, 0)} disabled={!tracks.length} className="flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white transition hover:brightness-110 disabled:opacity-50">
              <Play className="h-5 w-5" fill="currentColor" /> Play
            </button>
            <button
              onClick={() => {
                if (!engine.getState().shuffle) engine.toggleShuffle();
                engine.playQueue(tracks, Math.floor(Math.random() * tracks.length));
              }}
              disabled={!tracks.length}
              className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50"
            >
              <Shuffle className="h-[18px] w-[18px]" /> Shuffle
            </button>
            <SmartMixButton tracks={tracks} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50" />
            <button onClick={() => engine.addToQueue(tracks)} disabled={!tracks.length} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50">
              <ListEnd className="h-[18px] w-[18px]" /> Queue
            </button>
            <button onClick={() => void save()} disabled={saving || !tracks.length} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50">
              {saving ? <Spinner className="h-[18px] w-[18px]" /> : <BookmarkPlus className="h-[18px] w-[18px]" />} Save
            </button>
            <ExportMenu title={data.title} by={data.artists.map((a) => a.name).join(', ')} tracks={tracks} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]" />
            <button onClick={() => void share({ title: data.title, url: appUrl(`/${data.kind === 'album' ? 'album' : 'playlist'}/${id}`) })} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]">
              <Share2 className="h-[18px] w-[18px]" /> Share
            </button>
          </div>
        </div>
      </header>

      {tracks.length ? (
        <div className="rise" style={{ ['--i' as string]: 1 }}>
          {tracks.map((t, i) => (
            <TrackRow key={`${t.videoId}-${i}`} track={t} queue={tracks} index={i} number={i + 1} showAlbum={data.kind === 'playlist'} />
          ))}
        </div>
      ) : (
        <ErrorBox message="The catalogue didn’t list any playable tracks here." onRetry={reload} />
      )}

      {data.description && <p className="mt-8 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-dim line-clamp-6">{data.description}</p>}

      {data.kind === 'album' && tracks.length > 0 && (
        <div className="mt-12">
          {tracks.length === 1 ? (
            // A single: Wikipedia writes about the song, or failing that about the release.
            <WikiInfo title={tracks[0].title} artist={data.artists[0]?.name || tracks[0].artist} kinds={['song', 'album']} heading="About this song" />
          ) : (
            <WikiInfo title={data.title} artist={data.artists[0]?.name || tracks[0].artist} kinds={['album']} heading="About this album" />
          )}
        </div>
      )}

      <div className="mt-12 space-y-11">
        {data.more.map((s, i) => (
          <ShelfRow key={`${s.title}-${i}`} shelf={s} index={i + 2} />
        ))}
      </div>
    </>
  );
}
