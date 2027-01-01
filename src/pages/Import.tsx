/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Link2, ListPlus, Play, Shuffle } from 'lucide-react';
import { api, qs } from '../lib/api';
import { engine } from '../lib/engine';
import { library, refreshPlaylists } from '../lib/library';
import { toast, useStore } from '../lib/store';
import { sizedThumb, type Track } from '../lib/types';
import { TrackRow } from '../components/Cards';
import { ErrorBox, Spinner, TopBar } from '../components/ui';

export interface Imported {
  service: string;
  kind: 'playlist' | 'album' | 'track' | 'song';
  title: string;
  by: string;
  thumb: string;
  url: string;
  tracks: Track[];
}
export const readImport = (url: string) => api<Imported>(`/api/sources?${qs({ action: 'import', url })}`);

/** The services a link can come from, each in its own colour. */
const SERVICES = [
  ['Spotify', '#1ed760', 'open.spotify.com/playlist/…'],
  ['Apple Music', '#fa243c', 'music.apple.com/…/playlist/…'],
  ['YouTube Music', '#ff0033', 'music.youtube.com/playlist?list=…'],
  ['Tidal', '#e8e8ea', 'tidal.com/playlist/…'],
] as const;

/** Bring in a song, an album or a playlist from another service by its link: look at it, play it, or keep it as a playlist. */
export default function ImportPage() {
  const [sp, setSp] = useSearchParams();
  const url = (sp.get('u') || '').slice(0, 400);
  const nav = useNavigate();
  const userId = useStore(library, (s) => s.userId);
  const [text, setText] = useState(url);
  const [formError, setFormError] = useState('');
  const [data, setData] = useState<Imported | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(100);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    setText(url);
    setData(null);
    setError('');
    setShown(100);
    if (!url) return;
    let alive = true;
    setLoading(true);
    readImport(url).then(
      (d) => alive && (setData(d), setLoading(false)),
      (err: Error) => alive && (setError(err.message), setLoading(false)),
    );
    return () => {
      alive = false;
    };
  }, [url, again]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return setFormError('Paste a link first.');
    if (!/^https:\/\/((open\.spotify|music\.apple|music\.youtube|www\.youtube|youtube|m\.youtube|tidal|listen\.tidal)\.com)\//.test(v)) return setFormError('That isn’t a link to Spotify, Apple Music, YouTube Music or Tidal. Copy it with “Share” → “Copy link” in that app.');
    setFormError('');
    setSp({ u: v });
  };
  const save = async () => {
    if (!data) return;
    setSaving(true);
    try {
      const made = await api<{ id: string }>('/api/playlists', {
        method: 'POST',
        body: { title: data.title, description: `Imported from ${data.service}${data.by ? ` · ${data.by}` : ''}`, tracks: data.tracks, source_url: data.kind === 'playlist' || data.kind === 'album' ? data.url : undefined },
      });
      void refreshPlaylists();
      toast(`Saved “${data.title}” with ${data.tracks.length} ${data.tracks.length === 1 ? 'song' : 'songs'}`, 'ok');
      nav(`/library/playlist/${made.id}`);
    } catch (err) {
      toast(`Couldn’t save it: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };
  const tracks = data?.tracks ?? [];
  const pill = 'flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-extrabold transition disabled:opacity-60';

  return (
    <>
      <TopBar kicker="From another service" title="Import" />
      <form onSubmit={submit} noValidate className="glass-soft rounded-[28px] p-4 sm:p-5">
        <label htmlFor="import-url" className="flex items-center gap-2 text-[15px] font-extrabold">
          <Link2 className="h-5 w-5" /> Paste a link to a song, an album or a playlist
        </label>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input id="import-url" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://open.spotify.com/playlist/…" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} aria-invalid={!!formError} aria-describedby={formError ? 'import-error' : 'import-hint'} className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
          <button type="submit" disabled={loading} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-white transition hover:brightness-110 disabled:opacity-60">
            {loading ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />} Import
          </button>
        </div>
        {formError ? (
          <p id="import-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
            {formError}
          </p>
        ) : (
          <p id="import-hint" className="mt-2 text-[13px] leading-snug text-dim">
            Only names are brought in (title, artist, album, cover). Each song is then played whole from the same recording on Audiomack. A private playlist has to be made public, or shared by link, first: no account is signed into.
          </p>
        )}
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map(([name, color, sample]) => (
            <li key={name} className="flex items-center gap-3 rounded-2xl bg-white/[0.06] px-3.5 py-2.5">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-bold">{name}</span>
                <span className="block truncate font-mono text-[11px] text-dim">{sample}</span>
              </span>
            </li>
          ))}
        </ul>
      </form>

      {loading && (
        <div className="mt-8 grid place-items-center gap-3 py-16 text-dim" role="status">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-semibold">Reading the link…</p>
        </div>
      )}
      {error && !loading && (
        <div className="mt-8">
          <ErrorBox message={error} onRetry={() => setAgain((n) => n + 1)} />
        </div>
      )}
      {data && !loading && (
        <section className="rise mt-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
            <span className="block aspect-square w-40 shrink-0 overflow-hidden rounded-3xl bg-raise shadow-2xl">{data.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(data.thumb, 400)} alt="" className="h-full w-full object-cover" />}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-dim">
                {data.service} · {data.kind === 'track' || data.kind === 'song' ? 'song' : data.kind}
              </p>
              <h2 className="mt-1 line-clamp-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{data.title}</h2>
              <p className="mt-1 text-[15px] text-dim">
                {data.by ? `${data.by} · ` : ''}
                {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
                {tracks.length >= 1000 ? ' (the first thousand)' : ''}
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button onClick={() => engine.playQueue(tracks, 0)} className={`${pill} bg-accent text-white hover:brightness-110`}>
                  <Play className="h-5 w-5" fill="currentColor" /> Play
                </button>
                <button onClick={() => engine.playQueue([...tracks].sort(() => Math.random() - 0.5), 0)} disabled={tracks.length < 2} className={`${pill} glass-soft hover:bg-white/[0.14]`}>
                  <Shuffle className="h-[18px] w-[18px]" /> Shuffle
                </button>
                {userId ? (
                  <button onClick={() => void save()} disabled={saving} className={`${pill} bg-white text-black hover:bg-white/85`}>
                    {saving ? <Spinner className="h-4 w-4" /> : <ListPlus className="h-5 w-5" />} Save as a playlist
                  </button>
                ) : (
                  <Link to="/login" className={`${pill} glass-soft hover:bg-white/[0.14]`}>
                    <ListPlus className="h-5 w-5" /> Sign in to save it
                  </Link>
                )}
              </div>
              {userId && (data.kind === 'playlist' || data.kind === 'album') && <p className="mt-3 text-[13px] text-dim">A saved playlist remembers this link: “Sync” on its page brings in what has changed there since.</p>}
            </div>
          </div>
          <div className="mt-7 grid gap-x-6 lg:grid-cols-2">
            {tracks.slice(0, shown).map((t, i) => (
              <TrackRow key={t.videoId} track={t} queue={tracks} index={i} showAlbum />
            ))}
          </div>
          {tracks.length > shown && (
            <button onClick={() => setShown((n) => n + 200)} className="glass-soft mt-5 rounded-full px-5 py-2.5 text-sm font-bold hover:bg-white/[0.14]">
              Show more ({tracks.length - shown} left)
            </button>
          )}
        </section>
      )}
    </>
  );
}
