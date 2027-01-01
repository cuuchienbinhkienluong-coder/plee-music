/* eslint-disable react-refresh/only-export-components */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronUp, Clapperboard, FastForward, Heart, Pause, Play, Plus, Repeat, Repeat1, Rewind, Shuffle, SkipBack, SkipForward, Star, Volume1, Volume2 } from 'lucide-react';
import { engine, useEngine, usePosition } from '../lib/engine';
import { library, toggleLike } from '../lib/library';
import { activeIndex, type Line, type Lyrics } from '../lib/lyrics';
import { PLAYER_STYLES, settings, ui, useStore } from '../lib/store';
import { getLyrics } from '../lib/trackinfo';
import { fmtTime, sizedThumb, type Track } from '../lib/types';
import { watchVideo } from './MusicVideo';
import WordLine from './WordLine';
import './player-styles.css';

/**
 * Player styles: other ways the player can look, and the place to choose one.
 * Each is a whole layout with its own buttons; the row of panels (lyrics, playback, sound, queue) stays under it.
 * They are, in order: Flagship (the player itself), Turntable, Full video, iPod, Bedside, Poster, Timeline, Lyrics stage,
 * Spotify, Apple Music, MacBook lyrics.
 * In the chooser they are the real thing made small, showing the song that is playing.
 */
interface SkinProps {
  track: Track;
  /** Shown small in the chooser: nothing in it can be pressed. */
  preview?: boolean;
  onClose?: () => void;
  onMenu?: () => void;
  onLyrics?: () => void;
}

function useLine(track: Track, pos: number): { line: Line | null; now: string; next: string } {
  const [ly, setLy] = useState<Lyrics | null>(null);
  const id = track.videoId;
  useEffect(() => {
    let alive = true;
    setLy(null);
    if (id) void getLyrics(track).then((l) => alive && setLy(l), () => {});
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ly?.synced) return { line: null, now: '', next: '' };
  const i = activeIndex(ly.lines, pos);
  const cur = ly.lines[i];
  const after = ly.lines.slice(Math.max(0, i + 1)).filter((l) => l.kind === 'line');
  // Between lines, the one that is coming is shown, waiting.
  return cur?.kind === 'line' ? { line: cur, now: cur.text, next: after[0]?.text || '' } : { line: after[0] || null, now: after[0]?.text || '', next: after[1]?.text || '' };
}
function useNow(track: Track, preview?: boolean) {
  const playing = useEngine((s) => s.playing);
  const pos = usePosition(preview ? 1 : 4);
  const dur = useEngine((s) => s.duration) || track.duration || 0;
  return { playing, pos, dur, done: dur ? Math.min(1, pos / dur) : 0 };
}
/** The bar: how far the song is, and a way to move through it. */
function Bar({ pos, dur, className = '' }: { pos: number; dur: number; className?: string }) {
  return <input type="range" className={`bar thumb ${className}`} min={0} max={Math.max(1, Math.floor(dur))} step={1} value={Math.min(Math.floor(pos), Math.max(1, Math.floor(dur)))} style={{ ['--fill' as string]: `${dur ? (pos / dur) * 100 : 0}%` }} onChange={(e) => engine.seek(Number(e.target.value))} aria-label="Where the song is" aria-valuetext={`${fmtTime(pos)} of ${fmtTime(dur)}`} />;
}
function Like({ track, className }: { track: Track; className: string }) {
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  return (
    <button onClick={() => void toggleLike(track)} aria-label={liked ? 'Remove from liked songs' : 'Like this song'} aria-pressed={liked} className={className}>
      <Heart className="h-[18px] w-[18px]" fill={liked ? 'currentColor' : 'none'} />
    </button>
  );
}
/** Like, back, play and forward, one above the other down the side. */
function SideStack({ track, playing }: { track: Track; playing: boolean }) {
  const b = 'ps-round';
  return (
    <div className="ps-stack">
      <Like track={track} className={b} />
      <button onClick={() => engine.prev()} aria-label="Previous" className={b}>
        <Rewind className="h-[18px] w-[18px]" fill="currentColor" strokeWidth={0} />
      </button>
      <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className={b}>
        {playing ? <Pause className="h-[18px] w-[18px]" fill="currentColor" strokeWidth={0} /> : <Play className="h-[18px] w-[18px] translate-x-[1px]" fill="currentColor" strokeWidth={0} />}
      </button>
      <button onClick={() => engine.next()} aria-label="Next" className={b}>
        <FastForward className="h-[18px] w-[18px]" fill="currentColor" strokeWidth={0} />
      </button>
    </div>
  );
}
const Close = ({ onClose, className = '' }: { onClose?: () => void; className?: string }) => (
  <button onClick={onClose} aria-label="Close player" className={`ps-close ${className}`}>
    <ChevronDown className="h-6 w-6" />
  </button>
);
const art = (t: Track, size = 1000) => (t.thumb ? sizedThumb(t.thumb, size) : '');

/** The line being sung, filled word by word as Apple Music does it (see WordLine). */
function Words({ line, fallback, className = '' }: { line: Line | null; pos?: number; fallback: string; className?: string }) {
  if (!line || !line.words.length) return <p className={`ps-words ${className}`}>{line?.text || fallback}</p>;
  return <WordLine key={line.t} line={line} clock={() => engine.now()} className={`ps-words ${className}`} />;
}
/** How far the song is, as a thin bar down the left edge. */
const EdgeBar = ({ done }: { done: number }) => (
  <span className="ps-edge" aria-hidden>
    <i style={{ height: `${done * 100}%` }} />
  </span>
);
const Explicit = ({ track }: { track: Track }) => (track.explicit ? <span className="ps-e" aria-label="Explicit">E</span> : null);
/** Back, play and forward as three small round buttons. */
function Dots({ playing }: { playing: boolean }) {
  return (
    <div className="flex items-center justify-center gap-2.5">
      <button onClick={() => engine.prev()} aria-label="Previous" className="ps-dot">
        <Rewind className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} />
      </button>
      <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="ps-dot">
        {playing ? <Pause className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} /> : <Play className="h-3.5 w-3.5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />}
      </button>
      <button onClick={() => engine.next()} aria-label="Next" className="ps-dot">
        <FastForward className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} />
      </button>
    </div>
  );
}

