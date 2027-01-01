import { useEffect, useState } from 'react';
import { Activity, Gauge, Moon } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { device } from '../lib/device';
import { sourceInfo, sourceOf } from '../lib/sources';
import { settings, useStore } from '../lib/store';
import { peekInfo } from '../lib/trackinfo';
import { fmtTime } from '../lib/types';

const SLEEP: [number | 'track', string][] = [
  [15, '15 min'],
  [30, '30 min'],
  [45, '45 min'],
  [60, '1 hour'],
  ['track', 'End of song'],
];

const sizes = new Map<string, Promise<number | null>>();
/** The file's size, when its host lets a page ask (used to work out the average bitrate). */
function sizeOf(url: string): Promise<number | null> {
  let p = sizes.get(url);
  if (!p) {
    p = fetch(url, { method: 'HEAD' }).then(
      (r) => (r.ok && Number(r.headers.get('content-length')) > 0 ? Number(r.headers.get('content-length')) : null),
      () => null,
    );
    sizes.set(url, p);
  }
  return p;
}

const FORMATS: Record<string, string> = { mp3: 'MP3', flac: 'FLAC (lossless)', m4a: 'AAC', aac: 'AAC', ogg: 'Ogg Vorbis', oga: 'Ogg Vorbis', opus: 'Opus', wav: 'WAV (lossless)', webm: 'WebM' };

