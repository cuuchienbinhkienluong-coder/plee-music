import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Play, RotateCcw, Save, TimerReset, Trash2, Undo2 } from 'lucide-react';
import { engine, useEngine, usePosition } from '../lib/engine';
import type { Lyrics } from '../lib/lyrics';
import { myLrc, parseLrc, saveLrc, toLrc } from '../lib/myLrc';
import { toast, useStore } from '../lib/store';
import { forgetInfo, getLyrics } from '../lib/trackinfo';
import { fmtTime, sizedThumb } from '../lib/types';
import { Empty, TopBar } from '../components/ui';

/**
 * The LRC editor: timing the lyrics of the song that is playing by hand.
 * Write or paste the words, one line of the song to a line. Start the song from the top and press Space (or the
 * big button) at the moment each line begins: that moment is written against the line. Backspace takes the last
 * mark back and goes back three seconds. What is made is kept on this device for that song (it is then what the
 * lyrics page and the player show), and can be saved as an .lrc file.
 */
export default function LrcEditorPage() {
  const track = useEngine((s) => s.current);
  const playing = useEngine((s) => s.playing);
  const pos = usePosition(8);
  const id = track?.videoId || '';
  const kept = useStore(myLrc, (s) => (id ? s.by[id] : undefined));
  const [text, setText] = useState('');
  const [marks, setMarks] = useState<number[]>([]);
  const [tapping, setTapping] = useState(false);
  const [found, setFound] = useState<Lyrics | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const lines = useMemo(() => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), [text]);

  // A new song: its saved timing if it has one, else the words the providers have, to start from.
  useEffect(() => {
    let alive = true;
    setTapping(false);
    setFound(null);
    const mine = id ? parseLrc(myLrc.get().by[id] || '') : [];
    setText(mine.map((l) => l.text).join('\n'));
    setMarks(mine.map((l) => l.t));
    if (track && !mine.length)
      void getLyrics(track).then(
        (ly) => {
          if (!alive) return;
          setFound(ly);
          const words = ly.synced ? ly.lines.filter((l) => l.kind === 'line' && !l.bg).map((l) => l.text) : ly.plain;
          setText((t) => t || words.map((w) => w.trim()).filter(Boolean).join('\n'));
        },
        () => {},
      );
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = () => {
    if (marks.length >= lines.length) return;
    setMarks((m) => [...m, Math.max(0, Math.round((engine.now() - 0.12) * 100) / 100)]);
  };
  const undo = () => {
    if (!marks.length) return;
    engine.seek(Math.max(0, marks[marks.length - 1] - 3));
    setMarks((m) => m.slice(0, -1));
  };
  const start = () => {
    if (lines.length < 2) return toast('Write at least two lines first', 'info');
    setMarks([]);
    setTapping(true);
    engine.seek(0);
    if (!engine.getState().playing) engine.toggle();
  };
  // While timing, Space marks a line and Backspace takes one back, wherever the pointer is (but not while typing).
  useEffect(() => {
    if (!tapping) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.code === 'Space' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Space') mark();
        else undo();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  // The line that is waiting for its mark is kept in view.
  useEffect(() => {
    list.current?.querySelector('[data-next="true"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [marks.length, tapping]);
  const done = marks.length >= lines.length && lines.length > 0;
  useEffect(() => {
    if (tapping && done) setTapping(false);
  }, [tapping, done]);

  const timed = lines.slice(0, marks.length).map((l, i) => ({ t: marks[i], text: l }));
  const lrc = () => toLrc(timed, { title: track?.title, artist: track?.artist });
  const keep = () => {
    if (!track || timed.length < 2) return toast('Time at least two lines first', 'info');
    saveLrc(track.videoId, lrc());
    forgetInfo(track.videoId);
    toast(`Kept: ${timed.length} lines timed for “${track.title}”. The lyrics page now uses them`, 'ok');
  };
  const file = () => {
    if (!track || timed.length < 2) return toast('Time at least two lines first', 'info');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lrc()], { type: 'text/plain;charset=utf-8' }));
    a.download = `${`${track.artist} - ${track.title}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 90)}.lrc`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const drop = () => {
    if (!track) return;
    saveLrc(track.videoId, null);
    forgetInfo(track.videoId);
    setMarks([]);
    toast('Your timing for this song is gone: the providers’ lyrics are used again', 'ok');
  };
  const small = 'flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold transition hover:bg-white/20 disabled:opacity-40';

  return (
    <>
      <TopBar kicker="Lyrics" title="LRC editor" />
      {!track ? (
        <Empty icon={<TimerReset className="h-6 w-6" />} title="Play the song first">
          The editor times the lyrics of the song that is playing.{' '}
          <Link to="/" className="font-bold text-fg underline">
            Find one
          </Link>
          .
        </Empty>
      ) : (
        <>
          <section className="glass-soft mb-4 flex items-center gap-3.5 rounded-3xl p-3.5" aria-label="The song">
            <span className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-raise">{track.thumb && <img src={sizedThumb(track.thumb, 160)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[16px] font-extrabold">{track.title}</p>
              <p className="truncate text-[13px] text-dim">
                {track.artist} · <span className="font-mono">{fmtTime(pos)}</span>
                {kept ? ' · has your timing' : found?.synced ? ` · timed lyrics from ${found.source}` : ''}
              </p>
            </div>
            <button onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10">
              {playing ? <span className="flex gap-1">{[0, 1].map((i) => <i key={i} className="h-4 w-1.5 rounded-sm bg-current" />)}</span> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" strokeWidth={0} />}
            </button>
          </section>

          {!tapping && (
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-bold">The words, one line of the song to a line</span>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setMarks([]);
                }}
                rows={8}
                spellCheck={false}
                placeholder="Paste or write the lyrics here"
                className="w-full rounded-2xl bg-white/[0.08] p-3.5 text-[15px] leading-relaxed outline-none focus:bg-white/[0.12]"
              />
            </label>
          )}

          <div className="my-4 flex flex-wrap gap-2">
            <button onClick={start} disabled={lines.length < 2} className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-extrabold text-black disabled:opacity-50">
              <RotateCcw className="h-4 w-4" /> {marks.length ? 'Time it again from the top' : 'Start timing from the top'}
            </button>
            {tapping && (
              <button onClick={undo} disabled={!marks.length} className={small}>
                <Undo2 className="h-4 w-4" /> Take one back
              </button>
            )}
            <button onClick={keep} disabled={timed.length < 2} className={small}>
              <Save className="h-4 w-4" /> Keep for this song
            </button>
            <button onClick={file} disabled={timed.length < 2} className={small}>
              <Download className="h-4 w-4" /> Save .lrc
            </button>
            {kept && (
              <button onClick={drop} className={small}>
                <Trash2 className="h-4 w-4" /> Remove my timing
              </button>
            )}
          </div>

          {tapping && (
            <button onClick={mark} className="mb-4 flex h-20 w-full items-center justify-center rounded-3xl bg-accent text-[18px] font-extrabold text-white transition active:scale-[0.98]" aria-label="Mark: this line starts now">
              Press Space, or here, as the line starts
            </button>
          )}
          <p className="mb-2 text-[13px] font-semibold text-dim" role="status">
            {tapping ? `${marks.length} of ${lines.length} lines timed. Backspace takes the last one back.` : marks.length ? `${marks.length} of ${lines.length} lines timed.` : `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}. Nothing timed yet.`}
          </p>
          <ol ref={list} className="max-h-[46vh] overflow-y-auto rounded-2xl bg-white/[0.05] p-2" aria-label="The lines and their times">
            {lines.map((l, i) => (
              <li key={i} data-next={tapping && i === marks.length} className={`flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-[15px] ${tapping && i === marks.length ? 'bg-white/[0.12] font-bold' : i < marks.length ? '' : 'text-white/55'}`}>
                <span className="w-14 shrink-0 font-mono text-[12px] text-dim">{i < marks.length ? fmtTime(marks[i]) + (marks[i] % 1).toFixed(2).slice(1) : '–'}</span>
                <span className="min-w-0 flex-1">{l}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-2xl text-[13px] leading-relaxed text-faint">Kept on this device, for this song. “Keep” makes it the timing the lyrics page and the player use; “Remove my timing” goes back to the providers’ lyrics.</p>
        </>
      )}
    </>
  );
}
