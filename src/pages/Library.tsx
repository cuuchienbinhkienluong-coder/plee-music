import { ratings } from '../lib/ratings';
import { follows } from '../lib/follows';
import { exts } from '../lib/extensions';
import { podcasts } from '../lib/podcasts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AudioWaveform, Info, ListChecks, TimerReset, Newspaper, NotebookPen, ScanText, Star, Users, Mic, Bookmark, ChevronRight, CircleUserRound, Gamepad2, Trophy, Import, Puzzle, Wand2, Clock, Download, Folder, Heart, ListMusic, Lock, Play, Plus, Trash2, ListFilter, Sparkles, MonitorPlay, Images, Search, Blocks } from 'lucide-react';
import { useAuth, userName } from '../contexts/AuthContext';
import { device, deviceTrack } from '../lib/device';
import { deviceReplay } from '../lib/replay';
import { sizedThumb } from '../lib/types';
import Logo from '../components/Logo';
import { Scroller } from '../components/Cards';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { clearHistory, library, refreshPlaylists } from '../lib/library';
import { settings, toast, useStore } from '../lib/store';
import { moments } from '../lib/moments';
import { ytm } from '../lib/ytm';
import type { SavedJam } from '../lib/jam';
import { TrackRow } from '../components/Cards';
import PlaylistCover from '../components/PlaylistCover';
import { Chip, Empty, ErrorBox, Spinner, TopBar, useAsync } from '../components/ui';

type Tab = 'playlists' | 'liked' | 'history' | 'jams';