function Stats() {
  const track = useEngine((s) => s.current);
  const variant = useEngine((s) => s.variant);
  const duration = useEngine((s) => s.duration);
  const plan = useEngine((s) => s.plan);
  const [, tick] = useState(0);
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const st = engine.stats();
  const src = st?.src || '';
  useEffect(() => {
    setSize(null);
    if (!src || src.startsWith('blob:')) return;
    let alive = true;
    void sizeOf(src).then((n) => alive && setSize(n));
    return () => {
      alive = false;
    };
  }, [src]);
  const kept = useStore(device, (s) => s.tracks.find((t) => t.id === (st?.id || '')));
  if (!track || !st) return null;
  const bytes = st.local ? kept?.size || null : size;
  const mime = (kept?.type || '').replace(/^audio\/(x-)?/, '').replace('mpeg', 'mp3').replace('mp4', 'm4a');
  const playedId = variant?.videoId || track.videoId;
  const ext = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(src.split('?')[0])?.[1]?.toLowerCase() || '';
  const info = peekInfo(track.videoId);
  const net = (navigator as Navigator & { connection?: { type?: string; effectiveType?: string } }).connection;
  const player = st.kind === 'audio' ? 'Audio file' : st.kind === 'sc' ? 'SoundCloud player' : 'Spotify player';
  const rows: [string, string][] = [
    ['Listed on', sourceInfo(sourceOf(track.videoId)).name],
    ['Playing from', st.local ? 'A copy on this device' : st.kind === 'audio' ? `${sourceInfo(sourceOf(playedId)).name}${src ? ` · ${new URL(src).host}` : ''}` : player],
    ['Format', st.kind !== 'audio' ? 'Decided by that player' : st.quality ? `${st.quality} (lossless)` : FORMATS[st.local ? mime : ext] || (st.local && mime ? mime.toUpperCase() : 'Unknown')],
    ['Average bitrate', st.kind !== 'audio' ? 'Not reported by that player' : bytes && duration ? `${Math.round((bytes * 8) / duration / 1000)} kbps · ${(bytes / 1048576).toFixed(1)} MB` : 'Not reported by the host'],
    ['Sample rate · bit depth', 'Not readable from a web page'],
    ['Speed', `×${st.rate.toFixed(2)}`],
    ['Buffered ahead', st.kind === 'audio' ? `${Math.round(st.buffered)} s` : '—'],
    ['Length', fmtTime(duration)],
    ['Tempo', info?.bpm ? `${Math.round(info.bpm)} BPM (${info.source === 'deezer' ? 'published' : 'measured'})` : 'Unknown'],
    ['Lyrics', info?.lyrics.found ? `${info.lyrics.source} · ${info.lyrics.wordSynced ? 'word-timed' : info.lyrics.synced ? 'line-timed' : 'plain'}` : 'None found'],
    ['Next transition', plan ? plan.kind : 'None'],
    ['Connection', net?.type || net?.effectiveType ? [net.type, net.effectiveType].filter(Boolean).join(' · ') : 'Not reported by this browser'],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-2xl bg-black/35 p-4 font-mono text-xs" aria-label="Stats for nerds">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-white/55">{k}</dt>
          <dd className="break-words text-white/90">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Speed, sleep timer and the technical read-out, shown above the mix on the playback panel. */
export default function PlaybackExtras() {
  const speed = useStore(settings, (s) => s.speed);
  const nerd = useStore(settings, (s) => s.nerd);
  const sleep = useEngine((s) => s.sleep);
  const fading = useEngine((s) => s.sleepFading);
  const fade = useStore(settings, (s) => s.sleepFade);
  const variant = useEngine((s) => s.variant);
  const track = useEngine((s) => s.current);
  const [, tick] = useState(0);
  useEffect(() => {
    if (typeof sleep !== 'number') return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [sleep]);
  const fixedSpeed = /^(sc|sp):/.test(variant?.videoId || track?.videoId || '');
  const left = typeof sleep === 'number' ? Math.max(0, Math.round((sleep - Date.now()) / 1000)) : 0;

  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-black/30 p-4">
        <label className="block">
          <span className="flex items-center justify-between text-sm font-bold">
            <span className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-white/70" /> Speed
            </span>
            <span className="flex items-center gap-2">
              <span className="font-mono text-white/70">×{speed.toFixed(2)}</span>
              {speed !== 1 && (
                <button type="button" onClick={() => settings.set({ speed: 1 })} className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20">
                  Reset
                </button>
              )}
            </span>
          </span>
          <input
            type="range"
            className="bar thumb"
            aria-label="Playback speed"
            min={0.5}
            max={2}
            step={0.05}
            value={speed}
            style={{ ['--fill' as string]: `${((speed - 0.5) / 1.5) * 100}%` }}
            onChange={(e) => settings.set({ speed: Number(e.target.value) })}
          />
        </label>
        {fixedSpeed && <p className="mt-1 text-xs font-semibold text-white/60">This song is in another service’s player, which has no speed control.</p>}
      </section>

      <section className="rounded-3xl bg-black/30 p-4">
        <p className="mb-2.5 flex items-center justify-between text-sm font-bold">
          <span className="flex items-center gap-2">
            <Moon className="h-4 w-4 text-white/70" /> Sleep timer
          </span>
          <span className="font-mono text-white/70" role="status">
            {sleep === 'track' ? 'Stops after this song' : typeof sleep === 'number' ? `Stops in ${fmtTime(left)}` : 'Off'}
            {fading ? ' · fading out' : ''}
          </span>
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Sleep timer">
          {SLEEP.map(([v, label]) => (
            <button key={label} onClick={() => engine.setSleep(v)} className="rounded-full bg-white/[0.08] px-3.5 py-2 text-[13px] font-bold transition hover:bg-white/[0.16]">
              {label}
            </button>
          ))}
          {sleep !== null && (
            <button onClick={() => engine.setSleep(null)} className="rounded-full bg-white px-3.5 py-2 text-[13px] font-extrabold text-black">
              Cancel
            </button>
          )}
        </div>
        <label className="mt-3 flex cursor-pointer items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[13px] font-bold">Fade out at the end</span>
            <span className="block text-[12px] leading-snug text-white/60">The volume comes down smoothly over the last 60 seconds, then the music stops</span>
          </span>
          <input type="checkbox" role="switch" checked={fade} onChange={(e) => settings.set({ sleepFade: e.target.checked })} className="h-5 w-5 shrink-0 accent-[var(--color-accent)]" aria-label="Fade out at the end" />
        </label>
      </section>

      <button
        onClick={() => settings.set({ nerd: !nerd })}
        aria-pressed={nerd}
        className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${nerd ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.16]'}`}
      >
        <Activity className="h-4 w-4" /> Stats for nerds
      </button>
      {nerd && <Stats />}
    </div>
  );
}
