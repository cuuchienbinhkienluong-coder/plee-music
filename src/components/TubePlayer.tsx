import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, Glasses, Headphones, Languages, Maximize, Minus, Moon, PictureInPicture2, Play, Plus, Repeat, Volume2, VolumeX, ZoomIn } from 'lucide-react';
import { engine } from '../lib/engine';
import { toast, useStore } from '../lib/store';
import { leftAtSecs, remember, segments, setPrefs, skippedPart, tube, watched, type AudioTrack, type QualityPref, type Rendition, type Segment, type TubeStream, type TubeVideo } from '../lib/tube';
import { fmtTime } from '../lib/types';
import Veiled, { type PlayerHandle } from './TubeVeiled';
import TubeVr, { type VrMode } from './TubeVr';
import { hub } from '../lib/hub';

export type { PlayerHandle };
import { Menu } from './ui';

/**
 * Evening out the loudness: the sound goes through a compressor (loud parts are pulled down, and the whole is
 * brought up a little), so a quiet video and a loud one come out nearer each other. It needs the page to be
 * allowed to read the sound, which is asked for when this is switched on.
 */
let actx: AudioContext | null = null;
const graph = new WeakMap<HTMLMediaElement, { src: MediaElementAudioSourceNode; comp: DynamicsCompressorNode }>();
function level(el: HTMLMediaElement, on: boolean): boolean {
  try {
    let g = graph.get(el);
    if (!g) {
      if (!on) return false;
      actx ??= new AudioContext();
      const comp = actx.createDynamicsCompressor();
      comp.threshold.value = -28;
      comp.knee.value = 14;
      comp.ratio.value = 4;
      comp.attack.value = 0.01;
      comp.release.value = 0.35;
      const up = actx.createGain();
      up.gain.value = 1.7;
      comp.connect(up).connect(actx.destination);
      g = { src: actx.createMediaElementSource(el), comp };
      graph.set(el, g);
    }
    void actx?.resume();
    g.src.disconnect();
    g.src.connect(on ? g.comp : actx!.destination);
    return true;
  } catch {
    return false;
  }
}
const SLEEP: [number | 'end', string][] = [
  [15, '15 minutes'],
  [30, '30 minutes'],
  [45, '45 minutes'],
  [60, 'An hour'],
  ['end', 'The end of this video'],
];

type Choice = { kind: 'auto' } | { kind: 'whole' | 'picture'; r: Rendition } | { kind: 'sound' } | { kind: 'embed' };
const sameChoice = (a: Choice, b: Choice) => a.kind === b.kind && ('r' in a ? a.r.url : '') === ('r' in b ? b.r.url : '');
/** The picture-only file to use when one is needed: the best at or under a height, or failing that the smallest there is. */
const cap = (pref: QualityPref) => (pref === 'best' ? 1e5 : pref === 'auto' ? 1080 : pref);
const pictureAt = (s: TubeStream, max: number) => s.picture.find((p) => p.height <= max) || s.picture[s.picture.length - 1] || null;
/**
 * What to start with. A Short: whatever starts soonest, which is the one small file. A video: the quality asked
 * for in the options when there is one (4K included), else the adaptive stream when the Bridge has one, else a file
 * with sound in it, else the picture and sound apart at 1080p or under.
 */
function first(s: TubeStream, short: boolean, pref: QualityPref): Choice {
  if (short && s.whole[0]) return { kind: 'whole', r: s.whole[0] };
  if (!short && pref !== 'auto' && s.sound) {
    const r = pictureAt(s, cap(pref));
    if (r && r.height <= cap(pref)) return { kind: 'picture', r };
  }
  if (s.hls) return { kind: 'auto' };
  if (s.whole[0]) return { kind: 'whole', r: s.whole[0] };
  const r = s.sound ? pictureAt(s, short ? 720 : 1080) : null;
  return r ? { kind: 'picture', r } : { kind: 'embed' };
}
/** A video with nothing known of it but its id: the veiled player. */
export function Embed({ id, title, loop }: { id: string; title: string; loop?: boolean }) {
  return <Veiled id={id} title={title} short={loop} />;
}

