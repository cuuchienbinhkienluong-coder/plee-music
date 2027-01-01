/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from 'react';
import { FastForward, Minimize2, Maximize2, Pause, Play, Rewind, X } from 'lucide-react';
import { api, qs } from '../lib/api';
import { engine } from '../lib/engine';
import { activeIndex, type Lyrics } from '../lib/lyrics';
import { ui, useStore } from '../lib/store';
import { getLyrics } from '../lib/trackinfo';
import { fmtTime, sizedThumb, type Track } from '../lib/types';
import { loadYT } from '../lib/yt';
import WordLine from './WordLine';
import { Spinner } from './ui';

/**
 * Watching a song's music video, laid out as Apple Music lays one out: the video across the whole screen, on its
 * side when the phone is held upright; the song's cover and name in the top corner; back, play and forward in the
 * middle; the line being sung at the bottom left; the bar and the two times along the bottom.
 *
 * The video is YouTube's, in YouTube's own player (the official video where YouTube Music marks one). The song
 * that was playing waits while the video is watched and carries on when it is closed. The lyrics are the song's:
 * they come up word by word as they are sung, and are shown only when the video is the same length as the song, since a video with a story added runs to
 * other times.
 *
 * The ways out: the Exit button, which is always on the screen; a swipe down (on the screen, or on the video when it
 * lies on its side); the Escape key; and the browser's or the
 * phone's own Back.
 */
interface Video {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  official: boolean;
}
interface YTP {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allow: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
}

export const watchVideo = (track: Track) => ui.set({ mv: { track } });

export default function MusicVideo() {
  const mv = useStore(ui, (s) => s.mv);
  if (!mv) return null;
  return <Viewer key={mv.track.videoId} track={mv.track} />;
}

