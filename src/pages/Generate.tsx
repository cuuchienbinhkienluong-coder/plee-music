import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, BookmarkPlus, Check, ListEnd, Play, RefreshCw, Share2, Shuffle, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { generate, type Generated, type GenStep } from '../lib/generator';
import { library, refreshPlaylists } from '../lib/library';
import { appUrl, share } from '../lib/share';
import { toast, useStore } from '../lib/store';
import { TrackRow } from '../components/Cards';
import PlaylistCover from '../components/PlaylistCover';
import { ErrorBox, Spinner, TopBar } from '../components/ui';

const EXAMPLES = ['late night drive, synthwave and city pop', '90s hip hop and r&b, no remixes', 'songs like Tame Impala and MGMT', 'rainy day jazz and bossa nova for studying, no vocals'];
const done = new Map<string, Generated>(); // finished playlists, so coming back to the page doesn't build them again
const clampCount = (n: number) => Math.max(500, Math.min(1000, Math.round((n || 500) / 50) * 50));

/** Describe a playlist in words and get 500 to 1,000 songs. */
export default function GeneratePage() {
  const [sp, setSp] = useSearchParams();
  const prompt = (sp.get('p') || '').slice(0, 300);
  const count = clampCount(Number(sp.get('n')));
  const key = `${prompt}|${count}`;
  const userId = useStore(library, (s) => s.userId);

  const [text, setText] = useState(prompt);
  const [want, setWant] = useState(count);
  const [formError, setFormError] = useState('');
  const [steps, setSteps] = useState<GenStep[]>([]);
  const [result, setResult] = useState<Generated | null>(done.get(key) || null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(100);
  const [saving, setSaving] = useState(false);
  const [again, setAgain] = useState(0);
  const run = useRef(0);

  useEffect(() => {
    setText(prompt);
    setWant(count);
    setShown(100);
    setError('');
    const ready = done.get(key);
    setResult(ready || null);
    if (!prompt || ready) return;
    const mine = ++run.current;
    setBusy(true);
    setSteps([]);
    generate(prompt, count, (s) => mine === run.current && setSteps(s), () => mine === run.current).then(
      (r) => {
        if (mine !== run.current) return;
        done.set(key, r);
        setResult(r);
        setBusy(false);
      },
      (e: Error) => {
        if (mine !== run.current) return;
        setError(e.message);
        setBusy(false);
      },
    );
    return () => {
      run.current++;
    };
  }, [key, again]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const p = text.trim().replace(/\s+/g, ' ');
    if (p.length < 3) return setFormError('Describe the playlist first: a genre, a mood, an artist, or a few of each.');
    setFormError('');
    if (p === prompt && want === count) {
      done.delete(key);
      setAgain((n) => n + 1);
    } else setSp({ p, n: String(want) });
  };

  const save = async () => {
    if (!result) return;
    if (!userId) return toast('Sign in to save this as a playlist');
    setSaving(true);
    try {
      await api('/api/playlists', { method: 'POST', body: { title: result.title, description: `Generated from: “${result.prompt}”`.slice(0, 500), tracks: result.tracks } });
      await refreshPlaylists();
      toast(`Saved “${result.title}” with ${result.tracks.length} songs`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const tracks = result?.tracks || [];
  const pill = 'glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50';
  // Lengths are known for most songs; the rest are assumed to be average.
  const timed = tracks.filter((t) => t.duration > 0);
  const hours = Math.round((((timed.reduce((a, t) => a + t.duration, 0) / Math.max(1, timed.length)) || 210) * tracks.length) / 360) / 10;

  return (
    <>
      <TopBar kicker="500 to 1,000 songs from a description" title="Generator" />

      <form onSubmit={submit} noValidate className="rise glass-soft mb-8 rounded-[28px] p-4 sm:p-5">
        <label htmlFor="gen-prompt" className="mb-2 block text-sm font-extrabold">
          What should it sound like?
        </label>
        <textarea
          id="gen-prompt"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={300}
          aria-invalid={!!formError}
          aria-describedby={formError ? 'gen-error' : 'gen-help'}
          placeholder="late night drive, synthwave and city pop, no remixes"
          className="w-full resize-none rounded-2xl bg-white/10 px-4 py-3 text-[17px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]"
        />
        {formError && (
          <p id="gen-error" className="mt-2 text-sm font-semibold text-amber" role="alert">
            {formError}
          </p>
        )}
        <p id="gen-help" className="mt-2 text-[13px] text-dim">
          Name genres, moods, decades, artists or songs, separated by commas or “and”. Write “no …” to leave something out.
        </p>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" onClick={() => setText(x)} className="shrink-0 rounded-full bg-white/[0.08] px-3.5 py-2 text-[13px] font-bold transition hover:bg-white/[0.14]">
              {x}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
          <label className="flex min-w-0 flex-1 items-center gap-3 text-sm font-bold">
            <span className="shrink-0">Songs</span>
            <input type="range" className="bar thumb flex-1" min={500} max={1000} step={50} value={want} style={{ ['--fill' as string]: `${((want - 500) / 500) * 100}%` }} onChange={(e) => setWant(Number(e.target.value))} aria-label="How many songs" />
            <span className="w-12 shrink-0 text-right font-mono">{want}</span>
          </label>
          <button type="submit" disabled={busy} className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-7 py-3.5 text-[15px] font-extrabold text-white transition hover:brightness-110 disabled:opacity-60">
            {busy ? <Spinner className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />} {busy ? 'Building…' : result && text.trim() === prompt && want === count ? 'Generate again' : 'Generate'}
          </button>
        </div>
      </form>

      {(busy || (steps.length > 0 && !result && !error)) && (
        <ol className="glass-soft mb-8 space-y-2 rounded-[28px] p-5" aria-live="polite" aria-busy={busy}>
          {steps.map((s, i) => (
            <li key={i} className={`flex items-start gap-2.5 text-sm font-semibold ${s.status === 'skip' ? 'text-dim' : ''}`}>
              {s.status === 'run' ? <Spinner className="mt-0.5 h-4 w-4 shrink-0" /> : s.status === 'skip' ? <X className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0 text-lime" />}
              {s.text}
            </li>
          ))}
          {!steps.length && (
            <li className="flex items-center gap-2.5 text-sm font-semibold">
              <Spinner className="h-4 w-4" /> Starting…
            </li>
          )}
        </ol>
      )}

      {error && !busy && <ErrorBox className="mb-8" message={error} onRetry={() => setAgain((n) => n + 1)} />}

      {result && !busy && (
        <>
          <header className="rise mb-7 flex flex-col gap-6 sm:flex-row sm:items-end">
            <div className="mx-auto w-48 shrink-0 sm:mx-0 sm:w-56">
              <PlaylistCover cover={null} thumbs={[...new Set(tracks.map((t) => t.thumb).filter(Boolean))].slice(0, 4)} className="!rounded-3xl shadow-2xl" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-dim">Generated playlist</p>
              <h2 className="mt-1 line-clamp-2 font-display text-3xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{result.title}</h2>
              <p className="mt-3 text-[15px] font-semibold text-dim">
                {tracks.length.toLocaleString()} songs · about {hours} hours · from {result.counts.playlists} playlists and {result.counts.radios} song radios · built in {result.seconds}s
              </p>
              <p className="mt-1 text-[13px] text-dim">
                Read as: {result.phrases.map((p) => `“${p}”`).join(', ')}
                {result.artists.length ? ` · artists recognised: ${result.artists.join(', ')}` : ''}
                {result.excluded.length ? ` · left out: ${result.excluded.join(', ')}` : ''}
              </p>
              {tracks.length < result.target && (
                <p className="mt-2 flex items-start gap-2 text-[13px] font-semibold text-amber" role="status">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Only {tracks.length} songs matched, short of the {result.target} asked for. Add another genre, mood or artist to reach it.
                </p>
              )}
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
                <button onClick={() => engine.addToQueue(tracks)} className={pill}>
                  <ListEnd className="h-[18px] w-[18px]" /> Queue
                </button>
                <button onClick={() => void save()} disabled={saving} className={pill}>
                  {saving ? <Spinner className="h-[18px] w-[18px]" /> : <BookmarkPlus className="h-[18px] w-[18px]" />} Save as playlist
                </button>
                <button onClick={() => void share({ title: result.title, text: `A ${tracks.length}-song playlist: ${result.prompt}`, url: appUrl(`/generate?${new URLSearchParams({ p: result.prompt, n: String(result.target) })}`) })} className={pill}>
                  <Share2 className="h-[18px] w-[18px]" /> Share
                </button>
                <button
                  onClick={() => {
                    done.delete(key);
                    setAgain((n) => n + 1);
                  }}
                  className={pill}
                  aria-label="Generate this playlist again"
                >
                  <RefreshCw className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>
          </header>

          <div>
            {tracks.slice(0, shown).map((t, i) => (
              <TrackRow key={t.videoId} track={t} queue={tracks} index={i} number={i + 1} showAlbum />
            ))}
          </div>
          {shown < tracks.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button onClick={() => setShown((n) => n + 100)} className={pill}>
                Show 100 more
              </button>
              <button onClick={() => setShown(tracks.length)} className={pill}>
                Show all {tracks.length.toLocaleString()}
              </button>
              <span className="text-[13px] text-dim">
                Showing {shown} of {tracks.length.toLocaleString()}. Play and Save use the whole list.
              </span>
            </div>
          )}
        </>
      )}

      <p className="mt-10 max-w-3xl text-xs leading-relaxed text-faint">
        How this works: no AI model is involved. Your words are split into phrases, each phrase is looked up in the catalogue (as an artist, a song, or a mood or genre with playlists), and the songs behind those
        results are gathered, with repeats removed and song radios added until the list is long enough. It follows the words you type, not their meaning, so plain genre, mood and artist names work best.
      </p>
    </>
  );
}
