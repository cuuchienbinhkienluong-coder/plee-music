import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Crown, Disc3, ExternalLink, Mic2, Music, Play, Search, Swords, X } from 'lucide-react';
import { api, qs, cat } from '../lib/api';
import { engine } from '../lib/engine';
import { toast } from '../lib/store';
import { Chip, Empty, ErrorBox, Spinner, TopBar, useAsync, useDebounced } from '../components/ui';

type Kind = 'artist' | 'album' | 'track';

interface Entry {
  id: number;
  type: Kind;
  name: string;
  artist?: string;
  album?: string;
  image: string;
  rating: number | null;
  count: number;
  year?: string;
  url?: string | null;
  featured?: { name: string }[];
}
interface Round {
  key: string;
  label: string;
  desc: string;
  a: Entry | null;
  b: Entry | null;
  winner: 'a' | 'b' | 'tie' | null;
}
interface Battle {
  kind: Kind;
  matchup: string;
  a: { subject: Entry; context?: string };
  b: { subject: Entry; context?: string };
  rounds: Round[];
  score: { a: number; b: number };
  winner: 'a' | 'b' | 'tie';
  votes: { a: number; b: number };
  /** Musicboard didn't send everything this time, so some rounds are empty. */
  partial?: boolean;
  /** Musicboard couldn't be reached: these are the ratings it gave last time. */
  stale?: boolean;
}
interface Recent {
  key: string;
  kind: Kind;
  a: Entry;
  b: Entry;
  score: { a: number; b: number };
}

const KINDS: { id: Kind; label: string; icon: typeof Mic2; noun: string }[] = [
  { id: 'artist', label: 'Artist vs Artist', icon: Mic2, noun: 'artist' },
  { id: 'track', label: 'Song vs Song', icon: Music, noun: 'song' },
  { id: 'album', label: 'Album vs Album', icon: Disc3, noun: 'album' },
];

const fmtCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const tone = (side: 'a' | 'b') => (side === 'a' ? 'text-accent' : 'text-ice');
const fill = (side: 'a' | 'b') => (side === 'a' ? 'bg-accent' : 'bg-ice');

