import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BellRing, LockKeyhole, MicVocal, PanelTop, AlignCenter, ChevronsLeftRight, DatabaseBackup, History, Home, MoveHorizontal, Repeat1, Repeat2, ShieldOff, Sun, Waves, AlarmClock, ArrowDownUp, BookmarkCheck, CopyMinus, FileDown, FileUp, Flame, Footprints, Hourglass, ListEnd, Moon, Music2, Radar, ReceiptText, RotateCcw, ScanLine, Search, Smartphone, SmartphoneNfc, Sunrise, Timer, VolumeX, Volume1, Volume2, BedDouble, ListVideo, PanelTopOpen, Speech, Vibrate, AppWindow, DoorClosed, SkipForward, SkipBack, Repeat, CalendarX2, Hand, Ear, ListPlus, Trash2, Trophy, ClipboardCopy, FileSpreadsheet } from 'lucide-react';
import { engine, useEngine } from '../lib/engine';
import { allowMotion, arcQueue, dedupeQueue, exportQueue, extras, findLines, forgive, importQueue, jumpToChorus, live, playsToday, receipt, skippedSongs, type Arc, type ExtrasState } from '../lib/extras';
import { ab, allowNotify, backup, canNotify, clearAB, markA, markB, restore } from '../lib/more';
import { forgetSearch, more } from '../lib/moreStore';
import { toast, useStore } from '../lib/store';
import { fmtTime } from '../lib/types';
import { Spinner, TopBar } from '../components/ui';
import FeatFxCard from '../components/FeatFxCard';
import { canBuzz, canSpeak, copyPlaying, deleteQueue, exportLog, loadQueue, mostPlayed, plus, saveQueue } from '../lib/plus';

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
      <span className={`absolute top-1 h-6 w-8 rounded-full bg-[#fff] shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-all ${on ? 'left-[18px]' : 'left-1'}`} />
    </button>
  );
}
function Item({ n, icon, title, hint, children, extra }: { n: number; icon: ReactNode; title: string; hint: string; children?: ReactNode; extra?: ReactNode }) {
  return (
    <li className="glass-soft rounded-3xl p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-extrabold leading-tight">
            <span className="mr-1.5 font-mono text-[11px] font-medium text-faint">{String(n).padStart(2, '0')}</span>
            {title}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-dim">{hint}</p>
        </div>
        {children}
      </div>
      {extra && <div className="mt-3 pl-[3.25rem]">{extra}</div>}
    </li>
  );
}
const field = 'h-10 rounded-xl bg-white/10 px-3 text-sm font-bold outline-none focus:bg-white/[0.16]';
const btn = 'flex h-10 items-center justify-center gap-2 rounded-full bg-white/10 px-4 text-[13px] font-bold transition hover:bg-white/20 disabled:opacity-50';
const clock = (ms: number) => fmtTime(Math.max(0, Math.round(ms / 1000)));

