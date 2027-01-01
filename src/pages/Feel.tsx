import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bookmark, Play, Sparkles, Trash2 } from 'lucide-react';
import { engine } from '../lib/engine';
import { findByFeel, type FeelResult } from '../lib/feel';
import { moments, playAt, removeMoment } from '../lib/moments';
import { settings, useStore } from '../lib/store';
import { fmtTime, sizedThumb } from '../lib/types';
import { Empty, ErrorBox, Spinner, TopBar } from '../components/ui';

const TRY = ['rainy night, but the beat gets stronger', 'Drake meets jazz', 'nhạc giống đêm mưa nhưng beat mạnh dần', 'summer drive, feel good', 'heartbreak then healing'];

/** Find by feel: describe a feeling and get songs, each with the reason it was picked. */
export default function FeelPage() {
  const on = useStore(settings, (s) => s.labs.feel);
  const [sp, setSp] = useSearchParams();
  const q = (sp.get('q') || '').slice(0, 160);
  const [text, setText] = useState(q);
  const [formError, setFormError] = useState('');
  const [state, setState] = useState<{ data: FeelResult | null; busy: boolean; error: string }>({ data: null, busy: false, error: '' });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    setText(q);
    if (!q) return setState({ data: null, busy: false, error: '' });
    let alive = true;
    setState({ data: null, busy: true, error: '' });
    findByFeel(q).then(
      (data) => alive && setState({ data, busy: false, error: '' }),
      (err: Error) => alive && setState({ data: null, busy: false, error: err.message }),
    );
    return () => {
      alive = false;
    };
  }, [q, again]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (v.length < 3) return setFormError('Describe the feeling in a few words.');
    setFormError('');
    setSp({ q: v });
  };
  if (!on)
    return (
      <>
        <TopBar title="Find by feel" />
        <Empty icon={<Sparkles className="h-6 w-6" />} title="Find by feel is switched off">
          Switch it on under New features in Settings.
        </Empty>
      </>
    );
  const hits = state.data?.hits ?? [];
  const tracks = hits.map((h) => h.track);
  return (
    <>
      <TopBar kicker="Search" title="Find by feel" />
      <form onSubmit={submit} noValidate className="glass-soft rounded-[28px] p-4 sm:p-5">
        <label htmlFor="feel-q" className="flex items-center gap-2 text-[15px] font-extrabold">
          <Sparkles className="h-5 w-5" /> Describe what you want to hear
        </label>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input id="feel-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={160} placeholder="rainy night, but the beat gets stronger" aria-invalid={!!formError} aria-describedby={formError ? 'feel-error' : 'feel-hint'} className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
          <button type="submit" disabled={state.busy} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-white disabled:opacity-60">
            {state.busy && <Spinner className="h-4 w-4" />} Find
          </button>
        </div>
        {formError ? (
          <p id="feel-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
            {formError}
          </p>
        ) : (
          <p id="feel-hint" className="mt-2 text-[13px] leading-snug text-dim">
            In English or Vietnamese. The words are matched against a list of feelings, scenes and styles, and anything else is read as a name. No AI model is involved, so plain words work best.
          </p>
        )}
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1">
          {TRY.map((t) => (
            <button key={t} type="button" onClick={() => setSp({ q: t })} className="shrink-0 rounded-full bg-white/10 px-3.5 py-2 text-[13px] font-bold transition hover:bg-white/20">
              {t}
            </button>
          ))}
        </div>
      </form>

      {state.busy && (
        <div className="grid place-items-center gap-3 py-16 text-dim" role="status">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-semibold">Looking for songs that fit…</p>
        </div>
      )}
      {state.error && (
        <div className="mt-8">
          <ErrorBox message={`The search failed: ${state.error}`} onRetry={() => setAgain((n) => n + 1)} />
        </div>
      )}
      {state.data && !state.busy && (
        <section className="rise mt-8">
          <p className="text-[15px] leading-relaxed">
            <b>Understood:</b> {state.data.understood.length ? state.data.understood.join(' · ') : 'nothing on the list, so the words were searched for as they are'}.
          </p>
          {state.data.order && <p className="mt-1 text-[13px] text-dim">{state.data.order}</p>}
          {hits.length ? (
            <>
              <button onClick={() => engine.playQueue(tracks, 0)} className="mt-4 flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white">
                <Play className="h-5 w-5" fill="currentColor" /> Play all {hits.length}
              </button>
              <ol className="mt-5 grid gap-2.5 lg:grid-cols-2">
                {hits.map((h, i) => (
                  <li key={h.track.videoId}>
                    <button onClick={() => engine.playQueue(tracks, i)} className="glass-soft flex w-full items-center gap-3 rounded-3xl p-3 text-left transition hover:bg-white/[0.12]" aria-label={`Play ${h.track.title} by ${h.track.artist}`}>
                      {h.track.thumb ? <img referrerPolicy="no-referrer" src={sizedThumb(h.track.thumb, 160)} alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-2xl bg-white/10" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold">{h.track.title}</span>
                        <span className="block truncate text-[13px] text-dim">
                          {h.track.artist}
                          {h.bpm ? ` · ${Math.round(h.bpm)} BPM` : ''}
                        </span>
                        <span className="mt-1 block text-[12px] leading-snug text-dim">{h.why}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="mt-4 text-[15px] text-dim">Nothing was found for that. Try plainer words: a mood, a style, an artist.</p>
          )}
        </section>
      )}
    </>
  );
}

/** Every moment marked, song by song: play a song from one, or delete it. */
export function MomentsPage() {
  const on = useStore(settings, (s) => s.labs.moments);
  const list = useStore(moments, (s) => s.list);
  const songs = [...new Map(list.map((m) => [m.track.videoId, m.track])).values()];
  return (
    <>
      <TopBar kicker="Kept on this device" title="Song moments" />
      {!on ? (
        <Empty icon={<Bookmark className="h-6 w-6" />} title="Song moments are switched off">
          Switch them on under New features in Settings.
        </Empty>
      ) : !list.length ? (
        <Empty icon={<Bookmark className="h-6 w-6" />} title="No moments yet">
          While a song plays, open the player, then Playback options, and mark a moment: a beat drop, a favourite verse, a good transition.
        </Empty>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {songs.map((t) => (
            <li key={t.videoId} className="glass-soft rounded-3xl p-4">
              <div className="flex items-center gap-3">
                {t.thumb ? <img referrerPolicy="no-referrer" src={sizedThumb(t.thumb, 160)} alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-2xl bg-white/10" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-extrabold">{t.title}</p>
                  <p className="truncate text-[13px] text-dim">{t.artist}</p>
                </div>
                <Link to={`/remixy?${new URLSearchParams({ b: t.videoId, bt: t.title, ba: t.artist, bd: String(t.duration || ''), bth: t.thumb || '', m: '1' })}`} className="shrink-0 rounded-full bg-white/10 px-3.5 py-2 text-[13px] font-bold hover:bg-white/20">
                  Use in Remixy
                </Link>
              </div>
              <ul className="mt-2 divide-y divide-white/[0.07]">
                {list
                  .filter((m) => m.track.videoId === t.videoId)
                  .sort((a, b) => a.t - b.t)
                  .map((m) => (
                    <li key={m.id} className="flex items-center gap-2">
                      <button onClick={() => playAt(m.track, m.t)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left" aria-label={`Play ${t.title} from ${m.label} at ${fmtTime(m.t)}`}>
                        <Play className="h-4 w-4 shrink-0" fill="currentColor" />
                        <span className="w-11 shrink-0 font-mono text-[13px] font-bold">{fmtTime(m.t)}</span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{m.label}</span>
                      </button>
                      <button onClick={() => removeMoment(m.id)} aria-label={`Delete the moment ${m.label} at ${fmtTime(m.t)}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-dim hover:text-fg">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
