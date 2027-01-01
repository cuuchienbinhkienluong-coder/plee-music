import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookmarkPlus, ListFilter, Play, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { engine } from '../lib/engine';
import { library, refreshPlaylists } from '../lib/library';
import { EMPTY_RULES, listSmart, removeSmart, runSmart, saveSmart, type SmartDef, type SmartResult, type SmartRules } from '../lib/smart';
import { toast, useStore } from '../lib/store';
import { TrackRow } from '../components/Cards';
import { SmartMixButton } from '../components/MixPanel';
import { ErrorBox, Spinner, TopBar, useAsync } from '../components/ui';

const pill = 'glass-soft flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-bold transition hover:bg-white/[0.14] disabled:opacity-50';
const field = 'w-full min-w-0 rounded-2xl bg-white/10 px-4 py-2.5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]';

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`max-w-full truncate rounded-full px-3.5 py-2 text-sm font-bold transition ${on ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.14]'}`}>
      {children}
    </button>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-[15px] font-bold">{title}</legend>
      {hint && <p className="mb-2 text-[13px] leading-snug text-dim">{hint}</p>}
      <div className={hint ? '' : 'mt-2'}>{children}</div>
    </fieldset>
  );
}

const yearOrNull = (v: string) => (/^\d{4}$/.test(v) && Number(v) >= 1900 && Number(v) <= 2100 ? Number(v) : null);

