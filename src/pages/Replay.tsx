import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ListPlus, Play, Shuffle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { deviceReplay, type Replay as ReplayData } from '../lib/replay';
import { rowToTrack, sizedThumb, type DbTrackRow } from '../lib/types';
import { TrackRow } from '../components/Cards';
import { Empty, Sheet, ShelfSkeleton, Spinner, TopBar, useAsync } from '../components/ui';
import { Scroller } from '../components/Cards';
import ReplayCover from '../components/ReplayCover';
import { refreshPlaylists } from '../lib/library';
import { collections, type Collection } from '../lib/recap';
import { plus } from '../lib/plus';
import { toast, useStore } from '../lib/store';

/**
 * The year so far: most-played songs and artists, counted from the plays themselves; the Replay collection (playlists
 * made from when and how often songs were played, each with a cover drawn for it).
 */
export default function Replay() {
  const { user } = useAuth();
  const year = new Date().getFullYear();
  const { data, loading } = useAsync<{ replay: ReplayData; where: string }>(async () => {
    const here = deviceReplay();
    if (!user) return { replay: here, where: 'Counted on this device. Sign in to keep the count in your account.' };
    const account = await api<ReplayData>('/api/library?type=replay').catch(() => null);
    // The account couldn't be asked: this device's own count is shown, and the page says so.
    if (!account) return { replay: here, where: 'Your account’s count couldn’t be had just now, so this is what this device has counted. Open the page again in a moment.' };
    // Whichever count is fuller: the account's only began when Replay was added.
    return account.plays >= here.plays ? { replay: account, where: 'Counted in your account.' } : { replay: here, where: 'Counted on this device.' };
  }, [user?.id]);

  const r = data?.replay;
  const tracks = (r?.songs || []).map((s) => rowToTrack(s as unknown as DbTrackRow));
  // The collection also reads this device's listening log: it is made again when the log grows.
  const logged = useStore(plus, (p) => p.log.length);
  const cols = useMemo(() => collections(r && r.plays ? r : null), [r, logged]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<Collection | null>(null);
  const [saving, setSaving] = useState(false);
  const keep = async (c: Collection) => {
    if (!user) return toast('Sign in to keep it as a playlist', 'info');
    setSaving(true);
    try {
      await api('/api/playlists', { method: 'POST', body: { title: `${c.title} · Replay ’${String(year).slice(2)}`, description: c.about, tracks: c.tracks } });
      await refreshPlaylists();
      toast(`“${c.title}” is in your playlists`, 'ok');
    } catch (err) {
      toast(`It couldn’t be saved: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <TopBar kicker="Your year so far" title={`Replay ’${String(year).slice(2)}`} />
      {loading ? (
        <ShelfSkeleton rows={2} />
      ) : !r || !r.plays ? (
        <Empty icon={<Play className="h-6 w-6" />} title={`Nothing counted yet for ${year}`}>
          {user && data?.where.startsWith('Your account') ? `${data.where} ` : ''}
          Every song you play from now on is counted, and your most-played songs and artists appear here.{' '}
          <Link to="/" className="font-bold text-fg underline">
            Find something to play
          </Link>
          .
        </Empty>
      ) : (
        <div className="space-y-10">
          <section className="rise grid grid-cols-3 gap-3">
            {[
              [r.plays.toLocaleString(), r.plays === 1 ? 'play' : 'plays'],
              [r.minutes.toLocaleString(), 'minutes'],
              [r.artists.length >= 10 ? '10+' : String(r.artists.length), r.artists.length === 1 ? 'artist' : 'artists'],
            ].map(([n, label]) => (
              <div key={label} className="glass-soft rounded-3xl p-4">
                <p className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{n}</p>
                <p className="text-[13px] font-semibold text-dim">{label}</p>
              </div>
            ))}
          </section>
          <p className="-mt-6 text-[13px] text-dim">{data?.where}</p>

          {cols.length > 0 && (
            <section className="rise" aria-labelledby="rp-col">
              <h2 id="rp-col" className="mb-1 font-display text-2xl font-bold tracking-tight">
                Your Replay collection
              </h2>
              <p className="mb-4 text-[14px] text-dim">Playlists made from when and how often you played things. More appear as this device’s listening log fills.</p>
              <Scroller className="!gap-4">
                {cols.map((c) => (
                  <button key={c.id} onClick={() => setOpen(c)} className="group w-[44vw] max-w-[12.5rem] shrink-0 snap-start text-left" aria-label={`Open ${c.title}: ${c.tracks.length} songs`}>
                    <ReplayCover id={c.id} title={c.title} year={year} className="aspect-square w-full rounded-[20px] shadow-lg transition duration-300 group-hover:scale-[1.03]" />
                    <span className="mt-2 block truncate text-[15px] font-bold">{c.title}</span>
                    <span className="block text-[13px] text-dim">{c.tracks.length} songs</span>
                  </button>
                ))}
              </Scroller>
            </section>
          )}

          <section className="rise">
            <h2 className="mb-4 font-display text-2xl font-bold tracking-tight">Top artists</h2>
            <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
              {r.artists.map((a, i) => (
                <Link key={a.name} to={`/search?${new URLSearchParams({ q: a.name, f: 'artists' })}`} className="w-24 shrink-0 text-center">
                  <span className="relative block aspect-square overflow-hidden rounded-full bg-raise">
                    {a.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(a.thumb, 240)} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    <span className="absolute bottom-0 left-0 grid h-7 w-7 place-items-center rounded-full bg-black/80 font-mono text-xs font-bold">{i + 1}</span>
                  </span>
                  <span className="mt-2 block truncate text-sm font-bold">{a.name}</span>
                  <span className="block text-xs text-dim">
                    {a.plays} {a.plays === 1 ? 'play' : 'plays'}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          <section className="rise">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <h2 className="mr-auto font-display text-2xl font-bold tracking-tight">Top songs</h2>
              <button onClick={() => engine.playQueue(tracks, 0)} className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-black">
                <Play className="h-4 w-4" fill="currentColor" /> Play
              </button>
              <button
                onClick={() => {
                  if (!engine.getState().shuffle) engine.toggleShuffle();
                  engine.playQueue(tracks, Math.floor(Math.random() * tracks.length));
                }}
                className="glass-soft flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold"
              >
                <Shuffle className="h-4 w-4" /> Shuffle
              </button>
            </div>
            <div className="grid gap-x-6 lg:grid-cols-2">
              {tracks.map((t, i) => (
                <TrackRow key={t.videoId} track={t} queue={tracks} index={i} number={i + 1} trailing={<span className="shrink-0 font-mono text-xs text-dim">×{r.songs[i].plays}</span>} />
              ))}
            </div>
          </section>
        </div>
      )}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.title || 'Replay'} wide>
        {open && (
          <>
            <div className="mb-4 flex items-center gap-4">
              <ReplayCover id={open.id} title={open.title} year={year} className="h-28 w-28 shrink-0 rounded-2xl shadow-lg sm:h-36 sm:w-36" />
              <div className="min-w-0">
                <p className="text-[14px] leading-snug text-dim">{open.about}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      engine.playQueue(open.tracks, 0);
                      setOpen(null);
                    }}
                    className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-extrabold text-black"
                  >
                    <Play className="h-4 w-4" fill="currentColor" /> Play
                  </button>
                  <button onClick={() => void keep(open)} disabled={saving} className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-50">
                    {saving ? <Spinner className="h-4 w-4" /> : <ListPlus className="h-4 w-4" />} Keep as a playlist
                  </button>
                </div>
              </div>
            </div>
            {open.tracks.map((t, i) => (
              <TrackRow key={t.videoId} track={t} queue={open.tracks} index={i} number={i + 1} dense />
            ))}
          </>
        )}
      </Sheet>
    </>
  );
}
