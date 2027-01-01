import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Languages, Minus, Plus, Quote } from 'lucide-react';
import { api } from '../lib/api';
import { engine, useEngine } from '../lib/engine';
import { LANGS, RTL, langName } from '../lib/langs';
import { activeIndex, bySyllable, type Lyrics } from '../lib/lyrics';
import { getLyrics } from '../lib/trackinfo';
import { deviceLang } from '../lib/appearance';
import { eff, settings, useStore } from '../lib/store';
import { Empty, Spinner } from './ui';

const trCache = new Map<string, Promise<{ lines: string[]; engine: string }>>();
function translate(videoId: string, lang: string, lines: string[]) {
  const key = `${videoId}:${lang}`;
  let p = trCache.get(key);
  if (!p) {
    p = api<{ lines: string[]; engine: string }>('/api/lyrics', { method: 'POST', body: { videoId, lang, lines } });
    trCache.set(key, p);
    p.catch(() => trCache.delete(key));
  }
  return p;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const isRtl = (s: string) => /[\u0590-\u08ff]/.test(s);

export default function LyricsView() {
  const duration = useEngine((s) => s.duration);
  const glide = useStore(settings, (s) => eff(s).wordGlide);
  const syllables = useStore(settings, (s) => s.lyricSyllables);
  const track = useEngine((s) => s.current);
  const motion = useStore(settings, (s) => (eff(s).reduceMotion ? 'calm' : s.lyricMotion));
  const shine = useStore(settings, (s) => s.lyricShine);
  const showTr = useStore(settings, (s) => s.showTranslation);
  const langPref = useStore(settings, (s) => s.lyricsLang);
  const lang = langPref === 'auto' ? deviceLang(LANGS.map((l) => l[0])) : langPref;

  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [offset, setOffset] = useState(0);
  const [tr, setTr] = useState<{ lines: string[]; engine: string } | null>(null);
  const [trState, setTrState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [trError, setTrError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLElement | null)[]>([]);
  const offsetRef = useRef(0);
  const glideRef = useRef(glide);
  const holdUntil = useRef(0);
  offsetRef.current = offset;
  glideRef.current = glide;

  const videoId = track?.videoId;
  // Shelves from the home feed carry no duration; wait for the player to report one so the lookup can match on it.
  const known = !!(track?.duration || duration > 0);

  useEffect(() => {
    setLyrics(null);
    setError(null);
    setActive(-1);
    setOffset(0);
    setTr(null);
    rows.current = [];
  }, [videoId]);

  useEffect(() => {
    if (!videoId || !known) return;
    const t = engine.lookupTrack();
    if (!t) return;
    let alive = true;
    setError(null);
    getLyrics(t).then(
      (l) => alive && setLyrics(l),
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [videoId, known, attempt]);

  // Translation (cached per song + language on the server).
  useEffect(() => {
    setTr(null);
    setTrState('idle');
    if (!showTr || !videoId || !lyrics?.texts.length) return;
    let alive = true;
    setTrState('loading');
    translate(videoId, lang, lyrics.texts).then(
      (r) => {
        if (!alive) return;
        setTr(r);
        setTrState('idle');
      },
      (e: Error) => {
        if (!alive) return;
        setTrError(e.message);
        setTrState('error');
      },
    );
    return () => {
      alive = false;
    };
  }, [showTr, lang, videoId, lyrics]);

  // The lines as they are drawn: word by word, or with each word in syllables.
  const shown = useMemo(() => (lyrics?.synced ? (syllables && glide ? bySyllable(lyrics.lines) : lyrics.lines) : []), [lyrics, syllables, glide]);

  // Animation-frame loop: finds the line being sung and sweeps the highlight across its words.
  useEffect(() => {
    if (!lyrics?.synced) return;
    const lines = shown;
    let raf = 0;
    let last = -2;
    let spans: HTMLElement[] = [];
    let seen: number[] = [];
    const frame = () => {
      const t = engine.now() + offsetRef.current;
      const idx = activeIndex(lines, t);
      if (idx !== last) {
        spans.forEach((s) => {
          s.style.removeProperty('--p');
          s.style.removeProperty('--g');
          s.removeAttribute('data-sung');
        });
        const el = idx >= 0 ? rows.current[idx] : null;
        spans = el ? Array.from(el.querySelectorAll<HTMLElement>('.lw')) : [];
        seen = [];
        last = idx;
        setActive(idx);
      }
      const line = idx >= 0 ? lines[idx] : null;
      if (line?.kind === 'line' && glideRef.current) {
        for (let j = 0; j < spans.length; j++) {
          const w = line.words[j];
          if (!w) break;
          const p = (t - w.t) / w.d;
          // A word that hasn't been reached, or was finished a while ago, is left alone: only the few words in motion are touched each frame.
          const phase = p <= 0 ? 0 : t - w.t - w.d > 1.2 ? 2 : 1;
          if (phase !== 1 && seen[j] === phase) continue;
          seen[j] = phase;
          spans[j].style.setProperty('--p', `${-6 + clamp01(p) * 112}%`);
          spans[j].toggleAttribute('data-sung', p > 0.1);
          // The glow: it swells while the word is sung (a held word swells further) and settles to a faint shine once it has been.
          const held = Math.min(1, 0.55 + w.d * 0.6);
          const g = p <= 0 ? 0 : p < 1 ? (0.3 + 0.7 * Math.sin(Math.PI * p)) * held : Math.max(0.22, 0.3 * held - (t - w.t - w.d) * 0.12);
          spans[j].style.setProperty('--g', g.toFixed(3));
        }
      } else if (line?.kind === 'gap') {
        rows.current[idx]?.style.setProperty('--p', String(clamp01((t - line.t) / Math.max(0.1, line.end - line.t))));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lyrics, shown]);

  // Keep the sung line a third of the way down, unless the reader is scrolling by hand.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || !lyrics?.synced || holdUntil.current > Date.now()) return;
    const el = rows.current[Math.max(0, active)];
    if (!el) return;
    sc.scrollTo({ top: el.offsetTop - sc.clientHeight * 0.3, behavior: 'smooth' });
  }, [active, lyrics]);

  const hold = () => {
    holdUntil.current = Date.now() + 3500;
  };

  const sourceNote = useMemo(() => {
    if (!lyrics?.found) return '';
    if (!lyrics.synced) return `${lyrics.source} · not time-synced`;
    return `${lyrics.source} · synced by line${lyrics.wordSynced ? ' and word' : glide ? ' · word timing estimated' : ''}`;
  }, [lyrics, glide]);

  if (!track) return null;
  const rtlTr = RTL.has(lang);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <div className={`flex items-center rounded-full transition ${showTr ? 'bg-white text-black' : 'bg-white/10'}`}>
          <button
            onClick={() => settings.set({ showTranslation: !showTr })}
            aria-pressed={showTr}
            className="flex items-center gap-2 rounded-full py-2 pl-3.5 pr-2 text-sm font-bold"
          >
            {trState === 'loading' ? <Spinner className="h-4 w-4" /> : <Languages className="h-4 w-4" />} Translate
          </button>
          <select
            value={lang}
            onChange={(e) => settings.set({ lyricsLang: e.target.value, showTranslation: true })}
            aria-label="Translation language"
            className={`max-w-[9.5rem] cursor-pointer rounded-full bg-transparent py-2 pl-1 pr-3 text-sm font-bold outline-none ${showTr ? 'text-black' : 'text-fg'}`}
          >
            {LANGS.map(([code, name, native]) => (
              <option key={code} value={code} className="bg-raise text-fg">
                {name} · {native}
              </option>
            ))}
          </select>
        </div>
        {lyrics?.synced && (
          <div className="ml-auto flex items-center rounded-full bg-white/10 text-sm font-bold" title="Shift the lyrics earlier or later if this upload is out of step">
            <button onClick={() => setOffset((o) => Math.round((o - 0.25) * 100) / 100)} aria-label="Lyrics later" className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/15">
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-14 text-center font-mono text-xs">{offset === 0 ? 'sync' : `${offset > 0 ? '+' : ''}${offset.toFixed(2)}s`}</span>
            <button onClick={() => setOffset((o) => Math.round((o + 0.25) * 100) / 100)} aria-label="Lyrics earlier" className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/15">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {trState === 'error' && (
        <p className="pb-1 text-[13px] font-semibold text-amber" role="status">
          Translation failed: {trError}
        </p>
      )}

      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="grid h-full place-items-center">
            <div className="text-center">
              <p className="mb-3 text-sm font-semibold text-white/80">Lyrics couldn’t be loaded: {error}</p>
              <button onClick={() => setAttempt((a) => a + 1)} className="rounded-full bg-white px-4 py-2 text-sm font-bold text-black">
                Try again
              </button>
            </div>
          </div>
        ) : !lyrics ? (
          <div className="space-y-5 pt-10" aria-busy="true" aria-label="Loading lyrics">
            {[72, 88, 60, 80, 52].map((w, i) => (
              <div key={i} className="skeleton h-9 rounded-xl" style={{ width: `${w}%`, opacity: 1 - i * 0.16 }} />
            ))}
          </div>
        ) : !lyrics.found ? (
          <div className="grid h-full place-items-center">
            <Empty icon={<Quote className="h-6 w-6" />} title={lyrics.instrumental ? 'This one is instrumental' : 'No lyrics yet'}>
              LRCLIB doesn’t have lyrics for “{track.title}”. It is a community database, so they may appear later.
            </Empty>
          </div>
        ) : lyrics.synced ? (
          <div ref={scroller} className="lyrics-scroll relative" data-glide={glide ? 'on' : 'off'} data-motion={motion} data-shine={shine && glide ? 'on' : 'off'} onWheel={hold} onTouchMove={hold}>
            <div style={{ height: '30%' }} />
            {shown.map((l, idx) => {
              const state = idx === active ? 'active' : idx < active ? 'past' : 'next';
              const dist = { ['--d' as string]: Math.abs(idx - active) } as CSSProperties;
              if (l.kind === 'gap')
                return (
                  <div
                    key={idx}
                    ref={(el) => {
                      rows.current[idx] = el;
                    }}
                    className="lyric-gap"
                    data-state={state}
                    aria-hidden
                  >
                    {[0, 1, 2].map((k) => (
                      <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />
                    ))}
                  </div>
                );
              return (
                <button
                  key={idx}
                  ref={(el) => {
                    rows.current[idx] = el;
                  }}
                  dir="auto"
                  data-state={state}
                  style={dist}
                  onClick={() => {
                    holdUntil.current = 0;
                    engine.seek(Math.max(0, l.t - offset));
                  }}
                  className={`lyric ${l.bg ? 'lyric-bg' : ''} ${isRtl(l.text) ? 'rtl' : ''}`}
                >
                  <span>
                    {l.words.map((w, j) => (
                      <span key={j} className="lw" style={{ ['--j' as string]: j } as CSSProperties}>
                        {j < l.words.length - 1 && !w.glue ? `${w.w} ` : w.w}
                      </span>
                    ))}
                  </span>
                  {tr?.lines[l.i] && tr.lines[l.i].trim().toLowerCase() !== l.text.trim().toLowerCase() && (
                    <span className="lyric-tr" dir={rtlTr ? 'rtl' : 'ltr'} lang={lang}>
                      {tr.lines[l.i]}
                    </span>
                  )}
                </button>
              );
            })}
            <div style={{ height: '62%' }} />
          </div>
        ) : (
          <div className="lyrics-scroll">
            <div style={{ height: '8%' }} />
            {lyrics.texts.map((line, i) => (
              <p key={i} dir="auto" className="lyric-plain px-1 py-1.5 text-white/90">
                {line}
                {tr?.lines[i] && (
                  <span className="lyric-tr" dir={rtlTr ? 'rtl' : 'ltr'} lang={lang}>
                    {tr.lines[i]}
                  </span>
                )}
              </p>
            ))}
            <div style={{ height: '30%' }} />
          </div>
        )}
      </div>

      {lyrics?.found && (
        <p className="truncate pt-1 text-xs font-semibold text-white/55">
          {sourceNote}
          {tr && showTr ? ` · ${langName(lang)} by ${tr.engine}` : ''}
        </p>
      )}
    </div>
  );
}
