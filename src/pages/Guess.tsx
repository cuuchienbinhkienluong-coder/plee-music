import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Crown, Disc3, Headphones, ListMusic, Play, RotateCcw, Search, Trophy, User, X } from 'lucide-react';
import { api, cat, qs } from '../lib/api';
import { engine } from '../lib/engine';
import { resolveMedia, sourceOf } from '../lib/sources';
import { sizedThumb, toTrack, type Item, type Track } from '../lib/types';
import { Chip, ErrorBox, Spinner, TopBar } from '../components/ui';

/**
 * Guess the Song: a few seconds of a song (ten, five, two or one, by how hard it is set), four titles to choose from.
 * A run of right answers earns more; 50:50 takes two wrong titles away once a game; the best score is kept.
 *
 * Two games. "Pick your music": the songs of an artist, an album or a playlist, ten rounds for points.
 * "Die-hard fan": one artist, a ladder of ten levels from their most played song (10%) to their deepest cut (100%);
 * a wrong answer ends the climb, and the last level cleared is how much of a fan you are.
 * The clip is played by a player of its own, so the song isn't named anywhere on screen (or the lock screen) while it plays.
 */

const ROUNDS = 10;
/** How hard: how long the clip is, and what a right answer is multiplied by. */
const LEVELS = [
  { id: 'easy', name: 'Easy', clip: 10, mult: 1, note: 'Ten seconds' },
  { id: 'normal', name: 'Normal', clip: 5, mult: 1, note: 'Five seconds' },
  { id: 'hard', name: 'Hard', clip: 2, mult: 2, note: 'Two seconds, points ×2' },
  { id: 'expert', name: 'Expert', clip: 1, mult: 3, note: 'One second, points ×3' },
] as const;
type Level = (typeof LEVELS)[number];
const LEVEL_KEY = 'plee.guess.level';
const BEST_KEY = 'plee.guess.best';
const seconds = (n: number) => `${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || n} ${n === 1 ? 'second' : 'seconds'}`;
/** The best score at "Pick your music" on this device, and what it was made on. */
function loadBest(): { score: number; name: string; level: string } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(BEST_KEY) || 'null');
    return raw && typeof raw.score === 'number' ? raw : null;
  } catch {
    return null;
  }
}
const FANS_KEY = 'plee.guess.fans';
/** A sliver of silence: played inside the first tap, it lets a phone's browser play the clips that follow without one. */
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

type Kind = 'artist' | 'album' | 'playlist';
type Mode = 'mix' | 'fan';
interface Round {
  track: Track;
  options: Track[];
  /** Die-hard fan: the level this round is worth, 10 to 100. */
  pct?: number;
}
interface Game {
  mode: Mode;
  name: string;
  thumb: string;
  rounds: Round[];
  /** Die-hard fan: the ladder follows how much each song is played (false: the catalogue's own order, when no chart knows the artist). */
  byPlays?: boolean;
  /** How hard it is played: set when the game starts. */
  level?: Level;
}

