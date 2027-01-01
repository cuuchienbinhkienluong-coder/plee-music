import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Captions, Languages, Search, Sparkles } from 'lucide-react';
import { answer, modelAt, retrieve, type Passage } from '../lib/askVideo';
import { bridge } from '../lib/bridge';
import { useGrow } from '../lib/grow';
import { hub } from '../lib/hub';
import { createStore, toast, useStore } from '../lib/store';
import { clock, languageName, setPrefs, transcript, translated, tube, wordsOf, type Cue, type Transcript, type TubeStream } from '../lib/tube';
import { find, keepSaid } from '../lib/tubeData';
import type { PlayerHandle } from './TubePlayer';
import { Spinner } from './ui';

/* eslint-disable react-refresh/only-export-components */

/**
 * What a video's words make possible: a transcript in which every word is a way to its moment, subtitles under
 * the video that light up word by word, questions put to the video, and a dub spoken from its subtitles.
 * All four read the one transcript, fetched once for each video and shared.
 */
type Handle = { current: PlayerHandle | null };
interface TrState {
  status: 'loading' | 'none' | 'ready' | 'error';
  data: Transcript | null;
  error: string;
}
const trs = createStore<Record<string, TrState>>({});
/** The video's transcript: asked for the first time anything wants it. */
export function loadTranscript(s: TubeStream) {
  if (trs.get()[s.id]) return;
  trs.set({ [s.id]: { status: 'loading', data: null, error: '' } });
  transcript(s).then(
    (t) => {
      trs.set({ [s.id]: { status: t ? 'ready' : 'none', data: t, error: '' } });
      if (t) void keepSaid({ id: s.id, title: s.title, channel: s.channel, thumb: s.thumb, cues: t.cues });
    },
    (e: Error) => trs.set({ [s.id]: { status: 'error', data: null, error: e.message || 'The transcript couldn’t be fetched.' } }),
  );
}
const useTr = (id: string) => useStore(trs, (x) => x[id]) as TrState | undefined;
export const hasWords = (s: TubeStream) => s.captions.length > 0 || !!s.transcriptParams;
/** Which cue is being said at a time (the last that has begun), or -1 before the first. */
const cueAt = (cues: Cue[], t: number) => {
  let lo = 0;
  let hi = cues.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid][0] <= t + 0.05) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
};
/** Where the video is, looked at five times a second while something on the page needs to know. */
function useClock(handle: Handle, on: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const tick = window.setInterval(() => {
      const now = Math.round((handle.current?.time() ?? 0) * 5) / 5;
      setT((was) => (was === now ? was : now));
    }, 200);
    return () => clearInterval(tick);
  }, [on, handle]);
  return t;
}

export const Card = ({ title, icon, note, children, open, onOpen }: { title: string; icon: ReactNode; note?: string; children: ReactNode; open?: boolean; onOpen?: () => void }) => (
  <details className="tube-glass mt-3 rounded-3xl px-4" open={open} onToggle={(e) => e.currentTarget.open && onOpen?.()}>
    <summary className="flex cursor-pointer list-none items-center gap-2.5 py-3.5 text-[14px] font-extrabold [&::-webkit-details-marker]:hidden">
      {icon} {title} {note && <span className="text-[12px] font-semibold text-dim">{note}</span>}
    </summary>
    <div className="pb-4">{children}</div>
  </details>
);
const Switch = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
    <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[26px]' : 'left-1'}`} />
  </button>
);

/* ------------------------------------------------ subtitles under the video ------------------------------------------------ */

