import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FastForward, Pause, Play, Rewind } from 'lucide-react';
import Fluid from '../components/Fluid';
import { activeIndex, type Lyrics } from './lyrics';
import { getLyrics } from './trackinfo';
import { engine, useEngine } from './engine';
import { toast } from './store';
import { fmtTime, sizedThumb, type Track } from './types';

/* eslint-disable react-refresh/only-export-components */

/**
 * The mini player: a small window of its own that stays on top of every tab and every other app, with the cover, the
 * sound waves, the line being sung and the buttons. It uses the browser's Document Picture-in-Picture, which Chrome,
 * Edge and other Chromium browsers have on a computer; Firefox, Safari and phones don't.
 */
interface PipApi {
  requestWindow(o: { width: number; height: number }): Promise<Window>;
  window: Window | null;
}
const pipApi = (): PipApi | null => (window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture || null;
export const pipSupported = () => !!pipApi();

/** Heights for a row of bars, the same every time for the same song (made from its id, not from its sound). */
function barsOf(id: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return Array.from({ length: n }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    return 0.25 + 0.75 * (((h >>> 8) & 255) / 255);
  });
}

/** The line being sung, read from the song's lyrics. `win` is the window whose clock ticks it. */
function useSungLines(track: Track | null, win: Window): { now: string; synced: boolean } {
  const [ly, setLy] = useState<Lyrics | null>(null);
  const [at, setAt] = useState(-1);
  const id = track?.videoId;
  useEffect(() => {
    setLy(null);
    setAt(-1);
    if (!track) return;
    let alive = true;
    getLyrics(track).then((l) => alive && setLy(l), () => {});
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ly?.synced) return;
    const tick = win.setInterval(() => setAt(activeIndex(ly.lines, engine.now())), 150);
    return () => win.clearInterval(tick);
  }, [ly, win]);
  const line = ly?.synced ? ly.lines[at] : null;
  return { now: line?.kind === 'line' ? line.text : '', synced: !!ly?.synced };
}

function PipPlayer({ win }: { win: Window }) {
  const track = useEngine((s) => s.current);
  const playing = useEngine((s) => s.playing);
  const duration = useEngine((s) => s.duration) || track?.duration || 0;
  const [pos, setPos] = useState(() => engine.now());
  const lines = useSungLines(track, win);
  // This window keeps its own time: the page it came from is slowed down by the browser while it is out of sight.
  useEffect(() => {
    const id = win.setInterval(() => {
      setPos(engine.now());
      // The cover's colours live on the main page: carry them over.
      const from = getComputedStyle(document.documentElement);
      for (const v of ['--art-1', '--art-2', '--art-3']) win.document.documentElement.style.setProperty(v, from.getPropertyValue(v));
    }, 250);
    return () => win.clearInterval(id);
  }, [win]);
  if (!track)
    return (
      <div className="grid h-full place-items-center p-6 text-center text-sm font-semibold text-white/60">Nothing is playing. Start a song in Plee Music and it shows here.</div>
    );
  const bars = barsOf(track.videoId, 28);
  const btn = 'grid h-11 w-11 place-items-center rounded-full text-white transition hover:bg-white/15 active:scale-90';
  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <div className="np-backdrop" aria-hidden>
        <Fluid src={track.thumb} />
      </div>
      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-2.5 p-3.5">
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-black/30">
          {track.thumb && <img referrerPolicy="no-referrer" src={sizedThumb(track.thumb, 500)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          <div className="pip-bars absolute inset-x-2 bottom-2" aria-hidden data-paused={!playing}>
            {bars.map((h, i) => (
              <i key={i} style={{ ['--h' as string]: h, animationDelay: `${-(i * 0.083) % 0.6}s`, animationDuration: `${0.45 + (i % 4) * 0.09}s` }} />
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-extrabold leading-tight">{track.title}</p>
          <p className="truncate text-[13px] leading-tight text-white/65">{track.artist}</p>
        </div>
        <p className="line-clamp-2 min-h-[2.5em] text-[14px] font-bold leading-snug" aria-live="polite">
          {lines.now || <span className="text-white/40">{lines.synced ? '♪' : 'No timed lyrics for this song'}</span>}
        </p>
        <div>
          <span className="block h-1 overflow-hidden rounded-full bg-white/20">
            <span className="block h-full rounded-full bg-white" style={{ width: `${duration ? Math.min(100, (pos / duration) * 100) : 0}%` }} />
          </span>
          <span className="mt-1 flex justify-between font-mono text-[11px] text-white/60">
            <span>{fmtTime(pos)}</span>
            <span>-{fmtTime(Math.max(0, duration - pos))}</span>
          </span>
        </div>
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => engine.prev()} aria-label="Previous" className={btn}>
            <Rewind className="h-6 w-6" fill="currentColor" strokeWidth={0} />
          </button>
          <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className={`${btn} !h-12 !w-12 bg-white !text-black hover:!bg-white/85`}>
            {playing ? <Pause className="h-6 w-6" fill="currentColor" strokeWidth={0} /> : <Play className="h-6 w-6 translate-x-px" fill="currentColor" strokeWidth={0} />}
          </button>
          <button onClick={() => engine.next()} aria-label="Next" className={btn}>
            <FastForward className="h-6 w-6" fill="currentColor" strokeWidth={0} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Open the mini player (or bring the one that is open to the front). Must be called from a click. */
export async function openPip() {
  const api = pipApi();
  if (!api) return toast('This browser has no floating window for pages. The mini player works in Chrome, Edge and other Chromium browsers on a computer.', 'error', 7000);
  if (api.window) return api.window.focus();
  let win: Window;
  try {
    win = await api.requestWindow({ width: 340, height: 520 });
  } catch (err) {
    return toast(`The mini player couldn’t be opened: ${(err as Error).message}`, 'error');
  }
  const doc = win.document;
  doc.title = 'Plee Music';
  // The app's stylesheets, copied in: the window is a page of its own and starts with none.
  for (const sheet of [...document.styleSheets]) {
    try {
      const style = doc.createElement('style');
      style.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n');
      doc.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        doc.head.appendChild(link);
      }
    }
  }
  for (const [k, v] of Object.entries(document.documentElement.dataset)) if (v != null) doc.documentElement.dataset[k] = v;
  doc.documentElement.dataset.theme = 'dark';
  doc.body.className = 'dark-scope';
  doc.body.style.cssText = 'margin:0;height:100vh;background:#000;color:#fff;overflow:hidden';
  const mount = doc.createElement('div');
  mount.style.height = '100%';
  doc.body.appendChild(mount);
  const root = createRoot(mount);
  root.render(<PipPlayer win={win} />);
  win.addEventListener('pagehide', () => {
    root.unmount();
  });
}
