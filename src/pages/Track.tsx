import Rating from '../components/Rating';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, ListPlus, ListStart, Play, Radio, Share2 } from 'lucide-react';

import { engine } from '../lib/engine';
import { shareTrack } from '../lib/share';
import { permalink, sourceInfo, sourceOf } from '../lib/sources';
import { ui } from '../lib/store';
import { fmtTime, type Track } from '../lib/types';
import CoverArt from '../components/CoverArt';
import { ErrorBox, Spinner, TopBar, useAsync } from '../components/ui';
import WikiInfo from '../components/WikiInfo';

const https = (v: string | null) => (v && /^https:\/\//.test(v) ? v : '');

/** A song's own page: where a shared link lands, and where "Song info" in a song's menu leads. The song, ready to play, and what Wikipedia says about it. */
export default function TrackPage() {
  const [sp] = useSearchParams();
  const id = sp.get('id') || '';
  const valid = /^[\w-]{11}$/.test(id) || /^(ak|pc|sg|ex|mb|rb|js|qb|fm|pp|ht|am|td|sp|dz|pd|nc|sc|au|bc|ia|fw):[^\r\n]{1,480}$/.test(id);
  const title = (sp.get('t') || '').slice(0, 300);

  // Links carry the song's details.
  const { data: track, loading, error, reload } = useAsync<Track | null>(async () => {
    if (!valid) return null;
    if (title) return { videoId: id, title, artist: (sp.get('a') || '').slice(0, 300), album: sp.get('al') ? { name: sp.get('al')!.slice(0, 300) } : null, thumb: https(sp.get('th')), duration: Math.max(0, Math.min(86400, Number(sp.get('d')) || 0)), url: https(sp.get('u')) || undefined };
    return null; // a link without the song's details can't be opened
  }, [id, title]);

  if (loading)
    return (
      <div className="grid place-items-center py-32" aria-busy="true">
        <Spinner className="h-7 w-7" />
      </div>
    );
  if (error || !track)
    return (
      <>
        <TopBar kicker="Shared song" title="Song not found" />
        <ErrorBox message={error || 'This link doesn’t point to a song this app can open.'} onRetry={error ? reload : undefined} />
        <Link to="/" className="mt-4 inline-block text-sm font-bold underline">
          Go to Home
        </Link>
      </>
    );

  const source = sourceInfo(sourceOf(track.videoId));
  const page = permalink(track);
  const pill = 'glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]';
  return (
    <>
      <TopBar kicker={sp.get('info') ? 'Song info' : 'Shared with you'} title="Song" />
      <section className="rise glass mx-auto flex max-w-3xl flex-col items-center gap-6 rounded-[32px] p-6 text-center sm:flex-row sm:p-8 sm:text-left">
        <CoverArt src={track.thumb} alt="" className="aspect-square w-56 shrink-0 shadow-2xl" radius="rounded-3xl" still />
        <div className="min-w-0 flex-1">
          <p className="flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-dim sm:justify-start">
            <span className="h-2 w-2 rounded-full" style={{ background: source.color }} /> {source.name}
            {track.duration > 0 && ` · ${fmtTime(track.duration)}`}
          </p>
          <h2 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">{track.title}</h2>
          <p className="mt-2 text-lg font-semibold text-dim">
            {track.artist || 'Unknown artist'}
            {track.album?.name ? ` · ${track.album.name}` : ''}
          </p>
          {!/^(pc|rb|lf):/.test(track.videoId) && <Rating kind="track" title={track.title} artist={track.artist} thumb={track.thumb} to={`/track?${sp.toString()}`} className="mt-3 justify-center sm:justify-start" />}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
            <button onClick={() => engine.playTrack(track)} className="flex items-center gap-2 rounded-full bg-accent px-7 py-3.5 text-[15px] font-extrabold text-white transition hover:brightness-110">
              <Play className="h-5 w-5" fill="currentColor" /> Play
            </button>
            <button onClick={() => engine.addNext(track)} className={pill}>
              <ListStart className="h-[18px] w-[18px]" /> Play next
            </button>
            <button onClick={() => ui.set({ addTo: [track] })} className={pill}>
              <ListPlus className="h-[18px] w-[18px]" /> Add to playlist
            </button>
            <Link to={`/mix/song?s=${encodeURIComponent(track.videoId)}&t=${encodeURIComponent(track.title)}&a=${encodeURIComponent(track.artist)}`} className={pill}>
              <Radio className="h-[18px] w-[18px]" /> More like this
            </Link>
            <button onClick={() => shareTrack(track)} className={pill}>
              <Share2 className="h-[18px] w-[18px]" /> Share
            </button>
            {page && (
              <a href={page} target="_blank" rel="noreferrer" className={pill}>
                <ExternalLink className="h-[18px] w-[18px]" /> {source.name}
              </a>
            )}
          </div>
        </div>
      </section>
      <div className="mx-auto mt-10 max-w-3xl">
        <WikiInfo title={track.title} artist={track.artist} kinds={['song']} heading="About this song" />
      </div>
    </>
  );
}