const plain = (v: string) => v.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const shuffled = <T,>(list: T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** Songs that can be played as a clip (files from the catalogue), one of each title. */
function playable(list: Track[]): Track[] {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = plain(t.title);
    if (!t.videoId || !k || sourceOf(t.videoId) !== 'ak' || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
/** A round: the song, and three other titles from the same pool to hide it among. */
const roundOf = (track: Track, pool: Track[], pct?: number): Round => ({ track, pct, options: shuffled([track, ...shuffled(pool.filter((t) => t.videoId !== track.videoId)).slice(0, 3)]) });

/** Run `fn` over a list, a few at a time. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let at = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (at < items.length) {
        const i = at++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * An artist's songs in order of how well known they are.
 *
 * The order of the best known ones is Deezer's "top tracks" for the artist (it follows how much each song is played);
 * each is found in the catalogue so that it can be played. After them come the rest: the catalogue's own top songs
 * and tracks from the artist's albums and singles, which are the deeper cuts. `known` is how many of the list are
 * ranked by plays; 0 means Deezer doesn't know the artist and the order is the catalogue's.
 */
async function artistSongs(id: string): Promise<{ name: string; thumb: string; ranked: Track[]; known: number }> {
  const a = await cat.artist(id);
  const songs = a.shelves.find((s) => s.items.length && s.items.every((i) => i.type === 'song'));
  const top = (songs?.items || []).filter((i) => i.videoId).map(toTrack);
  const of = (title: string, n: number) => (a.shelves.find((x) => x.title === title)?.items || []).filter((i) => i.type === 'album').slice(0, n);
  const [more, chart] = await Promise.all([
    Promise.all([...of('Albums', 3), ...of('Singles & EPs', 4)].map((i) => cat.collection(i.id).then((c) => c.tracks as Track[], () => [] as Track[]))),
    api<{ titles: string[] }>(`/api/sources?${qs({ action: 'toptracks', artist: a.name })}`).catch(() => ({ titles: [] as string[] })),
  ]);
  const me = plain(a.name);
  const mine = (t: Track) => plain(t.artist).includes(me);
  const pool = playable([...top, ...more.flat().filter(mine)]);
  // The thirty best known: taken from the pool where they are in it, and looked up in the catalogue where they aren't.
  // The recording itself is wanted, so a title that matches to the letter comes before a remix or a live take of it.
  const whole = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const wanted = chart.titles.slice(0, 30);
  const hits = await mapLimit(wanted, 6, async (title) => {
    const same = (t: Track) => whole(t.title) === whole(title);
    const close = (t: Track) => plain(t.title) === plain(title);
    const have = pool.find(same);
    if (have) return have;
    const r = await cat.search(`${title} ${a.name}`, 'songs').catch(() => null);
    const list = playable(((r?.sections || []).flatMap((s) => s.items).filter((i) => i.type === 'song' && i.videoId) as unknown as Track[]).filter((t) => close(t) && mine(t)));
    return list.find(same) || pool.find(close) || list[0] || null;
  });
  const ranked = playable([...hits.filter((t): t is Track => !!t), ...pool]);
  return { name: a.name, thumb: a.thumb || a.avatar, ranked, known: hits.filter(Boolean).length };
}

async function buildGame(mode: Mode, pick: { kind: Kind; id: string; title: string; thumb: string }): Promise<Game> {
  if (pick.kind !== 'artist') {
    const c = await cat.collection(pick.id);
    const pool = playable(c.tracks as Track[]);
    if (pool.length < 4) throw new Error(`“${c.title}” has fewer than four songs that can be played as clips, which is too few to hide a song among. Pick something bigger.`);
    return { mode: 'mix', name: c.title, thumb: c.thumb || pick.thumb, rounds: shuffled(pool).slice(0, ROUNDS).map((t) => roundOf(t, pool)) };
  }
  const a = await artistSongs(pick.id);
  const pool = a.ranked;
  if (pool.length < 4) throw new Error(`The catalogue has fewer than four songs by ${a.name} that can be played as clips, which is too few for a game. Try another artist.`);
  if (mode === 'mix') return { mode, name: a.name, thumb: a.thumb || pick.thumb, rounds: shuffled(pool).slice(0, ROUNDS).map((t) => roundOf(t, pool)) };
  // The ladder: ten songs from the best known to the least (fewer levels when there are fewer songs). The first
  // levels stay among the big hits and the steps grow longer towards the top, where the deep cuts are.
  const levels = Math.min(10, pool.length);
  let last = -1;
  const rounds = Array.from({ length: levels }, (_, k) => {
    const at = Math.round(Math.pow(k / Math.max(1, levels - 1), 1.6) * (pool.length - 1));
    last = Math.min(pool.length - (levels - k), Math.max(last + 1, at));
    return roundOf(pool[last], pool, Math.round(((k + 1) * 100) / levels));
  });
  return { mode, name: a.name, thumb: a.thumb || pick.thumb, rounds, byPlays: a.known > 0 };
}

const verdict = (pct: number) => (pct >= 100 ? 'Die-hard fan' : pct >= 80 ? 'Super fan' : pct >= 60 ? 'Big fan' : pct >= 40 ? 'Fan' : pct >= 20 ? 'Casual listener' : 'Just passing by');
function loadFans(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(FANS_KEY) || '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export default function GuessPage() {
  const [sp] = useSearchParams();
  const [mode, setMode] = useState<Mode>(sp.get('fan') ? 'fan' : 'mix');
  const [kind, setKind] = useState<Kind>('artist');
  const [text, setText] = useState('');
  const [formError, setFormError] = useState('');
  const [found, setFound] = useState<{ items: Item[]; busy: boolean; error: string; q: string }>({ items: [], busy: false, error: '', q: '' });
  const [building, setBuilding] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const [game, setGameRaw] = useState<Game | null>(null);
  const [levelId, setLevelId] = useState<string>(() => localStorage.getItem(LEVEL_KEY) || 'normal');
  const level = LEVELS.find((l) => l.id === levelId) || LEVELS[1];
  // Whatever game is started is played at the level that is chosen.
  const setGame = (g: Game | null) => setGameRaw(g ? { ...g, level } : null);
  const best = loadBest();
  const [fans, setFans] = useState(loadFans);
  const audio = useRef<HTMLAudioElement | null>(null);
  const player = () => (audio.current ??= new Audio());

  const lookFor = (q: string, k: Kind) => {
    setFound({ items: [], busy: true, error: '', q });
    cat.search(q, k === 'artist' ? 'artists' : k === 'album' ? 'albums' : 'playlists').then(
      (r) => setFound({ items: r.sections.flatMap((s) => s.items).filter((i) => i.type === k).slice(0, 12), busy: false, error: '', q }),
      (err: Error) => setFound({ items: [], busy: false, error: err.message, q }),
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q.length < 2) return setFormError(`Type the name of ${mode === 'fan' || kind === 'artist' ? 'an artist' : kind === 'album' ? 'an album' : 'a playlist'} first.`);
    setFormError('');
    lookFor(q, mode === 'fan' ? 'artist' : kind);
  };
  const start = (pick: { kind: Kind; id: string; title: string; thumb: string }, m: Mode = mode) => {
    // Inside the tap: the music stops, and the clip player is woken so a phone lets it play later.
    engine.pause();
    const el = player();
    el.src = SILENCE;
    void el.play().catch(() => {});
    setBuilding({ busy: true, error: '' });
    buildGame(m, pick).then(
      (g) => {
        setBuilding({ busy: false, error: '' });
        setGame(g);
      },
      (err: Error) => setBuilding({ busy: false, error: err.message }),
    );
  };
  // A link from an artist's page starts that artist's ladder straight away.
  const linked = useRef(false);
  useEffect(() => {
    const id = sp.get('fan');
    if (!id || linked.current) return;
    linked.current = true;
    setMode('fan');
    setText(sp.get('n') || '');
  }, [sp]);
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current?.removeAttribute('src');
    },
    [],
  );

  if (game)
    return (
      <Play5
        game={game}
        player={player}
        onDone={(pct) => {
          if (game.mode !== 'fan') return;
          const next = { ...fans, [game.name]: Math.max(fans[game.name] || 0, pct) };
          setFans(next);
          try {
            localStorage.setItem(FANS_KEY, JSON.stringify(next));
          } catch {
            /* private mode: the level lasts until the page is closed */
          }
        }}
        onQuit={() => {
          audio.current?.pause();
          setGame(null);
        }}
      />
    );

  const fanId = sp.get('fan');
  const fanName = sp.get('n') || '';
  const tab = (m: Mode, label: string, note: string, Icon: typeof Crown) => (
    <button role="radio" aria-checked={mode === m} onClick={() => (setMode(m), setFound({ items: [], busy: false, error: '', q: '' }), setFormError(''))} className={`flex min-w-0 flex-1 items-center gap-3 rounded-3xl p-4 text-left transition ${mode === m ? 'bg-white text-black' : 'glass-soft hover:bg-white/[0.12]'}`}>
      <Icon className="h-7 w-7 shrink-0" />
      <span className="min-w-0">
        <span className="block text-[16px] font-extrabold leading-tight">{label}</span>
        <span className={`block text-[13px] leading-snug ${mode === m ? 'text-black/65' : 'text-dim'}`}>{note}</span>
      </span>
    </button>
  );
  const ranked = Object.entries(fans).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <TopBar kicker="Game" title="Guess the Song" />
      <p className="mb-4 max-w-2xl text-[15px] leading-relaxed text-dim">
        You hear {seconds(level.clip)} of a song and pick its name from four. A run of right answers earns more, and once a game 50:50 takes two wrong titles away. The music that is playing stops while you play.
      </p>
      <div className="mb-5 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="How hard">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            role="radio"
            aria-checked={level.id === l.id}
            title={l.note}
            onClick={() => {
              setLevelId(l.id);
              try {
                localStorage.setItem(LEVEL_KEY, l.id);
              } catch {
                /* private mode */
              }
            }}
            className={`h-10 rounded-full px-4 text-[14px] font-bold transition ${level.id === l.id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
          >
            {l.name}
          </button>
        ))}
        <span className="text-[13px] font-semibold text-dim">{level.note}</span>
        {best && (
          <span className="ml-auto flex items-center gap-1.5 text-[13px] font-bold">
            <Trophy className="h-4 w-4 text-[#ffd60a]" /> Best: <span className="font-mono">{best.score}</span>
            <span className="font-semibold text-dim">
              ({best.name}, {best.level})
            </span>
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row" role="radiogroup" aria-label="Which game">
        {tab('mix', 'Pick your music', 'An artist, an album or a playlist. Ten rounds, for points.', Headphones)}
        {tab('fan', 'Die-hard fan', 'One artist, ten levels: from their biggest hit at 10% to their deepest cut at 100%.', Crown)}
      </div>

      {mode === 'fan' && fanId && fanName && !building.busy && (
        <button onClick={() => start({ kind: 'artist', id: fanId, title: fanName, thumb: '' }, 'fan')} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-accent px-6 py-4 text-[16px] font-extrabold text-white sm:w-auto">
          <Crown className="h-5 w-5" /> Start the {fanName} ladder
        </button>
      )}

      <form onSubmit={submit} noValidate className="glass-soft mt-5 rounded-[28px] p-4 sm:p-5">
        {mode === 'mix' && (
          <div className="mb-3 flex gap-2" role="toolbar" aria-label="What to play from">
            {(
              [
                ['artist', 'Artist'],
                ['album', 'Album'],
                ['playlist', 'Playlist'],
              ] as const
            ).map(([id, label]) => (
              <Chip key={id} active={kind === id} onClick={() => (setKind(id), setFound({ items: [], busy: false, error: '', q: '' }))}>
                {label}
              </Chip>
            ))}
          </div>
        )}
        <label htmlFor="guess-q" className="text-[15px] font-extrabold">
          {mode === 'fan' ? 'Whose fan are you?' : `Find ${kind === 'artist' ? 'an artist' : kind === 'album' ? 'an album' : 'a playlist'}`}
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input id="guess-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder={mode === 'fan' || kind === 'artist' ? 'King Von, Taylor Swift, Sơn Tùng M-TP…' : kind === 'album' ? 'After Hours, Lemonade…' : 'Top hits, workout, 2010s…'} aria-invalid={!!formError} aria-describedby={formError ? 'guess-error' : undefined} className="h-12 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
          <button type="submit" disabled={found.busy} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-white disabled:opacity-60">
            {found.busy ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />} Search
          </button>
        </div>
        {formError && (
          <p id="guess-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
            {formError}
          </p>
        )}
      </form>

      {building.busy && (
        <div className="grid place-items-center gap-3 py-12 text-dim" role="status">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-semibold">Gathering the songs…</p>
        </div>
      )}
      {building.error && (
        <div className="mt-5">
          <ErrorBox message={building.error} />
        </div>
      )}
      {found.error && (
        <div className="mt-5">
          <ErrorBox message={`The search failed: ${found.error}`} onRetry={() => lookFor(found.q, mode === 'fan' ? 'artist' : kind)} />
        </div>
      )}
      {!building.busy && found.q && !found.busy && !found.error && !found.items.length && <p className="mt-6 text-[15px] text-dim">Nothing was found for “{found.q}”. Check the spelling, or try another name.</p>}
      {!building.busy && found.items.length > 0 && (
        <ul className="rise mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {found.items.map((i) => (
            <li key={i.id}>
              <button onClick={() => start({ kind: i.type as Kind, id: i.id, title: i.title, thumb: i.thumb })} className="glass-soft flex w-full items-center gap-3 rounded-3xl p-3 text-left transition hover:bg-white/[0.12]" aria-label={`Play Guess the Song with ${i.title}`}>
                {i.thumb ? (
                  <img referrerPolicy="no-referrer" src={sizedThumb(i.thumb, 160)} alt="" className={`h-14 w-14 shrink-0 object-cover ${i.type === 'artist' ? 'rounded-full' : 'rounded-2xl'}`} />
                ) : (
                  <span className={`grid h-14 w-14 shrink-0 place-items-center bg-white/10 ${i.type === 'artist' ? 'rounded-full' : 'rounded-2xl'}`}>{i.type === 'artist' ? <User className="h-6 w-6" /> : i.type === 'album' ? <Disc3 className="h-6 w-6" /> : <ListMusic className="h-6 w-6" />}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{i.title}</span>
                  <span className="block truncate text-[13px] text-dim">{i.subtitle || (i.type === 'artist' ? 'Artist' : i.artist || '')}</span>
                </span>
                <Play className="mr-1 h-5 w-5 shrink-0" fill="currentColor" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {ranked.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold tracking-tight">
            <Trophy className="h-5 w-5" /> Your fan levels
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {ranked.map(([name, pct]) => (
              <li key={name} className="glass-soft rounded-2xl px-4 py-3">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[15px] font-bold">{name}</span>
                  <span className="shrink-0 font-mono text-[15px] font-bold">{pct}%</span>
                </p>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/10">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                </span>
                <p className="mt-1.5 text-[12px] font-semibold text-dim">{verdict(pct)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The rounds themselves. */
function Play5({ game, player, onDone, onQuit }: { game: Game; player: () => HTMLAudioElement; onDone: (pct: number) => void; onQuit: () => void }) {
  const [n, setN] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'playing' | 'waiting' | 'answered' | 'done'>('loading');
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [right, setRight] = useState(0);
  const [replays, setReplays] = useState(0);
  const [note, setNote] = useState('');
  const [needTap, setNeedTap] = useState(false);
  const [cleared, setCleared] = useState(0);
  const stopTimer = useRef(0);
  const turn = useRef(0);
  const round = game.rounds[n];
  const fan = game.mode === 'fan';
  const level = game.level || LEVELS[1];
  const CLIP = level.clip;
  // A run of right answers: each one after the first adds ten points more, up to fifty.
  const [streak, setStreak] = useState(0);
  const [bestRun, setBestRun] = useState(0);
  const [won, setWon] = useState(0);
  // 50:50, once a game: two of the wrong titles are taken away.
  const [lifeline, setLifeline] = useState(true);
  const [gone, setGone] = useState<string[]>([]);
  const [newBest, setNewBest] = useState(false);
  const half = () => {
    if (!lifeline || phase === 'answered' || phase === 'done' || phase === 'loading') return;
    const wrong = round.options.filter((t) => t.videoId !== round.track.videoId);
    for (let i = wrong.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [wrong[i], wrong[j]] = [wrong[j], wrong[i]];
    }
    setGone(wrong.slice(0, 2).map((t) => t.videoId));
    setLifeline(false);
  };

  /** Play five seconds from a little over a third of the way in, where most songs are in full swing. */
  const playClip = async (first: boolean) => {
    const mine = ++turn.current;
    clearTimeout(stopTimer.current);
    const el = player();
    setNote('');
    setNeedTap(false);
    if (first) setPhase('loading');
    try {
      if (first) {
        const media = await resolveMedia(round.track.videoId);
        if (mine !== turn.current) return;
        el.src = media.url;
        el.preservesPitch = true;
        el.playbackRate = 1;
        el.volume = Math.max(0.2, engine.getState().volume);
        await new Promise<void>((resolve, reject) => {
          const ok = () => (off(), resolve());
          const bad = () => (off(), reject(new Error('The clip couldn’t be loaded.')));
          const off = () => (el.removeEventListener('loadedmetadata', ok), el.removeEventListener('error', bad));
          el.addEventListener('loadedmetadata', ok);
          el.addEventListener('error', bad);
          window.setTimeout(bad, 15000);
        });
        if (mine !== turn.current) return;
      }
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : round.track.duration || 0;
      const from = dur > 40 ? dur * 0.36 : Math.max(0, dur / 2 - CLIP);
      el.currentTime = from;
      await el.play();
      if (mine !== turn.current) return void el.pause();
      setPhase((p) => (p === 'answered' || p === 'done' ? p : 'playing'));
      stopTimer.current = window.setTimeout(() => {
        if (mine !== turn.current) return;
        el.pause();
        setPhase((p) => (p === 'playing' ? 'waiting' : p));
      }, CLIP * 1000);
    } catch (err) {
      if (mine !== turn.current) return;
      if ((err as Error).name === 'NotAllowedError') {
        // The browser wants a tap before it plays sound.
        setNeedTap(true);
        setPhase('waiting');
      } else {
        setNote(`${(err as Error).message || 'The clip couldn’t be played.'} This round doesn’t count.`);
        setPhase('answered');
        setPicked('');
      }
    }
  };
  useEffect(() => {
    void playClip(true);
    return () => {
      turn.current++; // eslint-disable-line react-hooks/exhaustive-deps
      clearTimeout(stopTimer.current);
    };
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (t: Track) => {
    if (phase === 'answered' || phase === 'done' || phase === 'loading') return;
    turn.current++;
    clearTimeout(stopTimer.current);
    player().pause();
    const ok = t.videoId === round.track.videoId;
    setPicked(t.videoId);
    setPhase('answered');
    if (ok) {
      const run = streak + 1;
      const points = (replays ? 50 : 100) * level.mult + Math.min(50, (run - 1) * 10);
      setRight((r) => r + 1);
      setStreak(run);
      setBestRun((b) => Math.max(b, run));
      setWon(points);
      setScore((s) => s + points);
      if (fan) setCleared(round.pct || 0);
    } else setStreak(0);
  };
  const finish = (pct: number) => {
    setPhase('done');
    if (!fan && score > (loadBest()?.score || 0)) {
      setNewBest(true);
      try {
        localStorage.setItem(BEST_KEY, JSON.stringify({ score, name: game.name, level: level.name }));
      } catch {
        /* private mode: the best lasts until the page is closed */
      }
    }
    onDone(pct);
  };
  const next = () => {
    const wrong = picked !== '' && picked !== round.track.videoId;
    // On the ladder a wrong answer ends the climb.
    if (fan && wrong) return finish(cleared);
    if (n + 1 >= game.rounds.length) return finish(fan ? cleared : 0);
    setPicked(null);
    setReplays(0);
    setGone([]);
    setN(n + 1);
  };

  if (phase === 'done') {
    const pct = fan ? cleared : Math.round((right / game.rounds.length) * 100);
    return (
      <>
        <TopBar kicker="Guess the Song" title={fan ? 'Die-hard fan' : 'Final score'} />
        <section className="rise glass mx-auto max-w-xl rounded-[32px] p-6 text-center sm:p-8" aria-live="polite">
          {game.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(game.thumb, 300)} alt="" className={`mx-auto h-28 w-28 object-cover ${fan ? 'rounded-full' : 'rounded-3xl'}`} />}
          <p className="mt-4 text-xs font-extrabold uppercase tracking-[0.16em] text-dim">{game.name}</p>
          {fan ? (
            <>
              <p className="mt-2 font-display text-[4.5rem] font-extrabold leading-none tracking-tight">{pct}%</p>
              <p className="mt-2 text-2xl font-extrabold">{verdict(pct)}</p>
              <p className="mt-2 text-[15px] text-dim">
                {pct >= 100 ? `You knew every one, down to the deepest cut. ${game.name} would be proud.` : pct === 0 ? 'The very first song got you. It was their best known one, too.' : `You cleared the ${pct}% level and were stopped by “${round.track.title}”.`}
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 font-display text-[4.5rem] font-extrabold leading-none tracking-tight">{score}</p>
              <p className="mt-2 text-2xl font-extrabold">
                {right} of {game.rounds.length} right
              </p>
              {newBest && <p className="mx-auto mt-2 w-fit rounded-full bg-[#30d158] px-3.5 py-1 text-[13px] font-extrabold text-black">A new best on this device</p>}
              <p className="mt-2 text-[15px] text-dim">
                {level.name}: {100 * level.mult} points for a song named on the first listen, {50 * level.mult} after hearing it again, and up to 50 more for a run of right answers. Your longest run: {bestRun}.
              </p>
            </>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button onClick={onQuit} className="flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[15px] font-extrabold text-white">
              <RotateCcw className="h-4 w-4" /> Play again
            </button>
            <button onClick={() => engine.playQueue(game.rounds.map((r) => r.track), 0)} className="flex h-12 items-center gap-2 rounded-full bg-white/10 px-6 text-[15px] font-bold transition hover:bg-white/20">
              <Play className="h-4 w-4" fill="currentColor" /> Play these songs
            </button>
          </div>
        </section>
      </>
    );
  }

  const answered = phase === 'answered';
  const correct = picked === round.track.videoId;
  return (
    <>
      <TopBar kicker={`Guess the Song · ${game.name}`} title={fan ? `Level ${round.pct}%` : `Round ${n + 1} of ${game.rounds.length}`} />
      {fan && n === 0 && (
        <p className="mb-3 text-[13px] leading-snug text-dim">
          {game.byPlays ? `The ladder follows how much each of ${game.name}’s songs is played (Deezer’s chart for the artist): the most played first, the deep cuts last.` : `No chart knows ${game.name}, so the ladder follows the catalogue’s own order of their songs.`} One wrong answer ends the climb.
        </p>
      )}
      {fan ? (
        <ol className="mb-5 flex gap-1" aria-label={`Level ${round.pct}% of 100%`}>
          {game.rounds.map((r, i) => (
            <li key={i} className={`h-2 flex-1 rounded-full ${i < n || (i === n && answered && correct) ? 'bg-accent' : i === n ? 'bg-white/45' : 'bg-white/12'}`} />
          ))}
        </ol>
      ) : (
        <p className="mb-5 text-[15px] font-bold" aria-live="polite">
          Score <span className="font-mono">{score}</span> · {right} right
          {streak >= 2 && <span className="ml-2 rounded-full bg-accent px-2.5 py-0.5 text-[12px] font-extrabold text-white">{streak} in a row</span>}
          <span className="ml-2 text-[13px] font-semibold text-dim">{level.name}</span>
        </p>
      )}

      <section className="glass mx-auto max-w-xl rounded-[32px] p-5 sm:p-7">
        <div className="mx-auto grid h-44 w-44 place-items-center">
          {answered ? (
            round.track.thumb ? (
              <img referrerPolicy="no-referrer" src={sizedThumb(round.track.thumb, 400)} alt="" className="rise h-44 w-44 rounded-3xl object-cover shadow-2xl" />
            ) : (
              <span className="grid h-44 w-44 place-items-center rounded-3xl bg-white/10">
                <Disc3 className="h-12 w-12" />
              </span>
            )
          ) : (
            <span className="guess-ring" data-on={phase === 'playing'} key={`${n}-${replays}-${phase === 'playing'}`} style={{ ['--clip' as string]: `${CLIP}s` }}>
              <svg viewBox="0 0 100 100" aria-hidden>
                <circle cx="50" cy="50" r="45" />
                <circle cx="50" cy="50" r="45" className="guess-ring-run" />
              </svg>
              <span className="guess-bars" aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => (
                  <i key={i} style={{ animationDelay: `${-i * 0.17}s` }} />
                ))}
              </span>
            </span>
          )}
        </div>
        <p className="mt-4 min-h-[1.5em] text-center text-[15px] font-bold" role="status" aria-live="polite">
          {phase === 'loading'
            ? 'Getting the clip…'
            : phase === 'playing'
              ? `Listen… ${seconds(CLIP)}`
              : answered
                ? note || (correct ? (fan ? `Right. ${round.pct}% cleared.` : `Right. +${won}`) : `It was “${round.track.title}”.`)
                : needTap
                  ? 'Your browser wants a tap before it plays sound.'
                  : 'Which song was that?'}
        </p>
        {answered && !note && (
          <p className="text-center text-[13px] text-dim">
            {round.track.title} · {round.track.artist}
          </p>
        )}

        <div className="mt-5 grid gap-2.5 sm:grid-cols-2" role="group" aria-label="Which song was that?">
          {round.options.map((t) => {
            const isRight = t.videoId === round.track.videoId;
            const mine = picked === t.videoId;
            // A title the 50:50 took away: its place is kept, so the others don't jump.
            if (!answered && gone.includes(t.videoId)) return <span key={t.videoId} className="min-h-[3.5rem] rounded-2xl border border-dashed border-white/15" aria-hidden />;
            return (
              <button
                key={t.videoId}
                onClick={() => answer(t)}
                disabled={answered || phase === 'loading'}
                className={`flex min-h-[3.5rem] items-center gap-2 rounded-2xl px-4 py-3 text-left text-[15px] font-bold transition disabled:cursor-default ${
                  answered ? (isRight ? 'bg-[#30d158] text-black' : mine ? 'bg-[#ff453a] text-white' : 'bg-white/[0.06] text-dim') : 'bg-white/10 hover:bg-white/20 disabled:opacity-50'
                }`}
              >
                <span className="min-w-0 flex-1">{t.title}</span>
                {answered && isRight && <Check className="h-5 w-5 shrink-0" />}
                {answered && mine && !isRight && <X className="h-5 w-5 shrink-0" />}
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {!answered && phase !== 'loading' && (
            <button
              onClick={() => {
                if (!needTap) setReplays((r) => r + 1);
                void playClip(false);
              }}
              disabled={phase === 'playing' || (!needTap && replays >= 1)}
              className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-bold transition hover:bg-white/20 disabled:opacity-40"
            >
              <Play className="h-4 w-4" fill="currentColor" /> {needTap ? 'Play the clip' : replays >= 1 ? 'Heard twice' : fan ? 'Hear it once more' : `Hear it again (for ${50 * level.mult})`}
            </button>
          )}
          {!answered && phase !== 'loading' && (
            <button onClick={half} disabled={!lifeline} aria-label={lifeline ? '50:50: take two wrong titles away. Once a game' : '50:50 has been used'} className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-40">
              50:50
            </button>
          )}
          <button onClick={onQuit} className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20">
            <X className="h-4 w-4" /> Quit
          </button>
          {answered && (
            <button onClick={next} className="flex h-12 items-center gap-2 rounded-full bg-accent px-7 text-[15px] font-extrabold text-white">
              {fan && picked !== '' && !correct ? 'See your fan level' : n + 1 >= game.rounds.length ? 'See the result' : fan ? `On to ${game.rounds[n + 1].pct}%` : 'Next song'}
            </button>
          )}
        </div>
      </section>
    </>
  );
}
