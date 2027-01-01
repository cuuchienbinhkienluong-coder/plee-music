import ExportMenu from '../components/ExportMenu';
import PlaylistExtender from '../components/PlaylistExtender';
import { addons } from '../lib/addons';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { SmartMixButton } from '../components/MixPanel';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Activity, RefreshCw, ArrowDown, ArrowUp, Camera, Globe, ImageOff, Lock, Pencil, Pin, PinOff, Play, Share2, Shuffle, Trash2, X } from 'lucide-react';
import { getTempo } from '../lib/trackinfo';
import { energyArc, energyOf, inBatches } from '../lib/smartmix';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { library, refreshPlaylists } from '../lib/library';
import { readImport } from './Import';
import { toast, settings, useStore } from '../lib/store';
import { appUrl, share } from '../lib/share';
import { sizedThumb, rowToTrack, type DbTrackRow } from '../lib/types';
import CoverArt from '../components/CoverArt';
import { TrackRow } from '../components/Cards';
import { Empty, ErrorBox, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';

interface PlaylistDetail {
  id: string;
  title: string;
  description: string | null;
  cover_url: string | null;
  is_public: boolean;
  owner_name: string | null;
  mine: boolean;
  tracks: (DbTrackRow & { id: number })[];
  /** Songs pinned to the top (up to three), by id. */
  pins?: string[];
  /** The link this playlist was imported from, and when it was last synced with it. Shown to its owner. */
  source_url?: string | null;
  synced_at?: string | null;
}

/** Centre-crop to a square and re-encode, so any phone photo uploads quickly as a ~1000px JPEG. */
async function squareJpeg(file: File, size = 1000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That file isn’t an image this browser can read.'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('That image is empty.');
    const out = Math.min(size, side);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser can’t process images.');
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A playlist stored in this app (yours, or one shared by the community). */
export default function PlaylistPage() {
  const wideCover = useStore(settings, (x) => x.pageCoverFull);
  const extend = useStore(addons, (x) => x.extender);
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload } = useAsync(() => api<PlaylistDetail>(`/api/playlists?id=${encodeURIComponent(id)}`), [id]);
  const file = useRef<HTMLInputElement>(null);
  // Another of this account's devices changed the library: show what this playlist holds now.
  const remote = useStore(library, (x) => x.remote);
  const seenRemote = useRef(remote);
  useEffect(() => {
    if (remote !== seenRemote.current) {
      seenRemote.current = remote;
      reload();
    }
  }, [remote, reload]);
  const [syncing, setSyncing] = useState(false);
  /** Bring an imported playlist in line with the link it came from. */
  const sync = async () => {
    if (!data?.source_url) return;
    setSyncing(true);
    try {
      const fresh = await readImport(data.source_url);
      const r = await api<{ added: number; removed: number; total: number }>('/api/playlists', { method: 'POST', body: { action: 'mirror', playlistId: data.id, tracks: fresh.tracks } });
      toast(r.added || r.removed ? `Synced with ${fresh.service}: ${r.added} added, ${r.removed} removed` : `Already up to date with ${fresh.service}`, 'ok');
      reload();
      void refreshPlaylists();
    } catch (err) {
      toast(`Couldn’t sync: ${(err as Error).message}`, 'error');
    } finally {
      setSyncing(false);
    }
  };
  const [uploading, setUploading] = useState(false);
  const [coverError, setCoverError] = useState('');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Energy order: each song's energy figure once worked out, and whether that is under way.
  const [energy, setEnergy] = useState<Map<string, number | null> | null>(null);
  const [sorting, setSorting] = useState(false);
  // Thousand-song playlists are drawn a couple of hundred rows at a time.
  const [shown, setShown] = useState(200);
  // Shown instantly after an upload so the cover effect plays without waiting for a refetch.
  const [localCover, setLocalCover] = useState<string | null | undefined>(undefined);

  if (loading && !data)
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
        <TopBar title="Playlist" />
        <ErrorBox message={error || 'Playlist not found'} onRetry={reload} />
      </>
    );

  // What is shown: pinned songs first, then the rest in playlist order, or as an energy arc when that is switched on.
  const pins = (data.pins || []).filter((id) => data.tracks.some((t) => t.video_id === id));
  const pinned = pins.map((id) => data.tracks.find((t) => t.video_id === id)!);
  const others = data.tracks.filter((t) => !pins.includes(t.video_id));
  const rows = [...pinned, ...(energy ? energyArc(others, (t) => energy.get(t.video_id) ?? null) : others)];
  const tracks = rows.map(rowToTrack);
  const cover = localCover !== undefined ? localCover : data.cover_url;

  const sortByEnergy = async () => {
    if (energy) return setEnergy(null);
    if (data.tracks.length > 300) return toast('Energy order works on playlists of up to 300 songs');
    setSorting(true);
    try {
      const all = data.tracks.map(rowToTrack);
      const found = await inBatches(all, 4, (t) => getTempo(t).then(energyOf, () => null));
      const known = found.filter((v) => v != null).length;
      if (!known) return toast('Nothing is known about the tempo or loudness of these songs, so they stay as they are');
      setEnergy(new Map(all.map((t, i) => [t.videoId, found[i]])));
      toast(`Ordered by energy: mellow, up to a peak, then winding down${known < all.length ? ` (${all.length - known} songs with no figures sit mid-climb)` : ''}`, 'ok');
    } finally {
      setSorting(false);
    }
  };
  const saveOrder = () => mutate(() => api('/api/playlists', { method: 'PUT', body: { action: 'reorder', playlistId: data.id, order: rows.map((t) => t.id) } }), 'This order is now the playlist’s own').then(() => setEnergy(null));
  const togglePin = (videoId: string, on: boolean) => {
    if (on && pins.length >= 3) return toast('Three songs are pinned already. Unpin one first.');
    void mutate(() => api('/api/playlists', { method: 'PUT', body: { action: 'pin', playlistId: data.id, videoId, on } }), on ? 'Pinned to the top' : 'Unpinned');
  };
  const shownCover = cover || tracks[0]?.thumb || '';

  const mutate = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast(okMsg, 'ok');
      reload();
      void refreshPlaylists();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setCoverError('');
    if (!f.type.startsWith('image/')) return setCoverError('Choose an image file (JPEG, PNG or WebP).');
    if (f.size > 20 * 1024 * 1024) return setCoverError('That photo is over 20 MB. Choose a smaller one.');
    setUploading(true);
    try {
      const fileBase64 = await squareJpeg(f);
      const updated = await api<{ cover_url: string }>('/api/playlists', { method: 'POST', body: { action: 'cover', playlistId: data.id, fileBase64 } });
      setLocalCover(updated.cover_url);
      void refreshPlaylists();
      toast('Cover updated', 'ok');
    } catch (err) {
      setCoverError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const removeCover = async () => {
    setUploading(true);
    setCoverError('');
    try {
      await api('/api/playlists', { method: 'DELETE', body: { action: 'cover', playlistId: data.id } });
      setLocalCover(null);
      void refreshPlaylists();
    } catch (err) {
      setCoverError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const saveDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setFormError('A playlist needs a name.');
    setFormError('');
    await mutate(() => api('/api/playlists', { method: 'PUT', body: { id: data.id, title: title.trim(), description: desc.trim() } }), 'Playlist updated');
    setEditing(false);
  };

  const move = (i: number, dir: -1 | 1) => {
    const order = rows.map((t) => t.id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void mutate(() => api('/api/playlists', { method: 'PUT', body: { action: 'reorder', playlistId: data.id, order } }));
  };

  return (
    <>
      {wideCover && shownCover && (
        <div className="page-hero" aria-hidden>
          <img referrerPolicy="no-referrer" src={sizedThumb(shownCover, 1000)} alt="" />
        </div>
      )}
      <header className="rise mb-9 flex flex-col gap-6 sm:flex-row sm:items-end">
        {/* The owner keeps the small cover: it carries the photo controls. */}
        <div className={`mx-auto w-56 shrink-0 sm:mx-0 sm:w-64 ${wideCover && shownCover && !data.mine ? 'hidden' : ''}`}>
          <div className="relative">
            <CoverArt src={shownCover} alt="" className="aspect-square w-full shadow-2xl" radius="rounded-3xl" />
            {uploading && (
              <div className="absolute inset-0 z-10 grid place-items-center rounded-3xl bg-black/60">
                <Spinner className="h-8 w-8" />
              </div>
            )}
          </div>
          {data.mine && (
            <div className="mt-3 flex gap-2">
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onFile} aria-label="Upload a cover photo" tabIndex={-1} />
              <button onClick={() => file.current?.click()} disabled={uploading} className="glass-soft flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition hover:bg-white/[0.14] disabled:opacity-60">
                <Camera className="h-4 w-4" /> {cover ? 'Change photo' : 'Add photo cover'}
              </button>
              {cover && (
                <button onClick={() => void removeCover()} disabled={uploading} aria-label="Remove the cover photo" className="glass-soft grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/[0.14] disabled:opacity-60">
                  <ImageOff className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
          {coverError && (
            <p className="mt-2 text-sm font-semibold text-amber" role="alert">
              {coverError}
            </p>
          )}
        </div>

        <div className="min-w-0 flex-1">
          {editing ? (
            <form onSubmit={saveDetails} noValidate className="flex max-w-xl flex-col gap-3">
              <label htmlFor="edit-title" className="text-sm font-extrabold">
                Name
              </label>
              <input id="edit-title" autoFocus value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!formError} className="rounded-2xl bg-white/10 px-4 py-3 text-lg font-bold outline-none focus:bg-white/[0.15]" />
              {formError && (
                <p className="text-sm font-semibold text-amber" role="alert">
                  {formError}
                </p>
              )}
              <label htmlFor="edit-desc" className="text-sm font-extrabold">
                Description
              </label>
              <textarea id="edit-desc" value={desc} maxLength={500} rows={3} onChange={(e) => setDesc(e.target.value)} className="rounded-2xl bg-white/10 px-4 py-3 text-[15px] outline-none focus:bg-white/[0.15]" />
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="rounded-full bg-accent px-5 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">
                  Save
                </button>
                <button type="button" onClick={() => setEditing(false)} className="rounded-full bg-white/10 px-5 py-2.5 text-sm font-bold">
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.16em] text-dim">
                {data.is_public ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {data.is_public ? 'Public playlist' : 'Private playlist'}
              </p>
              <h1 className="mt-1 font-display text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">{data.title}</h1>
              {data.description && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-dim">{data.description}</p>}
              <p className="mt-2 text-[15px] font-semibold text-dim">
                <span className="text-fg">{data.mine ? 'You' : data.owner_name || 'Listener'}</span> · {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
              </p>
            </>
          )}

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
            {data.mine && data.source_url && (
              <button onClick={() => void sync()} disabled={syncing} title={`Bring this playlist in line with ${new URL(data.source_url).hostname.replace(/^(open|music|www)\./, '')}${data.synced_at ? `. Last synced ${new Date(data.synced_at).toLocaleString()}` : ''}`} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50">
                <RefreshCw className={`h-[18px] w-[18px] ${syncing ? 'animate-spin' : ''}`} /> Sync
              </button>
            )}
            <ExportMenu title={data.title} by={data.mine ? 'Your playlist' : data.owner_name || ''} tracks={tracks} className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]" />
            <button
              onClick={() => (data.is_public ? void share({ title: data.title, text: `${data.title}: a playlist on Plee Music`, url: appUrl(`/library/playlist/${data.id}`) }) : toast('This playlist is private. Make it public first, so the link works for other people.'))}
              className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]"
            >
              <Share2 className="h-[18px] w-[18px]" /> Share
            </button>
            {data.mine && !editing && (
              <>
                <button
                  onClick={() => {
                    setTitle(data.title);
                    setDesc(data.description || '');
                    setEditing(true);
                  }}
                  className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]"
                >
                  <Pencil className="h-4 w-4" /> Edit
                </button>
                <button
                  onClick={() => void mutate(() => api('/api/playlists', { method: 'PUT', body: { id: data.id, is_public: !data.is_public } }), data.is_public ? 'Playlist is now private' : 'Playlist is now public')}
                  disabled={busy}
                  className="glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-60"
                >
                  {data.is_public ? <Lock className="h-4 w-4" /> : <Globe className="h-4 w-4" />} {data.is_public ? 'Make private' : 'Make public'}
                </button>
                {confirming ? (
                  <span className="flex items-center gap-2 rounded-full bg-accent-soft py-1.5 pl-4 pr-1.5 text-sm font-bold">
                    Delete for good?
                    <button
                      onClick={async () => {
                        try {
                          await api('/api/playlists', { method: 'DELETE', body: { id: data.id } });
                          await refreshPlaylists();
                          toast('Playlist deleted', 'ok');
                          nav('/library');
                        } catch (err) {
                          toast((err as Error).message, 'error');
                        }
                      }}
                      className="rounded-full bg-accent px-4 py-2 text-white"
                    >
                      Delete
                    </button>
                    <button onClick={() => setConfirming(false)} className="rounded-full bg-white/15 px-4 py-2">
                      Keep
                    </button>
                  </span>
                ) : (
                  <button onClick={() => setConfirming(true)} aria-label="Delete playlist" className="glass-soft grid h-12 w-12 place-items-center rounded-full transition hover:bg-white/[0.14] hover:text-accent">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      {tracks.length ? (
        <div className="rise" style={{ ['--i' as string]: 1 }}>
          {extend && data.mine && <PlaylistExtender playlistId={data.id} tracks={tracks} pins={pins} onAdded={reload} />}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button onClick={() => void sortByEnergy()} disabled={sorting || tracks.length < 3} aria-pressed={!!energy} className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition disabled:opacity-50 ${energy ? 'bg-white text-black' : 'glass-soft hover:bg-white/[0.14]'}`}>
              {sorting ? <Spinner className="h-4 w-4" /> : <Activity className="h-4 w-4" />} {sorting ? 'Reading the songs…' : energy ? 'Energy order: on' : 'Order by energy'}
            </button>
            {energy && data.mine && data.tracks.length <= 500 && (
              <button onClick={() => void saveOrder()} disabled={busy} className="glass-soft rounded-full px-4 py-2 text-sm font-bold transition hover:bg-white/[0.14] disabled:opacity-50">
                Keep this order
              </button>
            )}
            {pins.length > 0 && (
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-dim">
                <Pin className="h-3.5 w-3.5" /> {pins.length} pinned to the top
              </span>
            )}
          </div>
          {rows.slice(0, shown).map((row, i) => (
            <TrackRow
              key={row.id}
              track={tracks[i]}
              queue={tracks}
              index={i}
              number={i + 1}
              showAlbum
              trailing={
                data.mine ? (
                  <span className="flex shrink-0 items-center">
                    <button
                      onClick={() => togglePin(row.video_id, !pins.includes(row.video_id))}
                      disabled={busy}
                      aria-pressed={pins.includes(row.video_id)}
                      aria-label={pins.includes(row.video_id) ? `Unpin ${row.title}` : `Pin ${row.title} to the top`}
                      className={`grid h-8 w-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-25 sm:h-9 sm:w-9 ${pins.includes(row.video_id) ? 'text-accent' : 'text-dim hover:text-fg'}`}
                    >
                      {pins.includes(row.video_id) ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                    </button>
                    <button onClick={() => move(i, -1)} disabled={busy || !!energy || i <= pins.length} aria-label={`Move ${row.title} up`} className="grid h-8 w-8 place-items-center rounded-full text-dim hover:bg-white/10 sm:h-9 sm:w-9 hover:text-fg disabled:opacity-25">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button onClick={() => move(i, 1)} disabled={busy || !!energy || i < pins.length || i === tracks.length - 1} aria-label={`Move ${row.title} down`} className="grid h-8 w-8 place-items-center rounded-full text-dim hover:bg-white/10 sm:h-9 sm:w-9 hover:text-fg disabled:opacity-25">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => void mutate(() => api('/api/playlists', { method: 'DELETE', body: { action: 'removeTrack', playlistId: data.id, trackId: row.id } }))}
                      disabled={busy}
                      aria-label={`Remove ${row.title} from this playlist`}
                      className="grid h-8 w-8 place-items-center rounded-full text-dim hover:bg-white/10 sm:h-9 sm:w-9 hover:text-accent disabled:opacity-25"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </span>
                ) : pins.includes(row.video_id) ? (
                  <Pin className="mr-2 h-4 w-4 shrink-0 text-accent" aria-label="Pinned" />
                ) : undefined
              }
            />
          ))}
          {shown < data.tracks.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button onClick={() => setShown((n) => n + 200)} className="glass-soft rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]">
                Show 200 more
              </button>
              <button onClick={() => setShown(data.tracks.length)} className="glass-soft rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14]">
                Show all {data.tracks.length}
              </button>
              <span className="text-[13px] text-dim">
                Showing {shown} of {data.tracks.length}. Play uses the whole playlist.
              </span>
            </div>
          )}
        </div>
      ) : (
        <Empty icon={<Play className="h-6 w-6" />} title="This playlist is empty">
          {data.mine ? (
            <>
              Find songs in{' '}
              <Link to="/search" className="font-bold text-fg underline">
                Search
              </Link>{' '}
              and choose “Add to playlist” from the … menu.
            </>
          ) : (
            'Nothing has been added yet.'
          )}
        </Empty>
      )}
    </>
  );
}
