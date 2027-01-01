import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Maximize, Minus, Moon, Pause, Play, Plus, Repeat, Volume2, VolumeX } from 'lucide-react';
import { engine } from '../lib/engine';
import { hub } from '../lib/hub';
import { toast, useStore } from '../lib/store';
import { known, leftAtSecs, remember, segments, setPrefs, skippedPart, tube, watched, type Segment, type TubeVideo } from '../lib/tube';
import { fmtTime } from '../lib/types';
import { Menu, Spinner } from './ui';

/**
 * The veiled player: a video played by the service's embedded player, kept out of sight behind Pleetube's own
 * controls. The embedded player is a frame that is a little taller than its window, so that its own title and
 * mark fall outside what is shown; it takes no clicks; and whenever it isn't playing, the video's picture is
 * laid over it. What is seen and pressed is Pleetube's: play, the line, the sound, speed, A–B repeat, the sleep
 * timer, skipping marked parts, carrying on where a video was left.
 *
 * What it can't do is anything that needs the video's own files (sound only, a chosen quality, dubbing, VR,
 * volume levelling): those come with the Plee Bridge.
 */
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(t: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate(r: number): void;
  getPlaybackRate(): number;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
}
interface YTApi {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
let api: Promise<YTApi> | null = null;
function loadApi(): Promise<YTApi> {
  api ??= new Promise<YTApi>((resolve, reject) => {
    const w = window as unknown as { YT?: YTApi & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };
    if (w.YT?.Player) return resolve(w.YT);
    const before = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      before?.();
      resolve(w.YT!);
    };
    if (!document.querySelector('script[src*="iframe_api"]')) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => ((api = null), reject(new Error('The player couldn’t be loaded.')));
      document.head.appendChild(s);
    }
    // (Another part of the app may already have asked for it: wait for it to arrive.)
    const t = window.setInterval(() => w.YT?.Player && (clearInterval(t), resolve(w.YT)), 200);
    window.setTimeout(() => clearInterval(t), 15000);
  });
  return api;
}
export interface PlayerHandle {
  time(): number;
  seek(t: number): void;
  pause(): void;
}
const SLEEP: [number | 'end', string][] = [
  [15, '15 minutes'],
  [30, '30 minutes'],
  [60, 'An hour'],
  ['end', 'The end of this video'],
];