/** Extras: twenty things other players don't do. */
export default function ExtrasPage() {
  const x = useStore(extras, (s) => s);
  const now = useStore(live, (s) => s);
  const current = useEngine((s) => s.current);
  const waiting = useEngine((s) => Math.max(0, s.queue.length - s.index - 1));
  const set = (p: Partial<ExtrasState>) => extras.set(p);
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const [lines, setLines] = useState<{ t: number; text: string }[] | null>(null);
  const [lineError, setLineError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const keepFile = useRef<HTMLInputElement>(null);
  const m = useStore(more, (s) => s);
  const loop = useStore(ab, (s) => s);
  const pl = useStore(plus, (s) => s);
  const [qName, setQName] = useState('');
  const [qError, setQError] = useState('');
  const top = mostPlayed(8);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const motion = async (key: 'shake' | 'flip', on: boolean) => {
    if (on && !(await allowMotion())) return toast('This phone didn’t allow the page to read its motion sensors', 'error');
    set({ [key]: on });
  };
  const run = async (name: string, job: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await job();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };
  const find = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return setLineError('Type a word or two from the song.');
    setLineError('');
    void run('find', async () => {
      try {
        setLines(await findLines(q));
      } catch (err) {
        setLines(null);
        setLineError((err as Error).message);
      }
    });
  };
  const arc = (shape: Arc) =>
    run(`arc-${shape}`, async () => {
      const r = await arcQueue(shape);
      toast(r.placed >= 2 ? `Queue put in order by tempo for ${r.placed} of ${r.of} songs` : 'Too few of the waiting songs have a known tempo to put them in order', r.placed >= 2 ? 'ok' : undefined);
    });
  const skipped = skippedSongs();
  const today = Math.floor(now.today / 60);
  const pct = Math.min(100, Math.round((now.today / (x.goalMin * 60)) * 100));

  return (
    <>
      <TopBar kicker="Library" title="Extras" />
      <p className="mb-5 max-w-3xl text-[14px] leading-relaxed text-dim">
        A sound effect for featured verses, and fifty-five extras. The first thirteen are habits: switch one on and the player keeps to it. Then seven tools for the song and the queue you have now, twelve things borrowed from open-source players, four more for lyrics and notifications, and nineteen more at the end. Everything here runs on this device, and is kept on it.
      </p>

      <FeatFxCard />

      <h2 className="mb-3 font-display text-xl font-extrabold tracking-tight">Habits</h2>
      <ul className="grid gap-3 lg:grid-cols-2">
        <Item n={1} icon={<Smartphone />} title="Shake to skip" hint="Give the phone a shake and the next song plays. For when your hands are busy.">
          <Switch on={x.shake} onChange={(v) => void motion('shake', v)} label="Shake to skip" />
        </Item>
        <Item n={2} icon={<SmartphoneNfc />} title="Face down to pause" hint="Lay the phone on its face and the music waits; pick it up and it carries on.">
          <Switch on={x.flip} onChange={(v) => void motion('flip', v)} label="Face down to pause" />
        </Item>
        <Item n={3} icon={<RotateCcw />} title="Rewind on resume" hint="Come back after more than two minutes and the last five seconds are played again, so you know where you are.">
          <Switch on={x.rewind} onChange={(v) => set({ rewind: v })} label="Rewind on resume" />
        </Item>
        <Item n={4} icon={<Sunrise />} title="Gentle start" hint="After half a minute or more of silence, the sound comes up over three seconds instead of all at once.">
          <Switch on={x.gentle} onChange={(v) => set({ gentle: v })} label="Gentle start" />
        </Item>
        <Item
          n={5}
          icon={<Radar />}
          title="Skip memory"
          hint="A song you skip within its first half-minute three times is passed over from then on, until you forgive it."
          extra={
            skipped.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {skipped.slice(0, 6).map((s) => (
                  <button key={s.id} onClick={() => forgive(s.id)} className="max-w-[12rem] truncate rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-bold hover:bg-white/20" title="Forgive this song">
                    {s.title} ✕
                  </button>
                ))}
                <button onClick={() => forgive()} className="rounded-full px-3 py-1.5 text-[12px] font-bold text-dim hover:bg-white/10">
                  Forgive all ({skipped.length})
                </button>
              </div>
            )
          }
        >
          <Switch on={x.skipMemory} onChange={(v) => set({ skipMemory: v })} label="Skip memory" />
        </Item>
        <Item n={6} icon={<ListEnd />} title="Stop after a number of songs" hint={x.stopAfter ? `Playback stops ${now.left <= 1 ? 'when this song is over' : `after ${now.left} more songs`}.` : 'Not a timer: a count. “Three more songs, then bed.”'}>
          <select aria-label="Stop after how many songs" value={x.stopAfter} onChange={(e) => set({ stopAfter: Number(e.target.value) })} className={field}>
            {[0, 1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n ? `${n} song${n === 1 ? '' : 's'}` : 'Off'}
              </option>
            ))}
          </select>
        </Item>
        <Item
          n={7}
          icon={<Timer />}
          title="Focus timer"
          hint={now.focus ? (now.focus.phase === 'music' ? `Music for another ${clock(now.focus.until - Date.now())}, then quiet.` : `Quiet for another ${clock(now.focus.until - Date.now())}, then music.`) : 'Music while you work, silence for the break, and round again.'}
          extra={
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-dim">
              <select aria-label="Minutes of music" value={x.focusWork} onChange={(e) => set({ focusWork: Number(e.target.value) })} className={field} disabled={x.focus}>
                {[1, 15, 25, 45, 50].map((n) => (
                  <option key={n} value={n}>
                    {n} min music
                  </option>
                ))}
              </select>
              <select aria-label="Minutes of quiet" value={x.focusBreak} onChange={(e) => set({ focusBreak: Number(e.target.value) })} className={field} disabled={x.focus}>
                {[1, 5, 10, 15].map((n) => (
                  <option key={n} value={n}>
                    {n} min quiet
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <Switch on={x.focus} onChange={(v) => set({ focus: v })} label="Focus timer" />
        </Item>
        <Item
          n={8}
          icon={<AlarmClock />}
          title="Wake-up alarm"
          hint="At the time you set, what you were last playing (or your liked songs) starts quietly and comes up over twenty seconds. The app has to be open: a web page can’t wake a sleeping phone."
          extra={<input type="time" aria-label="Alarm time" value={x.alarmAt} onChange={(e) => set({ alarmAt: e.target.value || '07:00' })} className={field} />}
        >
          <Switch on={x.alarm} onChange={(v) => set({ alarm: v })} label="Wake-up alarm" />
        </Item>
        <Item
          n={9}
          icon={<Moon />}
          title="Night volume cap"
          hint="Between the hours you choose the volume can’t go above your limit, however the slider is pushed."
          extra={
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="From hour" value={x.nightFrom} onChange={(e) => set({ nightFrom: Number(e.target.value) })} className={field}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    from {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
              <select aria-label="To hour" value={x.nightTo} onChange={(e) => set({ nightTo: Number(e.target.value) })} className={field}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    to {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
              <select aria-label="Loudest allowed" value={x.nightMax} onChange={(e) => set({ nightMax: Number(e.target.value) })} className={field}>
                {[0.2, 0.3, 0.4, 0.5, 0.6].map((n) => (
                  <option key={n} value={n}>
                    at most {n * 100}%
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <Switch on={x.night} onChange={(v) => set({ night: v })} label="Night volume cap" />
        </Item>
        <Item
          n={10}
          icon={<Footprints />}
          title="Cadence lock"
          hint="For running: every song is sped up or slowed down (by 15% at most) to land on the steps a minute you run at."
          extra={
            <label className="flex items-center gap-3 text-[13px] font-bold">
              <input type="range" min={120} max={190} step={5} value={x.cadenceBpm} onChange={(e) => set({ cadenceBpm: Number(e.target.value) })} className="bar thumb flex-1" style={{ ['--fill' as string]: `${((x.cadenceBpm - 120) / 70) * 100}%` }} aria-label="Steps a minute" />
              <span className="w-20 shrink-0 font-mono">{x.cadenceBpm} BPM</span>
            </label>
          }
        >
          <Switch on={x.cadence} onChange={(v) => set({ cadence: v })} label="Cadence lock" />
        </Item>
        <Item n={11} icon={<ScanLine />} title="Scan" hint="Twenty seconds from the middle of each song, then the next: a quick way through a long queue. Switch it off when one catches your ear and it plays on.">
          <Switch on={x.scan} onChange={(v) => set({ scan: v })} label="Scan" />
        </Item>
        <Item n={12} icon={<BookmarkCheck />} title="Long-track bookmarks" hint="Anything over ten minutes (a DJ set, a live recording) is picked up where you left it, even days later.">
          <Switch on={x.bookmarks} onChange={(v) => set({ bookmarks: v })} label="Long-track bookmarks" />
        </Item>
        <Item n={13} icon={<VolumeX />} title="Pause on mute" hint="Turn the volume all the way down and the song waits for you instead of playing on unheard; turn it up and it carries on.">
          <Switch on={x.mutePause} onChange={(v) => set({ mutePause: v })} label="Pause on mute" />
        </Item>
      </ul>

      <h2 className="mb-3 mt-8 font-display text-xl font-extrabold tracking-tight">Tools</h2>
      <ul className="grid gap-3 lg:grid-cols-2">
        <Item n={14} icon={<Music2 />} title="Jump to the chorus" hint="Finds the line the song sings most often and goes straight to it. Needs timed lyrics.">
          <button onClick={() => void run('chorus', jumpToChorus)} disabled={!current || busy === 'chorus'} className={btn}>
            {busy === 'chorus' ? <Spinner className="h-4 w-4" /> : null} Chorus
          </button>
        </Item>
        <Item
          n={15}
          icon={<Search />}
          title="Find in lyrics"
          hint="Type a few words you remember from the song that is playing, and go to the moment they are sung."
          extra={
            <>
              <form onSubmit={find} noValidate className="flex gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="words from the song" maxLength={80} aria-label="Words from the song" aria-invalid={!!lineError} className={`${field} min-w-0 flex-1 font-semibold`} disabled={!current} />
                <button type="submit" disabled={!current || busy === 'find'} className={btn}>
                  {busy === 'find' ? <Spinner className="h-4 w-4" /> : 'Find'}
                </button>
              </form>
              {lineError && (
                <p role="alert" className="mt-2 text-[13px] font-semibold text-amber">
                  {lineError}
                </p>
              )}
              {lines && (
                <ul className="mt-2 max-h-48 overflow-y-auto" aria-label="Lines found">
                  {lines.length === 0 && <li className="text-[13px] text-dim">No line of this song holds those words.</li>}
                  {lines.map((l, i) => (
                    <li key={i}>
                      <button onClick={() => engine.seek(Math.max(0, l.t - 0.3))} className="flex w-full items-baseline gap-3 rounded-xl px-2 py-1.5 text-left text-[14px] hover:bg-white/10">
                        <span className="shrink-0 font-mono text-[12px] text-dim">{fmtTime(l.t)}</span>
                        <span className="min-w-0 flex-1 font-semibold">{l.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          }
        />
        <Item
          n={16}
          icon={<ArrowDownUp />}
          title="Energy arc"
          hint={`Puts the ${waiting} waiting song${waiting === 1 ? '' : 's'} in order by tempo: building up, winding down, or rising to a peak and coming back.`}
          extra={
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['build', 'Build up'],
                  ['wind', 'Wind down'],
                  ['wave', 'Peak in the middle'],
                ] as [Arc, string][]
              ).map(([id, label]) => (
                <button key={id} onClick={() => void arc(id)} disabled={waiting < 2 || !!busy} className={btn}>
                  {busy === `arc-${id}` && <Spinner className="h-4 w-4" />} {label}
                </button>
              ))}
            </div>
          }
        />
        <Item n={17} icon={<CopyMinus />} title="Remove repeats" hint="Takes out of the queue every song that is already in it: the same title by the same artist, whatever version or source.">
          <button
            onClick={() => {
              const n = dedupeQueue();
              toast(n ? `${n} repeat${n === 1 ? '' : 's'} taken out of the queue` : 'No song is in the queue twice', n ? 'ok' : undefined);
            }}
            disabled={waiting < 1}
            className={btn}
          >
            Clean
          </button>
        </Item>
        <Item
          n={18}
          icon={<FileDown />}
          title="Queue as a file"
          hint="Save the queue to a file, or open one somebody sent you and get exactly their queue, in their order, at their song."
          extra={
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => {
                  const n = exportQueue();
                  toast(n ? `Queue saved: ${n} songs` : 'The queue is empty', n ? 'ok' : undefined);
                }}
                className={btn}
              >
                <FileDown className="h-4 w-4" /> Save
              </button>
              <button onClick={() => file.current?.click()} className={btn}>
                <FileUp className="h-4 w-4" /> Open
              </button>
              <input
                ref={file}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label="Open a saved queue"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void run('import', async () => toast(`Queue opened: ${await importQueue(f)} songs`, 'ok'));
                }}
              />
            </div>
          }
        />
        <Item n={19} icon={<ReceiptText />} title="Listening receipt" hint={`Today’s songs printed as a till receipt, saved as a picture to share. ${playsToday().length} song${playsToday().length === 1 ? '' : 's'} on it so far.`}>
          <button onClick={() => (receipt(), toast('Receipt saved as a picture', 'ok'))} className={btn}>
            Print
          </button>
        </Item>
        <Item
          n={20}
          icon={<Flame />}
          title="Daily goal and streak"
          hint={x.goal ? `${today} of ${x.goalMin} minute${x.goalMin === 1 ? '' : 's'} today. Streak: ${now.streak} day${now.streak === 1 ? '' : 's'}.` : 'Set a number of minutes of music a day and keep a streak going.'}
          extra={
            x.goal && (
              <div className="flex items-center gap-3">
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Today’s goal">
                  <span className="block h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                </span>
                <select aria-label="Minutes a day" value={x.goalMin} onChange={(e) => set({ goalMin: Number(e.target.value) })} className={field}>
                  {[1, 15, 30, 45, 60, 90, 120].map((n) => (
                    <option key={n} value={n}>
                      {n} min
                    </option>
                  ))}
                </select>
              </div>
            )
          }
        >
          <Switch on={x.goal} onChange={(v) => set({ goal: v })} label="Daily goal and streak" />
        </Item>
      </ul>
      <h2 className="mb-1 mt-8 font-display text-xl font-extrabold tracking-tight">From open-source players</h2>
      <p className="mb-3 max-w-3xl text-[13px] leading-snug text-dim">Twelve things found in open-source players on GitHub that this one lacked. Each is written for this app; the name after it says where the idea is from.</p>
      <ul className="grid gap-3 lg:grid-cols-2">
        <Item n={21} icon={<Waves />} title="Fade on pause and resume" hint="The sound dips away when you pause and comes back in when you play, instead of cutting. From Retro Music and Namida.">
          <select aria-label="Fade length" value={m.fade} onChange={(e) => more.set({ fade: Number(e.target.value) })} className={field}>
            {[0, 200, 500, 1000].map((n) => (
              <option key={n} value={n}>
                {n ? `${n / 1000} s` : 'Off'}
              </option>
            ))}
          </select>
        </Item>
        <Item n={22} icon={<Repeat1 />} title="Pause on repeat" hint="With repeat-one on, the song goes back to its start and waits there instead of playing again. From Auxio.">
          <Switch on={m.pauseOnRepeat} onChange={(v) => more.set({ pauseOnRepeat: v })} label="Pause on repeat" />
        </Item>
        <Item n={23} icon={<History />} title="Count a play after…" hint="A song goes into your history and play counts only once you have heard this much of it, so a song you skipped at once isn’t counted. From Namida and RiMusic.">
          <select aria-label="Count a play after" value={m.minListen} onChange={(e) => more.set({ minListen: Number(e.target.value) })} className={field}>
            {[0, 10, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n ? `${n} s` : 'At once'}
              </option>
            ))}
          </select>
        </Item>
        <Item n={24} icon={<Sun />} title="Keep the screen on" hint="While the player is open and a song is playing, the screen doesn’t dim or lock: for lyrics, or a phone on a stand. From Retro Music and RiMusic.">
          <Switch on={m.awake} onChange={(v) => more.set({ awake: v })} label="Keep the screen on" />
        </Item>
        <Item n={25} icon={<ChevronsLeftRight />} title="Double-tap the cover to seek" hint="Two quick taps on the left half of the cover go back, on the right half go forward. From Namida.">
          <select aria-label="Double-tap step" value={m.dtap} onChange={(e) => more.set({ dtap: Number(e.target.value) })} className={field}>
            {[0, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n ? `${n} s` : 'Off'}
              </option>
            ))}
          </select>
        </Item>
        <Item n={26} icon={<MoveHorizontal />} title="Swipe the mini player" hint="Swipe the bar at the bottom left for the next song, right for the one before. From ViMusic and RiMusic.">
          <Switch on={m.swipeMini} onChange={(v) => more.set({ swipeMini: v })} label="Swipe the mini player" />
        </Item>
        <Item n={27} icon={<Search />} title="Search history" hint="Your last twenty searches wait on the Search page, one touch away. Switch it off and nothing you search is kept. From ViMusic.">
          <Switch
            on={m.searchHistory}
            onChange={(v) => {
              more.set({ searchHistory: v });
              if (!v) forgetSearch();
            }}
            label="Search history"
          />
        </Item>
        <Item n={28} icon={<Home />} title="Open on" hint="The page the app shows when it opens. From InnerTune.">
          <select aria-label="Open on" value={m.startPage} onChange={(e) => more.set({ startPage: e.target.value as 'home' | 'search' | 'library' })} className={field}>
            <option value="home">Home</option>
            <option value="search">Search</option>
            <option value="library">Library</option>
          </select>
        </Item>
        <Item n={29} icon={<AlignCenter />} title="Lyrics alignment" hint="Where the lines of the lyrics sit. From InnerTune.">
          <select aria-label="Lyrics alignment" value={m.lyricAlign} onChange={(e) => more.set({ lyricAlign: e.target.value as 'left' | 'center' | 'right' })} className={field}>
            <option value="left">Left</option>
            <option value="center">Centre</option>
            <option value="right">Right</option>
          </select>
        </Item>
        <Item n={30} icon={<ShieldOff />} title="Hide explicit songs" hint="Songs marked explicit are left out of searches, and passed over when the queue arrives at one. From InnerTune.">
          <Switch on={m.hideExplicit} onChange={(v) => more.set({ hideExplicit: v })} label="Hide explicit songs" />
        </Item>
        <Item
          n={31}
          icon={<Repeat2 />}
          title="A–B repeat"
          hint={loop.a == null ? 'Mark where a part starts and where it ends, and it plays round and round: for learning a solo or a verse. From mpv and VLC.' : loop.b == null ? `A is at ${fmtTime(loop.a)}. Mark B where the part ends.` : `Repeating ${fmtTime(loop.a)} to ${fmtTime(loop.b)}.`}
          extra={
            <div className="flex flex-wrap gap-2">
              <button onClick={markA} disabled={!current} className={btn}>
                Mark A
              </button>
              <button onClick={markB} disabled={!current || loop.a == null} className={btn}>
                Mark B
              </button>
              <button onClick={clearAB} disabled={loop.a == null} className={btn}>
                Clear
              </button>
            </div>
          }
        />
        <Item
          n={32}
          icon={<DatabaseBackup />}
          title="Backup and restore"
          hint="Everything kept on this device (settings, sound presets, extras, search history, what the app has learnt about songs) as one file, to carry to another phone or keep safe. Your account isn’t in it. From Retro Music and InnerTune."
          extra={
            <div className="flex flex-wrap gap-2">
              <button onClick={() => toast(`Backup saved: ${backup()} things`, 'ok')} className={btn}>
                <FileDown className="h-4 w-4" /> Back up
              </button>
              <button onClick={() => keepFile.current?.click()} className={btn}>
                <FileUp className="h-4 w-4" /> Restore
              </button>
              <input
                ref={keepFile}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label="Restore a backup"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f)
                    void run('restore', async () => {
                      const n = await restore(f);
                      toast(`Restored ${n} things. Reloading…`, 'ok');
                      window.setTimeout(() => window.location.reload(), 900);
                    });
                }}
              />
            </div>
          }
        />
      </ul>
      <h2 className="mb-3 mt-8 font-display text-xl font-extrabold tracking-tight">Lyrics everywhere, notifications</h2>
      <ul className="grid gap-3 lg:grid-cols-2">
        <Item n={33} icon={<MicVocal />} title="Lyrics on the mini player" hint="While a line is being sung, the bar at the bottom shows it in place of the artist, on every page of the app.">
          <Switch on={m.lyricMini} onChange={(v) => more.set({ lyricMini: v })} label="Lyrics on the mini player" />
        </Item>
        <Item n={34} icon={<PanelTop />} title="Lyrics in the tab’s title" hint="The line being sung is the title of the browser tab, so it can be read from another tab or the taskbar.">
          <Switch on={m.lyricTitle} onChange={(v) => more.set({ lyricTitle: v })} label="Lyrics in the tab’s title" />
        </Item>
        <Item n={35} icon={<LockKeyhole />} title="Lyrics on the lock screen" hint="The lock screen, the media notification, a watch or a car’s display show the line being sung where the artist’s name is, and the artist again between lines.">
          <Switch on={m.lyricLock} onChange={(v) => more.set({ lyricLock: v })} label="Lyrics on the lock screen" />
        </Item>
        <Item n={36} icon={<BellRing />} title="Song notifications" hint={canNotify() ? 'When a new song starts while the app is in the background, a notification says what it is.' : 'This app’s window can’t show web notifications. On Android the system’s own media notification shows the song, with the controls.'}>
          <Switch
            on={m.notify && canNotify()}
            onChange={async (v) => {
              if (v && !(await allowNotify())) return toast(canNotify() ? 'Notifications are blocked for this site: allow them in the browser’s site settings' : 'This window can’t show notifications', 'error');
              more.set({ notify: v });
            }}
            label="Song notifications"
          />
        </Item>
      </ul>

      <h2 className="mb-3 mt-9 font-display text-xl font-extrabold tracking-tight">Nineteen more</h2>
      <ul className="grid gap-3 lg:grid-cols-2" aria-label="Nineteen more extras">
        <Item n={37} icon={<Volume1 />} title="Volume limit" hint={pl.volCap ? `The volume never goes above ${pl.volCap}%, whoever turns it up.` : 'A ceiling for the volume, at any hour: for small ears, shared rooms, or your own.'}>
          <select value={pl.volCap} onChange={(e) => plus.set({ volCap: Number(e.target.value) })} aria-label="Volume limit" className={field}><option value={0} className="bg-raise">No limit</option><option value={40} className="bg-raise">40%</option><option value={50} className="bg-raise">50%</option><option value={60} className="bg-raise">60%</option><option value={70} className="bg-raise">70%</option><option value={80} className="bg-raise">80%</option><option value={90} className="bg-raise">90%</option></select>
        </Item>
        <Item n={38} icon={<Volume2 />} title="Opening volume" hint="The app opens at this volume every time, instead of wherever it was left: no loud surprise first thing in the morning.">
          <select value={pl.openVol} onChange={(e) => plus.set({ openVol: Number(e.target.value) })} aria-label="Opening volume" className={field}><option value={0} className="bg-raise">As left</option><option value={20} className="bg-raise">20%</option><option value={30} className="bg-raise">30%</option><option value={40} className="bg-raise">40%</option><option value={50} className="bg-raise">50%</option><option value={60} className="bg-raise">60%</option><option value={80} className="bg-raise">80%</option></select>
        </Item>
        <Item
          n={39}
          icon={<BedDouble />}
          title="Bedtime"
          hint={pl.bedtime ? `At ${pl.bedtime} the music fades over eight seconds and stops, once a day.` : 'A time of day, not a countdown: at that time the music fades away and stops.'}
          extra={pl.bedtime ? <input type="time" aria-label="Bedtime" value={pl.bedtime} onChange={(e) => plus.set({ bedtime: e.target.value || '23:00' })} className={field} /> : undefined}
        >
          <Switch on={!!pl.bedtime} onChange={(v) => plus.set({ bedtime: v ? '23:00' : '' })} label="Bedtime" />
        </Item>
        <Item n={40} icon={<ListVideo />} title="Up next" hint="A few seconds before a song ends, a small label at the top says what comes after it.">
          <select value={pl.upNext} onChange={(e) => plus.set({ upNext: Number(e.target.value) })} aria-label="Up next" className={field}><option value={0} className="bg-raise">Off</option><option value={10} className="bg-raise">10 s before</option><option value={20} className="bg-raise">20 s before</option><option value={30} className="bg-raise">30 s before</option></select>
        </Item>
        <Item n={41} icon={<PanelTopOpen />} title="Now-playing banner" hint="When a new song starts and the player isn’t open, its cover, title and artist show at the top of the page for a moment.">
          <Switch on={pl.banner} onChange={(v) => plus.set({ banner: v })} label="Now-playing banner" />
        </Item>
        <Item n={42} icon={<Speech />} title="Announce songs" hint={canSpeak() ? 'Like a radio presenter: the device’s own voice says the title and the artist as each song starts, and the song steps back while it does.' : 'This browser has no voice to speak with, so this can’t be switched on here.'}>
          <Switch on={pl.announce && canSpeak()} onChange={(v) => (canSpeak() ? plus.set({ announce: v }) : toast('This browser has no speech voice'))} label="Announce songs" />
        </Item>
        <Item n={43} icon={<Vibrate />} title="Buzz on a new song" hint={canBuzz() ? 'The phone gives one short buzz when the song changes, so you know without looking. (iPhones don’t let web pages vibrate.)' : 'This device doesn’t let a web page vibrate it.'}>
          <Switch on={pl.buzz && canBuzz()} onChange={(v) => (canBuzz() ? plus.set({ buzz: v }) : toast('This device can’t be vibrated by a web page'))} label="Buzz on a new song" />
        </Item>
        <Item n={44} icon={<AppWindow />} title="Cover as the tab’s icon" hint="The little icon on the browser tab becomes the cover of the song that is playing, so the tab can be found among many.">
          <Switch on={pl.tabIcon} onChange={(v) => plus.set({ tabIcon: v })} label="Cover as the tab’s icon" />
        </Item>
        <Item n={45} icon={<DoorClosed />} title="Ask before closing" hint="Closing the tab while music is playing asks first, so a slip of the hand doesn’t stop the music.">
          <Switch on={pl.askClose} onChange={(v) => plus.set({ askClose: v })} label="Ask before closing" />
        </Item>
        <Item n={46} icon={<SkipForward />} title="Skip every intro" hint={pl.skipStart ? `Every song starts ${pl.skipStart} seconds in.` : 'Every song starts a few seconds in: past the count-in, the tape hiss, the talking.'}>
          <span className="flex items-center gap-2 text-[13px] font-semibold text-dim"><input type="number" inputMode="numeric" min={0} max={60} step={1} value={pl.skipStart} onChange={(e) => plus.set({ skipStart: Math.min(60, Math.max(0, Math.round(Number(e.target.value) || 0))) })} aria-label="Seconds to skip at the start of every song" className={`${field} w-20 text-center font-mono`} /> s</span>
        </Item>
        <Item n={47} icon={<SkipBack />} title="Cut every outro" hint={pl.skipEnd ? `Every song is left ${pl.skipEnd} seconds before its end.` : 'Every song is left a few seconds before its end: no long fade-outs, no silence.'}>
          <span className="flex items-center gap-2 text-[13px] font-semibold text-dim"><input type="number" inputMode="numeric" min={0} max={60} step={1} value={pl.skipEnd} onChange={(e) => plus.set({ skipEnd: Math.min(60, Math.max(0, Math.round(Number(e.target.value) || 0))) })} aria-label="Seconds to cut from the end of every song" className={`${field} w-20 text-center font-mono`} /> s</span>
        </Item>
        <Item n={48} icon={<Repeat />} title="Play each song more than once" hint="Every song is played this many times before the queue moves on: for learning words, or a dance.">
          <select value={pl.times} onChange={(e) => plus.set({ times: Number(e.target.value) })} aria-label="How many times each song is played" className={field}><option value={1} className="bg-raise">Once</option><option value={2} className="bg-raise">Twice</option><option value={3} className="bg-raise">3 times</option><option value={4} className="bg-raise">4 times</option><option value={5} className="bg-raise">5 times</option></select>
        </Item>
        <Item n={49} icon={<CalendarX2 />} title="No repeats" hint="When the queue arrives at a song you heard lately, it is passed over. A song you choose yourself always plays.">
          <select value={pl.noRepeat} onChange={(e) => plus.set({ noRepeat: Number(e.target.value) })} aria-label="No repeats within" className={field}><option value={0} className="bg-raise">Off</option><option value={1} className="bg-raise">1 hour</option><option value={3} className="bg-raise">3 hours</option><option value={12} className="bg-raise">12 hours</option><option value={24} className="bg-raise">A day</option></select>
        </Item>
        <Item n={50} icon={<Hand />} title="Still listening?" hint="When nobody has touched the app for this long, the music is paused: no playing to an empty room all night. (The buttons on the lock screen don’t count as a touch.)">
          <select value={pl.idle} onChange={(e) => plus.set({ idle: Number(e.target.value) })} aria-label="Pause when untouched for" className={field}><option value={0} className="bg-raise">Never</option><option value={60} className="bg-raise">1 hour</option><option value={120} className="bg-raise">2 hours</option><option value={180} className="bg-raise">3 hours</option><option value={240} className="bg-raise">4 hours</option></select>
        </Item>
        <Item n={51} icon={<Ear />} title="A rest for your ears" hint="After this much listening, a label at the top suggests a few quiet minutes. It only suggests: the music carries on.">
          <select value={pl.rest} onChange={(e) => plus.set({ rest: Number(e.target.value) })} aria-label="Remind me to rest after" className={field}><option value={0} className="bg-raise">Off</option><option value={30} className="bg-raise">30 minutes</option><option value={45} className="bg-raise">45 minutes</option><option value={60} className="bg-raise">An hour</option><option value={90} className="bg-raise">90 minutes</option></select>
        </Item>
        <Item
          n={52}
          icon={<ListPlus />}
          title="Saved queues"
          hint="Keep the queue you have now under a name, and bring it back another day. Up to eight."
          extra={
            <>
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  const problem = saveQueue(qName);
                  setQError(problem);
                  if (!problem) {
                    toast(`Saved the queue as “${qName.trim()}”`, 'ok');
                    setQName('');
                  }
                }}
                className="flex gap-2"
              >
                <input value={qName} onChange={(e) => setQName(e.target.value)} maxLength={30} placeholder="A name: Sunday morning…" aria-label="Name for the queue" aria-invalid={!!qError} aria-describedby={qError ? 'pq-err' : undefined} className={`${field} min-w-0 flex-1`} />
                <button type="submit" className={btn}>
                  Save
                </button>
              </form>
              {qError && (
                <p id="pq-err" role="alert" className="mt-1.5 text-[13px] font-semibold text-amber">
                  {qError}
                </p>
              )}
              {pl.queues.length > 0 && (
                <ul className="mt-2 grid gap-1" aria-label="Saved queues">
                  {pl.queues.map((q) => (
                    <li key={q.name} className="flex items-center gap-2 rounded-xl bg-white/[0.06] py-1 pl-3 pr-1 text-[13px]">
                      <button onClick={() => loadQueue(q.name)} className="min-w-0 flex-1 truncate py-1.5 text-left font-semibold hover:underline" aria-label={`Play the queue ${q.name}`}>
                        {q.name} <span className="font-normal text-dim">· {q.tracks.length} songs</span>
                      </button>
                      <button onClick={() => deleteQueue(q.name)} aria-label={`Delete the queue ${q.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          }
        />
        <Item
          n={53}
          icon={<Trophy />}
          title="Most played here"
          hint={top.length ? 'The songs this device has played most, counted here and nowhere else.' : 'The songs this device has played most. Nothing has been counted yet: a song counts once twenty seconds of it have been heard.'}
          extra={
            top.length ? (
              <ol className="grid gap-1" aria-label="Most played on this device">
                {top.map(({ track, plays }, i) => (
                  <li key={track.videoId}>
                    <button onClick={() => engine.playQueue(top.map((x) => x.track), i)} className="flex w-full items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-left text-[13px] hover:bg-white/[0.1]">
                      <span className="w-5 shrink-0 font-mono text-faint">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold">
                        {track.title} <span className="font-normal text-dim">· {track.artist}</span>
                      </span>
                      <span className="shrink-0 font-mono text-dim">{plays}×</span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : undefined
          }
        />
        <Item n={54} icon={<ClipboardCopy />} title="Copy what’s playing" hint="The title and the artist of the song that is playing, with a link that opens it here, on the clipboard: to paste to a friend.">
          <button onClick={() => void copyPlaying()} disabled={!current} className={btn}>
            Copy
          </button>
        </Item>
        <Item n={55} icon={<FileSpreadsheet />} title="Listening log" hint={`Every song this device has played (the last six hundred), with when: saved as a spreadsheet file. ${pl.log.length} in it so far.`}>
          <button onClick={() => toast(`Saved ${exportLog()} plays as a CSV file`, 'ok')} disabled={!pl.log.length} className={btn}>
            Save
          </button>
        </Item>
      </ul>
      <p className="mt-6 flex items-center gap-2 text-xs text-faint">
        <Hourglass className="h-3.5 w-3.5" /> Timers, the alarm and the motion sensors work while the app is open; a web page is put to sleep with the phone.
      </p>
    </>
  );
}