function deviceId(): string {
  const key = 'verse.device';
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

async function playEntry(e: Entry) {
  try {
    const r = await cat.resolve(`${e.name} ${e.artist || ''}`.trim());
    if (!r.track) return toast(`“${e.name}” isn’t in the catalogue`, 'error');
    engine.playTrack(r.track);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}

function Picker({ kind, side, value, onPick, seed }: { kind: Kind; side: 'a' | 'b'; value: Entry | null; onPick: (e: Entry | null) => void; seed?: string }) {
  const [text, setText] = useState(seed || '');
  const [open, setOpen] = useState(!!seed);
  const q = useDebounced(text.trim(), 250);
  const { data, loading, error, reload } = useAsync(
    () => {
      if (q.length < 2) return Promise.resolve({ results: [] as Entry[] });
      const ask = () => api<{ results: Entry[] }>(`/api/versus?${qs({ action: 'search', kind, q })}`);
      // One quiet second try: a search that fails usually works straight after.
      return ask().catch(() => new Promise<{ results: Entry[] }>((res, rej) => setTimeout(() => ask().then(res, rej), 700)));
    },
    [q, kind],
  );
  const noun = KINDS.find((k) => k.id === kind)!.noun;
  const id = `pick-${side}`;

  if (value)
    return (
      <div className={`glass-soft relative flex items-center gap-4 rounded-[28px] p-4 ${side === 'b' ? 'sm:flex-row-reverse sm:text-right' : ''}`}>
        <img referrerPolicy="no-referrer" src={value.image} alt="" className={`h-20 w-20 shrink-0 object-cover ${kind === 'artist' ? 'rounded-full' : 'rounded-2xl'}`} />
        <div className="min-w-0 flex-1">
          <p className={`text-xs font-extrabold uppercase tracking-[0.14em] ${tone(side)}`}>{side === 'a' ? 'Left corner' : 'Right corner'}</p>
          <p className="truncate font-display text-2xl font-extrabold tracking-tight">{value.name}</p>
          <p className="truncate text-[13px] font-semibold text-dim">
            {value.artist ? `${value.artist} · ` : ''}
            {value.rating != null ? `${value.rating.toFixed(2)} from ${fmtCount(value.count)} ratings` : 'Not rated yet'}
          </p>
        </div>
        <button onClick={() => onPick(null)} aria-label={`Change the ${side === 'a' ? 'left' : 'right'} ${noun}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20">
          <X className="h-4 w-4" />
        </button>
      </div>
    );

  return (
    <div className="relative">
      <label htmlFor={id} className={`mb-2 block text-xs font-extrabold uppercase tracking-[0.14em] ${tone(side)}`}>
        {side === 'a' ? 'Left corner' : 'Right corner'}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-dim" />
        <input
          id={id}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 160)}
          placeholder={`Search for ${noun === 'artist' || noun === 'album' ? 'an' : 'a'} ${noun}`}
          autoComplete="off"
          className="glass-soft h-14 w-full rounded-full pl-14 pr-12 text-[16px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.12]"
        />
        {loading && q.length >= 2 && <Spinner className="absolute right-5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />}
      </div>
      {open && q.length >= 2 && (
        <ul className="glass thin-scroll absolute inset-x-0 top-[calc(100%+0.5rem)] z-30 max-h-80 overflow-y-auto rounded-3xl p-1.5" role="listbox" aria-label={`${noun} results`}>
          {error ? (
            <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-amber">
              <span className="min-w-0">Musicboard search failed: {error}</span>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={reload} className="shrink-0 rounded-full bg-white/10 px-3.5 py-1.5 text-[13px] font-bold text-fg hover:bg-white/20">
                Try again
              </button>
            </li>
          ) : !loading && !data?.results.length ? (
            <li className="px-4 py-3 text-sm font-semibold text-dim">No rated {noun}s match “{q}”.</li>
          ) : (
            data?.results.map((r) => (
              <li key={r.id}>
                <button
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onPick(r);
                    setText('');
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <img referrerPolicy="no-referrer" src={r.image} alt="" loading="lazy" className={`h-11 w-11 shrink-0 bg-white/10 object-cover ${kind === 'artist' ? 'rounded-full' : 'rounded-lg'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{r.name}</span>
                    <span className="block truncate text-[13px] text-dim">{[r.artist, r.year].filter(Boolean).join(' · ') || 'Artist'}</span>
                  </span>
                  <span className="shrink-0 text-right font-mono text-sm">
                    {r.rating?.toFixed(2)}
                    <span className="block text-[11px] text-faint">{fmtCount(r.count)} ratings</span>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function SideCell({ entry, side, won, kind }: { entry: Entry | null; side: 'a' | 'b'; won: boolean; kind: Kind }) {
  if (!entry)
    return (
      <div className={`flex min-w-0 flex-1 items-center text-sm font-semibold text-faint ${side === 'b' ? 'justify-end text-right' : ''}`}>Nothing rated enough to enter</div>
    );
  const playable = entry.type === 'track';
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-3 ${side === 'b' ? 'flex-row-reverse text-right' : ''}`}>
      <div className="relative shrink-0">
        <img referrerPolicy="no-referrer" src={entry.image} alt="" loading="lazy" className={`h-14 w-14 bg-white/10 object-cover sm:h-16 sm:w-16 ${entry.type === 'artist' ? 'rounded-full' : 'rounded-xl'}`} />
        {playable && (
          <button onClick={() => void playEntry(entry)} aria-label={`Play ${entry.name}`} className="absolute inset-0 grid place-items-center rounded-xl bg-black/55 opacity-0 transition hover:opacity-100 focus-visible:opacity-100">
            <Play className="h-5 w-5" fill="currentColor" />
          </button>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-bold leading-tight">{entry.name}</p>
        <p className="truncate text-[13px] text-dim">
          {entry.type === 'artist' ? `${fmtCount(entry.count)} ratings` : [kind === 'artist' || entry.type === 'track' ? entry.artist : '', entry.year, `${fmtCount(entry.count)} ratings`].filter(Boolean).join(' · ')}
        </p>
        <div className={`mt-1.5 flex items-center gap-2 ${side === 'b' ? 'flex-row-reverse' : ''}`}>
          <span className={`font-mono text-xl font-medium leading-none ${won ? tone(side) : 'text-fg'}`}>{entry.rating?.toFixed(2) ?? '—'}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
            <span className={`block h-full rounded-full ${won ? fill(side) : 'bg-white/45'} ${side === 'b' ? 'ml-auto' : ''}`} style={{ width: `${((entry.rating || 0) / 10) * 100}%` }} />
          </span>
        </div>
      </div>
    </div>
  );
}

function Result({ battle, flipped }: { battle: Battle; flipped: boolean }) {
  const [votes, setVotes] = useState(battle.votes);
  const [mine, setMine] = useState<'a' | 'b' | null>(null);
  const [voting, setVoting] = useState(false);
  useEffect(() => {
    setVotes(battle.votes);
    setMine(null);
  }, [battle]);

  const A = battle.a.subject;
  const B = battle.b.subject;
  const total = votes.a + votes.b;

  const vote = async (side: 'a' | 'b') => {
    setVoting(true);
    try {
      const r = await api<{ votes: { a: number; b: number } }>('/api/versus', { method: 'POST', body: { matchup: battle.matchup, side, flipped, device: deviceId() } });
      setVotes(r.votes);
      setMine(side);
    } catch (err) {
      toast(`Your vote wasn’t counted: ${(err as Error).message}`, 'error');
    } finally {
      setVoting(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="dark-scope rise relative overflow-hidden rounded-[36px] bg-panel">
        <div className="absolute inset-0 grid grid-cols-2" aria-hidden>
          <img referrerPolicy="no-referrer" src={A.image} alt="" className="h-full w-full object-cover opacity-45" />
          <img referrerPolicy="no-referrer" src={B.image} alt="" className="h-full w-full object-cover opacity-45" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/30" aria-hidden />
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-end gap-3 px-4 pb-6 pt-28 sm:px-8 sm:pt-40">
          <div className="min-w-0">
            {battle.winner === 'a' && <Crown className="mb-1 h-6 w-6 text-accent" aria-label="Winner" />}
            <p className="line-clamp-2 font-display text-2xl font-extrabold leading-none tracking-tight sm:text-5xl">{A.name}</p>
            {A.artist && <p className="mt-1 truncate text-sm font-semibold text-white/70">{A.artist}</p>}
          </div>
          <div className="text-center">
            <p className="font-display text-5xl font-extrabold leading-none tracking-tighter sm:text-7xl" aria-label={`Score ${battle.score.a} to ${battle.score.b}`}>
              <span className={battle.winner === 'a' ? 'text-accent' : ''}>{battle.score.a}</span>
              <span className="mx-1.5 text-white/35">:</span>
              <span className={battle.winner === 'b' ? 'text-ice' : ''}>{battle.score.b}</span>
            </p>
            <p className="mt-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/60">{battle.winner === 'tie' ? 'Dead heat' : 'Rounds won'}</p>
          </div>
          <div className="min-w-0 text-right">
            {battle.winner === 'b' && <Crown className="mb-1 ml-auto h-6 w-6 text-ice" aria-label="Winner" />}
            <p className="line-clamp-2 font-display text-2xl font-extrabold leading-none tracking-tight sm:text-5xl">{B.name}</p>
            {B.artist && <p className="mt-1 truncate text-sm font-semibold text-white/70">{B.artist}</p>}
          </div>
        </div>
      </section>

      {battle.kind === 'track' && (battle.a.context || battle.b.context) && (
        <p className="px-1 text-[13px] font-semibold text-dim">
          Rounds two to six are drawn from each song’s parent album: {battle.a.context || 'unknown'} and {battle.b.context || 'unknown'}.
        </p>
      )}

      <ol className="space-y-3">
        {battle.rounds.map((r, i) => (
          <li key={r.key} className="rise glass-soft rounded-[28px] p-4 sm:p-5" style={{ ['--i' as string]: i + 1 }}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-display text-xl font-extrabold tracking-tight">
                <span className="mr-2 font-mono text-sm text-faint">{String(i + 1).padStart(2, '0')}</span>
                {r.label}
              </h3>
              <p className={`text-xs font-extrabold uppercase tracking-[0.14em] ${r.winner === 'a' ? 'text-accent' : r.winner === 'b' ? 'text-ice' : 'text-faint'}`}>
                {r.winner === 'a' ? `${A.name} takes it` : r.winner === 'b' ? `${B.name} takes it` : r.winner === 'tie' ? 'Tie' : 'No contest'}
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
              <SideCell entry={r.a} side="a" won={r.winner === 'a'} kind={battle.kind} />
              <span className="hidden font-display text-sm font-extrabold text-faint sm:block">VS</span>
              <SideCell entry={r.b} side="b" won={r.winner === 'b'} kind={battle.kind} />
            </div>
            <p className="mt-3 text-[13px] text-dim">{r.desc}</p>
          </li>
        ))}
      </ol>

      <section className="glass-soft rounded-[28px] p-5">
        <h3 className="font-display text-xl font-extrabold tracking-tight">Your call</h3>
        <p className="mb-4 text-[13px] text-dim">The scoreboard above is Musicboard’s ratings. This vote is just the people using this app.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['a', 'b'] as const).map((side) => {
            const subject = side === 'a' ? A : B;
            const pct = total ? Math.round((votes[side] / total) * 100) : 0;
            return (
              <button
                key={side}
                onClick={() => void vote(side)}
                disabled={voting}
                aria-pressed={mine === side}
                className={`relative overflow-hidden rounded-2xl px-4 py-3.5 text-left transition disabled:opacity-60 ${mine === side ? 'ring-2 ring-white' : ''} bg-white/[0.08] hover:bg-white/[0.14]`}
              >
                <span className={`absolute inset-y-0 left-0 opacity-30 ${fill(side)}`} style={{ width: `${pct}%` }} aria-hidden />
                <span className="relative flex items-center justify-between gap-3">
                  <span className="truncate text-[15px] font-extrabold">{subject.name}</span>
                  <span className="shrink-0 font-mono text-sm">
                    {votes[side]} {votes[side] === 1 ? 'vote' : 'votes'}
                    {total ? ` · ${pct}%` : ''}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs font-semibold text-faint">
        Ratings: Musicboard community averages out of 10.
        {[A, B].map(
          (s) =>
            s.url && (
              <a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-dim hover:text-fg">
                {s.name} on Musicboard <ExternalLink className="h-3 w-3" />
              </a>
            ),
        )}
      </p>
    </div>
  );
}

export default function Versus() {
  const [sp, setSp] = useSearchParams();
  const kind = (['artist', 'album', 'track'].includes(sp.get('kind') || '') ? sp.get('kind') : 'artist') as Kind;
  const aId = Number(sp.get('a')) || 0;
  const bId = Number(sp.get('b')) || 0;
  const seed = sp.get('q') || undefined;
  const [a, setA] = useState<Entry | null>(null);
  const [b, setB] = useState<Entry | null>(null);

  // A battle is asked for up to three times before it is given up on: Musicboard's slow answers usually come through on the next try.
  const battle = useAsync(async () => {
    if (!aId || !bId) return null;
    for (let attempt = 0; ; attempt++) {
      try {
        return await api<Battle>(`/api/versus?${qs({ action: 'compare', kind, a: aId, b: bId })}`);
      } catch (err) {
        const status = (err as { status?: number }).status || 0;
        // "Not found" and a bad request won't change by asking again.
        if (attempt >= 2 || (status >= 400 && status < 500)) throw err;
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
      }
    }
  }, [kind, aId, bId]);
  const recent = useAsync(() => api<{ battles: Recent[] }>('/api/versus?action=recent'), [battle.data?.matchup]);

  // A shared link carries only ids; fill the pickers in from the result.
  useEffect(() => {
    if (!battle.data) return;
    setA(battle.data.a.subject);
    setB(battle.data.b.subject);
  }, [battle.data]);

  const setKind = (k: Kind) => {
    setA(null);
    setB(null);
    setSp({ kind: k });
  };
  const start = (x: Entry | null, y: Entry | null) => {
    if (x && y && x.id !== y.id) setSp({ kind, a: String(x.id), b: String(y.id) });
  };
  const pick = (side: 'a' | 'b', e: Entry | null) => {
    const na = side === 'a' ? e : a;
    const nb = side === 'b' ? e : b;
    setA(na);
    setB(nb);
    if (!e && (aId || bId)) setSp({ kind });
    else start(na, nb);
  };
  const same = !!a && !!b && a.id === b.id;
  const active = useMemo(() => KINDS.find((k) => k.id === kind)!, [kind]);

  return (
    <>
      <TopBar kicker="Settled by Musicboard ratings" title="Versus" />

      <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="tablist" aria-label="What to compare">
        {KINDS.map((k) => (
          <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>
            <k.icon className="mr-1.5 inline h-4 w-4" />
            {k.label}
          </Chip>
        ))}
      </div>

      <div className="mb-8 grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]" key={kind}>
        <Picker kind={kind} side="a" value={a} onPick={(e) => pick('a', e)} seed={seed} />
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white font-display text-lg font-extrabold text-black" aria-hidden>
          VS
        </div>
        <Picker kind={kind} side="b" value={b} onPick={(e) => pick('b', e)} />
      </div>
      {same && (
        <p className="mb-6 text-sm font-semibold text-amber" role="alert">
          Pick two different {active.noun}s to compare.
        </p>
      )}

      {aId && bId ? (
        battle.loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Scoring the matchup">
            <div className="skeleton h-64 rounded-[36px]" />
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-32 rounded-[28px]" />
            ))}
          </div>
        ) : battle.error || !battle.data ? (
          <ErrorBox message={`This matchup couldn’t be scored: ${battle.error}`} onRetry={battle.reload} />
        ) : (
          <>
            {(battle.data.partial || battle.data.stale) && (
              <div className="glass-soft mb-4 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-[13px] font-semibold" role="status">
                <span className="min-w-0 flex-1 text-dim">
                  {battle.data.stale ? 'Musicboard can’t be reached right now, so this is scored on the ratings it gave last time.' : 'Musicboard didn’t send every list this time, so some rounds are empty.'}
                </span>
                <button onClick={battle.reload} className="shrink-0 rounded-full bg-white/10 px-4 py-2 font-bold text-fg transition hover:bg-white/20">
                  Score it again
                </button>
              </div>
            )}
            <Result battle={battle.data} flipped={aId > bId} />
          </>
        )
      ) : (
        <>
          <section className="glass-soft mb-10 rounded-[28px] p-5">
            <h2 className="mb-3 font-display text-xl font-extrabold tracking-tight">Six rounds, one winner</h2>
            <ul className="grid gap-x-8 gap-y-2 text-[14px] text-dim sm:grid-cols-2">
              {[
                ['Head to head', 'the overall rating'],
                ['Biggest vs Biggest', kind === 'artist' ? 'each side’s most-rated album' : 'the most-rated track'],
                ['Smallest', kind === 'artist' ? 'the least-rated album that clears the minimum' : 'the least-rated track that clears the minimum'],
                ['Best Song', 'the highest-rated song'],
                ['Worst Song', 'the lowest-rated song; the higher floor wins'],
                ['Best Feature', kind === 'artist' ? 'the best song each artist guests on' : 'the best track with a guest'],
              ].map(([name, what]) => (
                <li key={name}>
                  <span className="font-extrabold text-fg">{name}</span> — {what}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight">Recent battles</h2>
            {recent.loading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="skeleton h-24 rounded-3xl" />
                ))}
              </div>
            ) : recent.error ? (
              <ErrorBox message={`Recent battles couldn’t be loaded: ${recent.error}`} onRetry={recent.reload} />
            ) : !recent.data?.battles.length ? (
              <Empty icon={<Swords className="h-6 w-6" />} title="No battles yet">
                Pick two sides above to start the first one.
              </Empty>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {recent.data.battles.map((r) => (
                  <li key={r.key}>
                    <button onClick={() => setSp({ kind: r.kind, a: String(r.a.id), b: String(r.b.id) })} className="glass-soft flex w-full items-center gap-3 rounded-3xl p-3 text-left transition hover:bg-white/[0.12]">
                      <span className="relative h-14 w-[5.5rem] shrink-0">
                        <img referrerPolicy="no-referrer" src={r.a.image} alt="" loading="lazy" className={`absolute left-0 top-0 h-14 w-14 object-cover ${r.kind === 'artist' ? 'rounded-full' : 'rounded-xl'}`} />
                        <img referrerPolicy="no-referrer" src={r.b.image} alt="" loading="lazy" className={`absolute right-0 top-0 h-14 w-14 object-cover ring-2 ring-black ${r.kind === 'artist' ? 'rounded-full' : 'rounded-xl'}`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold">
                          {r.a.name} <span className="text-faint">vs</span> {r.b.name}
                        </span>
                        <span className="block text-[13px] capitalize text-dim">{r.kind === 'track' ? 'Song' : r.kind} battle</span>
                      </span>
                      <span className="shrink-0 font-mono text-lg">
                        <span className={r.score.a > r.score.b ? 'text-accent' : ''}>{r.score.a}</span>:<span className={r.score.b > r.score.a ? 'text-ice' : ''}>{r.score.b}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
