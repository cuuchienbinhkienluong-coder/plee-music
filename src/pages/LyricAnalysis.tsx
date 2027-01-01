import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Play, Quote, Repeat, ScanText } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { library } from '../lib/library';
import { analyze } from '../lib/lyricAnalysis';
import type { Lyrics } from '../lib/lyrics';
import { useStore } from '../lib/store';
import { getLyrics } from '../lib/trackinfo';
import { fmtTime, sizedThumb, type Track } from '../lib/types';
import { Scroller } from '../components/Cards';
import { Empty, Spinner, TopBar } from '../components/ui';

/**
 * Lyric analysis, in the manner of Genius: pick a song, and see what its words are made of (lib/lyricAnalysis).
 * Genius's own annotations can't be shown here; the link under the song opens it on Genius for those.
 */
const card = 'glass-soft rounded-3xl p-4 sm:p-5';
const pct = (n: number) => `${Math.round(n * 100)}%`;

function Figure({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.06] p-3.5">
      <p className="font-display text-[26px] font-extrabold leading-none tracking-tight">{value}</p>
      <p className="mt-1.5 text-[13px] font-bold">{label}</p>
      {note && <p className="text-[12px] leading-snug text-dim">{note}</p>}
    </div>
  );
}

export default function LyricAnalysisPage() {
  const [sp] = useSearchParams();
  const current = useEngine((s) => s.current);
  const playing = useEngine((s) => s.playing);
  const history = useStore(library, (s) => s.history);
  const likes = useStore(library, (s) => s.likes);
  // A song named in the address (from a song's menu) comes first; then what is playing; then what was played and liked.
  const asked = useMemo<Track | null>(() => {
    const id = sp.get('id');
    return id ? { videoId: id, title: (sp.get('t') || '').slice(0, 300), artist: (sp.get('a') || '').slice(0, 300), duration: Number(sp.get('d')) || 0, thumb: sp.get('th') || '' } : null;
  }, [sp]);
  const choices = useMemo(() => {
    const all = [asked, current, ...history.slice(0, 14), ...likes.slice(0, 14)].filter((t): t is Track => !!t && !/^(pc|rb):/.test(t.videoId));
    return all.filter((t, i) => all.findIndex((x) => x.videoId === t.videoId) === i).slice(0, 18);
  }, [asked, current, history, likes]);
  const [picked, setPicked] = useState<string | null>(null);
  const track = choices.find((t) => t.videoId === picked) || asked || current || choices[0] || null;
  const id = track?.videoId || '';

  const [state, setState] = useState<{ id: string; ly: Lyrics | null; error: string }>({ id: '', ly: null, error: '' });
  useEffect(() => {
    if (!track) return;
    let alive = true;
    setState({ id, ly: null, error: '' });
    getLyrics(track).then(
      (ly) => alive && setState({ id, ly, error: '' }),
      (e: Error) => alive && setState({ id, ly: null, error: e.message || 'The lyrics couldn’t be fetched' }),
    );
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ly = state.id === id ? state.ly : null;
  const a = useMemo(() => (ly?.found ? analyze(ly) : null), [ly]);
  const isCurrent = !!track && current?.videoId === track.videoId;
  const most = a?.top[0]?.n || 1;

  return (
    <>
      <TopBar kicker="Library" title="Lyric analysis" />
      <p className="mb-5 max-w-3xl text-[14px] leading-relaxed text-dim">
        In the manner of Genius: what the words of a song are made of. The counts are exact; the themes and the mood are read from short lists of English and Vietnamese words, so take them as a rough guide. Genius’s own annotations aren’t given to apps without a key, so they aren’t here: the link under the song opens it on Genius.
      </p>

      {!track ? (
        <Empty icon={<ScanText className="h-6 w-6" />} title="Play a song first">
          The song that is playing, and the ones you played or liked lately, can be analysed here.
        </Empty>
      ) : (
        <>
          {choices.length > 1 && (
            <Scroller className="mb-5 !gap-2.5">
              {choices.map((t) => (
                <button key={t.videoId} onClick={() => setPicked(t.videoId)} aria-pressed={t.videoId === id} aria-label={`Analyse ${t.title} by ${t.artist}`} className={`w-[5.75rem] shrink-0 snap-start rounded-2xl p-1.5 text-left transition ${t.videoId === id ? 'bg-white/[0.14]' : 'hover:bg-white/[0.07]'}`}>
                  <span className="block aspect-square overflow-hidden rounded-xl bg-raise">{t.thumb && <img src={sizedThumb(t.thumb, 200)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}</span>
                  <span className="mt-1.5 block truncate text-[12px] font-bold">{t.title}</span>
                  <span className="block truncate text-[11px] text-dim">{t.videoId === current?.videoId ? 'Playing' : t.artist}</span>
                </button>
              ))}
            </Scroller>
          )}

          <section className={`${card} mb-4 flex items-center gap-4`} aria-label="The song">
            <span className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-raise">{track.thumb && <img src={sizedThumb(track.thumb, 200)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}</span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-xl font-extrabold tracking-tight">{track.title}</h2>
              <p className="truncate text-[14px] text-dim">{track.artist}</p>
              <a href={`https://genius.com/search?q=${encodeURIComponent(`${track.artist.split(/,|&| feat/i)[0].trim()} ${track.title}`)}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-[13px] font-bold text-[#ffff64] underline-offset-2 hover:underline">
                Annotations on Genius <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
            {!isCurrent && (
              <button onClick={() => engine.playTrack(track)} aria-label={`Play ${track.title}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-black transition active:scale-95">
                <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />
              </button>
            )}
          </section>

          {state.error && state.id === id ? (
            <p role="alert" className={`${card} text-[14px]`}>
              The lyrics couldn’t be fetched: {state.error}
            </p>
          ) : !ly ? (
            <div className="grid place-items-center py-16" role="status" aria-label="Reading the lyrics">
              <Spinner className="h-7 w-7" />
            </div>
          ) : !a ? (
            <Empty icon={<Quote className="h-6 w-6" />} title={ly.instrumental ? 'An instrumental' : ly.found ? 'Too few words to analyse' : 'No lyrics found for this song'}>
              {ly.found && !ly.instrumental ? 'There are only a few lines to this one.' : 'Pick another song above.'}
            </Empty>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className={card} aria-labelledby="la-n">
                <h2 id="la-n" className="mb-3 text-[17px] font-extrabold">
                  In numbers
                </h2>
                <div className="grid grid-cols-2 gap-2.5">
                  <Figure value={String(a.words)} label="Words" note={`in ${a.lines} lines`} />
                  <Figure value={String(a.unique)} label="Different words" note={`${pct(a.unique / a.words)} of all of them`} />
                  <Figure value={pct(a.repeated)} label="Lines sung again" note="said more than once" />
                  <Figure value={a.wpm ? String(a.wpm) : '–'} label="Words a minute" note={a.wpm ? 'while there is singing' : 'these lyrics have no timing'} />
                </div>
                <p className="mt-3 text-[13px] leading-snug text-dim">
                  Longest word: <span className="font-bold text-fg">{a.longestWord}</span>
                  {a.fastest && (
                    <>
                      . Fastest line: <span className="font-bold text-fg">“{a.fastest.text}”</span>, at {a.fastest.perSec.toFixed(1)} words a second
                    </>
                  )}
                  {a.rhyme != null && <>. {pct(a.rhyme)} of lines end on a rhyme with a line near them (judged by spelling).</>}
                </p>
              </section>

              <section className={card} aria-labelledby="la-h">
                <h2 id="la-h" className="mb-3 flex items-center gap-2 text-[17px] font-extrabold">
                  <Repeat className="h-[18px] w-[18px]" /> The hook
                </h2>
                {a.hooks.length ? (
                  <ul className="space-y-2">
                    {a.hooks.map((h) => (
                      <li key={h.text} className="flex items-baseline gap-3 rounded-2xl bg-white/[0.06] px-3.5 py-2.5">
                        <span className="min-w-0 flex-1 text-[15px] font-bold leading-snug">“{h.text}”</span>
                        <span className="shrink-0 font-mono text-[13px] font-bold text-art">×{h.n}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] text-dim">No line is sung twice: this one tells its story straight through.</p>
                )}
                {/* Every line as one mark, in order: the lit ones are lines that come back. */}
                <div className="mt-3.5 flex h-7 items-stretch gap-px overflow-hidden rounded-lg" role="img" aria-label={`Where the repeated lines fall: ${pct(a.repeated)} of the song`}>
                  {a.rows.map((r, i) => (
                    <span key={i} className={`min-w-0 flex-1 ${r.times > 1 ? 'bg-art' : 'bg-white/[0.12]'}`} style={r.times > 1 ? { opacity: Math.min(1, 0.45 + r.times * 0.14) } : undefined} />
                  ))}
                </div>
                <p className="mt-1.5 text-[12px] text-dim">The song from first line to last: the lit marks are lines that come back.</p>
              </section>

              <section className={card} aria-labelledby="la-w">
                <h2 id="la-w" className="mb-3 text-[17px] font-extrabold">
                  Words it leans on
                </h2>
                {a.top.length ? (
                  <ul className="space-y-1.5">
                    {a.top.map((w) => (
                      <li key={w.word} className="flex items-center gap-3 text-[14px]">
                        <span className="w-24 shrink-0 truncate font-bold">{w.word}</span>
                        <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.1]">
                          <span className="block h-full rounded-full bg-art" style={{ width: `${(w.n / most) * 100}%` }} />
                        </span>
                        <span className="w-8 shrink-0 text-right font-mono text-[12px] text-dim">{w.n}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] text-dim">No word of weight is used twice.</p>
                )}
                <p className="mt-2.5 text-[12px] text-dim">Small words (“the”, “and”, “là”, “của”) are left out.</p>
              </section>

              <section className={card} aria-labelledby="la-t">
                <h2 id="la-t" className="mb-3 text-[17px] font-extrabold">
                  What it is about
                </h2>
                {a.lang === 'other' ? (
                  <p className="text-[14px] text-dim">Themes and mood are read from lists of English and Vietnamese words, and this song is in another language. The numbers on this page still hold.</p>
                ) : (
                  <>
                    {a.themes.length ? (
                      <ul className="space-y-2">
                        {a.themes.map((t) => (
                          <li key={t.name} className="rounded-2xl bg-white/[0.06] px-3.5 py-2.5">
                            <p className="text-[15px] font-bold">{t.name}</p>
                            <p className="text-[13px] text-dim">{t.words.join(' · ')}</p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[14px] text-dim">None of the themes on the list shows clearly in these words.</p>
                    )}
                    {a.mood && (
                      <p className="mt-3 text-[14px]">
                        <span className="font-bold">Mood: {a.mood.label}.</span> <span className="text-dim">{a.mood.bright} bright words, {a.mood.dark} dark.</span>
                      </p>
                    )}
                    {a.voice && (
                      <p className="mt-1 text-[14px]">
                        <span className="font-bold">{a.voice.label}.</span> <span className="text-dim">“I” and “me” {a.voice.i} times, “you” {a.voice.you}, “we” {a.voice.we}.</span>
                      </p>
                    )}
                  </>
                )}
              </section>

              <section className={`${card} lg:col-span-2`} aria-labelledby="la-l">
                <h2 id="la-l" className="mb-1 text-[17px] font-extrabold">
                  Line by line
                </h2>
                <p className="mb-3 text-[13px] text-dim">{isCurrent && ly.synced ? 'Press a line to hear it.' : 'Lines that come back are marked with how many times.'}</p>
                <ol>
                  {a.rows.map((r, i) => {
                    const can = isCurrent && r.t != null;
                    return (
                      <li key={i}>
                        <button
                          disabled={!can}
                          onClick={() => {
                            engine.seek(Math.max(0, r.t!));
                            if (!playing) engine.toggle();
                          }}
                          className={`flex w-full items-baseline gap-3 rounded-lg px-2 py-1 text-left text-[15px] leading-snug ${can ? 'transition hover:bg-white/[0.07]' : 'cursor-default'} ${r.times > 1 ? 'font-bold' : 'text-white/80'}`}
                        >
                          {r.t != null && <span className="w-9 shrink-0 font-mono text-[11px] text-faint">{fmtTime(r.t)}</span>}
                          <span className="min-w-0 flex-1">{r.text}</span>
                          {r.times > 1 && <span className="shrink-0 font-mono text-[12px] text-art">×{r.times}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {ly.source && <p className="mt-3 text-[12px] text-faint">Lyrics from {ly.source}.</p>}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
