import { watchVideo } from './MusicVideo';
import { useRef, type ReactNode } from 'react';
import { SourceLogo, hasSourceLogo } from './SourcePicker';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Disc3, ExternalLink, HardDrive, Heart, Info, ListEnd, ListPlus, ListStart, ListX, Mic2, MoreHorizontal, Music4, Play, Quote, Radio, ScanText, Share2, User, Clapperboard, MonitorPlay } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { exts } from '../lib/extensions';
import { library, toggleLike } from '../lib/library';
import { toast, ui, useStore } from '../lib/store';
import { shareTrack, trackLink } from '../lib/share';
import { findStream, needsStream, permalink, resolveMedia, sourceInfo, sourceOf } from '../lib/sources';
import { fmtTime, sizedThumb, toTrack, type Item, type Shelf, type Track } from '../lib/types';
import { device, removeFromDevice, saveCopy } from '../lib/device';
import { kindOf } from '../lib/yt';
import { Menu, type MenuItem } from './ui';

/* eslint-disable react-refresh/only-export-components */

export function hrefFor(item: Item): string | null {
  if (item.type === 'album') return `/album/${item.id}`;
  if (item.type === 'playlist') return `/playlist/${item.id}`;
  if (item.type === 'artist') return `/artist/${item.id}`;
  return null;
}

/** Play one item of a shelf, with the other playable items of that shelf queued after it. */
export function playFrom(items: Item[], item: Item) {
  const tracks = items.filter((i) => i.videoId).map(toTrack);
  const index = tracks.findIndex((t) => t.videoId === item.videoId);
  engine.playQueue(tracks, Math.max(0, index));
}

export function useTrackMenu(track: Track): MenuItem[] {
  const nav = useNavigate();
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  const items: MenuItem[] = [
    { label: 'Play next', icon: <ListStart />, onSelect: () => engine.addNext(track) },
    { label: 'Add to queue', icon: <ListEnd />, onSelect: () => engine.addToQueue([track]) },
    { label: 'Add to playlist', icon: <ListPlus />, onSelect: () => ui.set({ addTo: [track] }) },
    { label: liked ? 'Remove from liked' : 'Like', icon: <Heart />, onSelect: () => void toggleLike(track) },
    { label: 'Share', icon: <Share2 />, onSelect: () => shareTrack(track) },
    ...(/^(pc|rb):/.test(track.videoId) ? [] : [{ label: 'Analyse the lyrics', icon: <ScanText />, onSelect: () => { ui.set({ np: false }); nav(`/lyric-analysis?${new URLSearchParams({ id: track.videoId, t: track.title, a: track.artist, d: String(Math.round(track.duration || 0)), th: track.thumb || '' })}`); } }]),
    ...(/^(pc|rb):/.test(track.videoId) ? [] : [{ label: 'Make a lyric card', icon: <Quote />, onSelect: () => { ui.set({ np: false }); nav(`/lyric-card?${new URLSearchParams({ id: track.videoId, t: track.title, a: track.artist, d: String(Math.round(track.duration || 0)), th: track.thumb || '' })}`); } }]),
    { label: 'More like this', icon: <Radio />, onSelect: () => { ui.set({ np: false }); nav(`/mix/song?s=${encodeURIComponent(track.videoId)}&t=${encodeURIComponent(track.title)}&a=${encodeURIComponent(track.artist)}`); } },
    ...(/^(pc|rb|lf):/.test(track.videoId) ? [] : [{ label: 'Find on Pleetube', icon: <MonitorPlay />, onSelect: () => { ui.set({ np: false }); nav(`/tube/search?${new URLSearchParams({ q: `${track.artist.split(/,|&/)[0].trim()} ${track.title}` })}`); } }]),
    { label: 'Remixy: use the beat', icon: <Music4 />, onSelect: () => nav('/remixy', { state: { inst: track } }) },
    { label: 'Remixy: use the vocals', icon: <Mic2 />, onSelect: () => nav('/remixy', { state: { vocal: track } }) },
  ];
  // The music video, where the song is one that could have one.
  if (!/^(pc|rb|lf):/.test(track.videoId)) items.push({ label: 'Watch the music video', icon: <Clapperboard />, onSelect: () => watchVideo(track) });
  // The song's own page, with what Wikipedia says about it. (Files on this device have no page.)
  const info = track.videoId.startsWith('lf:') ? null : trackLink(track);
  if (info) items.push({ label: 'Song info', icon: <Info />, onSelect: () => { ui.set({ np: false }); nav(`${info.slice(info.indexOf('#') + 1)}&info=1`); } });
  const artist = track.artists?.find((a) => a.id);
  if (artist) items.push({ label: 'Go to artist', icon: <User />, onSelect: () => nav(`/artist/${artist.id}`) });
  if (track.album?.id) items.push({ label: 'Go to album', icon: <Disc3 />, onSelect: () => nav(`/album/${track.album!.id}`) });
  const kept = useStore(device, (s) => s.tracks.some((t) => t.id === track.videoId));
  if (kept) items.push({ label: 'Remove from this device', icon: <HardDrive />, onSelect: () => void removeFromDevice(track.videoId) });
  else if (!track.videoId.startsWith('lf:'))
    items.push({
      label: 'Save on this device',
      icon: <HardDrive />,
      onSelect: () => {
        toast(`Saving “${track.title}”…`);
        void (async () => {
          const stream = needsStream(track.videoId) ? await findStream(track) : null;
          const id = stream?.id || track.videoId;
          if (kindOf(id) !== 'audio' || (needsStream(track.videoId) && !stream)) throw new Error('This song plays in another service’s player, so there is no file to save.');
          await saveCopy(track, (await resolveMedia(id)).url);
        })().catch((err: Error) => toast(err.message, 'error'));
      },
    });
  const page = permalink(track);
  const source = sourceInfo(sourceOf(track.videoId));
  if (page) items.push({ label: `Open on ${source.name}`, icon: <ExternalLink />, onSelect: () => window.open(page, '_blank', 'noopener') });
  return items;
}

