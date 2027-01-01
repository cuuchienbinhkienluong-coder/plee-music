import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ListMusic, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { library, refreshPlaylists } from '../lib/library';
import { toast, ui, useStore } from '../lib/store';
import { Sheet, Spinner } from './ui';

/** "Add to playlist" dialog, opened from any track menu. */
export default function AddToPlaylist() {
  const tracks = useStore(ui, (s) => s.addTo);
  const userId = useStore(library, (s) => s.userId);
  const playlists = useStore(library, (s) => s.playlists);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const close = () => {
    ui.set({ addTo: null });
    setTitle('');
    setError('');
  };

  const add = async (playlistId: string, name: string) => {
    if (!tracks) return;
    setBusy(playlistId);
    setError('');
    try {
      const r = await api<{ added: number; skipped: number }>('/api/playlists', { method: 'POST', body: { action: 'add', playlistId, tracks } });
      toast(r.added ? `Added to “${name}”` : `Already in “${name}”`, 'ok');
      void refreshPlaylists();
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) return setError('Give the playlist a name.');
    setBusy('new');
    setError('');
    try {
      await api('/api/playlists', { method: 'POST', body: { title: name, tracks } });
      toast(`Created “${name}”`, 'ok');
      void refreshPlaylists();
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={!!tracks} onClose={close} title="Add to playlist">
      {!userId ? (
        <div className="py-4 text-center">
          <p className="mb-4 text-sm text-dim">Sign in to build playlists and keep them across devices.</p>
          <Link to="/login" onClick={close} className="inline-block rounded-full bg-white px-5 py-3 text-sm font-extrabold text-black">
            Sign in
          </Link>
        </div>
      ) : (
        <>
          <form onSubmit={create} className="mb-4 flex gap-2" noValidate>
            <label className="sr-only" htmlFor="new-playlist">
              New playlist name
            </label>
            <input
              id="new-playlist"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="New playlist name"
              aria-invalid={!!error}
              className="min-w-0 flex-1 rounded-full bg-white/10 px-4 py-3 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]"
            />
            <button type="submit" disabled={busy === 'new'} className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60">
              {busy === 'new' ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />} Create
            </button>
          </form>
          {error && (
            <p className="mb-3 text-sm font-semibold text-amber" role="alert">
              {error}
            </p>
          )}
          {playlists.length === 0 ? (
            <p className="py-6 text-center text-sm text-dim">You have no playlists yet. Name one above to create it with this song.</p>
          ) : (
            <ul className="space-y-1">
              {playlists.map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => void add(p.id, p.title)}
                    disabled={!!busy}
                    className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition hover:bg-white/10 disabled:opacity-60"
                  >
                    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/10">
                      {p.cover_url || p.thumbs[0] ? <img referrerPolicy="no-referrer" src={p.cover_url || p.thumbs[0]} alt="" className="h-full w-full object-cover" /> : <ListMusic className="h-5 w-5 text-dim" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold">{p.title}</span>
                      <span className="block text-[13px] text-dim">
                        {p.track_count} {p.track_count === 1 ? 'song' : 'songs'}
                      </span>
                    </span>
                    {busy === p.id && <Spinner className="h-4 w-4" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Sheet>
  );
}