/* ---- Turntable: the record is the cover, turning under the arm; the buttons down the side; the names at the foot ---- */
function Turntable({ track, preview, onClose, onLyrics }: SkinProps) {
  const { playing, pos, dur, done } = useNow(track, preview);
  return (
    <div className="ps ps-turntable">
      {track.thumb && <img src={art(track, 300)} alt="" referrerPolicy="no-referrer" className="tt-wash" />}
      <div className="tt-disc" data-spin={playing}>
        {track.thumb && <img src={art(track, 800)} alt="" referrerPolicy="no-referrer" />}
        <i aria-hidden />
      </div>
      {/* The arm moves across the record as the song plays, and lifts off when it is paused. */}
      <div className="tt-arm" style={{ transform: `rotate(${playing ? 9 + done * 14 : 0}deg)` }} aria-hidden>
        <i />
      </div>
      <EdgeBar done={done} />
      <Close onClose={onClose} />
      <SideStack track={track} playing={playing} />
      <div className="ps-foot">
        <div className="flex items-center gap-3">
          <button onClick={onLyrics} aria-label="Open the lyrics" className="ps-round !h-9 !w-9 shrink-0">
            <ChevronUp className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[17px] font-extrabold leading-tight">
              <span className="truncate">{track.title}</span>
              <Explicit track={track} />
            </p>
            <p className="truncate text-[13px] text-white/65">{track.artist}</p>
          </div>
        </div>
        <Bar pos={pos} dur={dur} className="mt-3" />
      </div>
    </div>
  );
}