export function TrackMenu({ track }: { track: Track }) {
  const items = useTrackMenu(track);
  return (
    <Menu items={items} label={`More options for ${track.title}`}>
      <MoreHorizontal className="h-5 w-5" />
    </Menu>
  );
}

export function LikeButton({ track, className = '' }: { track: Track; className?: string }) {
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        void toggleLike(track);
      }}
      aria-label={liked ? 'Remove from liked songs' : 'Like this song'}
      aria-pressed={liked}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition hover:bg-white/10 ${liked ? 'text-accent' : 'text-dim hover:text-fg'} ${className}`}
    >
      <Heart className="h-[18px] w-[18px]" fill={liked ? 'currentColor' : 'none'} />
    </button>
  );
}

interface RowProps {
  track: Track;
  /** The list this row belongs to; playing the row queues the whole list. */
  queue?: Track[];
  index?: number;
  number?: number;
  showAlbum?: boolean;
  trailing?: ReactNode;
  dense?: boolean;
}

export function TrackRow({ track, queue, index, number, showAlbum, trailing, dense }: RowProps) {
  const isCurrent = useEngine((s) => s.current?.videoId === track.videoId);
  const playing = useEngine((s) => s.playing);
  // The Quick Queue extension: one press puts the song in the queue, another takes it out.
  const quick = useStore(exts, (s) => !!s.on.quickQueue);
  const queued = useEngine((s) => quick && s.queue.some((t, i) => i > s.index && t.videoId === track.videoId));
  const play = () => {
    if (isCurrent) return engine.toggle();
    if (queue) engine.playQueue(queue, index ?? queue.findIndex((t) => t.videoId === track.videoId));
    else engine.playTrack(track);
  };
  return (
    <div
      className={`group flex items-center gap-3 rounded-2xl px-2 transition hover:bg-white/[0.07] ${dense ? 'py-1.5' : 'py-2'} ${isCurrent ? 'bg-art/15' : ''}`}
    >
      {number !== undefined && (
        <span className={`hidden w-6 shrink-0 text-center font-mono text-sm sm:block ${isCurrent ? 'text-art' : 'text-faint'}`}>{number}</span>
      )}
      <button onClick={play} aria-label={`${isCurrent && playing ? 'Pause' : 'Play'} ${track.title}`} className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-raise">
        {track.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(track.thumb, 120)} alt="" loading="lazy" className="h-full w-full object-cover" />}
        <span className={`absolute inset-0 grid place-items-center bg-black/55 transition ${isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
          {isCurrent ? (
            <span className="eq text-art" data-paused={!playing}>
              <i />
              <i />
              <i />
            </span>
          ) : (
            <Play className="h-4 w-4" fill="currentColor" />
          )}
        </span>
      </button>
      <button onClick={play} className="min-w-0 flex-1 text-left" tabIndex={-1}>
        <p className={`truncate text-[15px] font-bold ${isCurrent ? 'text-art' : 'text-fg'}`}>{track.title}</p>
        <p className="truncate text-[13px] text-dim">
          {track.explicit && <span className="mr-1.5 rounded bg-white/20 px-1 text-[10px] font-extrabold text-fg">E</span>}
          {sourceOf(track.videoId) !== 'ak' &&
            sourceOf(track.videoId) !== 'old' &&
            (hasSourceLogo(sourceOf(track.videoId)) ? (
              <span className="mr-1.5 inline-flex align-[-0.18em]" title={`From ${sourceInfo(sourceOf(track.videoId)).name}`}>
                <SourceLogo id={sourceOf(track.videoId)} className="h-3.5 w-3.5" />
              </span>
            ) : (
              <span className="mr-1.5 rounded px-1 text-[10px] font-extrabold text-[#000]" style={{ background: sourceInfo(sourceOf(track.videoId)).color }} title={`From ${sourceInfo(sourceOf(track.videoId)).name}`}>
                {sourceInfo(sourceOf(track.videoId)).short}
              </span>
            ))}
          {track.artist || 'Unknown artist'}
          {showAlbum && track.album?.name ? ` · ${track.album.name}` : ''}
        </p>
      </button>
      {trailing}
      {track.duration > 0 && <span className="hidden shrink-0 font-mono text-xs text-faint sm:block">{fmtTime(track.duration)}</span>}
      {quick && !isCurrent && (
        <button
          onClick={() => {
            const s = engine.getState();
            const at = s.queue.findIndex((t, i) => i > s.index && t.videoId === track.videoId);
            if (at >= 0) engine.removeAt(at);
            else engine.addToQueue([track]);
          }}
          aria-label={queued ? `Take ${track.title} out of the queue` : `Add ${track.title} to the queue`}
          aria-pressed={queued}
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition hover:bg-white/10 ${queued ? 'text-art' : 'text-dim hover:text-fg'}`}
        >
          {queued ? <ListX className="h-[18px] w-[18px]" /> : <ListPlus className="h-[18px] w-[18px]" />}
        </button>
      )}
      <LikeButton track={track} className="hidden sm:grid" />
      <TrackMenu track={track} />
    </div>
  );
}

export function ItemCard({ item, siblings, wide }: { item: Item; siblings: Item[]; wide?: boolean }) {
  const href = hrefFor(item);
  const isCurrent = useEngine((s) => !!item.videoId && s.current?.videoId === item.videoId);
  const video = item.type === 'video' && /ytimg\.com/.test(item.thumb);
  const round = item.type === 'artist';
  const sub = item.videoId ? item.artist : item.subtitle;
  const art = (
    <div className={`relative overflow-hidden bg-raise ${round ? 'aspect-square rounded-full' : video || wide ? 'aspect-video rounded-2xl' : 'aspect-square rounded-2xl'}`}>
      {item.thumb && <img referrerPolicy="no-referrer" src={item.thumb} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />}
      {item.videoId && (
        <span
          className={`absolute bottom-2.5 right-2.5 grid h-11 w-11 place-items-center rounded-full bg-white text-black shadow-xl transition duration-300 ${
            isCurrent ? 'opacity-100' : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100'
          }`}
        >
          <Play className="h-[18px] w-[18px] translate-x-[1px]" fill="currentColor" />
        </span>
      )}
    </div>
  );
  const text = (
    <div className={`mt-3 ${round ? 'text-center' : ''}`}>
      <p className={`line-clamp-2 text-[15px] font-bold leading-snug ${isCurrent ? 'text-art' : ''}`}>{item.title}</p>
      {sub && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-dim">{sub}</p>}
    </div>
  );
  const cls = `group block shrink-0 snap-start text-left ${video || wide ? 'w-60 sm:w-64' : 'w-36 sm:w-44'}`;
  if (href)
    return (
      <Link to={href} className={cls}>
        {art}
        {text}
      </Link>
    );
  return (
    <button onClick={() => playFrom(siblings, item)} className={cls}>
      {art}
      {text}
    </button>
  );
}

export function ShelfHeader({ title, strapline, action }: { title: string; strapline?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        {strapline && <p className="text-xs font-bold uppercase tracking-[0.14em] text-dim">{strapline}</p>}
        <h2 className="truncate font-display text-2xl font-extrabold tracking-tight sm:text-[1.75rem]">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function Scroller({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const by = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="group/scroll relative">
      <div ref={ref} className={`no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:-mx-10 lg:scroll-px-10 lg:px-10 ${className}`}>
        {children}
      </div>
      {[-1, 1].map((dir) => (
        <button
          key={dir}
          onClick={() => by(dir)}
          aria-label={dir < 0 ? 'Scroll back' : 'Scroll forward'}
          className={`glass absolute top-[38%] hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full opacity-0 transition group-hover/scroll:opacity-100 focus-visible:opacity-100 lg:grid ${dir < 0 ? '-left-4' : '-right-4'}`}
        >
          {dir < 0 ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
        </button>
      ))}
    </div>
  );
}

export function ShelfRow({ shelf, index = 0, rows }: { shelf: Shelf; index?: number; /** Always list songs as rows, however few there are. */ rows?: boolean }) {
  const playable = shelf.items.filter((i) => i.videoId);
  const allSongs = playable.length === shelf.items.length && shelf.items.every((i) => i.type === 'song');
  return (
    <section className="rise" style={{ ['--i' as string]: index }}>
      <ShelfHeader
        title={shelf.title || 'More'}
        strapline={shelf.strapline}
        action={
          playable.length > 1 ? (
            <button
              onClick={() => engine.playQueue(playable.map(toTrack), 0)}
              className="glass-soft shrink-0 rounded-full px-4 py-2 text-sm font-bold transition hover:bg-white/[0.14]"
            >
              Play all
            </button>
          ) : undefined
        }
      />
      {allSongs && (rows || shelf.items.length > 4) ? (
        <SongPages items={shelf.items} />
      ) : (
        <Scroller>
          {shelf.items.map((it) => (
            <ItemCard key={`${it.type}-${it.id}`} item={it} siblings={shelf.items} />
          ))}
        </Scroller>
      )}
    </section>
  );
}

/** "Quick picks" layout: columns of four songs that page sideways. */
export function SongPages({ items }: { items: Item[] }) {
  const tracks = items.filter((i) => i.videoId).map(toTrack);
  const pages: Track[][] = [];
  for (let i = 0; i < tracks.length; i += 4) pages.push(tracks.slice(i, i + 4));
  return (
    <Scroller className="!gap-3">
      {pages.map((page, p) => (
        <div key={p} className="w-[86vw] max-w-[26rem] shrink-0 snap-start">
          {page.map((t, i) => (
            <TrackRow key={t.videoId} track={t} queue={tracks} index={p * 4 + i} showAlbum />
          ))}
        </div>
      ))}
    </Scroller>
  );
}