/**
 * The video. the Bridge gives it several ways, and each is played the way it needs:
 *  - an adaptive stream (HLS), through hls.js, or by the browser itself where it can (Safari);
 *  - a file with picture and sound together, straight into the video element;
 *  - picture and sound as two files (how YouTube keeps everything above 360p, 4K included): the picture plays in
 *    the video element and the sound in an audio element beside it, which follows it (play, pause, seek, speed).
 *    That is also how a dubbed track is heard: the same picture, with YouTube's other sound beside it;
 *  - the sound alone ("Listen"), for when the screen is off or the picture isn't wanted.
 * When there are no files (no Plee Bridge), or they won't play, the veiled player takes over (see TubeVeiled).
 * `short` is the upright, looping player of the Shorts feed: no bar of controls, a tap pauses.
 */
export function Player({ s, short, start, tools, handle, marks: noteMarks, onEnded }: { s: TubeStream; short?: boolean; /** Seconds to begin at (a link to a moment). */ start?: number; /** The row of tools under the video is open. */ tools?: boolean; handle?: RefObject<PlayerHandle | null>; /** Moments to mark on the line (notes). */ marks?: number[]; onEnded?: () => void }) {
  const prefs = useStore(tube, (t) => t.prefs);
  const [pos, setPos] = useState({ t: 0, d: 0 });
  const [zoom, setZoom] = useState(1);
  const [origin, setOrigin] = useState('50% 50%');
  const [sleep, setSleep] = useState<number | 'end' | null>(null);
  const [want360, setWant360] = useState(false);
  // Once the sound has been put through the leveller, the element has to stay readable or it falls silent.
  const levelled = useRef(false);
  const [, bump] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const pref = useStore(tube, (t) => t.quality);
  const dubPref = useStore(tube, (t) => t.dub);
  // The dub in the listener's language, when YouTube has one and the options ask for it.
  const [track, setTrack] = useState<AudioTrack | null>(() => (!short && dubPref ? s.dubs.find((d) => d.kind === 'dubbed' && d.locale.toLowerCase().startsWith(dubPref)) || null : null));
  const [choice, setChoice] = useState<Choice>(() => {
    const c = first(s, !!short, pref);
    const r = track && c.kind !== 'picture' ? pictureAt(s, cap(pref)) : null;
    return r ? { kind: 'picture', r } : c;
  });
  const [fell, setFell] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [vr, setVr] = useState<VrMode | null>(null);
  // 360° and the leveller need the page to be allowed to read the video: it is fetched again, asking for that.
  const readable = want360 || prefs.level || levelled.current;
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const abRef = useRef(ab);
  abRef.current = ab;
  const marks = useRef<Segment[]>([]);
  const at = useRef(short ? 0 : (start ?? (tube.get().pos[s.id] || 0)));
  const sleepRef = useRef(sleep);
  sleepRef.current = sleep;
  // The line of the log this sitting adds its seconds to (see lib/tube).
  const line = useRef(0);
  const acc = useRef({ last: -1, secs: 0, dur: 0 });
  const mine = (): TubeVideo => ({ id: s.id, title: s.title, thumb: s.thumb, channel: s.channel, channelId: s.channelId, avatar: s.avatar, duration: s.duration, views: s.views, when: s.date, live: s.live, short: !!short });

  // The music stops for a video, and a video stops for the music.
  useEffect(
    () =>
      engine.subscribe(() => {
        if (engine.getState().playing && video.current && !video.current.paused) video.current.pause();
      }),
    [],
  );
  // The seconds played and the place reached are written down every ten seconds, and when the player goes.
  useEffect(() => {
    const flush = () => {
      if (acc.current.secs > 0) watched(line.current, acc.current.secs);
      acc.current.secs = 0;
      // (Going by what the last tick saw: when the player goes, the video element has already gone.)
      if (!short && line.current && acc.current.last > 0) leftAtSecs(s.id, acc.current.last, acc.current.dur || s.duration);
    };
    const t = window.setInterval(flush, 10000);
    return () => {
      clearInterval(t);
      flush();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // YouTube's own player says nothing of what it plays: the video is put in the history, and no seconds are counted.
  useEffect(() => {
    if (choice.kind === 'embed' && !line.current) line.current = remember(mine());
  }, [choice.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // The sponsored parts, as SponsorBlock's users marked them.
  const kinds = prefs.sb.join();
  useEffect(() => {
    marks.current = [];
    if (short || !kinds) return;
    let alive = true;
    void segments(s.id, kinds.split(',')).then((list) => {
      if (!alive) return;
      marks.current = list;
      bump((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [s.id, kinds, short]);
  // What the page may ask: the time, a jump, a pause.
  useImperativeHandle(choice.kind === 'embed' ? null : handle, () => ({ time: () => video.current?.currentTime ?? 0, seek: (t: number) => void (video.current && ((video.current.currentTime = t), void video.current.play().catch(() => {}))), pause: () => video.current?.pause() }), [choice.kind]);
  // The rest of the app (the extensions) may steer whichever player is showing.
  useEffect(() => (choice.kind === 'embed' || short ? undefined : hub.control({ time: () => video.current?.currentTime ?? 0, duration: () => video.current?.duration || 0, seek: (t) => void (video.current && (video.current.currentTime = Math.max(0, t))), toggle: () => (video.current?.paused ? void video.current.play().catch(() => {}) : video.current?.pause()), pause: () => video.current?.pause(), rate: (r) => setPrefs({ speed: r }), mute: () => mute(!muted), volume: (v) => [video.current, audio.current].forEach((el) => el && (el.volume = Math.max(0, Math.min(1, v)))), full: () => full() })), [choice.kind, short, muted]); // eslint-disable-line react-hooks/exhaustive-deps
  // The speed, kept from one video to the next.
  useEffect(() => {
    if (video.current && !short) video.current.playbackRate = prefs.speed;
  }, [prefs.speed, short]);
  // The sleep timer: so many minutes, and the video stops.
  useEffect(() => {
    if (typeof sleep !== 'number') return;
    const t = window.setTimeout(() => {
      video.current?.pause();
      setSleep(null);
      toast('The sleep timer stopped the video', 'info');
    }, sleep - Date.now());
    return () => clearTimeout(t);
  }, [sleep]);
  // The leveller follows its switch, on whichever element carries the sound.
  useEffect(() => {
    const el = choice.kind === 'picture' ? audio.current : video.current;
    if (!el || short || choice.kind === 'embed') return;
    if (prefs.level || levelled.current) {
      const apply = () => {
        if (level(el, prefs.level)) levelled.current = true;
      };
      if (el.readyState >= 1) apply();
      else el.addEventListener('loadedmetadata', apply, { once: true });
      return () => el.removeEventListener('loadedmetadata', apply);
    }
  }, [prefs.level, choice, readable, short]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = video.current;
    const a = audio.current;
    if (!v || choice.kind === 'embed') return;
    let gone = false;
    let teardown = () => {};
    const resume = () => {
      if (at.current > 1 && (!v.duration || at.current < v.duration - 5)) v.currentTime = at.current;
    };
    v.addEventListener('loadedmetadata', resume, { once: true });
    const failed = () => {
      if (gone) return;
      // Asking to read the video is what broke it: back to how it was, without 360° or the leveller.
      if (readable && !levelled.current) {
        setWant360(false);
        setVr((m) => (m ? 'cinema' : m));
        if (prefs.level) setPrefs({ level: false });
        return toast('The server this video comes from doesn’t let a page read it, so 360° and volume levelling can’t be done here', 'info');
      }
      setFell(true);
      setChoice({ kind: 'embed' });
    };
    v.addEventListener('error', failed);
    for (const el of [v, a]) {
      if (!el) continue;
      if (readable) el.crossOrigin = 'anonymous';
      else el.removeAttribute('crossorigin');
    }
    const speed = () => !short && (v.playbackRate = tube.get().prefs.speed);
    v.addEventListener('loadedmetadata', speed);
    const sound = track?.url || s.sound?.url || '';

    if (choice.kind === 'auto' && s.hls) {
      const src = s.hls;
      if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = src;
      else
        void import('hls.js').then(({ default: Hls }) => {
          if (gone) return;
          if (!Hls.isSupported()) return failed();
          const hls = new Hls({ maxBufferLength: 30 });
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (data.fatal) {
              hls.destroy();
              failed();
            }
          });
          hls.loadSource(src);
          hls.attachMedia(v);
          teardown = () => hls.destroy();
        }, failed);
    } else if (choice.kind === 'whole') v.src = choice.r.url;
    else if (choice.kind === 'sound' && sound) v.src = sound;
    else if (choice.kind === 'picture' && a && sound) {
      v.src = choice.r.url;
      a.src = sound;
      a.volume = volume;
      a.muted = muted;
      const follow = () => {
        if (Math.abs(a.currentTime - v.currentTime) > 0.25) a.currentTime = v.currentTime;
      };
      const play = () => {
        follow();
        a.playbackRate = v.playbackRate;
        void a.play().catch(() => {});
      };
      const hold = () => a.pause();
      const rate = () => (a.playbackRate = v.playbackRate);
      const on: [string, () => void][] = [
        ['playing', play],
        ['pause', hold],
        ['waiting', hold],
        ['seeking', hold],
        ['seeked', () => (follow(), !v.paused && play())],
        ['ended', hold],
        ['ratechange', rate],
      ];
      on.forEach(([e, f]) => v.addEventListener(e, f));
      a.addEventListener('error', failed);
      const tick = window.setInterval(() => !v.paused && follow(), 2000);
      teardown = () => {
        on.forEach(([e, f]) => v.removeEventListener(e, f));
        a.removeEventListener('error', failed);
        clearInterval(tick);
        a.pause();
        a.removeAttribute('src');
        a.load();
      };
    }
    void v.play().catch(() => {});
    return () => {
      gone = true;
      at.current = v.currentTime || at.current;
      v.removeEventListener('loadedmetadata', resume);
      v.removeEventListener('loadedmetadata', speed);
      v.removeEventListener('error', failed);
      teardown();
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, [choice, s, track, readable]); // eslint-disable-line react-hooks/exhaustive-deps

  const started = () => {
    setPaused(false);
    if (engine.getState().playing) engine.pause();
    if (!line.current) line.current = remember(mine());
    hub.emit('tube:play', { id: s.id, title: s.title, channel: s.channel });
  };
  const ticked = () => {
    const v = video.current;
    if (!v || v.paused) return;
    const t = v.currentTime;
    const d = t - acc.current.last;
    // Only time that went by while playing counts: a jump along the bar doesn't.
    if (acc.current.last >= 0 && d > 0 && d < 2) acc.current.secs += d / (v.playbackRate || 1);
    acc.current.last = t;
    acc.current.dur = v.duration || 0;
    if (Math.floor(t) !== Math.floor(t - d)) hub.emit('tube:time', { id: s.id, t, d: acc.current.dur });
    if (Math.abs(t - pos.t) > 0.24 || pos.d !== acc.current.dur) setPos({ t, d: acc.current.dur });
    // A–B repeat: from B back to A.
    const { a, b } = abRef.current;
    if (a !== null && b !== null && t >= b) return void (v.currentTime = a);
    const mark = marks.current.find((m) => t >= m.from && t < m.to - 0.4);
    if (mark) {
      v.currentTime = mark.to;
      skippedPart(mark.to - mark.from);
      toast(`Skipped ${mark.what} (${fmtTime(mark.to - mark.from)})`, 'info', 2600);
    }
  };
  const mute = (m: boolean) => {
    setMuted(m);
    if (video.current) video.current.muted = m;
    if (audio.current) audio.current.muted = m;
  };

  if (short)
    return (
      <>
        {choice.kind === 'embed' ? (
          <Veiled id={s.id} title={s.title} short />
        ) : (
          <>
            <video ref={video} playsInline loop poster={s.thumb || undefined} onPlay={started} onPause={() => setPaused(true)} onTimeUpdate={ticked} onClick={() => (video.current?.paused ? void video.current.play().catch(() => {}) : video.current?.pause())} aria-label={s.title} />
            <audio ref={audio} preload="auto" loop />
            {paused && (
              <span className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
                <span className="grid h-16 w-16 place-items-center rounded-full bg-black/50 text-white">
                  <Play className="h-7 w-7 translate-x-[2px]" fill="currentColor" strokeWidth={0} />
                </span>
              </span>
            )}
            <button onClick={() => mute(!muted)} aria-label={muted ? 'Turn the sound on' : 'Mute'} aria-pressed={muted} className="absolute left-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-black/45 text-white backdrop-blur">
              {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
          </>
        )}
      </>
    );

  const pick = (c: Choice) => {
    setFell(false);
    // A file with its own sound in it can't carry a dub: the dub goes when one is chosen.
    if (c.kind === 'auto' || c.kind === 'whole' || c.kind === 'embed') setTrack(null);
    setChoice(c);
  };
  const dub = (t: AudioTrack | null) => {
    setTrack(t);
    if (t && choice.kind !== 'picture' && choice.kind !== 'sound') {
      const r = pictureAt(s, cap(pref));
      if (r) setChoice({ kind: 'picture', r });
    }
    toast(t ? `Sound: ${t.name}. This is the video’s own ${t.kind === 'dubbed' ? 'dubbed' : 'described'} track.` : 'Sound: the original', 'ok');
  };
  const full = () => {
    const el = box.current;
    const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {});
    if (el?.requestFullscreen) void el.requestFullscreen().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})).catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.();
  };
  const popup = () => {
    const v = video.current;
    if (!v) return;
    if (document.pictureInPictureElement) return void document.exitPictureInPicture().catch(() => {});
    v.requestPictureInPicture().catch(() => toast('This browser wouldn’t open the pop-up player', 'error'));
  };
  const enterVr = (m: VrMode) => {
    if (m === '360') setWant360(true);
    setVr(m);
  };
  const fps = ('r' in choice && choice.r.fps) || 30;
  /** One frame on or back: the video stops, and moves by the length of a frame. */
  const frame = (dir: 1 | -1) => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, v.currentTime + dir / fps);
    setPos({ t: v.currentTime, d: v.duration || 0 });
  };
  const speedBy = (d: number) => setPrefs({ speed: Math.round(Math.max(0.25, Math.min(3, prefs.speed + d)) * 20) / 20 });
  const ended = () => {
    if (sleepRef.current === 'end') return (setSleep(null), toast('The sleep timer stopped here', 'info'));
    hub.emit('tube:end', { id: s.id });
    onEnded?.();
  };
  const seekTo = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = video.current;
    if (v && pos.d) v.currentTime = Math.max(0, Math.min(pos.d - 0.2, ((e.clientX - r.left) / r.width) * pos.d));
  };
  const markAb = () => {
    const t = video.current?.currentTime ?? 0;
    if (ab.a === null) return (setAb({ a: t, b: null }), toast(`A is at ${fmtTime(t)}. Press again at the end of the part to repeat.`, 'info'));
    if (ab.b === null) return t > ab.a + 1 ? (setAb({ a: ab.a, b: t }), toast(`Repeating ${fmtTime(ab.a)} to ${fmtTime(t)}`, 'ok')) : toast('B has to be after A', 'info');
    setAb({ a: null, b: null });
    toast('A–B repeat is off', 'info');
  };

  const options: { label: string; choice: Choice }[] = [
    ...(s.hls ? [{ label: 'Auto (adaptive)', choice: { kind: 'auto' } as Choice }] : []),
    ...s.picture.map((r) => ({ label: `${r.label}${r.height >= 2160 ? ' · 4K' : ''}`, choice: { kind: 'picture', r } as Choice })),
    ...s.whole.map((r) => ({ label: `${r.label} · one file`, choice: { kind: 'whole', r } as Choice })),
    { label: 'The embedded player', choice: { kind: 'embed' } },
  ];
  const label = choice.kind === 'auto' ? 'Auto' : choice.kind === 'embed' ? 'Embedded' : choice.kind === 'sound' ? 'Sound only' : choice.r.label;
  const hasFiles = !!(s.hls || s.whole.length || s.picture.length);
  // No files, or they wouldn't play: the veiled player has the whole of it.
  if (choice.kind === 'embed') return <Veiled id={s.id} title={s.title} start={start} tools={tools} handle={handle} marks={noteMarks} onEnded={onEnded} hasFiles={hasFiles && !fell} onFiles={() => pick(first(s, false, pref))} />;
  const best = s.picture[0]?.height || s.whole[0]?.height || 0;
  const mineNow = true;
  const pill = 'glass-soft flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-bold transition hover:bg-white/[0.14] disabled:opacity-40';
  const on = '!bg-fg !text-ink';

  const small = 'grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:bg-white/[0.14] disabled:opacity-40';
  const left = typeof sleep === 'number' ? Math.max(1, Math.round((sleep - Date.now()) / 60000)) : 0;
  return (
    <div>
      <div
        ref={box}
        className="tube-player"
        data-kind={choice.kind}
        onDoubleClick={mineNow ? full : undefined}
        onPointerMove={(e) => {
          if (zoom <= 1) return;
          const r = e.currentTarget.getBoundingClientRect();
          setOrigin(`${Math.round(((e.clientX - r.left) / r.width) * 100)}% ${Math.round(((e.clientY - r.top) / r.height) * 100)}%`);
        }}
      >
        {(
          <>
            <video ref={video} controls playsInline poster={s.thumb || undefined} onPlay={started} onTimeUpdate={ticked} onEnded={ended} aria-label={s.title} style={zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: origin } : undefined} />
            <audio ref={audio} preload="auto" />
            {choice.kind === 'sound' && <span className="tube-listen">Sound only: the picture isn’t being fetched</span>}
          </>
        )}
      </div>
      {prefs.showProgress && mineNow && (
        <div className="tube-line" role="slider" tabIndex={0} aria-label="Where the video is" aria-valuemin={0} aria-valuemax={Math.round(pos.d)} aria-valuenow={Math.round(pos.t)} aria-valuetext={`${fmtTime(pos.t)} of ${fmtTime(pos.d)}`} onClick={seekTo} onKeyDown={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && video.current && (video.current.currentTime += e.key === 'ArrowRight' ? 5 : -5)}>
          {pos.d > 0 && marks.current.map((m) => <i key={m.from} className="tube-line-skip" title={`Skipped: ${m.what}`} style={{ left: `${(m.from / pos.d) * 100}%`, width: `${((m.to - m.from) / pos.d) * 100}%` }} />)}
          <b style={{ width: `${pos.d ? (pos.t / pos.d) * 100 : 0}%` }} />
          {pos.d > 0 && (noteMarks || []).map((t) => <i key={t} className="tube-line-note" style={{ left: `${(t / pos.d) * 100}%` }} />)}
        </div>
      )}
      {vr && video.current && mineNow && <TubeVr video={video.current} mode={vr} readable={readable} onMode={enterVr} onExit={() => setVr(null)} />}
      {tools && (
        <div className="tube-tools" role="toolbar" aria-label="Player">
          <div className="flex flex-wrap items-center gap-2">
            <Menu label={`Quality: ${label}`} align="left" triggerClass={pill} items={options.map((o) => ({ label: o.label, checked: sameChoice(choice, o.choice), onSelect: () => pick(o.choice) }))}>
              Quality · {label}
              {best >= 2160 && <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white">4K</span>}
            </Menu>
            {s.dubs.length > 0 && mineNow && (
              <Menu
                label={`Sound: ${track ? track.name : 'the original'}`}
                align="left"
                triggerClass={`${pill} ${track ? on : ''}`}
                items={[{ label: 'Original', checked: !track, onSelect: () => dub(null) }, ...s.dubs.map((d) => ({ label: `${d.name}${d.kind === 'descriptive' ? ' · described' : /dub/i.test(d.name) ? '' : ' · dubbed'}`, checked: track?.id === d.id, onSelect: () => dub(d) }))]}
              >
                <Languages className="h-4 w-4" /> {track ? track.name : 'Dub'}
              </Menu>
            )}
            {mineNow && s.sound && (
              <button onClick={() => pick(choice.kind === 'sound' ? first(s, false, pref) : { kind: 'sound' })} aria-pressed={choice.kind === 'sound'} className={`${pill} ${choice.kind === 'sound' ? on : ''}`} title="The sound alone: the picture isn’t fetched at all, which is most of a video’s data">
                <Headphones className="h-4 w-4" /> Audio only
              </button>
            )}
            {mineNow && (
              <>
                <button onClick={full} className={pill} title="Full screen (or double-click the video)">
                  <Maximize className="h-4 w-4" /> Full screen
                </button>
                {choice.kind !== 'sound' && (
                  <button onClick={() => enterVr('cinema')} className={pill} title="VR mode: the video on a screen in a dark room, or all the way round for a 360° video">
                    <Glasses className="h-4 w-4" /> VR
                  </button>
                )}
                {document.pictureInPictureEnabled && choice.kind !== 'sound' && (
                  <button onClick={popup} className={pill} title="A small player that floats over other things">
                    <PictureInPicture2 className="h-4 w-4" /> Pop-up
                  </button>
                )}
              </>
            )}
          </div>
          {mineNow && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="glass-soft flex h-10 shrink-0 items-center rounded-full" role="group" aria-label="Speed">
                <button onClick={() => speedBy(-0.05)} disabled={prefs.speed <= 0.25} aria-label="Slower by 0.05" className={small}>
                  <Minus className="h-4 w-4" />
                </button>
                <button onClick={() => setPrefs({ speed: 1 })} className="w-14 text-center font-mono text-[13px] font-bold" aria-label={`Speed ${prefs.speed.toFixed(2)}. Press for normal speed`} data-speed={prefs.speed.toFixed(2)}>
                  {prefs.speed.toFixed(2)}×
                </button>
                <button onClick={() => speedBy(0.05)} disabled={prefs.speed >= 3} aria-label="Faster by 0.05" className={small}>
                  <Plus className="h-4 w-4" />
                </button>
              </span>
              {choice.kind !== 'sound' && (
                <span className="glass-soft flex h-10 shrink-0 items-center rounded-full" role="group" aria-label="Frame by frame">
                  <button onClick={() => frame(-1)} aria-label="Back one frame" className={small}>
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-0.5 text-[12px] font-bold text-dim">Frame</span>
                  <button onClick={() => frame(1)} aria-label="On one frame" className={small}>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </span>
              )}
              <button onClick={markAb} aria-pressed={ab.b !== null} className={`${pill} ${ab.b !== null ? on : ab.a !== null ? '!bg-accent !text-white' : ''}`} title="Repeat a part: press at its start, then at its end">
                <Repeat className="h-4 w-4" /> {ab.a === null ? 'A–B' : ab.b === null ? `A ${fmtTime(ab.a)} · set B` : `${fmtTime(ab.a)}–${fmtTime(ab.b)}`}
              </button>
              {choice.kind !== 'sound' && (
                <label className="glass-soft flex h-10 w-40 shrink-0 items-center gap-2 rounded-full px-3" title="Zoom into the picture: it follows the pointer">
                  <ZoomIn className="h-4 w-4 shrink-0 text-dim" aria-hidden />
                  <input type="range" className="bar thumb min-w-0 flex-1" aria-label="Zoom" min={1} max={3} step={0.05} value={zoom} style={{ ['--fill' as string]: `${((zoom - 1) / 2) * 100}%` }} onChange={(e) => setZoom(Number(e.target.value))} onDoubleClick={() => setZoom(1)} />
                </label>
              )}
              <Menu
                label={sleep ? `Sleep timer: ${sleep === 'end' ? 'at the end of this video' : `${left} minutes left`}` : 'Sleep timer'}
                align="left"
                triggerClass={`${pill} ${sleep ? on : ''}`}
                items={[{ label: 'Off', checked: !sleep, onSelect: () => setSleep(null) }, ...SLEEP.map(([m, name]) => ({ label: name, checked: sleep === 'end' && m === 'end', onSelect: () => (setSleep(m === 'end' ? 'end' : Date.now() + m * 60000), toast(m === 'end' ? 'The video will stop when it ends, and nothing will follow it' : `The video will stop in ${m} minutes`, 'ok')) }))]}
              >
                <Moon className="h-4 w-4" /> {sleep ? (sleep === 'end' ? 'At the end' : `${left} min`) : 'Sleep'}
              </Menu>
              <button onClick={() => setPrefs({ level: !prefs.level })} aria-pressed={prefs.level} className={`${pill} ${prefs.level ? on : ''}`} title="Even out the loudness, so a quiet video and a loud one come out nearer each other">
                <Volume2 className="h-4 w-4" /> Level volume
              </button>
              {choice.kind === 'picture' && (
                <label className="flex h-10 w-36 shrink-0 items-center gap-2.5" title="At this quality the sound is a separate stream, so it has its own volume">
                  <Volume2 className="h-4 w-4 shrink-0 text-dim" aria-hidden />
                  <input
                    type="range"
                    className="bar thumb min-w-0 flex-1"
                    aria-label="Volume"
                    min={0}
                    max={1}
                    step={0.02}
                    value={volume}
                    style={{ ['--fill' as string]: `${volume * 100}%` }}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setVolume(n);
                      if (audio.current) audio.current.volume = n;
                    }}
                  />
                </label>
              )}
            </div>
          )}
          <p className="mt-2 text-[12px] text-faint">{choice.kind === 'sound' ? 'Only the sound is being fetched. It carries on with the screen off where the browser allows it.' : 'Speed is kept for the next video. Double-click the zoom to put it back.'}</p>
        </div>
      )}
      {track && (
        <p className="mt-2 text-[12px] text-faint" role="status" data-player-says>
          Playing with the {track.name} sound track.
        </p>
      )}
    </div>
  );
}