function Viewer({ track }: { track: Track }) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTP | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [problem, setProblem] = useState('');
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [idle, setIdle] = useState(false);
  const [upright, setUpright] = useState(false);
  const [ly, setLy] = useState<Lyrics | null>(null);
  const resume = useRef(false);
  const timer = useRef(0);
  const swipe = useRef<{ x: number; y: number; far: boolean } | null>(null);

  const wake = () => {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), 3200);
  };
  const isPlaying = useRef(false);
  const heard = useRef({ t: 0, when: 0 });
  /** Where the video is right now, to the frame: what YouTube last said, carried on while it plays. */
  const clock = () => heard.current.t + (isPlaying.current ? Math.min(0.6, (performance.now() - heard.current.when) / 1000) : 0);
  const toggle = () => {
    const p = player.current;
    if (!p) return;
    if (isPlaying.current) p.pauseVideo();
    else p.playVideo();
    wake();
  };
  const gone = useRef(false);
  const pushed = useRef(false);
  const close = (byBack = false) => {
    if (gone.current) return;
    gone.current = true;
    // The step that was put in the browser's history for the video is taken out again (unless Back is what closed it).
    if (pushed.current && !byBack) {
      pushed.current = false;
      history.back();
    }
    try {
      player.current?.destroy();
    } catch {
      /* already gone */
    }
    player.current = null;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
    ui.set({ mv: null });
    // The song that was playing carries on.
    if (resume.current && !engine.getState().playing) engine.toggle();
  };

  // The song waits; the video is found; YouTube's player is made for it.
  useEffect(() => {
    let alive = true;
    resume.current = engine.getState().playing;
    if (resume.current) engine.pause();
    wake();
    void getLyrics(track).then((l) => alive && setLy(l), () => {});
    // The whole screen, turned on its side where the phone allows (Android does; an iPhone doesn't, and the picture is turned instead).
    void root.current
      ?.requestFullscreen?.()
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape'))
      .catch(() => {});
    void (async () => {
      try {
        const r = await api<{ found: boolean; video?: Video }>(`/api/yt?${qs({ action: 'mv', title: track.title, artist: track.artist, duration: track.duration || undefined })}`);
        if (!alive) return;
        if (!r.found || !r.video) return setProblem('No music video was found for this song.');
        setVideo(r.video);
        const YT = await loadYT();
        if (!alive || !host.current) return;
        const el = document.createElement('div');
        host.current.appendChild(el);
        player.current = new YT.Player(el, {
          videoId: r.video.videoId,
          width: '100%',
          height: '100%',
          playerVars: { autoplay: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1, fs: 0, disablekb: 1, iv_load_policy: 3 },
          events: {
            onReady: () => {
              if (!alive) return;
              setReady(true);
              player.current?.playVideo();
            },
            onStateChange: (e: { data: number }) => {
              if (!alive) return;
              isPlaying.current = e.data === 1;
              setPlaying(e.data === 1);
              if (e.data === 1 || e.data === 2) wake();
            },
            onError: () => alive && setProblem('YouTube won’t play this video here. Its owner may not allow it outside youtube.com.'),
          },
        }) as unknown as YTP;
      } catch (err) {
        if (alive) setProblem(`The video couldn’t be opened: ${(err as Error).message}`);
      }
    })();
    const poll = window.setInterval(() => {
      const p = player.current;
      if (!p?.getCurrentTime) return;
      const at = p.getCurrentTime() || 0;
      // (YouTube says where the video is a few times a second; between those, the time is carried on by the clock.)
      if (at !== heard.current.t) heard.current = { t: at, when: performance.now() };
      setT(at);
      setDur(p.getDuration() || 0);
    }, 250);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      } else if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey, true);
    // Back (the browser's, or the phone's own button) leaves the video, not the page under it.
    history.pushState({ ...(history.state || {}), mv: true }, '');
    pushed.current = true;
    const onBack = () => {
      pushed.current = false;
      close(true);
    };
    window.addEventListener('popstate', onBack);
    return () => {
      alive = false;
      window.removeEventListener('popstate', onBack);
      clearInterval(poll);
      clearTimeout(timer.current);
      window.removeEventListener('keydown', onKey, true);
      try {
        player.current?.destroy();
      } catch {
        /* already gone */
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const jump = (by: number) => {
    const p = player.current;
    if (!p) return;
    p.seekTo(Math.max(0, Math.min((p.getDuration() || 0) - 1, (p.getCurrentTime() || 0) + by)), true);
    wake();
  };

  // The song's lyrics fit the video only when the two are the same length.
  const fits = !!ly?.synced && !!dur && !!track.duration && Math.abs(dur - track.duration) <= 4;
  const i = fits ? activeIndex(ly!.lines, t) : -1;
  const now = fits ? ly!.lines[i] : undefined;
  const next = fits ? ly!.lines.slice(Math.max(0, i + 1)).filter((l) => l.kind === 'line').slice(0, 2) : [];
  const done = now?.kind === 'line' && now.end > now.t ? Math.min(1, Math.max(0, (t - now.t) / (now.end - now.t))) : 0;
  const hidden = idle && playing;
  const named = playing && t > 4;
  const round = 'grid h-10 w-10 place-items-center rounded-full bg-white/20 text-white backdrop-blur transition hover:bg-white/30';

  return (
    <div
      ref={root}
      className="mv-root"
      data-upright={upright}
      role="dialog"
      aria-modal="true"
      aria-label={`Music video: ${track.title}`}
      // A swipe down leaves the video, wherever on it the finger starts and ends (but not on the bar, which is dragged).
      onPointerDown={(e) => (swipe.current = (e.target as HTMLElement).closest('input') ? null : { x: e.clientX, y: e.clientY, far: false })}
      onPointerUp={(e) => {
        const s = swipe.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        s.far = Math.abs(dy) > 12 || Math.abs(dx) > 12;
        // On a phone held upright the video lies on its side, so "down" for the video is leftwards on the screen: both count.
        const onSide = !upright && window.innerHeight > window.innerWidth;
        if ((dy > 90 && Math.abs(dx) < 90) || (onSide && dx < -90 && Math.abs(dy) < 90)) close();
      }}
    >
      <div className="mv-stage" onPointerMove={wake} onPointerDown={wake}>
        <div ref={host} className="mv-video" />
        {/* A veil over the video: taps go to these controls, not to YouTube's. A swipe down on it leaves the video. */}
        <div
          className="mv-veil"
          data-dim={!hidden}
          onClick={() => {
            // (A swipe isn't a tap.)
            if (swipe.current?.far) return;
            if (hidden) wake();
            else setIdle(true);
          }}
        />
        {!ready && !problem && (
          <div className="absolute inset-0 grid place-items-center" role="status" aria-label="Finding the music video">
            <Spinner className="h-9 w-9" />
          </div>
        )}
        {problem && (
          <div className="absolute inset-0 grid place-items-center p-8 text-center">
            <div>
              <p role="alert" className="max-w-sm text-[15px] font-semibold leading-snug">
                {problem}
              </p>
              <button onClick={() => close()} className="mt-4 h-11 rounded-full bg-white px-5 text-sm font-extrabold text-black">
                Back to the song
              </button>
            </div>
          </div>
        )}
        <div className="mv-ui" data-hidden={hidden}>
          <div className="mv-top">
            {/* YouTube writes the video's own title across the top while it starts and while it is paused: the song's name waits until that is gone. */}
            {track.thumb && <img src={sizedThumb(track.thumb, 160)} alt="" referrerPolicy="no-referrer" className={`h-11 w-11 shrink-0 rounded-lg object-cover shadow-lg transition-opacity duration-500 ${named ? '' : 'opacity-0'}`} />}
            <div className={`min-w-0 flex-1 transition-opacity duration-500 ${named ? '' : 'opacity-0'}`}>
              <p className="truncate text-[15px] font-bold leading-tight">{track.title}</p>
              <p className="truncate text-[13px] leading-tight text-white/75">
                {track.artist}
                {video && !video.official ? ' · not marked as the official video' : ''}
              </p>
            </div>
            <button onClick={() => setUpright(!upright)} aria-label={upright ? 'Turn the video on its side to fill the screen' : 'Stand the video upright'} aria-pressed={upright} className={`${round} mv-turn`}>
              {upright ? <Maximize2 className="h-[18px] w-[18px]" /> : <Minimize2 className="h-[18px] w-[18px]" />}
            </button>
          </div>
          {ready && !problem && (
            <div className="mv-mid">
              <button onClick={() => jump(-10)} aria-label="Back 10 seconds" className="grid h-14 w-14 place-items-center rounded-full transition active:scale-90">
                <Rewind className="h-8 w-8" fill="currentColor" strokeWidth={0} />
              </button>
              <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full bg-black/35 backdrop-blur transition active:scale-90">
                {playing ? <Pause className="h-9 w-9" fill="currentColor" strokeWidth={0} /> : <Play className="h-9 w-9 translate-x-[2px]" fill="currentColor" strokeWidth={0} />}
              </button>
              <button onClick={() => jump(10)} aria-label="Forward 10 seconds" className="grid h-14 w-14 place-items-center rounded-full transition active:scale-90">
                <FastForward className="h-8 w-8" fill="currentColor" strokeWidth={0} />
              </button>
            </div>
          )}
          {ready && !problem && (
            <div className="mv-bottom">
              <input
                type="range"
                className="bar thumb"
                min={0}
                max={Math.max(1, Math.floor(dur))}
                step={1}
                value={Math.min(Math.floor(t), Math.max(1, Math.floor(dur)))}
                style={{ ['--fill' as string]: `${dur ? (t / dur) * 100 : 0}%` }}
                onChange={(e) => {
                  player.current?.seekTo(Number(e.target.value), true);
                  setT(Number(e.target.value));
                  wake();
                }}
                aria-label="Where the video is"
                aria-valuetext={`${fmtTime(t)} of ${fmtTime(dur)}`}
              />
              <div className="mt-1 flex justify-between font-mono text-[12px] font-bold">
                <span>{fmtTime(t)}</span>
                <span>{fmtTime(dur)}</span>
              </div>
            </div>
          )}
        </div>
        {/* The way out stays on the screen when the other controls go. */}
        <button onClick={() => close()} aria-label="Exit the video" className="mv-exit" data-dim={hidden}>
          <X className="h-[18px] w-[18px]" /> Exit
        </button>
        {/* The lyrics stay when the controls go. */}
        {fits && !problem && (now?.kind === 'line' || next.length > 0) && (
          <div className="mv-lyrics" data-up={!hidden} aria-live="off">
            {now?.kind === 'line' && (
              <>
                <span className="mv-line-bar">
                  <i style={{ width: `${done * 100}%` }} />
                </span>
                {now.words.length ? <WordLine key={now.t} line={now} clock={clock} className="mv-line" /> : <p className="mv-line">{now.text}</p>}
              </>
            )}
            {next.slice(0, now?.kind === 'line' ? 1 : 2).map((l) => (
              <p key={l.t} className="mv-next">
                {l.text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