/* ---- Full video: the picture over everything, turned on its side like a film on a phone held upright ---- */
function FullVideo({ track, preview, onClose }: SkinProps) {
  const { playing, pos, dur, done } = useNow(track, preview);
  const [bare, setBare] = useState(true);
  const timer = useRef(0);
  const show = () => {
    setBare(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setBare(true), 4000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const hidden = bare || !!preview;
  return (
    <div className="ps ps-fullvideo" onClick={() => (bare ? show() : setBare(true))}>
      {track.thumb && <img src={art(track, 1200)} alt={`${track.title} cover`} referrerPolicy="no-referrer" className="fv-img" />}
      <EdgeBar done={done} />
      <div className="fv-ui" data-hidden={hidden} onClick={(e) => e.stopPropagation()} onPointerDown={() => !hidden && show()}>
        <Close onClose={onClose} />
        <div className="fv-mid">
          <button onClick={() => engine.prev()} aria-label="Previous" className="p-2" tabIndex={hidden ? -1 : 0}>
            <Rewind className="h-9 w-9" fill="currentColor" strokeWidth={0} />
          </button>
          <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="p-2" tabIndex={hidden ? -1 : 0}>
            {playing ? <Pause className="h-12 w-12" fill="currentColor" strokeWidth={0} /> : <Play className="h-12 w-12" fill="currentColor" strokeWidth={0} />}
          </button>
          <button onClick={() => engine.next()} aria-label="Next" className="p-2" tabIndex={hidden ? -1 : 0}>
            <FastForward className="h-9 w-9" fill="currentColor" strokeWidth={0} />
          </button>
        </div>
        <div className="ps-foot">
          <p className="flex items-center gap-1.5 text-[17px] font-extrabold leading-tight">
            <span className="truncate">{track.title}</span>
            <Explicit track={track} />
          </p>
          <p className="truncate text-[13px] text-white/70">{track.artist}</p>
          <Bar pos={pos} dur={dur} className="mt-2.5" />
          {!/^(pc|rb|lf):/.test(track.videoId) && (
            <button onClick={() => watchVideo(track)} tabIndex={hidden ? -1 : 0} className="mt-3 flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-extrabold text-black">
              <Clapperboard className="h-4 w-4" /> Watch the music video
            </button>
          )}
        </div>
      </div>
      {!preview && bare && <p className="fv-hint">Tap for the controls</p>}
    </div>
  );
}

/* ---- iPod: a little screen and a click wheel. Turning the wheel turns the volume ---- */
function IPod({ track, preview, onClose, onMenu }: SkinProps) {
  const { pos, dur, done } = useNow(track, preview);
  const volume = useEngine((s) => s.volume);
  const [vol, setVol] = useState(false);
  const hide = useRef(0);
  const turn = useRef<{ a: number; id: number } | null>(null);
  const angle = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    turn.current = { a: angle(e), id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const t = turn.current;
    if (!t || t.id !== e.pointerId) return;
    const a = angle(e);
    let d = a - t.a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    if (Math.abs(d) < 4) return;
    t.a = a;
    // A whole turn of the wheel is the whole of the volume.
    engine.setVolume(Math.min(1, Math.max(0, engine.getState().volume + d / 360)));
    setVol(true);
    clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setVol(false), 1800);
  };
  const up = () => (turn.current = null);
  useEffect(() => () => clearTimeout(hide.current), []);
  return (
    <div className="ps ps-ipod">
      <Close onClose={onClose} className="!static mx-auto mt-[max(0.6rem,env(safe-area-inset-top))] text-black/60" />
      <div className="ipod-screen">
        <div className="ipod-head">
          <span>Now Playing</span>
          <span className="ipod-batt" aria-hidden />
        </div>
        <div className="flex items-center gap-3 px-3 py-2.5">
          {track.thumb ? <img src={art(track, 300)} alt="" referrerPolicy="no-referrer" className="ipod-art" /> : <span className="ipod-art" />}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[14px] font-bold leading-tight">{track.title}</p>
            <p className="mt-0.5 truncate text-[11px] text-black/60">{track.artist}</p>
          </div>
        </div>
        {vol ? (
          <div className="ipod-row" role="status" aria-label={`Volume ${Math.round(volume * 100)}%`}>
            <Volume1 className="h-3.5 w-3.5 shrink-0" />
            <span className="ipod-bar">
              <i style={{ width: `${volume * 100}%` }} />
            </span>
            <Volume2 className="h-3.5 w-3.5 shrink-0" />
          </div>
        ) : (
          <div className="ipod-row">
            <span>{fmtTime(pos)}</span>
            <button className="ipod-bar" aria-label="Where the song is: press to move" onClick={(e) => dur && engine.seek(((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.getBoundingClientRect().width) * dur)}>
              <i style={{ width: `${done * 100}%` }} />
            </button>
            <span>-{fmtTime(Math.max(0, dur - pos))}</span>
          </div>
        )}
      </div>
      <div className="ipod-wheel" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="group" aria-label="Click wheel: turn it for the volume">
        <button onClick={onMenu} className="ipod-key top-[7%] left-1/2 -translate-x-1/2" aria-label="Menu: up next">
          MENU
        </button>
        <button onClick={() => engine.prev()} className="ipod-key left-[6%] top-1/2 -translate-y-1/2" aria-label="Previous">
          <Rewind className="h-4 w-4" fill="currentColor" strokeWidth={0} />
        </button>
        <button onClick={() => engine.next()} className="ipod-key right-[6%] top-1/2 -translate-y-1/2" aria-label="Next">
          <FastForward className="h-4 w-4" fill="currentColor" strokeWidth={0} />
        </button>
        <button onClick={() => engine.toggle()} className="ipod-key bottom-[7%] left-1/2 flex -translate-x-1/2 items-center gap-0.5" aria-label="Play or pause">
          <Play className="h-3 w-3" fill="currentColor" strokeWidth={0} />
          <Pause className="h-3 w-3" fill="currentColor" strokeWidth={0} />
        </button>
        <button onClick={() => engine.toggle()} className="ipod-centre" aria-label="Select: play or pause" />
      </div>
    </div>
  );
}

/* ---- Bedside: the song small at the top, and the time of day in figures to be read from across a room ---- */
function Bedside({ track, preview, onClose }: SkinProps) {
  const { playing, pos, dur } = useNow(track, preview);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    <div className="ps ps-bedside">
      <div className="bed-top">
        {track.thumb && <img src={art(track, 1000)} alt="" referrerPolicy="no-referrer" className="ps-fill" />}
        <div className="bed-shade" />
        <Close onClose={onClose} />
        <div className="absolute inset-x-4 bottom-3">
          <div className="flex items-center gap-2.5">
            {track.thumb && <img src={art(track, 160)} alt="" referrerPolicy="no-referrer" className="h-9 w-9 shrink-0 rounded-md object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-bold leading-tight">{track.title}</p>
              <p className="truncate text-[12px] leading-tight text-white/65">{track.artist}</p>
            </div>
          </div>
          <Bar pos={pos} dur={dur} className="mt-2" />
          <div className="flex justify-between font-mono text-[10px] font-bold text-white/60">
            <span>{fmtTime(pos)}</span>
            <span>{fmtTime(dur)}</span>
          </div>
          <div className="mt-1 flex items-center justify-center gap-7">
            <button onClick={() => engine.prev()} aria-label="Previous" className="p-1.5">
              <Rewind className="h-5 w-5" fill="currentColor" strokeWidth={0} />
            </button>
            <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="p-1.5">
              {playing ? <Pause className="h-6 w-6" fill="currentColor" strokeWidth={0} /> : <Play className="h-6 w-6" fill="currentColor" strokeWidth={0} />}
            </button>
            <button onClick={() => engine.next()} aria-label="Next" className="p-1.5">
              <FastForward className="h-5 w-5" fill="currentColor" strokeWidth={0} />
            </button>
          </div>
        </div>
      </div>
      <div className="bed-clock" role="timer" aria-label={`The time is ${two(now.getHours())}:${two(now.getMinutes())}`}>
        <p className="bed-date">{now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
        <p className="bed-figs" aria-hidden>
          {two(now.getHours())}
        </p>
        <p className="bed-figs" aria-hidden>
          {two(now.getMinutes())}
        </p>
      </div>
    </div>
  );
}

/* ---- Poster: the cover melting into its own colour, the words sung one by one, the buttons down the side ---- */
function Poster({ track, preview, onClose }: SkinProps) {
  const { playing, pos, dur } = useNow(track, preview);
  const { line } = useLine(track, pos);
  return (
    <div className="ps ps-poster">
      {track.thumb && <img src={art(track)} alt="" referrerPolicy="no-referrer" className="poster-img" />}
      <Close onClose={onClose} />
      <SideStack track={track} playing={playing} />
      <div className="ps-foot">
        <Words line={line} pos={pos} fallback={track.title} className="max-w-[76%]" />
        <p className="mt-5 truncate text-[11px] font-semibold text-white/60">{track.artist}</p>
        <p className="flex items-center gap-1.5 text-[14px] font-bold">
          <span className="truncate">{track.title}</span>
          <Explicit track={track} />
        </p>
        <Bar pos={pos} dur={dur} className="mt-2" />
      </div>
    </div>
  );
}

/* ---- Timeline, and Lyrics stage: two clocks, how far and how long, on the cover's colour. The lighter band they
        meet at comes down the screen as the song plays. Lyrics stage sets the words being sung above them. ---- */
function Timeline({ track, preview, onClose, words }: SkinProps & { words?: boolean }) {
  const { playing, pos, dur, done } = useNow(track, preview);
  const { line } = useLine(track, pos);
  return (
    <div className={`ps ps-timeline ${words ? 'ps-stage' : ''}`}>
      <div className="tl-top" style={{ minHeight: `${(words ? 46 : 30) + done * (words ? 30 : 44)}%` }}>
        {words && <Words line={line} pos={pos} fallback={track.title} className="mb-4" />}
        <p className="ps-clock">{fmtTime(pos)}</p>
      </div>
      <p className="ps-clock px-5 text-white/75">{fmtTime(dur)}</p>
      <div className="tl-head">
        {!words && track.thumb && <img src={art(track, 160)} alt="" referrerPolicy="no-referrer" className="h-9 w-9 shrink-0 rounded-md object-cover" />}
        <div className="min-w-0 flex-1">
          {!words && (
            <>
              <p className="truncate text-[13px] font-bold leading-tight">{track.title}</p>
              <p className="truncate text-[11px] leading-tight text-white/70">{track.artist}</p>
            </>
          )}
        </div>
        <button onClick={onClose} aria-label="Close player" className="ps-dot !h-7 !w-7">
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
      <div className="absolute inset-x-5 bottom-4">
        <Bar pos={pos} dur={dur} className="mb-3" />
        <Dots playing={playing} />
      </div>
    </div>
  );
}
const LyricsStage = (p: SkinProps) => <Timeline {...p} words />;

/* ---- Spotify: the look of Spotify's player. The cover's colour fading to black, a square cover, the green of a
        thing that is on, shuffle and repeat beside the white play button, and the lyrics on a card of their own ---- */
function Spotify({ track, preview, onClose, onLyrics }: SkinProps) {
  const { playing, pos, dur } = useNow(track, preview);
  const { line } = useLine(track, pos);
  const shuffle = useEngine((s) => s.shuffle);
  const repeat = useEngine((s) => s.repeat);
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  return (
    <div className="ps ps-spotify">
      <div className="sp-head">
        <button onClick={onClose} aria-label="Close player" className="grid h-10 w-10 place-items-center">
          <ChevronDown className="h-7 w-7" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/70">{track.album?.name ? 'Playing from album' : 'Now playing'}</p>
          <p className="truncate text-[13px] font-bold">{track.album?.name || track.artist}</p>
        </div>
        <span className="w-10" />
      </div>
      <div className="sp-cover">
        {track.thumb && <img src={art(track)} alt={`${track.title} cover`} referrerPolicy="no-referrer" />}
      </div>
      <div className="sp-meta">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[21px] font-extrabold leading-tight">
            <span className="truncate">{track.title}</span>
          </p>
          <p className="flex items-center gap-1.5 truncate text-[15px] text-[#b3b3b3]">
            <Explicit track={track} />
            <span className="truncate">{track.artist}</span>
          </p>
        </div>
        <button onClick={() => void toggleLike(track)} aria-label={liked ? 'Remove from liked songs' : 'Like this song'} aria-pressed={liked} className="sp-like" data-on={liked}>
          {liked ? <Check className="h-4 w-4" strokeWidth={3.2} /> : <Plus className="h-4 w-4" strokeWidth={2.6} />}
        </button>
      </div>
      <div className="sp-bar">
        <Bar pos={pos} dur={dur} />
        <div className="flex justify-between text-[11px] font-semibold text-[#b3b3b3]">
          <span>{fmtTime(pos)}</span>
          <span>{fmtTime(dur)}</span>
        </div>
      </div>
      <div className="sp-ctl">
        <button onClick={() => engine.toggleShuffle()} aria-label="Shuffle" aria-pressed={shuffle} className="sp-small" data-on={shuffle}>
          <Shuffle className="h-[22px] w-[22px]" />
        </button>
        <button onClick={() => engine.prev()} aria-label="Previous" className="p-2">
          <SkipBack className="h-8 w-8" fill="currentColor" />
        </button>
        <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="sp-play">
          {playing ? <Pause className="h-7 w-7" fill="currentColor" strokeWidth={0} /> : <Play className="h-7 w-7 translate-x-[2px]" fill="currentColor" strokeWidth={0} />}
        </button>
        <button onClick={() => engine.next()} aria-label="Next" className="p-2">
          <SkipForward className="h-8 w-8" fill="currentColor" />
        </button>
        <button onClick={() => engine.cycleRepeat()} aria-label={`Repeat: ${repeat === 'one' ? 'this song' : repeat === 'all' ? 'the queue' : 'off'}`} aria-pressed={repeat !== 'off'} className="sp-small" data-on={repeat !== 'off'}>
          {repeat === 'one' ? <Repeat1 className="h-[22px] w-[22px]" /> : <Repeat className="h-[22px] w-[22px]" />}
        </button>
      </div>
      <button onClick={onLyrics} className="sp-lyrics" aria-label="Open the lyrics">
        <span className="mb-1.5 block text-[12px] font-extrabold">Lyrics</span>
        {line?.words.length ? <WordLine key={line.t} line={line} clock={() => engine.now()} className="sp-lyric-line" /> : <span className="sp-lyric-line block">{line?.text || 'Show the lyrics'}</span>}
      </button>
    </div>
  );
}

/* ---- Apple Music: the look of Apple Music's player. The cover's colours as a soft moving wash, the cover in a
        rounded frame that draws back when the song is paused, the bar that swells under a finger, the volume ---- */
function AppleMusic({ track, preview, onClose }: SkinProps) {
  const { playing, pos, dur } = useNow(track, preview);
  const volume = useEngine((s) => s.volume);
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  return (
    <div className="ps ps-apple">
      {track.thumb && <img src={art(track, 300)} alt="" referrerPolicy="no-referrer" className="am-wash" />}
      <button onClick={onClose} aria-label="Close player" className="am-grab">
        <i aria-hidden />
      </button>
      <div className="am-cover" data-paused={!playing}>
        {track.thumb && <img src={art(track)} alt={`${track.title} cover`} referrerPolicy="no-referrer" />}
      </div>
      <div className="am-body">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[20px] font-bold leading-tight">
              <span className="truncate">{track.title}</span>
              <Explicit track={track} />
            </p>
            <p className="truncate text-[19px] leading-tight text-white/65">{track.artist}</p>
          </div>
          <button onClick={() => void toggleLike(track)} aria-label={liked ? 'Remove from liked songs' : 'Like this song'} aria-pressed={liked} className="am-chip">
            <Star className="h-[18px] w-[18px]" fill={liked ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="am-bar">
          <Bar pos={pos} dur={dur} />
          <div className="flex justify-between text-[11px] font-semibold text-white/55">
            <span>{fmtTime(pos)}</span>
            <span>-{fmtTime(Math.max(0, dur - pos))}</span>
          </div>
        </div>
        <div className="flex items-center justify-center gap-[3.2rem]">
          <button onClick={() => engine.prev()} aria-label="Previous" className="am-key">
            <Rewind className="h-10 w-10" fill="currentColor" strokeWidth={0} />
          </button>
          <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="am-key">
            {playing ? <Pause className="h-12 w-12" fill="currentColor" strokeWidth={0} /> : <Play className="h-12 w-12" fill="currentColor" strokeWidth={0} />}
          </button>
          <button onClick={() => engine.next()} aria-label="Next" className="am-key">
            <FastForward className="h-10 w-10" fill="currentColor" strokeWidth={0} />
          </button>
        </div>
        <div className="am-vol">
          <Volume1 className="h-4 w-4 shrink-0 text-white/60" />
          <input type="range" className="bar thumb" min={0} max={1} step={0.01} value={volume} style={{ ['--fill' as string]: `${volume * 100}%` }} onChange={(e) => engine.setVolume(Number(e.target.value))} aria-label="Volume" />
          <Volume2 className="h-4 w-4 shrink-0 text-white/60" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------ MacBook lyrics ------------------------------------------------ */

/**
 * Apple Music as it is on a Mac with the lyrics open: the cover, the song and the buttons on the left; on the
 * right the lyrics, large and left-aligned, the line being sung bright and the others dim and soft, moving up as
 * the song goes. Any line is a way to its moment. On a narrow screen the cover goes small at the top and the
 * lyrics have the rest.
 */
function MacBook({ track, preview, onClose }: SkinProps) {
  const { playing, pos, dur } = useNow(track, preview);
  const volume = useEngine((s) => s.volume);
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  const [ly, setLy] = useState<Lyrics | null | 'none'>(null);
  const id = track.videoId;
  useEffect(() => {
    let alive = true;
    setLy(null);
    if (id) void getLyrics(track).then((l) => alive && setLy(l), () => alive && setLy('none'));
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const got = ly && ly !== 'none' ? ly : null;
  const synced = !!got?.synced;
  const lines = got ? (synced ? got.lines.filter((l) => l.kind === 'line') : got.plain.filter(Boolean).map((text, i) => ({ kind: 'line', t: -1, end: -1, text, words: [], bg: false, i }) as Line)) : [];
  const cur = synced && got ? got.lines[activeIndex(got.lines, pos)] : null;
  // Between lines the one that was last sung stays lit until the next begins.
  const at = synced ? (cur?.kind === 'line' ? lines.indexOf(cur) : lines.reduce((a, l, i) => (l.t <= pos ? i : a), -1)) : -1;
  const box = useRef<HTMLDivElement>(null);
  // The line being sung is kept a third of the way down the column.
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-s="now"]');
    if (el && box.current) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight * 0.32, behavior: preview ? 'auto' : 'smooth' });
  }, [at, preview, lines.length]);
  return (
    <div className="ps ps-mac">
      {track.thumb && <img src={art(track, 300)} alt="" referrerPolicy="no-referrer" className="am-wash" />}
      <button onClick={onClose} aria-label="Close player" className="mac-close">
        <ChevronDown className="h-5 w-5" />
      </button>
      <div className="mac-grid">
      <div className="mac-side">
        <div className="mac-cover" data-paused={!playing}>
          {track.thumb && <img src={art(track)} alt={`${track.title} cover`} referrerPolicy="no-referrer" />}
        </div>
        <div className="mac-meta">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-bold leading-tight">
                <span className="truncate">{track.title}</span>
                <Explicit track={track} />
              </p>
              <p className="truncate leading-tight text-white/60">{track.artist}</p>
            </div>
            <button onClick={() => void toggleLike(track)} aria-label={liked ? 'Remove from liked songs' : 'Like this song'} aria-pressed={liked} className="am-chip">
              <Star className="h-[18px] w-[18px]" fill={liked ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="am-bar">
            <Bar pos={pos} dur={dur} />
            <div className="flex justify-between text-[11px] font-semibold text-white/55">
              <span>{fmtTime(pos)}</span>
              <span>-{fmtTime(Math.max(0, dur - pos))}</span>
            </div>
          </div>
          <div className="mac-keys">
            <button onClick={() => engine.prev()} aria-label="Previous" className="am-key">
              <Rewind className="h-7 w-7" fill="currentColor" strokeWidth={0} />
            </button>
            <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="am-key">
              {playing ? <Pause className="h-9 w-9" fill="currentColor" strokeWidth={0} /> : <Play className="h-9 w-9" fill="currentColor" strokeWidth={0} />}
            </button>
            <button onClick={() => engine.next()} aria-label="Next" className="am-key">
              <FastForward className="h-7 w-7" fill="currentColor" strokeWidth={0} />
            </button>
          </div>
          <div className="am-vol mac-vol">
            <Volume1 className="h-4 w-4 shrink-0 text-white/60" />
            <input type="range" className="bar thumb" min={0} max={1} step={0.01} value={volume} style={{ ['--fill' as string]: `${volume * 100}%` }} onChange={(e) => engine.setVolume(Number(e.target.value))} aria-label="Volume" />
            <Volume2 className="h-4 w-4 shrink-0 text-white/60" />
          </div>
        </div>
      </div>
      <div ref={box} className="mac-lyrics" data-synced={synced} aria-label="Lyrics">
        {!ly ? (
          <p className="mac-note">…</p>
        ) : !lines.length ? (
          <p className="mac-note">{got?.instrumental ? 'This one has no words.' : 'No lyrics were found for this song.'}</p>
        ) : (
          lines.map((l, i) => {
            const s = !synced ? 'plain' : i === at ? 'now' : i < at ? 'past' : 'next';
            return (
              <button key={`${l.i}.${i}`} className="mac-line" data-s={s} data-bg={l.bg || undefined} data-far={synced ? Math.min(4, Math.abs(i - at)) : undefined} disabled={!synced || preview} onClick={() => engine.seek(l.t)}>
                {s === 'now' && l.words.length && !preview ? <WordLine line={l} clock={() => engine.now()} /> : l.text}
              </button>
            );
          })
        )}
      </div>
      </div>
    </div>
  );
}

const SKINS: Record<string, (p: SkinProps) => React.ReactElement> = { macbook: MacBook, turntable: Turntable, fullvideo: FullVideo, ipod: IPod, bedside: Bedside, poster: Poster, timeline: Timeline, lyricstage: LyricsStage, spotify: Spotify, apple: AppleMusic };
export const isSkin = (id: string) => id in SKINS;
/** The player in one of the styles (not Flagship, which is the player itself). */
export function Skin({ id, ...p }: SkinProps & { id: string }) {
  const C = SKINS[id];
  return C ? <C {...p} /> : null;
}

/* ---- Flagship, the app's own player, drawn small for the chooser: with the cover in a frame or edge to edge, as it is set ---- */
function FlagshipMini({ track }: { track: Track }) {
  const { playing, pos, dur } = useNow(track, true);
  const { line } = useLine(track, pos);
  const full = useStore(settings, (s) => s.coverFull);
  return (
    <div className="ps ps-flagship">
      {track.thumb && (full ? <img src={art(track)} alt="" referrerPolicy="no-referrer" className="poster-img" /> : <img src={art(track)} alt="" referrerPolicy="no-referrer" className="flag-cover" />)}
      <div className="ps-foot">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[19px] font-extrabold leading-tight">
              <span className="truncate">{track.title}</span>
              <Explicit track={track} />
            </p>
            <p className="truncate text-[15px] text-white/65">{track.artist}</p>
          </div>
          <span className="ps-round !h-9 !w-9">
            <Heart className="h-4 w-4" />
          </span>
          <span className="ps-round !h-9 !w-9">
            <ChevronUp className="h-4 w-4" />
          </span>
        </div>
        <Bar pos={pos} dur={dur} className="mt-4" />
        <div className="flex justify-between font-mono text-[11px] font-bold text-white/60">
          <span>{fmtTime(pos)}</span>
          <span>{fmtTime(dur)}</span>
        </div>
        <div className="mt-5 flex items-center justify-center gap-12">
          <Rewind className="h-10 w-10" fill="currentColor" strokeWidth={0} />
          {playing ? <Pause className="h-12 w-12" fill="currentColor" strokeWidth={0} /> : <Play className="h-12 w-12" fill="currentColor" strokeWidth={0} />}
          <FastForward className="h-10 w-10" fill="currentColor" strokeWidth={0} />
        </div>
        <p className="mt-7 truncate text-[15px] font-bold">{line?.text || track.album?.name || ' '}</p>
      </div>
    </div>
  );
}

const NOTHING: Track = { videoId: '', title: 'Nothing playing', artist: 'Play a song to see it here', thumb: '', duration: 0 };
const W = 390;
const H = 760;

/** The chooser: the styles side by side, the real thing made small. Slide through them; Set puts one on. */
export function StylesPicker() {
  const open = useStore(ui, (s) => s.stylesOpen);
  const current = useStore(settings, (s) => s.playerStyle);
  const playing = useEngine((s) => s.current);
  const track = playing || NOTHING;
  const rail = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [scale, setScale] = useState(0.6);
  const close = () => ui.set({ stylesOpen: false });
  const go = (i: number) => {
    const card = rail.current?.children[Math.max(0, Math.min(PLAYER_STYLES.length - 1, i))] as HTMLElement | undefined;
    if (card && rail.current) rail.current.scrollTo({ left: card.offsetLeft - (rail.current.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
  };

  // Sized to the screen: a card is as tall as there is room for.
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => setScale(Math.max(0.36, Math.min(0.72, (window.innerHeight - 230) / H, (window.innerWidth * 0.66) / W)));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open]);
  // It opens on the style in use.
  useLayoutEffect(() => {
    if (!open) return;
    const i = Math.max(0, PLAYER_STYLES.findIndex((p) => p[0] === current));
    setAt(i);
    const card = rail.current?.children[i] as HTMLElement | undefined;
    if (card && rail.current) rail.current.scrollLeft = card.offsetLeft - (rail.current.clientWidth - card.offsetWidth) / 2;
  }, [open, scale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key === 'ArrowLeft') go(at - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  const onScroll = () => {
    const el = rail.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let gap = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const k = c as HTMLElement;
      const d = Math.abs(k.offsetLeft + k.offsetWidth / 2 - mid);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    if (best !== at) setAt(best);
  };
  const [id, name, about] = PLAYER_STYLES[at];
  const box: CSSProperties = { width: W * scale, height: H * scale };
  return (
    <div className="styles-picker dark-scope" role="dialog" aria-modal="true" aria-label="Player styles">
      <div className="flex items-center gap-3 px-4 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <button onClick={close} aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 transition hover:bg-white/20">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h2 className="text-[15px] font-extrabold leading-tight">Styles</h2>
          <p className="truncate text-[12px] font-semibold text-white/55" aria-live="polite">
            {name}
            {id === current ? ' · in use' : ''}
          </p>
        </div>
        <span className="w-10" />
      </div>
      <div ref={rail} className="styles-rail no-scrollbar" onScroll={onScroll} style={{ paddingInline: `calc(50% - ${(W * scale) / 2}px)` }}>
        {PLAYER_STYLES.map(([sid, sname], i) => (
          <button key={sid} onClick={() => (i === at ? undefined : go(i))} aria-label={`${sname}${sid === current ? ', in use' : ''}`} aria-current={i === at} className="styles-card" style={box} data-on={i === at}>
            <span className="styles-live" style={{ width: W, height: H, transform: `scale(${scale})` }} aria-hidden>
              {sid === 'default' ? <FlagshipMini track={track} /> : <Skin id={sid} track={track} preview />}
            </span>
          </button>
        ))}
      </div>
      <p className="mx-auto max-w-sm px-6 text-center text-[12px] leading-snug text-white/55">{about}.</p>
      <div className="mt-2 flex justify-center gap-1.5" aria-hidden>
        {PLAYER_STYLES.map(([sid], i) => (
          <i key={sid} className={`h-1.5 w-1.5 rounded-full transition ${i === at ? 'bg-white' : 'bg-white/25'}`} />
        ))}
      </div>
      <div className="mx-auto mt-3 flex w-full max-w-sm gap-2.5 px-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button onClick={() => ui.set({ stylesOpen: false, settingsOpen: true })} className="h-11 flex-1 rounded-full bg-white/10 text-sm font-bold transition hover:bg-white/20">
          Edit
        </button>
        <button
          onClick={() => {
            settings.set({ playerStyle: id });
            ui.set({ stylesOpen: false, np: !!playing });
          }}
          disabled={id === current}
          className="h-11 flex-1 rounded-full bg-white text-sm font-extrabold text-black transition disabled:bg-white/10 disabled:text-white/40"
        >
          {id === current ? 'In use' : 'Set'}
        </button>
      </div>
    </div>
  );
}
