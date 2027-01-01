import { Skin, isSkin } from './PlayerStyles';
import { isLive, isPodcast } from '../lib/sources';
import { FORWARD, REWIND, SPEEDS, podcasts, setPodcastSpeed } from '../lib/podcasts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import {
  AudioLines,
  PictureInPicture2,
  Airplay,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Headphones,
  Share,
  FastForward,
  ListMusic,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Star,
  Volume as VolumeLow,
  Volume2,
  X,
  RotateCcw,
  RotateCw,
  Palette,
} from 'lucide-react';
import { jumpToChorus } from '../lib/extras';
import { engine, KIND_LABEL, useEngine, usePosition } from '../lib/engine';
import { eff, settings, ui, useStore } from '../lib/store';
import { fmtTime, sizedThumb, type Track } from '../lib/types';
import { library, toggleLike } from '../lib/library';
import { activeIndex, type Lyrics } from '../lib/lyrics';
import { getLyrics } from '../lib/trackinfo';
import CoverArt from './CoverArt';
import LyricsView from './LyricsView';
import MixPanel, { MODES } from './MixPanel';
import Fluid from './Fluid';
import { MomentsCard, RemixRadar } from './Labs';
import SoundMods from './SoundMods';
import { openPip } from '../lib/pip';
import { shareTrack } from '../lib/share';
import { soundChanged } from '../lib/soundmods';
import PlaybackExtras from './PlaybackExtras';
import { useTrackMenu } from './Cards';
import { permalink, qualityCap, sourceInfo, sourceOf } from '../lib/sources';
import { isEmbed, kindOf } from '../lib/yt';
import { getCanvas } from '../lib/canvas';
import { bestPart } from '../lib/smartmix';
import { getSignature, leadArtist, type Signature as Sig } from '../lib/signature';
import { Menu, Spinner } from './ui';

type PanelId = 'lyrics' | 'mix' | 'sound' | 'queue';

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * A thick, thumb-less slider, as on the reference player.
 * While it is being dragged only the bar and the clock move; the song is moved once, when the thumb is let go.
 * (Seeking on every step of a drag made the music stutter, and on phones, which stop reporting the pointer
 * part-way through a drag, it ended with the song being mixed away.)
 */
function SeekBar() {
  const pos = usePosition(5);
  const duration = useEngine((s) => s.duration);
  const id = useEngine((s) => s.current?.videoId);
  const [drag, setDrag] = useState<number | null>(null);
  const total = useStore(settings, (s) => s.totalTime);
  const held = useRef(false);
  const value = useRef<number | null>(null);
  const timer = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const v = Math.min(drag ?? pos, duration || 0);
  const pct = duration ? (v / duration) * 100 : 0;
  const commit = useCallback(() => {
    window.clearTimeout(timer.current);
    held.current = false;
    const t = value.current;
    value.current = null;
    setDrag(null);
    if (t !== null) engine.seek(t);
  }, []);
  const drop = useCallback(() => {
    window.clearTimeout(timer.current);
    held.current = false;
    value.current = null;
    setDrag(null);
  }, []);
  // The browser's own "change" event fires once, when a drag ends, however the drag was made.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  }, [commit]);
  // A new song arrived mid-drag: the thumb's place meant something in the old song only.
  useEffect(() => drop, [id, drop]);
  return (
    <div>
      <input
        ref={input}
        type="range"
        className="np-range"
        aria-label="Seek"
        aria-valuetext={`${fmtTime(v)} of ${fmtTime(duration)}`}
        min={0}
        max={duration || 1}
        step={0.5}
        value={v}
        disabled={!duration}
        style={{ ['--fill' as string]: `${pct}%`, touchAction: 'pan-y' }}
        onPointerDown={() => (held.current = true)}
        onTouchStart={() => (held.current = true)}
        onChange={(e) => {
          const t = Number(e.target.value);
          value.current = t;
          setDrag(t);
          // Arrow keys (nothing is held): seek once the keys have rested. A finger or the mouse: seek when it lets go,
          // with a long stop here in case the browser never says so.
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(commit, held.current ? 4000 : 220);
        }}
        onPointerUp={commit}
        onTouchEnd={commit}
        onTouchCancel={commit}
        onBlur={commit}
      />
      <div className="np-times -mt-1 flex items-center justify-between gap-3">
        {id && isLive(id) ? (
          <span className="font-bold tracking-[0.14em]">● LIVE</span>
        ) : (
          <>
            <span>{fmtTime(v)}</span>
            <Quality />
            <span>{total ? fmtTime(duration || 0) : `-${fmtTime(Math.max(0, (duration || 0) - v))}`}</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Under the bar, between the two times: what is being heard. "Lossless" when the file is one; for a song from the
 * catalogue, which of its two files the quality setting chose; for a file of your own, that it is on this device.
 * Nothing for a song in another service's player, whose quality that player decides.
 */
function Quality() {
  const lossless = useEngine((s) => s.quality);
  const id = useEngine((s) => s.variant?.videoId || s.current?.videoId || '');
  useStore(settings, (s) => `${s.qualityWifi}|${s.qualityCell}`);
  const text = lossless ? 'Lossless' : id.startsWith('lf:') ? 'On this device' : kindOf(id) === 'audio' && sourceOf(id) === 'ak' ? (qualityCap() === 'normal' ? 'Normal quality' : 'High quality') : '';
  if (!text) return <span />;
  return (
    <span className="np-quality" title={lossless ? `This file is lossless (${lossless}): it plays exactly as it was uploaded` : undefined}>
      <Headphones className="h-3.5 w-3.5" aria-hidden /> {text}
    </span>
  );
}

function Volume() {
  const volume = useEngine((s) => s.volume);
  return (
    <div className="flex items-center gap-3">
      <button onClick={() => engine.setVolume(0)} aria-label="Mute" className="grid h-8 w-8 shrink-0 place-items-center text-white/85">
        <VolumeLow className="h-5 w-5" fill="currentColor" />
      </button>
      <input
        type="range"
        className="np-range"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.02}
        value={volume}
        style={{ ['--fill' as string]: `${volume * 100}%` }}
        onChange={(e) => engine.setVolume(Number(e.target.value))}
      />
      <button onClick={() => engine.setVolume(1)} aria-label="Full volume" className="grid h-8 w-8 shrink-0 place-items-center text-white/85">
        <Volume2 className="h-5 w-5" fill="currentColor" />
      </button>
    </div>
  );
}

/** Where the music video sits in Video mode. The player itself lives in DeckHost and is laid over this box. */
function VideoSlot() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const measure = () => {
      const r = ref.current?.getBoundingClientRect();
      const cur = ui.get().videoSlot;
      const next = r && r.width > 40 && r.height > 40 ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
      if (JSON.stringify(cur) !== JSON.stringify(next)) ui.set({ videoSlot: next });
    };
    measure();
    const id = window.setInterval(measure, 200);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(id);
      window.removeEventListener('resize', measure);
      ui.set({ videoSlot: null });
    };
  }, []);
  return <div ref={ref} className="aspect-video w-full rounded-[18px] bg-black shadow-2xl" />;
}