export default function Veiled({ id, title, short, start, tools, handle, marks: noteMarks, onEnded, hasFiles, onFiles }: { id: string; title: string; short?: boolean; start?: number; tools?: boolean; handle?: RefObject<PlayerHandle | null>; marks?: number[]; onEnded?: () => void; /** The Bridge has the video's files: offer Pleetube's own player. */ hasFiles?: boolean; onFiles?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const fill = useRef<HTMLElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const prefs = useStore(tube, (t) => t.prefs);
  const [state, setState] = useState<'loading' | 'cued' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error'>('loading');
  const [dur, setDur] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [sleep, setSleep] = useState<number | 'end' | null>(null);
  const [skips, setSkips] = useState<Segment[]>([]);
  const [idle, setIdle] = useState(false);
  const live = useRef({ ab, sleep, skips, onEnded, last: -1, secs: 0, line: 0, t: 0, d: 0 });
  live.current.ab = ab;
  live.current.sleep = sleep;
  live.current.skips = skips;
  live.current.onEnded = onEnded;
  const info = (): TubeVideo => known(id) || { id, title, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, channel: '', channelId: '', avatar: '', duration: live.current.d, views: 0, when: '', live: false, short: !!short };

  useEffect(() => {
    let gone = false;
    let p: YTPlayer | null = null;
    const L = live.current;
    L.last = -1;
    setState('loading');
    const from = short ? 0 : (start ?? (tube.get().pos[id] || 0));
    void loadApi().then(
      (YT) => {
        if (gone || !slot.current) return;
        const el = document.createElement('div');
        slot.current.appendChild(el);
        p = new YT.Player(el, {
          host: 'https://www.youtube-nocookie.com',
          videoId: id,
          width: '100%',
          height: '100%',
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, playsinline: 1, rel: 0, cc_load_policy: 0, vq: ({ best: 'highres', 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', auto: undefined } as Record<string, string | undefined>)[String(tube.get().quality)], start: Math.floor(from) || undefined, origin: window.location.origin },
          events: {
            onReady: () => {
              if (gone) return;
              player.current = p;
              if (!short) p!.setPlaybackRate(tube.get().prefs.speed);
              p!.playVideo();
              setState((s) => (s === 'loading' ? 'cued' : s));
            },
            onStateChange: (e: { data: number }) => {
              if (gone) return;
              const st = ({ [-1]: 'cued', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' } as Record<number, typeof state>)[e.data] || 'cued';
              if (st === 'playing') {
                if (engine.getState().playing) engine.pause();
                if (!L.line) L.line = remember(info());
                hub.emit('tube:play', { id, title: info().title, channel: info().channel });
              }
              if (st === 'ended') {
                if (short) return void (p!.seekTo(0, true), p!.playVideo());
                if (L.sleep === 'end') {
                  setSleep(null);
                  toast('The sleep timer stopped here', 'info');
                } else {
                  hub.emit('tube:end', { id });
                  L.onEnded?.();
                }
              }
              setState(st);
            },
            onError: () => !gone && setState('error'),
          },
        });
      },
      () => !gone && setState('error'),
    );
    // Four times a second: where it is, and what follows from that.
    const tick = window.setInterval(() => {
      const pl = player.current;
      if (!pl || gone) return;
      const t = pl.getCurrentTime?.() || 0;
      const d = pl.getDuration?.() || 0;
      L.t = t;
      if (d && d !== L.d) {
        L.d = d;
        setDur(d);
      }
      if (fill.current) fill.current.style.width = `${d ? (t / d) * 100 : 0}%`;
      if (clock.current) clock.current.textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
      if (pl.getPlayerState?.() !== 1) return void (L.last = -1);
      const dt = t - L.last;
      if (L.last >= 0 && dt > 0 && dt < 2) L.secs += dt / (pl.getPlaybackRate?.() || 1);
      L.last = t;
      if (Math.floor(t) !== Math.floor(t - dt)) hub.emit('tube:time', { id, t, d });
      if (L.ab.a !== null && L.ab.b !== null && t >= L.ab.b) return pl.seekTo(L.ab.a, true);
      const mark = L.skips.find((m) => t >= m.from && t < m.to - 0.5);
      if (mark) {
        pl.seekTo(mark.to, true);
        skippedPart(mark.to - mark.from);
        toast(`Skipped ${mark.what} (${fmtTime(mark.to - mark.from)})`, 'info', 2600);
      }
    }, 250);
    const flush = () => {
      if (L.secs > 0) watched(L.line, L.secs);
      L.secs = 0;
      if (!short && L.line && L.t > 0) leftAtSecs(id, L.t, L.d);
    };
    const keep = window.setInterval(flush, 10000);
    return () => {
      gone = true;
      clearInterval(tick);
      clearInterval(keep);
      flush();
      L.line = 0;
      player.current = null;
      try {
        p?.destroy();
      } catch {
        /* it was already gone */
      }
      if (slot.current) slot.current.innerHTML = '';
    };
  }, [id, short]); // eslint-disable-line react-hooks/exhaustive-deps

  const kinds = prefs.sb.join();
  useEffect(() => {
    setSkips([]);
    if (short || !kinds) return;
    let alive = true;
    void segments(id, kinds.split(',')).then((l) => alive && setSkips(l));
    return () => {
      alive = false;
    };
  }, [id, kinds, short]);
  useEffect(() => {
    if (!short) player.current?.setPlaybackRate(prefs.speed);
  }, [prefs.speed, short]);
  useEffect(() => {
    if (typeof sleep !== 'number') return;
    const t = window.setTimeout(() => {
      player.current?.pauseVideo();
      setSleep(null);
      toast('The sleep timer stopped the video', 'info');
    }, sleep - Date.now());
    return () => clearTimeout(t);
  }, [sleep]);
  // The controls over the picture go away after three seconds of nothing while it plays.
  useEffect(() => {
    if (state !== 'playing') return setIdle(false);
    const t = window.setTimeout(() => setIdle(true), 3000);
    return () => clearTimeout(t);
  }, [state, idle]);
  useImperativeHandle(handle, () => ({ time: () => live.current.t, seek: (t: number) => (player.current?.seekTo(t, true), player.current?.playVideo()), pause: () => player.current?.pauseVideo() }), []);
  useEffect(() => hub.control({ time: () => live.current.t, duration: () => live.current.d, seek: (t) => player.current?.seekTo(Math.max(0, t), true), toggle: () => toggle(), pause: () => player.current?.pauseVideo(), rate: (r) => setPrefs({ speed: r }), mute: () => mute(!muted), volume: (v) => player.current?.setVolume(Math.round(v * 100)), full: () => full() }), [muted]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => (player.current?.getPlayerState() === 1 ? player.current.pauseVideo() : player.current?.playVideo());
  const mute = (m: boolean) => {
    setMuted(m);
    if (m) player.current?.mute();
    else player.current?.unMute();
  };
  const full = () => (document.fullscreenElement ? void document.exitFullscreen().catch(() => {}) : void box.current?.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})).catch(() => {}));
  const seekAt = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (dur) player.current?.seekTo(Math.max(0, Math.min(dur - 0.5, ((e.clientX - r.left) / r.width) * dur)), true);
  };
  const speedBy = (d: number) => setPrefs({ speed: Math.round(Math.max(0.25, Math.min(2, prefs.speed + d)) * 20) / 20 });
  const markAb = () => {
    const t = live.current.t;
    if (ab.a === null) return (setAb({ a: t, b: null }), toast(`A is at ${fmtTime(t)}. Press again at the end of the part to repeat.`, 'info'));
    if (ab.b === null) return t > ab.a + 1 ? (setAb({ a: ab.a, b: t }), toast(`Repeating ${fmtTime(ab.a)} to ${fmtTime(t)}`, 'ok')) : toast('B has to be after A', 'info');
    setAb({ a: null, b: null });
    toast('A–B repeat is off', 'info');
  };
  const covered = state !== 'playing' && state !== 'buffering';
  const pill = 'glass-soft flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-bold transition hover:bg-white/[0.14] disabled:opacity-40';
  const small = 'grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14] disabled:opacity-40';
  const left = typeof sleep === 'number' ? Math.max(1, Math.round((sleep - Date.now()) / 60000)) : 0;

  const frame = (
    <div ref={box} className={short ? 'tube-veil tube-veil-short' : 'tube-player tube-veil'} data-state={state} data-idle={idle} onPointerMove={() => idle && setIdle(false)}>
      <div ref={slot} className="tube-veil-frame" aria-hidden />
      {covered && state !== 'error' && <img src={`https://i.ytimg.com/vi/${id}/${short ? 'oar2' : 'hqdefault'}.jpg`} alt="" referrerPolicy="no-referrer" className="tube-veil-cover" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}
      <button className="tube-veil-tap" onClick={toggle} onDoubleClick={short ? undefined : full} aria-label={state === 'playing' ? `Pause ${title}` : `Play ${title}`}>
        {state === 'loading' || state === 'buffering' ? (
          <Spinner className="h-10 w-10 text-white" />
        ) : covered && state !== 'error' ? (
          <span className="grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white backdrop-blur">
            <Play className="h-7 w-7 translate-x-[2px]" fill="currentColor" strokeWidth={0} />
          </span>
        ) : null}
      </button>
      {state === 'error' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black p-6 text-center text-white">
          <div>
            <p className="text-[15px] font-bold">This video can’t be played here.</p>
            <p className="mt-1 max-w-sm text-[13px] text-white/70">Its owner doesn’t allow it to be embedded, or it is restricted. With the Plee Bridge extension it may still play.</p>
            <Link to="/addons" className="mt-3 inline-flex h-10 items-center rounded-full bg-white px-4 text-[13px] font-extrabold text-black">
              Get the Plee Bridge
            </Link>
          </div>
        </div>
      )}
      {short ? (
        <button onClick={() => mute(!muted)} aria-label={muted ? 'Turn the sound on' : 'Mute'} aria-pressed={muted} className="absolute left-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-black/45 text-white backdrop-blur">
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      ) : (
        <div className="tube-veil-bar">
          <button onClick={toggle} aria-label={state === 'playing' ? 'Pause' : 'Play'} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15">
            {state === 'playing' ? <Pause className="h-5 w-5" fill="currentColor" strokeWidth={0} /> : <Play className="h-5 w-5" fill="currentColor" strokeWidth={0} />}
          </button>
          <span ref={clock} className="font-mono text-[12px] font-bold tabular-nums">
            0:00 / 0:00
          </span>
          <span className="flex-1" />
          <button onClick={() => mute(!muted)} aria-label={muted ? 'Turn the sound on' : 'Mute'} aria-pressed={muted} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15">
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          <button onClick={full} aria-label="Full screen" className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15">
            <Maximize className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
  if (short) return frame;
  return (
    <div>
      {frame}
      {prefs.showProgress && (
        <div className="tube-line" role="slider" tabIndex={0} aria-label="Where the video is" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(live.current.t)} onClick={seekAt} onKeyDown={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && player.current?.seekTo(live.current.t + (e.key === 'ArrowRight' ? 5 : -5), true)}>
          {dur > 0 && skips.map((m) => <i key={m.from} className="tube-line-skip" title={`Skipped: ${m.what}`} style={{ left: `${(m.from / dur) * 100}%`, width: `${((m.to - m.from) / dur) * 100}%` }} />)}
          <b ref={fill} />
          {dur > 0 && (noteMarks || []).map((t) => <i key={t} className="tube-line-note" style={{ left: `${(t / dur) * 100}%` }} />)}
        </div>
      )}
      {tools && (
        <div className="tube-tools" role="toolbar" aria-label="Player">
          <div className="flex flex-wrap items-center gap-2">
            <span className="glass-soft flex h-10 shrink-0 items-center rounded-full" role="group" aria-label="Speed">
              <button onClick={() => speedBy(-0.05)} disabled={prefs.speed <= 0.25} aria-label="Slower by 0.05" className={small}>
                <Minus className="h-4 w-4" />
              </button>
              <button onClick={() => setPrefs({ speed: 1 })} className="w-14 text-center font-mono text-[13px] font-bold" aria-label={`Speed ${prefs.speed.toFixed(2)}. Press for normal speed`} data-speed={prefs.speed.toFixed(2)}>
                {prefs.speed.toFixed(2)}×
              </button>
              <button onClick={() => speedBy(0.05)} disabled={prefs.speed >= 2} aria-label="Faster by 0.05" className={small}>
                <Plus className="h-4 w-4" />
              </button>
            </span>
            <button onClick={markAb} aria-pressed={ab.b !== null} className={`${pill} ${ab.b !== null ? '!bg-fg !text-ink' : ab.a !== null ? '!bg-accent !text-white' : ''}`}>
              <Repeat className="h-4 w-4" /> {ab.a === null ? 'A–B' : ab.b === null ? `A ${fmtTime(ab.a)} · set B` : `${fmtTime(ab.a)}–${fmtTime(ab.b)}`}
            </button>
            <Menu
              label={sleep ? `Sleep timer: ${sleep === 'end' ? 'at the end of this video' : `${left} minutes left`}` : 'Sleep timer'}
              align="left"
              triggerClass={`${pill} ${sleep ? '!bg-fg !text-ink' : ''}`}
              items={[{ label: 'Off', checked: !sleep, onSelect: () => setSleep(null) }, ...SLEEP.map(([m, name]) => ({ label: name, checked: sleep === 'end' && m === 'end', onSelect: () => (setSleep(m === 'end' ? 'end' : Date.now() + m * 60000), toast(m === 'end' ? 'The video will stop when it ends, and nothing will follow it' : `The video will stop in ${m} minutes`, 'ok')) }))]}
            >
              <Moon className="h-4 w-4" /> {sleep ? (sleep === 'end' ? 'At the end' : `${left} min`) : 'Sleep'}
            </Menu>
            <button onClick={full} className={pill}>
              <Maximize className="h-4 w-4" /> Full screen
            </button>
            {hasFiles && (
              <button onClick={onFiles} className={pill}>
                Pleetube’s own player
              </button>
            )}
          </div>
          <p className="mt-2 text-[12px] leading-snug text-faint">
            {hasFiles ? 'The Plee Bridge has this video’s files: Pleetube’s own player adds quality up to 4K, sound only, dubbing, frame by frame, zoom and VR.' : (
              <>
                Quality up to 4K, sound only, dubbing, frame by frame, zoom and VR need the video’s own files, which come with the{' '}
                <Link to="/addons" className="font-bold text-dim underline underline-offset-2">
                  Plee Bridge extension
                </Link>
                .
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