/** Smart playlists: rules that are run afresh each time, and the place to add playlists together or take one away from another. */
export default function SmartPage() {
  const userId = useStore(library, (s) => s.userId);
  const playlists = useStore(library, (s) => s.playlists);
  const likes = useStore(library, (s) => s.likes.length);
  const saved = useAsync(() => listSmart(), [userId]);
  const [id, setId] = useState<number | string | undefined>(undefined);
  const [name, setName] = useState('');
  const [rules, setRules] = useState<SmartRules>(EMPTY_RULES);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<SmartResult | null>(null);
  const [state, setState] = useState<{ busy: boolean; note: string; error: string }>({ busy: true, note: '', error: '' });
  const [nameError, setNameError] = useState('');
  const [saving, setSaving] = useState(false);
  const run = useRef(0);
  const set = (p: Partial<SmartRules>) => setRules((r) => ({ ...r, ...p }));
  const flip = (key: 'sources' | 'without', v: string) => setRules((r) => ({ ...r, [key]: r[key].includes(v) ? r[key].filter((x) => x !== v) : [...r[key], v] }));

  // The rules are run again whenever they change, a moment after the last change.
  useEffect(() => {
    const mine = ++run.current;
    setState({ busy: true, note: '', error: '' });
    const timer = window.setTimeout(() => {
      runSmart(rules, (note) => mine === run.current && setState({ busy: true, note, error: '' }), () => mine === run.current).then(
        (r) => {
          if (mine !== run.current) return;
          setResult(r);
          setState({ busy: false, note: '', error: '' });
        },
        (err: Error) => mine === run.current && setState({ busy: false, note: '', error: err.message }),
      );
    }, 450);
    return () => clearTimeout(timer);
  }, [rules, userId, likes]);

  const open = (d: SmartDef) => {
    setId(d.id);
    setName(d.name);
    setRules(d.rules);
    setFrom(d.rules.yearFrom ? String(d.rules.yearFrom) : '');
    setTo(d.rules.yearTo ? String(d.rules.yearTo) : '');
    setNameError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const fresh = () => {
    setId(undefined);
    setName('');
    setRules(EMPTY_RULES);
    setFrom('');
    setTo('');
    setNameError('');
  };
  const save = async () => {
    if (!name.trim()) return setNameError('Give it a name so you can find it again');
    setSaving(true);
    try {
      const d = await saveSmart({ id, name: name.trim(), rules });
      setId(d.id);
      saved.reload();
      toast(`Saved “${d.name}”. It is worked out again each time you open it.`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (id == null) return;
    try {
      await removeSmart(id);
      saved.reload();
      fresh();
      toast('Smart playlist deleted', 'ok');
    } catch (err) {
      toast(`Couldn’t delete: ${(err as Error).message}`, 'error');
    }
  };
  const snapshot = async () => {
    if (!userId) return toast('Sign in to save these songs as a playlist');
    if (!result?.tracks.length) return;
    setSaving(true);
    try {
      const title = name.trim() || 'Smart playlist';
      await api('/api/playlists', { method: 'POST', body: { title, description: 'Made from a smart playlist', tracks: result.tracks } });
      await refreshPlaylists();
      toast(`Saved these ${result.tracks.length} songs as “${title}”`, 'ok');
    } catch (err) {
      toast(`Couldn’t save: ${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const sources: [string, string][] = [['liked', 'Liked songs'], ['history', 'Recently played'], ['played', userId ? 'Everything I’ve played' : 'Played on this device'], ...playlists.map((p): [string, string] => [`pl:${p.id}`, p.title])];
  const tracks = result?.tracks || [];
  const gone = (result?.missing || []).length;

  return (
    <>
      <TopBar kicker={userId ? 'Saved to your account' : 'Kept on this device'} title="Smart playlists" />

      {saved.data && saved.data.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="toolbar" aria-label="Saved smart playlists">
          <button onClick={fresh} className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition ${id == null ? 'bg-white text-black' : 'glass-soft hover:bg-white/[0.14]'}`}>
            <Plus className="h-4 w-4" /> New
          </button>
          {saved.data.map((d) => (
            <button key={d.id} onClick={() => open(d)} aria-pressed={d.id === id} className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition ${d.id === id ? 'bg-white text-black' : 'glass-soft hover:bg-white/[0.14]'}`}>
              <ListFilter className="h-4 w-4" /> {d.name}
            </button>
          ))}
        </div>
      )}

      <form className="rise glass-soft mb-8 grid gap-5 rounded-[28px] p-4 sm:p-5 lg:grid-cols-2" onSubmit={(e) => e.preventDefault()} noValidate>
        <div className="lg:col-span-2">
          <label htmlFor="smart-name" className="text-[15px] font-bold">
            Name
          </label>
          <input id="smart-name" value={name} onChange={(e) => (setName(e.target.value), setNameError(''))} maxLength={120} placeholder="2020s favourites, no remixes" aria-invalid={!!nameError} aria-describedby={nameError ? 'smart-name-error' : undefined} className={`${field} mt-2`} />
          {nameError && (
            <p id="smart-name-error" className="mt-1.5 text-[13px] font-semibold text-amber" role="alert">
              {nameError}
            </p>
          )}
        </div>
        <Group title="Take songs from" hint="Pick several and they are added together.">
          <div className="flex flex-wrap gap-2">
            {sources.map(([v, label]) => (
              <Toggle key={v} on={rules.sources.includes(v)} onClick={() => (rules.sources.length === 1 && rules.sources[0] === v ? toast('Keep at least one place to take songs from') : flip('sources', v))}>
                {label}
              </Toggle>
            ))}
          </div>
        </Group>
        <Group title="Leave out songs that are in" hint="Playlist A plus B, minus everything in C.">
          <div className="flex flex-wrap gap-2">
            {sources.filter(([v]) => !rules.sources.includes(v)).map(([v, label]) => (
              <Toggle key={v} on={rules.without.includes(v)} onClick={() => flip('without', v)}>
                {label}
              </Toggle>
            ))}
            {sources.every(([v]) => rules.sources.includes(v)) && <p className="text-[13px] text-dim">Everything is already a source.</p>}
          </div>
        </Group>
        <Group title="Played at least" hint={userId ? 'Counted from every play in your account.' : 'Counted on this device, this year. Sign in to count across devices.'}>
          <div className="segmented max-w-md" role="radiogroup" aria-label="Played at least">
            {[0, 2, 5, 10, 25].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rules.minPlays === n} onClick={() => set({ minPlays: n })}>
                {n === 0 ? 'Any' : `${n}×`}
              </button>
            ))}
          </div>
        </Group>
        <Group title="Released between" hint="Years, either end optional. Looked up from Deezer the first time, which takes a while for a long list.">
          <div className="flex max-w-md items-center gap-2">
            <input value={from} onChange={(e) => (setFrom(e.target.value), set({ yearFrom: yearOrNull(e.target.value) }))} inputMode="numeric" maxLength={4} placeholder="2020" aria-label="From year" aria-invalid={!!from && yearOrNull(from) == null} className={field} />
            <span className="text-dim">to</span>
            <input value={to} onChange={(e) => (setTo(e.target.value), set({ yearTo: yearOrNull(e.target.value) }))} inputMode="numeric" maxLength={4} placeholder="2025" aria-label="To year" aria-invalid={!!to && yearOrNull(to) == null} className={field} />
          </div>
          {((from && yearOrNull(from) == null) || (to && yearOrNull(to) == null)) && (
            <p className="mt-1.5 text-[13px] font-semibold text-amber" role="alert">
              Type a year as four digits, like 2020
            </p>
          )}
        </Group>
        <Group title="Must mention one of" hint="Words in the title, artist or album, separated by commas.">
          <input value={rules.include} onChange={(e) => set({ include: e.target.value })} maxLength={200} placeholder="live, acoustic" aria-label="Must mention one of" className={field} />
        </Group>
        <Group title="Must not mention" hint="Any of these words rules a song out.">
          <input value={rules.exclude} onChange={(e) => set({ exclude: e.target.value })} maxLength={200} placeholder="remix, sped up" aria-label="Must not mention" className={field} />
        </Group>
        <Group title="Order">
          <select value={rules.sort} onChange={(e) => set({ sort: e.target.value as SmartRules['sort'] })} aria-label="Order" className={field}>
            <option value="source" className="bg-raise">As they were added</option>
            <option value="plays" className="bg-raise">Most played first</option>
            <option value="newest" className="bg-raise">Newest release first</option>
            <option value="title" className="bg-raise">Title, A to Z</option>
            <option value="artist" className="bg-raise">Artist, A to Z</option>
          </select>
        </Group>
        <Group title="Keep">
          <div className="segmented max-w-md" role="radiogroup" aria-label="How many songs to keep">
            {[0, 25, 50, 100].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rules.limit === n} onClick={() => set({ limit: n })}>
                {n === 0 ? 'All' : `First ${n}`}
              </button>
            ))}
          </div>
        </Group>
      </form>

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <button onClick={() => engine.playQueue(tracks, 0)} disabled={!tracks.length} className="flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-[15px] font-extrabold text-white transition hover:brightness-110 disabled:opacity-50">
          <Play className="h-5 w-5" fill="currentColor" /> Play
        </button>
        <SmartMixButton tracks={tracks} className={pill} />
        <button onClick={() => void save()} disabled={saving} className={pill}>
          {saving ? <Spinner className="h-[18px] w-[18px]" /> : <Save className="h-[18px] w-[18px]" />} {id == null ? 'Save rules' : 'Save changes'}
        </button>
        <button onClick={() => void snapshot()} disabled={saving || !tracks.length} className={pill} title="Saves the songs as they are now. Unlike the smart playlist, the copy does not change later">
          <BookmarkPlus className="h-[18px] w-[18px]" /> Save as a playlist
        </button>
        {id != null && (
          <button onClick={() => void remove()} aria-label="Delete this smart playlist" className="glass-soft grid h-12 w-12 place-items-center rounded-full transition hover:bg-white/[0.14] hover:text-accent">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <p className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-dim" role="status">
        {state.busy ? (
          <>
            <Spinner className="h-4 w-4" /> {state.note || 'Working it out…'}
          </>
        ) : state.error ? null : (
          `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}${result?.noYear ? ` · ${result.noYear} left out because their release year isn’t known` : ''}${gone ? ` · ${gone} ${gone === 1 ? 'source' : 'sources'} couldn’t be read` : ''}`
        )}
      </p>
      {state.error ? (
        <ErrorBox message={`The rules couldn’t be run: ${state.error}`} onRetry={() => setRules((r) => ({ ...r }))} />
      ) : !state.busy && !tracks.length ? (
        <p className="max-w-xl text-[15px] leading-relaxed text-dim">Nothing matches yet. Add a source, or loosen a rule. {!userId && 'Signed out, there are only the songs played on this device to draw on.'}</p>
      ) : (
        <div className={`grid gap-x-6 lg:grid-cols-2 ${state.busy ? 'opacity-50' : ''}`}>
          {tracks.slice(0, 200).map((t, i) => (
            <TrackRow
              key={t.videoId}
              track={t}
              queue={tracks}
              index={i}
              showAlbum
              trailing={
                rules.minPlays > 0 || rules.sort === 'plays' || result?.years.get(t.videoId) ? (
                  <span className="hidden shrink-0 pr-1 font-mono text-xs text-dim sm:block">
                    {[result?.years.get(t.videoId), result?.plays.get(t.videoId) ? `${result.plays.get(t.videoId)}×` : ''].filter(Boolean).join(' · ')}
                  </span>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
      {tracks.length > 200 && <p className="mt-3 text-[13px] text-dim">Showing the first 200. Play starts all {tracks.length}.</p>}
    </>
  );
}