/**
 * The album's animated canvas: a short looping clip, muted, over the cover art. It shows only once it is
 * really playing, pauses with the music and when the app is out of sight, and stays out of the way otherwise.
 */
function CanvasVideo({ track, onLive }: { track: Track; onLive?: (on: boolean) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const playing = useEngine((s) => s.playing);
  const { videoId } = track;
  // Whoever shows this is told when the artwork is really moving (and when it stops, or is taken away).
  const shown = live && !!src;
  useEffect(() => {
    onLive?.(shown);
    return () => onLive?.(false);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // When the song changes with the player open, the old cover burns or peels away first: the moving cover waits for that.
  const changedAt = useRef(0);
  const mounted = useRef(false);
  const showTimer = useRef(0);

  useEffect(() => {
    let alive = true;
    setSrc(null);
    setLive(false);
    changedAt.current = mounted.current ? performance.now() : 0;
    mounted.current = true;
    void getCanvas(track).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
      clearTimeout(showTimer.current);
    };
  }, [videoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => {
    clearTimeout(showTimer.current);
    const wait = changedAt.current && settings.get().coverFx ? Math.max(0, 1700 - (performance.now() - changedAt.current)) : 0;
    if (wait) showTimer.current = window.setTimeout(() => setLive(true), wait);
    else setLive(true);
  };
  const hide = () => {
    clearTimeout(showTimer.current);
    setLive(false);
  };

  useEffect(() => {
    const v = ref.current;
    if (!v || !src) return;
    let gone = false;
    let teardown = () => {};
    // The clip is an HLS stream. hls.js plays it wherever the browser can (it is fetched only once a canvas exists);
    // Safari on iPhone plays HLS by itself.
    void import('hls.js').then(({ default: Hls }) => {
      if (gone) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ maxBufferLength: 10, maxMaxBufferLength: 20 });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          hls.destroy();
          setLive(false);
        });
        hls.loadSource(src);
        hls.attachMedia(v);
        teardown = () => hls.destroy();
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = src;
    });
    return () => {
      gone = true;
      teardown();
      v.removeAttribute('src');
      v.load();
    };
  }, [src]);

  useEffect(() => {
    const v = ref.current;
    if (!v || !src) return;
    const sync = () => {
      if (playing && !document.hidden) void v.play().catch(() => {});
      else v.pause();
    };
    sync();
    v.addEventListener('canplay', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      v.removeEventListener('canplay', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [playing, src]);

  return <video ref={ref} className="np-canvas" data-on={live && !!src} muted loop playsInline disablePictureInPicture preload="auto" tabIndex={-1} onPlaying={show} onError={hide} onEmptied={hide} />;
}

/**
 * Behind everything: the cover's colours, flowing (see Fluid). On a phone, a release's animated artwork plays over
 * them at the size of the whole screen. In full-screen canvas mode it is the sharp artwork (and its canvas) instead.
 */
function Wallpaper({ src, track, full, onMotion }: { src: string; track: Track | null; full?: boolean; onMotion?: (on: boolean) => void }) {
  const big = sizedThumb(src, 1200);
  const [cur, setCur] = useState(big);
  const [old, setOld] = useState('');
  if (big !== cur) {
    setOld(cur);
    setCur(big);
  }
  return (
    <div className="np-backdrop" data-full={!!full} aria-hidden>
      {full ? (
        <>
          {old && <img referrerPolicy="no-referrer" key={`old-${old}`} src={old} alt="" />}
          {cur && <img referrerPolicy="no-referrer" key={cur} src={cur} alt="" className="np-wall" />}
        </>
      ) : (
        <Fluid src={src} />
      )}
      {track && <CanvasVideo track={track} onLive={onMotion} />}
    </div>
  );
}

/** Text that scrolls round and round when it is too long for its box. */
function Marquee({ text }: { text: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const b = box.current;
      const f = first.current;
      if (!b || !f) return;
      const w = f.getBoundingClientRect().width - (parseFloat(getComputedStyle(f).paddingRight) || 0);
      setWidth(w > b.clientWidth + 2 ? Math.round(w) : 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);
  return (
    <span ref={box} className="np-marquee" data-on={width > 0}>
      <span className="np-marquee-run" style={width ? ({ ['--dur' as string]: `${Math.max(9, width / 26)}s` } as CSSProperties) : undefined}>
        <span ref={first}>{text}</span>
        {width > 0 && <span aria-hidden>{text}</span>}
      </span>
    </span>
  );
}

function useLyrics(track: Track | null) {
  const [ly, setLy] = useState<Lyrics | null>(null);
  const id = track?.videoId;
  useEffect(() => {
    let alive = true;
    setLy(null);
    if (track) void getLyrics(track).then((l) => alive && setLy(l), () => {});
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return ly;
}


/** The artist's mark on the cover: their Apple Music logo, or a handwritten signature in white ink where Apple has none. */
function Signature({ artist }: { artist: string }) {
  const lead = leadArtist(artist);
  const [sig, setSig] = useState<Sig | null>(null);
  useEffect(() => {
    setSig(null);
    let alive = true;
    getSignature(lead).then(
      (r) => alive && setSig(r),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [lead]);
  if (!sig) return null;
  const what = sig.kind === 'logo' ? 'logo' : 'signature';
  return (
    <a className="np-sign" data-kind={sig.kind} href={sig.page || sig.url} target="_blank" rel="noreferrer" title={`${sig.name}’s ${what}, from ${sig.source}`} aria-label={`${sig.name}’s ${what} on ${sig.source}`}>
      <img referrerPolicy="no-referrer" src={sig.url} alt="" draggable={false} onError={() => setSig(null)} />
    </a>
  );
}

/**
 * The cover fills the top of the screen and melts into the colour wash below it.
 * It can be dragged: left for the next song and right for the one before (the cover goes with the finger, and the
 * new one slides in after it), or down to put the player away (the whole player follows the finger).
 * When the song changes by itself or from the buttons, the covers slide the same way.
 */
function Art({ track, slot, canvas, sign, label, hook, onClose, wide, onPull, onLetGo }: { track: Track; slot: boolean; canvas: boolean; sign: boolean; label: ReactNode; hook: number | null; onClose: () => void; wide: boolean; onPull: (dy: number) => void; onLetGo: (dy: number, speed: number) => void }) {
  const playing = useEngine((s) => s.playing || s.buffering);
  const index = useEngine((s) => s.index);
  // Which way the covers slide: forwards when the queue moved on, backwards when it went back.
  const was = useRef({ id: track.videoId, index });
  const dir = useRef(1);
  if (was.current.id !== track.videoId) {
    dir.current = index < was.current.index ? -1 : 1;
    was.current = { id: track.videoId, index };
  }
  const pull = useRef<{ x: number; y: number; t: number; axis: '' | 'x' | 'y' } | null>(null);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (wide || (e.pointerType === 'mouse' && e.button !== 0) || (e.target as HTMLElement).closest('button, a, input, iframe')) return;
    pull.current = { x: e.clientX, y: e.clientY, t: performance.now(), axis: '' };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pull.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      p.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (p.axis === 'y') e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    if (p.axis === 'y') onPull(dy);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pull.current;
    pull.current = null;
    if (p?.axis === 'y') onLetGo(e.clientY - p.y, ((e.clientY - p.y) / Math.max(1, performance.now() - p.t)) * 1000);
  };
  return (
    <div className="np-art" data-paused={!playing} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {slot ? (
        <div className="np-art-video">
          <VideoSlot />
        </div>
      ) : (
        <motion.div layoutId="np-cover" className="np-art-img" transition={{ type: 'spring', stiffness: 300, damping: 34 }}>
          <AnimatePresence initial={false} custom={dir.current}>
            <motion.div
              key={track.videoId}
              custom={dir.current}
              variants={{ from: (d: number) => ({ x: `${d * 100}%` }), at: { x: 0 }, to: (d: number) => ({ x: `${-d * 100}%` }) }}
              initial="from"
              animate="at"
              exit="to"
              transition={{ type: 'spring', stiffness: 260, damping: 32 }}
              className="np-slide"
              drag="x"
              dragDirectionLock
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.85}
              dragSnapToOrigin
              whileDrag={{ scale: 0.97 }}
              onDragEnd={(_e, info) => {
                const far = Math.abs(info.offset.x) > 90 || (Math.abs(info.offset.x) > 36 && Math.abs(info.velocity.x) > 500);
                if (!far) return;
                if (info.offset.x < 0) return engine.next();
                // Dragged to the right: the song before this one, wherever this one has got to (the Previous button would first go back to its start).
                const st = engine.getState();
                if (st.index > 0) engine.jumpTo(st.index - 1);
                else engine.seek(0);
              }}
            >
              <CoverArt src={sizedThumb(track.thumb, 1200)} alt={`${track.title} cover`} className="h-full w-full" radius="rounded-none" />
            </motion.div>
          </AnimatePresence>
          {canvas && <CanvasVideo track={track} />}
          {sign && <Signature artist={track.artist} />}
        </motion.div>
      )}
      {wide ? (
        <div className="np-handle">{label}</div>
      ) : (
        <button className="np-handle" onClick={onClose} aria-label="Close player">
          <i aria-hidden />
          {label}
        </button>
      )}
      {hook !== null && !slot && (
        <button className="np-pill" onClick={() => engine.seek(Math.max(0, hook - 0.4))} title="Jumps to the hook: the first time the song’s most repeated line is sung">
          <Music2 className="h-4 w-4" /> Best Part
        </button>
      )}
    </div>
  );
}

/** The star and the menu beside a song's name. With the lyrics on the whole screen, the menu gives way to Share. */
function TitleActions({ track, onFull, onSound, share }: { track: Track; onFull: () => void; onSound: () => void; share?: boolean }) {
  const liked = useStore(library, (s) => s.likes.some((t) => t.videoId === track.videoId));
  const items = useTrackMenu(track);
  return (
    <>
      <button onClick={() => void toggleLike(track)} aria-label={liked ? 'Remove from liked songs' : 'Like this song'} aria-pressed={liked} className="np-round">
        <Star className="h-[22px] w-[22px]" fill={liked ? 'currentColor' : 'none'} />
      </button>
      {share ? (
        <button onClick={() => shareTrack(track)} aria-label={`Share ${track.title}`} className="np-round">
          <Share className="h-[21px] w-[21px]" />
        </button>
      ) : (
        <span className="np-round">
          <Menu
            items={[
              ...items,
              { label: 'Sound mods', icon: <AudioLines />, onSelect: onSound },
              { label: 'Player styles', icon: <Palette />, onSelect: () => ui.set({ stylesOpen: true }) },
              { label: 'Full-screen canvas', icon: <Maximize2 />, onSelect: onFull },
              { label: 'Mini player (stays on top)', icon: <PictureInPicture2 />, onSelect: () => void openPip() },
              { label: 'Jump to the chorus', icon: <Music2 />, onSelect: () => void jumpToChorus() },
              { label: 'Playback settings', icon: <SlidersHorizontal />, onSelect: () => ui.set({ settingsOpen: true }) },
            ]}
            label={`More options for ${track.title}`}
          >
            <MoreHorizontal className="h-[22px] w-[22px]" />
          </Menu>
        </span>
      )}
    </>
  );
}
const Explicit = ({ track }: { track: Track }) => (track.explicit ? <span className="np-explicit" aria-label="Explicit">E</span> : null);

function TitleRow({ track, onFull, onSound }: { track: Track; onFull: () => void; onSound: () => void }) {
  const artist = track.artists?.find((a) => a.id);
  const close = () => ui.set({ np: false });
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="np-title flex items-center gap-2">
          <Explicit track={track} />
          <span className="min-w-0 flex-1">
            <Marquee text={track.title} />
          </span>
        </h2>
        {artist ? (
          <Link to={`/artist/${artist.id}`} onClick={close} className="np-artist block truncate hover:underline">
            {track.artist}
          </Link>
        ) : (
          <p className="np-artist truncate">{track.artist}</p>
        )}
      </div>
      <TitleActions track={track} onFull={onFull} onSound={onSound} />
    </div>
  );
}

/** The line being sung right now; press it for the full lyrics. */
function LyricLine({ ly, fallback, onOpen }: { ly: Lyrics | null; fallback: string; onOpen: () => void }) {
  const pos = usePosition(4);
  let text = '';
  let ahead = false;
  if (ly?.synced) {
    const i = activeIndex(ly.lines, pos);
    const cur = ly.lines[i];
    if (cur?.kind === 'line') text = cur.text;
    else {
      text = ly.lines.slice(Math.max(0, i + 1)).find((l) => l.kind === 'line')?.text || '';
      ahead = true;
    }
  }
  if (!text) text = ly === null ? '' : ly.found ? 'Show the lyrics' : fallback || 'No lyrics found for this song';
  return (
    <button onClick={onOpen} className={`np-line ${ahead ? 'opacity-60' : ''}`} aria-label={text ? `Lyrics: ${text}` : 'Lyrics'}>
      <span className="truncate">{text || '\u00a0'}</span>
      {text && <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />}
    </button>
  );
}

/** Trouble, or something the listener should know about what is playing. Takes the lyric line's place. */
function Status({ track }: { track: Track }) {
  const blocked = useEngine((s) => s.blocked);
  const error = useEngine((s) => s.error);
  const variant = useEngine((s) => s.variant);
  const kind = kindOf(variant?.videoId || track.videoId);
  const page = permalink(track);
  return (
    <p className={`np-status ${error ? 'text-amber' : 'text-white/85'}`} role="status">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        {error ||
          (blocked
            ? isEmbed(kind)
              ? kind === 'sp'
                ? 'Spotify hasn’t started. Press play on its player above.'
                : 'SoundCloud hasn’t started. Press play on its player above.'
              : 'Your browser held playback back. Press play to start.'
            : variant?.note)}
        {error && (
          <>
            {' '}
            {page && (
              <>
                <a className="underline" href={page} target="_blank" rel="noreferrer">
                  Open it on {sourceInfo(sourceOf(track.videoId)).name}
                </a>
                {' or '}
              </>
            )}
            <button className="underline" onClick={() => engine.next()}>
              {page ? 'skip to the next song' : 'Skip to the next song'}
            </button>
            .
          </>
        )}
      </span>
    </p>
  );
}

function Transport({ compact }: { compact: boolean }) {
  const playing = useEngine((s) => s.playing);
  const buffering = useEngine((s) => s.buffering);
  const side = compact ? 'h-8 w-8' : 'h-11 w-11 sm:h-12 sm:w-12';
  const mid = compact ? 'h-9 w-9' : 'h-14 w-14 sm:h-16 sm:w-16';
  const btn = 'grid place-items-center rounded-full p-3 transition active:scale-90';
  const episode = useEngine((s) => !!s.current && isPodcast(s.current.videoId));
  const speed = useStore(podcasts, (p) => p.speed);
  // Podcast mode: the buttons AntennaPod's player has. Speed, back ten seconds, play, on thirty, and the next in the queue.
  if (episode) {
    const small = compact ? 'h-6 w-6' : 'h-8 w-8';
    return (
      <div className={`flex items-center justify-around ${compact ? 'px-4' : 'px-0'}`}>
        <button onClick={() => setPodcastSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} aria-label={`Playback speed ${speed}×. Change it`} className={`${btn} min-w-[3.4rem] font-mono text-[15px] font-bold text-white/85 hover:text-white`}>
          {speed}×
        </button>
        <button onClick={() => engine.seek(Math.max(0, engine.now() - REWIND))} aria-label={`Back ${REWIND} seconds`} className={`${btn} relative text-white/85 hover:text-white`}>
          <RotateCcw className={small} strokeWidth={2.2} />
          <span className="pointer-events-none absolute inset-0 grid place-items-center pt-[1px] text-[9px] font-extrabold">{REWIND}</span>
        </button>
        <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className={`${btn} hover:scale-105`}>
          {buffering && playing ? <Spinner className={mid} /> : playing ? <Pause className={mid} fill="currentColor" strokeWidth={0} /> : <Play className={mid} fill="currentColor" strokeWidth={0} />}
        </button>
        <button onClick={() => engine.seek(engine.now() + FORWARD)} aria-label={`Forward ${FORWARD} seconds`} className={`${btn} relative text-white/85 hover:text-white`}>
          <RotateCw className={small} strokeWidth={2.2} />
          <span className="pointer-events-none absolute inset-0 grid place-items-center pt-[1px] text-[9px] font-extrabold">{FORWARD}</span>
        </button>
        <button onClick={() => engine.next()} aria-label="Next" className={`${btn} text-white/85 hover:text-white`}>
          <SkipForward className={small} fill="currentColor" strokeWidth={0} />
        </button>
      </div>
    );
  }
  return (
    <div className={`flex items-center justify-around ${compact ? 'px-10' : 'px-2'}`}>
      <button onClick={() => engine.prev()} aria-label="Previous" className={`${btn} text-white/80 hover:text-white`}>
        <Rewind className={side} fill="currentColor" strokeWidth={0} />
      </button>
      <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className={`${btn} hover:scale-105`}>
        {buffering && playing ? <Spinner className={mid} /> : playing ? <Pause className={mid} fill="currentColor" strokeWidth={0} /> : <Play className={mid} fill="currentColor" strokeWidth={0} />}
      </button>
      <button onClick={() => engine.next()} aria-label="Next" className={`${btn} hover:text-white`}>
        <FastForward className={side} fill="currentColor" strokeWidth={0} />
      </button>
    </div>
  );
}

/** Lyrics, playback options and the queue, with what the middle one is set to written underneath. */
function BottomRow({ active, onPick }: { active: PanelId | null; onPick: (id: PanelId) => void }) {
  const mode = useStore(settings, (s) => s.transition);
  // Whether a sound mod is on: read again when any piece of one changes.
  useEngine((s) => `${s.djVinyl}|${s.djReverb}|${s.djStems.vocals}`);
  useStore(settings, (s) => `${s.speed}|${s.bassBoost}|${s.eqOn}|${s.eqGains.join()}`);
  const modded = soundChanged();
  const cls = (id: PanelId) => `np-tab ${active === id ? 'np-tab-on' : ''}`;
  return (
    <div>
      <div className="flex items-center justify-around px-3">
        <button onClick={() => onPick('lyrics')} aria-label="Lyrics" aria-pressed={active === 'lyrics'} className={cls('lyrics')}>
          <MessageSquareQuote className="h-6 w-6" />
        </button>
        <button onClick={() => onPick('mix')} aria-label="Playback options" aria-pressed={active === 'mix'} className={cls('mix')}>
          <Airplay className="h-6 w-6" />
        </button>
        <button onClick={() => onPick('queue')} aria-label="Up next" aria-pressed={active === 'queue'} className={cls('queue')}>
          <ListMusic className="h-6 w-6" />
        </button>
      </div>
      <p className="mt-1 truncate text-center text-[13px] font-medium text-white/60">
        {mode === 'smartmix' ? 'Smart Mix' : `${MODES.find((m) => m.id === mode)?.name} mix`}
        {modded ? ' · sound mod on' : ''}
      </p>
    </div>
  );
}

/** What to play for this song (song, video, sing-along), the full-screen canvas, and how songs blend into each other. */
/** Sound mods, in the player: the versions of the song, Bass Boost, the vocal remover and the equalizer, with Stay and Reset. */
function SoundPanel() {
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto pb-6 pr-1">
      <section className="rounded-3xl bg-black/30 px-4 py-2">
        <SoundMods />
      </section>
    </div>
  );
}

function PlaybackPanel({ onFull, onSound }: { onFull: () => void; onSound: () => void }) {
  const labs = useStore(settings, (s) => s.labs);
  const quality = useEngine((s) => s.quality);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onSound} className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[13px] font-bold transition hover:bg-white/20">
          <AudioLines className="h-4 w-4" /> Sound mods
        </button>
        <button onClick={() => ui.set({ stylesOpen: true })} className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[13px] font-bold transition hover:bg-white/20">
          <Palette className="h-4 w-4" /> Player styles
        </button>
        <button onClick={onFull} className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[13px] font-bold transition hover:bg-white/20">
          <Maximize2 className="h-4 w-4" /> Full-screen canvas
        </button>
        <button onClick={() => ui.set({ settingsOpen: true })} className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[13px] font-bold transition hover:bg-white/20">
          <SlidersHorizontal className="h-4 w-4" /> Settings
        </button>
        {quality && (
          <span className="glass rounded-full px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-wide" title="This file is lossless: it plays exactly as it was uploaded">
            {quality} · lossless
          </span>
        )}
      </div>
      <div className="thin-scroll min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <PlaybackExtras />
        {labs.radar && <RemixRadar />}
        {labs.moments && <MomentsCard />}
        <MixPanel />
      </div>
    </div>
  );
}

function QueueModes() {
  const shuffle = useEngine((s) => s.shuffle);
  const repeat = useEngine((s) => s.repeat);
  const cls = (on: boolean) => `flex flex-1 items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold transition ${on ? 'bg-white text-black' : 'bg-white/10 text-white/85 hover:bg-white/20'}`;
  return (
    <div className="mb-3 flex gap-2">
      <button onClick={() => engine.toggleShuffle()} aria-label="Shuffle" aria-pressed={shuffle} className={cls(shuffle)}>
        <Shuffle className="h-4 w-4" /> Shuffle
      </button>
      <button onClick={() => engine.cycleRepeat()} aria-label={`Repeat: ${repeat}`} className={cls(repeat !== 'off')}>
        {repeat === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />} {repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat'}
      </button>
    </div>
  );
}

function QueuePanel() {
  const queue = useEngine((s) => s.queue);
  const index = useEngine((s) => s.index);
  const playing = useEngine((s) => s.playing);
  const radio = useStore(settings, (s) => s.autoRadio);
  const upcoming = queue.slice(index + 1);
  return (
    <div className="thin-scroll h-full overflow-y-auto pb-6 pr-1">
      <QueueModes />
      <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl bg-black/30 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Radio className="h-5 w-5 shrink-0 text-white/70" />
          <div className="min-w-0">
            <p className="text-sm font-extrabold">Autoplay similar songs</p>
            <p className="truncate text-[13px] text-white/60">Keeps the queue going with similar songs</p>
          </div>
        </div>
        <button
          role="switch"
          aria-checked={radio}
          aria-label="Autoplay similar songs"
          onClick={() => settings.set({ autoRadio: !radio })}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${radio ? 'bg-accent' : 'bg-white/25'}`}
        >
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${radio ? 'left-6' : 'left-1'}`} />
        </button>
      </div>

      {queue[index] && (
        <>
          <p className="px-2 pb-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/55">Now playing</p>
          <div className="flex items-center gap-3 rounded-2xl bg-white/10 px-2 py-2">
            <img referrerPolicy="no-referrer" src={sizedThumb(queue[index].thumb, 120)} alt="" className="h-12 w-12 rounded-xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold text-accent">{queue[index].title}</p>
              <p className="truncate text-[13px] text-white/65">{queue[index].artist}</p>
            </div>
            <span className="eq mr-3 text-accent" data-paused={!playing}>
              <i />
              <i />
              <i />
            </span>
          </div>
        </>
      )}

      <p className="px-2 pb-1 pt-5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/55">Up next · {upcoming.length}</p>
      {upcoming.length === 0 && <p className="px-2 py-4 text-sm font-semibold text-white/60">{radio ? 'Finding similar songs…' : 'Nothing queued. Add songs from any list with the … menu.'}</p>}
      {upcoming.map((t, i) => (
        <div key={`${t.videoId}-${i}`} className="group flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/10">
          <button onClick={() => engine.jumpTo(index + 1 + i)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Play ${t.title}`}>
            <img referrerPolicy="no-referrer" src={sizedThumb(t.thumb, 120)} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-white/10 object-cover" />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-bold">{t.title}</span>
              <span className="block truncate text-[13px] text-white/65">{t.artist}</span>
            </span>
          </button>
          {t.duration > 0 && <span className="hidden font-mono text-xs text-white/50 sm:block">{fmtTime(t.duration)}</span>}
          <button onClick={() => engine.removeAt(index + 1 + i)} aria-label={`Remove ${t.title} from the queue`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/55 hover:bg-white/15 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Full-screen canvas: the animated canvas (or the cover, when a song has none) fills the whole screen.
 * A caption and three buttons sit at the foot and fade away while nothing is touched.
 */
function FullCanvas({ track, onExit }: { track: Track; onExit: () => void }) {
  const playing = useEngine((s) => s.playing);
  const [idle, setIdle] = useState(false);
  const timer = useRef(0);
  const wake = () => {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), 3500);
  };
  useEffect(() => {
    wake();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // leave full screen only; the player itself stays open
      onExit();
    };
    window.addEventListener('keydown', onKey, true);
    // Leaving the browser's own full screen (Esc, or the system gesture) leaves this view too.
    const onFs = () => !document.fullscreenElement && onExit();
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const btn = 'glass grid h-12 w-12 place-items-center rounded-full transition hover:bg-white/20';
  return (
    <div className="np-full relative z-10 flex min-h-0 flex-1 flex-col justify-between p-5 sm:p-8" data-idle={idle && playing} onPointerMove={wake} onPointerDown={wake} onKeyDown={wake}>
      <div className="flex justify-end">
        <button onClick={onExit} onFocus={wake} aria-label="Leave full-screen canvas" className={btn}>
          <Minimize2 className="h-5 w-5" />
        </button>
      </div>
      <div className="flex items-end gap-4">
        <div className="min-w-0 flex-1 [text-shadow:0_2px_14px_rgb(0_0_0/0.7)]">
          <p className="truncate font-display text-3xl font-extrabold tracking-tight sm:text-5xl">{track.title}</p>
          <p className="truncate text-lg font-semibold text-white/80 sm:text-xl">{track.artist}</p>
        </div>
        <button onClick={() => engine.prev()} onFocus={wake} aria-label="Previous" className={`${btn} hidden sm:grid`}>
          <SkipBack className="h-5 w-5" fill="currentColor" />
        </button>
        <button onClick={() => engine.toggle()} onFocus={wake} aria-label={playing ? 'Pause' : 'Play'} className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-black transition hover:scale-105">
          {playing ? <Pause className="h-6 w-6" fill="currentColor" /> : <Play className="h-6 w-6 translate-x-[1px]" fill="currentColor" />}
        </button>
        <button onClick={() => engine.next()} onFocus={wake} aria-label="Next" className={btn}>
          <SkipForward className="h-5 w-5" fill="currentColor" />
        </button>
      </div>
    </div>
  );
}

export default function NowPlaying() {
  // Full-screen animated artwork: on a phone, a release's moving cover fills the whole player, as it does in Apple Music.
  const [moving, setMoving] = useState(false);
  const coverFull = useStore(settings, (s) => s.coverFull);
  const playerStyle = useStore(settings, (s) => s.playerStyle);
  const signature = useStore(settings, (s) => s.signature);
  const hideLine = useStore(settings, (s) => s.hideLyricLine);
  const track = useEngine((s) => s.current);
  const transition = useEngine((s) => s.transition);
  const variant = useEngine((s) => s.variant);
  const view = useEngine((s) => s.view);
  const blocked = useEngine((s) => s.blocked);
  const error = useEngine((s) => s.error);
  const quality = useEngine((s) => s.quality);
  const tab = useStore(ui, (s) => s.npTab);
  const canvas = useStore(settings, (s) => eff(s).canvas);
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  // On a phone, with the lyrics open: reading them (a scroll) puts the controls away, as Apple Music does; they come back by themselves.
  const [reading, setReading] = useState(false);
  const readTimer = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const ly = useLyrics(track);
  // Pulled down by the cover, the whole player follows the finger: let go far enough (or fast enough) and it is put away.
  const y = useMotionValue(0);
  const corner = useTransform(y, [0, 90], [0, 30]);
  if (!track) return null;
  const close = () => ui.set({ np: false });
  const letGo = (dy: number, speed: number) => {
    if (dy > 130 || (dy > 40 && speed > 700)) return close();
    void animate(y, 0, { type: 'spring', stiffness: 380, damping: 34 });
  };
  const enterFull = () => {
    setFull(true);
    // Take the whole display where the browser allows it; on iPhone the view still fills the page.
    void root.current?.requestFullscreen?.().catch(() => {});
  };
  const exitFull = () => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  // What is really playing: the stream found for this song, a video, or another service's own player.
  const kind = kindOf(variant?.videoId || track.videoId);
  const slot = (view === 'video' && (variant?.kind === 'video' || kind !== 'audio')) || (isEmbed(kind) && blocked);
  const from = error ? null : !variant ? 'Finding a full-length stream…' : `Playing from ${sourceInfo(sourceOf(variant.videoId)).name}${quality ? ` · ${quality}` : ''}`;
  const label = transition ? (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-extrabold uppercase tracking-wider [text-shadow:none]">
      <span className="eq">
        <i />
        <i />
        <i />
      </span>
      <span className="truncate">
        {KIND_LABEL[transition.kind]}
      </span>
    </span>
  ) : (
    <span className="max-w-full truncate">{from || 'Can’t play this song'}</span>
  );

  // On a phone one thing shows at a time: the player, or a panel in its place. On a wide screen the panel sits beside it.
  const showPlayer = wide || !open;
  const active: PanelId | null = wide || open ? tab : null;
  const pick = (id: PanelId) => {
    if (!wide && open && tab === id) return setOpen(false);
    ui.set({ npTab: id });
    setOpen(true);
  };
  const panel = tab === 'lyrics' ? <LyricsView /> : tab === 'queue' ? <QueuePanel /> : tab === 'sound' ? <SoundPanel /> : <PlaybackPanel onFull={enterFull} onSound={() => pick('sound')} />;
  const trouble = !!(error || blocked || variant?.note);
  const lyricsMode = !wide && open && tab === 'lyrics';
  const immersive = lyricsMode && reading;
  const read = () => {
    if (!lyricsMode) return;
    setReading(true);
    window.clearTimeout(readTimer.current);
    readTimer.current = window.setTimeout(() => setReading(false), 5000);
  };
  const unread = () => {
    window.clearTimeout(readTimer.current);
    setReading(false);
  };
  // A style that is a layout of its own takes the player's place (not while a panel has it on a phone, nor over a video).
  const skin = isSkin(playerStyle) && showPlayer && !slot;

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', stiffness: 320, damping: 36 }}
      ref={root}
      style={{ y, borderTopLeftRadius: corner, borderTopRightRadius: corner }}
      className="dark-scope fixed inset-0 z-[60] flex flex-col overflow-hidden bg-black"
      data-np-cover={coverFull ? 'full' : 'framed'}
      // The moving artwork is up: over the whole player ("true"), or behind the lyrics or another panel ("panel").
      data-np-motion={moving && !full && !wide && !skin ? (showPlayer ? 'true' : 'panel') : 'false'}
      role="dialog"
      aria-label="Now playing"
    >
      <Wallpaper src={track.thumb} track={canvas && (full || (!wide && !skin && view !== 'video')) ? track : null} full={full} onMotion={setMoving} />
      {full ? (
        <FullCanvas track={track} onExit={exitFull} />
      ) : (
        <div className={`relative z-10 flex min-h-0 flex-1 flex-col lg:mx-auto lg:grid lg:w-full lg:max-w-[88rem] lg:gap-14 lg:px-14 lg:py-8 ${skin && playerStyle === 'macbook' ? 'lg:grid-cols-1' : 'lg:grid-cols-[26rem_minmax(0,1fr)]'}`}>
          <section className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden lg:rounded-[32px]">
            {skin ? (
              <Skin id={playerStyle} track={track} onClose={close} onMenu={() => pick('queue')} onLyrics={() => pick('lyrics')} />
            ) : showPlayer ? (
              <Art track={track} slot={slot} canvas={canvas && view !== 'video' && wide} sign={signature} label={label} hook={bestPart(ly)} onClose={close} wide={wide} onPull={(dy) => y.set(Math.max(0, dy))} onLetGo={letGo} />
            ) : (
              <>
                <button onClick={() => (immersive ? unread() : setOpen(false))} aria-label={immersive ? 'Show the controls' : 'Back to the player'} className="np-grab">
                  <i aria-hidden />
                </button>
                <div className="flex items-center gap-3 px-5">
                  {/* The cover folds down into this corner when a panel opens, and opens out again when it closes. */}
                  {track.thumb && (
                    <motion.div layoutId="np-cover" className="h-12 w-12 shrink-0 overflow-hidden rounded-xl" transition={{ type: 'spring', stiffness: 300, damping: 34 }}>
                      <img referrerPolicy="no-referrer" src={sizedThumb(track.thumb, 1200)} alt="" className="h-full w-full object-cover" />
                    </motion.div>
                  )}
                  <motion.div initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3, delay: 0.08 }} className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[15px] font-bold leading-tight">
                      <Explicit track={track} />
                      <span className="truncate">{track.title}</span>
                    </p>
                    <p className="truncate text-[13px] leading-tight text-white/65">{track.artist}</p>
                  </motion.div>
                  <TitleActions track={track} onFull={enterFull} onSound={() => pick('sound')} share={immersive} />
                </div>
                <motion.div key={tab} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="min-h-0 flex-1 px-5 pt-3" onTouchMove={read} onWheel={read}>
                  {panel}
                </motion.div>
              </>
            )}
            <motion.div layout="position" transition={{ type: 'spring', stiffness: 300, damping: 34 }} className={`np-controls ${showPlayer && !skin ? 'np-controls-full' : lyricsMode ? 'np-controls-lyrics' : ''}`} data-away={immersive} aria-hidden={immersive || undefined}>
              {showPlayer && !skin && <TitleRow track={track} onFull={enterFull} onSound={() => pick('sound')} />}
              {showPlayer && (trouble ? <Status track={track} /> : hideLine || skin ? null : <LyricLine ly={ly} fallback={track.album?.name || ''} onOpen={() => pick('lyrics')} />)}
              {!skin && <SeekBar />}
              {!skin && <Transport compact={!showPlayer && !lyricsMode} />}
              {(showPlayer || lyricsMode) && !skin && <Volume />}
              <BottomRow active={active} onPick={pick} />
            </motion.div>
          </section>
          {wide && !(skin && playerStyle === 'macbook') && <section className="flex min-h-0 flex-col pt-2">{panel}</section>}
        </div>
      )}
      {wide && !full && !skin && (
        <button onClick={close} aria-label="Close player" className="np-round absolute left-4 top-4 z-20">
          <ChevronDown className="h-5 w-5" />
        </button>
      )}
    </motion.div>
  );
}