function NewPlaylist() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [isPublic, setPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nav = useNavigate();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) return setError('Give the playlist a name.');
    setBusy(true);
    setError('');
    try {
      const p = await api<{ id: string }>('/api/playlists', { method: 'POST', body: { title: name, is_public: isPublic } });
      await refreshPlaylists();
      nav(`/library/playlist/${p.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="group block text-left">
        <span className="grid aspect-square w-full place-items-center rounded-2xl border-2 border-dashed border-white/20 text-dim transition group-hover:border-accent group-hover:text-accent">
          <Plus className="h-10 w-10" />
        </span>
        <span className="mt-3 block text-[15px] font-bold">New playlist</span>
        <span className="block text-[13px] text-dim">Add songs and a photo cover</span>
      </button>
    );
  return (
    <form onSubmit={submit} noValidate className="glass-soft col-span-2 flex flex-col gap-3 rounded-3xl p-4">
      <label htmlFor="pl-title" className="text-sm font-extrabold">
        Playlist name
      </label>
      <input
        id="pl-title"
        autoFocus
        value={title}
        maxLength={120}
        onChange={(e) => setTitle(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? 'pl-error' : undefined}
        placeholder="Late night drive"
        className="rounded-2xl bg-white/10 px-4 py-3 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]"
      />
      {error && (
        <p id="pl-error" className="text-sm font-semibold text-amber" role="alert">
          {error}
        </p>
      )}
      <label className="flex items-center gap-2.5 text-sm font-semibold text-dim">
        <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
        Share on the home page under “From the community”
      </label>
      <div className="mt-1 flex gap-2">
        <button type="submit" disabled={busy} className="flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">
          {busy && <Spinner className="h-4 w-4" />} Create
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-white/10 px-5 py-2.5 text-sm font-bold">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Jams() {
  const { data, loading, error, reload } = useAsync(() => api<SavedJam[]>('/api/jams?scope=mine'), []);
  const nav = useNavigate();
  const remove = async (id: string) => {
    try {
      await api('/api/jams', { method: 'DELETE', body: { id } });
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  if (loading) return <div className="skeleton h-24 rounded-3xl" aria-busy="true" />;
  if (error) return <ErrorBox message={`Your remixes couldn’t be loaded: ${error}`} onRetry={reload} />;
  if (!data?.length)
    return (
      <Empty icon={<AudioWaveform className="h-6 w-6" />} title="No saved remixes">
        Put one song’s vocals over another’s beat in{' '}
        <Link to="/remixy" className="font-bold text-fg underline">
          Remixy
        </Link>{' '}
        and save it here.
      </Empty>
    );
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {data.map((j) => (
        <li key={j.id} className="glass-soft flex items-center gap-3 rounded-3xl p-3">
          <button onClick={() => nav('/remixy', { state: { jam: j } })} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Open the remix ${j.title}`}>
            <span className="relative h-14 w-20 shrink-0">
              <img referrerPolicy="no-referrer" src={j.config.inst.song.thumb || ''} alt="" className="absolute left-0 top-0 h-14 w-14 rounded-xl object-cover" />
              <img referrerPolicy="no-referrer" src={j.config.vocal.song.thumb || ''} alt="" className="absolute right-0 top-0 h-14 w-14 rounded-xl object-cover ring-2 ring-black" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-bold">{j.title}</span>
              <span className="block truncate text-[13px] text-dim">
                {j.config.inst.song.title} × {j.config.vocal.song.title}
              </span>
            </span>
          </button>
          <button onClick={() => void remove(j.id)} aria-label={`Delete the remix ${j.title}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-accent">
            <Trash2 className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The cards at the top: how much has been played on this device this year, and what most. They open Replay. */
function Stats() {
  const { user } = useAuth();
  // Read again whenever a song starts, so the numbers are never a song behind.
  useStore(library, (s) => s.history);
  const r = deviceReplay();
  const top = r.artists[0];
  const song = r.songs[0];
  const since = user?.created_at ? new Date(user.created_at) : null;
  const card = 'dark-scope relative flex h-[11.5rem] w-[78vw] max-w-[22rem] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-[26px] p-5 ring-1 ring-white/10 transition hover:brightness-110';
  const glow = { background: 'radial-gradient(120% 95% at 50% 35%, color-mix(in srgb, var(--color-accent) 46%, #241016), #1b0d12 78%)' };
  const small = 'text-[13px] font-medium uppercase tracking-[0.16em] text-white/70';
  const mono = 'truncate font-mono text-[19px] font-bold uppercase tracking-[0.1em]';
  return (
    <Scroller className="mb-7 !gap-3.5">
      <Link to="/replay" className={card} style={glow} aria-label={`${r.minutes} minutes listened this year, in ${r.plays} plays. Open Replay`}>
        <Logo className="absolute right-5 top-5 h-5 !bg-white/85" />
        <span className="font-display text-[2rem] font-extrabold leading-none">{r.minutes.toLocaleString('en-US')}</span>
        <span className={`${small} mt-1`}>Minutes listened</span>
        <span className="mt-5 flex items-end justify-between gap-4">
          <span className="min-w-0">
            <span className={`block ${mono}`}>{user ? userName(user) : 'This device'}</span>
            <span className="block text-[14px] text-white/65">
              {r.plays.toLocaleString('en-US')} {r.plays === 1 ? 'play' : 'plays'} · {r.year}
            </span>
          </span>
          {since && (
            <span className="shrink-0 text-right">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/60">Member since</span>
              <span className="block font-mono text-[17px] font-bold tracking-[0.12em]">
                {String(since.getMonth() + 1).padStart(2, '0')}/{String(since.getFullYear()).slice(2)}
              </span>
            </span>
          )}
        </span>
      </Link>
      {top && (
        <Link to="/replay" className={card} style={glow} aria-label={`Your top artist this year is ${top.name}. Open Replay`}>
          {top.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(top.thumb, 300)} alt="" className="absolute right-5 top-5 h-14 w-14 rounded-full object-cover ring-1 ring-white/20" />}
          <span className={small}>Your top artist</span>
          <span className="mt-1 line-clamp-2 font-display text-[1.7rem] font-extrabold uppercase leading-[1.05] tracking-tight">{top.name}</span>
          <span className="mt-2 text-[14px] text-white/65">
            {top.plays.toLocaleString('en-US')} {top.plays === 1 ? 'play' : 'plays'} · {r.year}
          </span>
        </Link>
      )}
      {song && (
        <Link to="/replay" className={card} style={glow} aria-label={`Your top song this year is ${song.title} by ${song.artist}. Open Replay`}>
          {song.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(song.thumb, 300)} alt="" className="absolute right-5 top-5 h-14 w-14 rounded-2xl object-cover ring-1 ring-white/20" />}
          <span className={small}>Your top song</span>
          <span className="mt-1 line-clamp-2 font-display text-[1.7rem] font-extrabold leading-[1.05] tracking-tight">{song.title}</span>
          <span className="mt-2 truncate text-[14px] text-white/65">
            {song.artist} · {song.plays.toLocaleString('en-US')} {song.plays === 1 ? 'play' : 'plays'}
          </span>
        </Link>
      )}
    </Scroller>
  );
}

/** The plain rows under the cards, and what is kept on this device. These need no account. */
function Shelves() {
  const kept = useStore(device, (s) => s.tracks);
  const tracks = kept.map(deviceTrack);
  const saved = kept.filter((t) => !t.id.startsWith('lf:')).length;
  const labs = useStore(settings, (x) => x.labs);
  const ytmName = useStore(ytm, (x) => x.linked?.name || '');
  const marked = useStore(moments, (x) => x.list.length);
  const pods = useStore(podcasts, (x) => x.subs.length);
  const noPods = useStore(exts, (x) => !!x.on.hidePodcasts);
  const rated = useStore(ratings, (x) => x.list.length);
  const followed = useStore(follows, (x) => x.list.length);
  const rows = [
    { to: '/device', icon: Download, label: 'Downloads', note: saved ? String(saved) : '' },
    { to: '/device', icon: Folder, label: 'Local Music', note: kept.length - saved ? String(kept.length - saved) : '' },
    { to: '/smart', icon: ListFilter, label: 'Smart Playlists', note: '' },
    // The Hide Podcasts extension takes this row out.
    ...(noPods ? [] : [{ to: '/podcasts', icon: Mic, label: 'Podcasts', note: pods ? String(pods) : '' }]),
    { to: '/extras', icon: Sparkles, label: 'Extras', note: '' },
    { to: '/addons', icon: Puzzle, label: 'Add-ons and extensions', note: '' },
    { to: '/ytmusic', icon: CircleUserRound, label: 'YouTube Music account', note: ytmName },
    { to: '/import', icon: Import, label: 'Import from Spotify, Apple Music, YouTube Music, Tidal', note: '' },
    { to: '/replay', icon: Sparkles, label: 'Replay', note: '' },
    { to: '/billboard', icon: Trophy, label: 'Billboard Charts', note: '' },
    { to: '/news', icon: Newspaper, label: 'Music News', note: 'Billboard · Genius' },
    { to: '/lyric-analysis', icon: ScanText, label: 'Lyric Analysis', note: '' },
    { to: '/ratings', icon: Star, label: 'My Ratings', note: rated ? String(rated) : '' },
    { to: '/following', icon: Users, label: 'Following', note: followed ? String(followed) : '' },
    { to: '/diary', icon: NotebookPen, label: 'Listening Diary', note: '' },
    { to: '/guess', icon: Gamepad2, label: 'Guess the Song', note: '' },
    ...(labs.moments ? [{ to: '/moments', icon: Bookmark, label: 'Song Moments', note: marked ? String(marked) : '' }] : []),
    ...(labs.feel ? [{ to: '/feel', icon: Wand2, label: 'Find by Feel', note: '' }] : []),
    { to: '/everywhere', icon: Search, label: 'Everywhere', note: 'Songs, videos and pictures in one search' },
    { to: '/extensions', icon: Blocks, label: 'Extensions', note: '100 for Plee, Pleetube and Pleeterest' },
    { to: '/tube', icon: MonitorPlay, label: 'Pleetube', note: 'Videos' },
    { to: '/pins', icon: Images, label: 'Pleeterest', note: 'Pictures · Pinterest' },
    { to: '/lrc-editor', icon: TimerReset, label: 'LRC Editor', note: '' },
    { to: '/top100', icon: ListChecks, label: 'Top 100 Features', note: '' },
    { to: '/about', icon: Info, label: 'About Plee Music', note: 'Nguyên' },
  ];
  return (
    <>
      <ul className="mb-8">
        {rows.map((r) => (
          <li key={r.label} className="border-b border-white/[0.09] last:border-0">
            <Link to={r.to} className="flex items-center gap-4 py-[1.05rem] text-[19px] transition hover:text-white/75">
              <r.icon className="h-6 w-6 shrink-0" strokeWidth={2.2} />
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.note && <span className="text-[15px] text-dim">{r.note}</span>}
              <ChevronRight className="h-5 w-5 shrink-0 text-faint" />
            </Link>
          </li>
        ))}
      </ul>
      {tracks.length > 0 && (
        <section className="mb-9">
          <h2 className="mb-3 text-[19px] font-semibold">On Device</h2>
          <Scroller className="!gap-3.5">
            {tracks.slice(0, 16).map((t, i) => (
              <button key={t.videoId} onClick={() => engine.playQueue(tracks, i)} className="group w-[42vw] max-w-[11.5rem] shrink-0 snap-start text-left" aria-label={`Play ${t.title} by ${t.artist}`}>
                <span className="block aspect-square overflow-hidden rounded-[18px] bg-raise">
                  {t.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(t.thumb, 300)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />}
                </span>
                <span className="mt-2 block truncate text-[15px] font-semibold">{t.title}</span>
                <span className="block truncate text-[13px] text-dim">{t.artist}</span>
              </button>
            ))}
          </Scroller>
        </section>
      )}
    </>
  );
}

export default function Library() {
  const { user, loading: authLoading } = useAuth();
  const lib = useStore(library, (s) => s);
  const [tab, setTab] = useState<Tab>('playlists');

  if (authLoading)
    return (
      <>
        <TopBar title="Library" />
        <div className="grid place-items-center py-24">
          <Spinner className="h-7 w-7" />
        </div>
      </>
    );

  if (!user)
    return (
      <>
        <TopBar title="Library" />
        <Stats />
        <Shelves />
        <Empty icon={<Lock className="h-6 w-6" />} title="Likes and playlists live in your account">
          <p className="mb-5">Sign in to like songs, build playlists with your own photo covers, save remixes and pick up where you left off.</p>
          <Link to="/login" className="inline-block rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white">
            Sign in or create an account
          </Link>
        </Empty>
      </>
    );

  return (
    <>
      <TopBar kicker="Saved to your account" title="Library" />
      <Stats />
      <Shelves />
      <div className="no-scrollbar -mx-4 mb-7 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="tablist">
        <Chip active={tab === 'playlists'} onClick={() => setTab('playlists')}>
          <ListMusic className="mr-1.5 inline h-4 w-4" />
          Playlists
        </Chip>
        <Chip active={tab === 'liked'} onClick={() => setTab('liked')}>
          <Heart className="mr-1.5 inline h-4 w-4" />
          Liked · {lib.likes.length}
        </Chip>
        <Chip active={tab === 'history'} onClick={() => setTab('history')}>
          <Clock className="mr-1.5 inline h-4 w-4" />
          History
        </Chip>
        <Chip active={tab === 'jams'} onClick={() => setTab('jams')}>
          <AudioWaveform className="mr-1.5 inline h-4 w-4" />
          Remixes
        </Chip>
      </div>

      {lib.error ? (
        <ErrorBox message={`Your library couldn’t be loaded: ${lib.error}`} onRetry={() => window.location.reload()} />
      ) : lib.loading ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5" aria-busy="true" aria-label="Loading your library">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i}>
              <div className="skeleton aspect-square rounded-2xl" />
              <div className="skeleton mt-3 h-4 w-2/3 rounded" />
            </div>
          ))}
        </div>
      ) : tab === 'playlists' ? (
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          <NewPlaylist />
          {lib.playlists.map((p) => (
            <Link key={p.id} to={`/library/playlist/${p.id}`} className="group block">
              <PlaylistCover cover={p.cover_url} thumbs={p.thumbs} className="transition duration-500 group-hover:brightness-110" />
              <p className="mt-3 line-clamp-2 text-[15px] font-bold leading-snug">{p.title}</p>
              <p className="text-[13px] text-dim">
                {p.track_count} {p.track_count === 1 ? 'song' : 'songs'} · {p.is_public ? 'Public' : 'Private'}
              </p>
            </Link>
          ))}
        </div>
      ) : tab === 'liked' ? (
        lib.likes.length ? (
          <>
            <button onClick={() => engine.playQueue(lib.likes, 0)} className="mb-4 flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white">
              <Play className="h-5 w-5" fill="currentColor" /> Play liked songs
            </button>
            <div className="grid gap-x-6 lg:grid-cols-2">
              {lib.likes.map((t, i) => (
                <TrackRow key={t.videoId} track={t} queue={lib.likes} index={i} showAlbum />
              ))}
            </div>
          </>
        ) : (
          <Empty icon={<Heart className="h-6 w-6" />} title="No liked songs yet">
            Tap the heart on any song and it lands here.
          </Empty>
        )
      ) : tab === 'history' ? (
        lib.history.length ? (
          <>
            <button onClick={() => void clearHistory()} className="glass-soft mb-4 flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold hover:bg-white/[0.14]">
              <Trash2 className="h-4 w-4" /> Clear history
            </button>
            <div className="grid gap-x-6 lg:grid-cols-2">
              {lib.history.map((t, i) => (
                <TrackRow key={t.videoId} track={t} queue={lib.history} index={i} showAlbum />
              ))}
            </div>
          </>
        ) : (
          <Empty icon={<Clock className="h-6 w-6" />} title="Nothing played yet">
            Songs you play while signed in show up here and under “Listen again” on the home page.
          </Empty>
        )
      ) : (
        <Jams />
      )}
    </>
  );
}