/** The line being said, under the video: the word that is being said is lit, and any word is a way to its moment. */
export function LiveSubs({ s, handle }: { s: TubeStream; handle: Handle }) {
  const on = useStore(tube, (t) => t.prefs.subs);
  const tr = useTr(s.id);
  useEffect(() => {
    if (on && hasWords(s)) loadTranscript(s);
  }, [on, s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useClock(handle, on && tr?.status === 'ready');
  if (!on) return null;
  const data = tr?.data;
  const i = data ? cueAt(data.cues, t) : -1;
  // A line stays up for as long as it is being said: six seconds at most after it began.
  const live = data && i >= 0 && t - data.cues[i][0] < 6.5;
  const words = live ? wordsOf(data, i) : [];
  const now = words.reduce((at, w, k) => (w[0] <= t + 0.1 ? k : at), -1);
  return (
    <p className="tube-subs" aria-live="off" data-subs={tr?.status || 'none'} onClick={(e) => {
      const at = (e.target as HTMLElement).dataset.t;
      if (at) handle.current?.seek(Number(at));
    }}>
      {!hasWords(s) || tr?.status === 'none' ? (
        <span className="text-dim">This video has no captions to show.</span>
      ) : tr?.status === 'error' ? (
        <span className="text-dim">The subtitles couldn’t be fetched.</span>
      ) : !live ? (
        <span className="text-faint">{tr?.status === 'ready' ? '♪' : '…'}</span>
      ) : (
        words.map(([at, w], k) => (
          <span key={k} data-t={at} data-s={k < now ? 'said' : k === now ? 'now' : 'next'}>
            {w}{' '}
          </span>
        ))
      )}
    </p>
  );
}

/* ------------------------------------------------ the transcript, word by word ------------------------------------------------ */

function Lines({ tr, cues, handle, follow }: { tr: Transcript; cues: number[]; handle: Handle; follow: boolean }) {
  const [n, more] = useGrow(cues.length, 80, cues.length);
  const t = useClock(handle, follow);
  const at = follow ? cueAt(tr.cues, t) : -1;
  return (
    <ol
      className="thin-scroll tube-words mt-2 max-h-80 overflow-y-auto pr-1"
      aria-label="Transcript"
      onClick={(e) => {
        const when = (e.target as HTMLElement).dataset.t;
        if (when) handle.current?.seek(Number(when));
      }}
    >
      {cues.slice(0, n).map((i) => (
        <li key={i} data-now={i === at || undefined}>
          <button data-t={tr.cues[i][0]} className="shrink-0 font-mono text-[12px] font-bold text-accent">
            {clock(tr.cues[i][0])}
          </button>
          <p>
            {wordsOf(tr, i).map(([when, w], k) => (
              <span key={k} data-t={when} role="button" tabIndex={-1}>
                {w}{' '}
              </span>
            ))}
          </p>
        </li>
      ))}
      <div ref={more} aria-hidden />
    </ol>
  );
}
/** What is said in the video, to read and to search: a press on any word goes to the moment it is said. */
export function TranscriptCard({ s, handle }: { s: TubeStream; handle: Handle }) {
  const tr = useTr(s.id);
  const subs = useStore(tube, (t) => t.prefs.subs);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const has = hasWords(s);
  const data = tr?.data;
  const shown = data ? (q.trim() ? find(data.cues, q).map(([t]) => data.cues.findIndex((c) => c[0] === t)).filter((i) => i >= 0) : data.cues.map((_, i) => i)) : [];
  return (
    <Card title="Transcript" icon={<Search className="h-4 w-4" />} note={has ? 'every word goes to its moment' : 'this video has no captions'} onOpen={() => (setOpen(true), has && loadTranscript(s))}>
      <div className="mb-3 flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[13px] font-bold">
          <Captions className="mr-1.5 inline h-4 w-4" /> Subtitles under the video
          <span className="block text-[12px] font-normal text-dim">The line being said, with the word being said lit. Press a word to go to it.</span>
        </p>
        <Switch on={subs} set={(v) => setPrefs({ subs: v })} label="Subtitles under the video" />
      </div>
      {!has || tr?.status === 'none' ? (
        <p className="text-[13px] text-dim">This video has no captions, so there is nothing to read or search.</p>
      ) : !tr || tr.status === 'loading' ? (
        <Spinner className="h-5 w-5" />
      ) : tr.status === 'error' ? (
        <p role="alert" className="text-[13px] font-semibold text-amber">
          {tr.error}
        </p>
      ) : data ? (
        <>
          <label className="relative block">
            <span className="sr-only">Search what is said in this video</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what is said" className="h-11 w-full rounded-full bg-white/10 pl-11 pr-4 text-[14px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]" />
          </label>
          <p className="mt-2 text-[12px] text-dim" role="status" data-exact={!!data.words}>
            {q.trim() ? `${shown.length} ${shown.length === 1 ? 'moment' : 'moments'}` : `${data.cues.length} lines`} · {data.label} · {data.words ? 'every word has its own time, from the captions' : 'word times are worked out from each line’s (exact times come with automatic captions, through the Plee Bridge)'}
          </p>
          {open && <Lines tr={data} cues={shown} handle={handle} follow={!q.trim()} />}
          <p className="mt-2 text-[12px] text-faint">
            Kept on this device, so that{' '}
            <Link to={q.trim() ? `/tube/search?${new URLSearchParams({ q: q.trim(), f: 'said' })}` : '/tube/search?f=said'} className="font-bold text-dim underline underline-offset-2">
              every video you have opened can be searched
            </Link>{' '}
            for what is said in it.
          </p>
        </>
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------ ask the video ------------------------------------------------ */

const SUGGEST = ['What is this video about?', 'Which part explains how to start?', 'What are the main points?'];
/** A question, put to the video: the passages that answer it, each with its time, and an answer in sentences when there is a model to write one. */
export function AskCard({ s, handle }: { s: TubeStream; handle: Handle }) {
  const tr = useTr(s.id);
  const ollama = useStore(tube, (t) => t.prefs.ollama);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<{ q: string; found: Passage[]; text: string; by: string; note?: string } | null>(null);
  const [model, setModel] = useState(ollama);
  const pending = useRef('');
  const run = (question: string, t: Transcript) => {
    const found = retrieve(t.cues, question);
    setBusy(true);
    setGot({ q: question, found, text: '', by: '' });
    void answer(question, found, tube.get().prefs.ollama).then((a) => (setGot({ q: question, found, ...a }), setBusy(false)));
  };
  // The question waits for the transcript when it isn't in yet.
  useEffect(() => {
    if (pending.current && tr?.status === 'ready' && tr.data) {
      run(pending.current, tr.data);
      pending.current = '';
    }
  }, [tr?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = (question: string) => {
    const text = question.trim();
    if (text.length < 3) return setError('Type a question first.');
    setError('');
    setQ(text);
    if (tr?.data) return run(text, tr.data);
    pending.current = text;
    loadTranscript(s);
  };
  const waiting = !!pending.current && (!tr || tr.status === 'loading');
  const withModel = modelAt(ollama);
  return (
    <Card title="Ask this video" icon={<Sparkles className="h-4 w-4" />} note={hasWords(s) ? 'a question, answered with the moment' : 'needs captions'}>
      {!hasWords(s) || tr?.status === 'none' ? (
        <p className="text-[13px] text-dim">This video has no captions, so there is nothing to look the answer up in.</p>
      ) : (
        <>
          <form onSubmit={(e: FormEvent) => (e.preventDefault(), ask(q))} noValidate className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Your question</span>
              <input value={q} onChange={(e) => (setQ(e.target.value), setError(''))} maxLength={200} placeholder="Which part explains the installation?" aria-invalid={!!error} aria-describedby={error ? 'tube-ask-error' : undefined} className="h-11 w-full rounded-full bg-white/10 px-4 text-[14px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]" />
            </label>
            <button disabled={busy || waiting} className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-fg px-5 text-[14px] font-extrabold text-ink disabled:opacity-60">
              {(busy || waiting) && <Spinner className="h-4 w-4" />} Ask
            </button>
          </form>
          {error && (
            <p id="tube-ask-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
              {error}
            </p>
          )}
          {!got && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {SUGGEST.map((x) => (
                <button key={x} onClick={() => ask(x)} className="h-8 rounded-full bg-white/10 px-3 text-[12px] font-bold hover:bg-white/20">
                  {x}
                </button>
              ))}
            </div>
          )}
          {tr?.status === 'error' && (
            <p role="alert" className="mt-2 text-[13px] font-semibold text-amber">
              {tr.error}
            </p>
          )}
          {got && (
            <div className="mt-3" data-answer={got.by ? 'done' : 'finding'} aria-live="polite">
              {!got.found.length ? (
                <p className="text-[14px] text-dim">None of the words of “{got.q}” are said in this video. Try other words for it.</p>
              ) : (
                <>
                  {got.text && (
                    <div className="rounded-2xl bg-white/[0.07] p-3.5">
                      <p className="whitespace-pre-line break-words text-[14px] leading-relaxed">{got.text}</p>
                      <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-faint">Written by {got.by}</p>
                    </div>
                  )}
                  {got.note && <p className="mt-2 text-[12px] font-semibold text-amber">{got.note}</p>}
                  <p className="mb-1.5 mt-3 text-[12px] font-bold text-dim">Where it is said</p>
                  <ol className="space-y-1.5" aria-label="Where it is said">
                    {got.found.map((p) => (
                      <li key={p.from}>
                        <button onClick={() => handle.current?.seek(p.from)} className="flex w-full gap-2.5 rounded-2xl bg-white/[0.05] p-2.5 text-left hover:bg-white/10">
                          <span className="shrink-0 rounded-full bg-accent px-2.5 py-1 font-mono text-[12px] font-bold text-white">{clock(p.from)}</span>
                          <span className="line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug text-dim">{p.text}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          )}
          <details className="mt-3">
            <summary className="cursor-pointer text-[12px] font-bold text-dim">How this works{withModel ? `: answers are written by ${withModel}` : ''}</summary>
            <p className="mt-1.5 text-[12px] leading-snug text-faint">The transcript is cut into passages of about forty seconds, and the ones that best match your words are found, on this device. That is always shown. An answer in sentences needs a language model, and none is part of this app: it uses the one built into your browser when there is one, or a model running on your own computer through Ollama.</p>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^[\w.:/-]{0,60}$/.test(model.trim())) return toast('That isn’t a model’s name as Ollama writes them (like qwen2.5:3b)', 'error');
                setPrefs({ ollama: model.trim() });
                toast(model.trim() ? `Questions will be put to ${model.trim()} on this computer` : 'Ollama is no longer asked', 'ok');
              }}
              className="mt-2 flex gap-2"
            >
              <label className="min-w-0 flex-1">
                <span className="sr-only">The name of a model in Ollama on this computer</span>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="A model in Ollama on this computer, e.g. qwen2.5:3b" className="h-9 w-full rounded-full bg-white/10 px-3.5 text-[13px] font-semibold outline-none placeholder:text-faint" />
              </label>
              <button className="h-9 shrink-0 rounded-full bg-white/12 px-3.5 text-[13px] font-bold hover:bg-white/20">Use it</button>
            </form>
          </details>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------ the spoken dub ------------------------------------------------ */

const LANGS = ['vi', 'en', 'es', 'pt', 'fr', 'de', 'it', 'id', 'hi', 'ja', 'ko', 'ar', 'ru', 'tr', 'th', 'zh'];
/**
 * Dubbing. First choice: the video's own dubbed sound track in the language asked for, which the player plays
 * (it needs the Plee Bridge). When the video has none: the subtitles, translated, are read aloud by this
 * device's own voice in time with the video, with the video's sound turned down under it.
 */
export function DubCard({ s, handle }: { s: TubeStream; handle: Handle }) {
  const lang = useStore(tube, (t) => t.dub);
  const on = useStore(tube, (t) => t.prefs.speakDub);
  const hasBridge = useStore(bridge, (b) => b.on);
  const tr = useTr(s.id);
  const own = !!lang && s.dubs.some((d) => d.kind === 'dubbed' && d.locale.toLowerCase().startsWith(lang));
  const want = on && !!lang && !own && hasWords(s);
  const [lines, setLines] = useState<{ of: string; cues: Cue[]; by: string } | 'loading' | 'none' | null>(null);
  const can = 'speechSynthesis' in window;
  useEffect(() => {
    if (want) loadTranscript(s);
  }, [want, s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setLines(null);
    if (!want || tr?.status !== 'ready' || !tr.data) return;
    let alive = true;
    setLines('loading');
    void translated(s, tr.data, lang).then((x) => alive && setLines(x ? { of: `${s.id}.${lang}`, ...x } : 'none'));
    return () => {
      alive = false;
    };
  }, [want, tr?.status, lang, s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = want && can && lines && typeof lines === 'object' ? lines : null;
  // Speaking: each line as the video reaches it; quicker when the line is long for the time it has.
  useEffect(() => {
    if (!ready) return;
    let said = -1;
    let last = -1;
    // The video's own sound is turned down under the voice (whichever player is showing, and again if it changes).
    let quiet: typeof hub.tube = null;
    const tick = window.setInterval(() => {
      if (hub.tube && hub.tube !== quiet) (quiet = hub.tube).volume(0.18);
      const t = handle.current?.time() ?? 0;
      const moving = t !== last;
      last = t;
      if (!moving) return void (speechSynthesis.speaking && speechSynthesis.cancel());
      const i = cueAt(ready.cues, t);
      if (i < 0 || i === said || t - ready.cues[i][0] > 2.5) return;
      said = i;
      const room = Math.max(1.2, (ready.cues[i + 1]?.[0] ?? ready.cues[i][0] + 5) - t);
      const u = new SpeechSynthesisUtterance(ready.cues[i][1]);
      u.lang = lang;
      u.rate = Math.max(1, Math.min(2, ready.cues[i][1].length / 15 / room));
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }, 250);
    return () => {
      clearInterval(tick);
      speechSynthesis.cancel();
      hub.tube?.volume(1);
    };
  }, [ready?.of]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = !lang ? 'Choose a language first.' : own ? `This video has its own ${languageName(lang)} sound track: the player is playing it${hasBridge ? '' : ' (with the Plee Bridge)'}.` : !on ? '' : !can ? 'This browser has no voice to speak with.' : !hasWords(s) || tr?.status === 'none' ? 'This video has no captions, so there is nothing to speak.' : lines === 'none' ? `The captions couldn’t be had in ${languageName(lang)}: that needs the Plee Bridge (the service translates them) or a browser with its own translator.` : ready ? `Speaking ${languageName(lang)}, from ${ready.by}. The video’s own sound is turned down.` : 'Getting the lines ready…';
  return (
    <Card title="Dubbing" icon={<Languages className="h-4 w-4" />} note={lang ? languageName(lang) : 'off'}>
      <label className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 text-[13px] font-bold">
          Hear videos in
          <span className="block text-[12px] font-normal text-dim">When a video has its own dubbed sound in this language, that is played.</span>
        </span>
        <select value={lang} onChange={(e) => tube.set({ dub: e.target.value })} aria-label="Dubbing language" className="h-10 rounded-full bg-white/10 px-3.5 text-[13px] font-bold outline-none">
          <option value="" className="bg-raise">
            Off: the original
          </option>
          {LANGS.map((l) => (
            <option key={l} value={l} className="bg-raise">
              {languageName(l)}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-3 flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[13px] font-bold">
          Speak the subtitles when there is no dub
          <span className="block text-[12px] font-normal text-dim">The translated subtitles are read aloud in time with the video, by this device’s own voice.</span>
        </p>
        <Switch on={on} set={(v) => setPrefs({ speakDub: v })} label="Speak the subtitles when there is no dub" />
      </div>
      {state && (
        <p className="mt-3 rounded-2xl bg-white/[0.06] px-3.5 py-2.5 text-[13px] font-semibold" role="status" data-dub={own ? 'own' : ready ? 'speaking' : lines === 'none' ? 'none' : 'idle'}>
          {state}
        </p>
      )}
      <p className="mt-3 text-[12px] leading-snug text-faint">This is the way the “YouTube Dubbing” extension works: translated subtitles, spoken. Avorythm and AuraLang listen to the tab’s sound and use AI voices from a service; nothing of the kind is in this app, so the voice here is your device’s, and a video without captions can’t be dubbed.</p>
    </Card>
  );
}
