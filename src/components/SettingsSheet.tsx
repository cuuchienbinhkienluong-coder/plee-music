import { openShortcuts } from '../lib/extensions';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Upload, Volume2, Sparkles, CircleCheck, SlidersHorizontal, Moon, SunMoon, ALargeSmall, CircleSlash2, Droplet, Droplets, Contrast, Expand, Maximize2, Clock, Film, Smartphone, Signature, EyeOff, Globe, Languages, ChevronDown, Gauge, Download, Baseline, Puzzle, FlaskConical, MonitorUp, Palette, Search as SearchIcon, Keyboard } from 'lucide-react';
import { useAuth, userName } from '../contexts/AuthContext';
import { LANGS } from '../lib/langs';
import { LYRIC_FONTS, customFont, removeCustomFont, setCustomFont } from '../lib/fonts';
import { APP_FONTS, LABS, LYRIC_PROVIDERS, PLAYER_STYLES, settings, toast, ui, useStore, type AppFont, eff, type Perf, LYRIC_UI } from '../lib/store';
import { canBlur, deviceLang } from '../lib/appearance';
import { langName } from '../lib/langs';
import { api } from '../lib/api';
import { appUrl, share } from '../lib/share';
import { sourcePrefs, useSources } from '../lib/sources';
import { connectListenBrainz, disconnectListenBrainz, scrobble } from '../lib/scrobble';
import { connectDiscord, disconnectDiscord, discord } from '../lib/discord';
import { presence, setPresence } from '../lib/presence';
import SoundMods from './SoundMods';
import { SourceLogo } from './SourcePicker';
import { ModePicker } from './MixPanel';
import { analysis, clearAnalysis } from '../lib/trackinfo';
import { Sheet, Spinner } from './ui';
import { inApp } from '../lib/native';


function Row({ title, hint, children, icon, lock }: { title: string; hint?: string; children: ReactNode; icon?: ReactNode; /** The performance mode is holding this setting. */ lock?: boolean }) {
  const perf = useStore(settings, (x) => x.perf);
  if (lock) hint = `Set by ${perf === 'lite' ? 'Lite' : 'Medium'} mode, at the top of Settings. ${hint || ''}`;
  return (
    <div className="set-row flex items-center justify-between gap-4 py-2.5">
      {icon && <span className="grid w-6 shrink-0 place-items-center self-center text-white/85 [&>svg]:h-[22px] [&>svg]:w-[22px]">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p className={`text-[15px] font-bold ${hint ? 'set-title' : ''}`}>{title}</p>
        {hint && <p className="set-hint text-[13px] leading-snug text-dim">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-8 w-[54px] shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}
    >
      <span className={`absolute top-1 h-6 w-8 rounded-full bg-[#fff] shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-all ${on ? 'left-[18px]' : 'left-1'}`} />
    </button>
  );
}

/** A row of choices where one is picked, like the theme switch. */
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} role="radio" aria-checked={value === id} onClick={() => onChange(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** A slider with its value written beside it and a way back to the usual value. */
function Dial({ id, label, hint, value, min, max, step, usual, show, onChange }: { id: string; label: string; hint: string; value: number; min: number; max: number; step: number; usual: number; show: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-bold">
          {label}
        </label>
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm text-dim">{show(value)}</span>
          {value !== usual && (
            <button type="button" onClick={() => onChange(usual)} className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20">
              Reset
            </button>
          )}
        </span>
      </div>
      <p className="mb-2 text-[13px] leading-snug text-dim">{hint}</p>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="range w-full" style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} />
    </div>
  );
}

/** Rich Presence: what is playing, sent to the bridge program on this computer, which sets the Discord status. */
function PresenceRow() {
  const p = useStore(presence, (x) => x);
  const [how, setHow] = useState(false);
  return (
    <div className="py-2.5">
      <Row
        title="Discord Rich Presence (bridge)"
        hint={
          !p.on
            ? 'Shows “Listening to …” on your Discord profile, with the song, the cover and a progress bar. It needs a small bridge program running on this computer.'
            : p.state === 'connected'
              ? `${p.discord ? 'Connected to the bridge and to Discord' : 'Connected to the bridge; it is still looking for the Discord app'}.${p.last ? ` Showing: ${p.last}` : ''}`
              : 'Looking for the bridge on this computer (127.0.0.1:6473). Start it and this connects by itself.'
        }
      >
        <Switch on={p.on} onChange={setPresence} label="Discord Rich Presence" />
      </Row>
      <button onClick={() => setHow((h) => !h)} aria-expanded={how} className="ml-10 text-[13px] font-bold underline underline-offset-4">
        {how ? 'Hide the steps' : 'How to set it up'}
      </button>
      {how && (
        <ol className="ml-10 mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-snug text-dim">
          <li>
            <a href="/bridge/plee-presence-bridge.mjs" download className="font-bold text-fg underline underline-offset-4">
              Download the bridge
            </a>{' '}
            (one small file; it needs Node 18 or newer and nothing else).
          </li>
          <li>Make an application at discord.com/developers/applications (free) and copy its Application ID. Its name is what Discord shows after “Listening to”.</li>
          <li>
            Run <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-fg">node plee-presence-bridge.mjs YOUR_ID</code> with Discord open, then switch this on.
          </li>
          <li>The bridge listens on this computer only and takes connections only from Plee Music. It works in Chrome, Edge and Firefox on a computer; Safari and phones don’t let a page reach a local program.</li>
        </ol>
      )}
    </div>
  );
}

/** Discord: post what is playing to a channel, through a webhook made in that channel's settings. */
function DiscordRow() {
  const d = useStore(discord, (x) => x);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return setError('Paste the webhook’s address.');
    setBusy(true);
    setError('');
    try {
      await connectDiscord(url);
      setUrl('');
      toast('Connected: a message was posted to that channel', 'ok');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (d.url)
    return (
      <Row title="Discord · connected" hint={d.error || (d.last ? `Last posted: ${d.last}` : 'A song is posted to the channel once it has played for fifteen seconds. Nothing is posted in Incognito.')}>
        <button onClick={disconnectDiscord} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Disconnect
        </button>
      </Row>
    );
  return (
    <form onSubmit={connect} className="py-3" noValidate>
      <label htmlFor="discord-hook" className="block text-[15px] font-bold">
        Post what you play to Discord
      </label>
      <p className="mb-2 text-[13px] leading-snug text-dim">
        In Discord, open a channel’s settings, then Integrations, then Webhooks, make one and paste its address here. It is kept on this device only. (A web page can’t set Discord’s “Listening to” status; that takes an app installed on the computer.)
      </p>
      <div className="flex gap-2">
        <input id="discord-hook" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/…" autoComplete="off" spellCheck={false} inputMode="url" aria-invalid={!!error} aria-describedby={error ? 'discord-error' : undefined} className="min-w-0 flex-1 rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-white/60" />
        <button type="submit" disabled={busy} className="flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold text-black disabled:opacity-60">
          {busy && <Spinner className="h-4 w-4" />} Connect
        </button>
      </div>
      {error && (
        <p id="discord-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
          {error}
        </p>
      )}
    </form>
  );
}

/** How the app looks: theme, font, motion, glass, and the player's cover and canvas. */
const PERF_HINT: Record<Perf, string> = {
  lite: 'For phones that stutter. No blur, no animation, no moving covers; lyrics highlight line by line; smaller pictures; plain player background.',
  medium: 'Keeps animations and word-by-word lyrics. Drops the glossy glass, moving covers and the blur on lyrics; off-screen sections wait until you scroll to them.',
  full: 'Everything on: Liquid Glass, moving covers, blurred lyrics. Best on recent phones and computers.',
};

/** One control for how much the app asks of the device. */
function PerformanceSection() {
  const perf = useStore(settings, (x) => x.perf);
  return (
    <section>
      <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Performance</h3>
      <Row title="Fix lag" hint={PERF_HINT[perf]} icon={<Gauge />}>
        {null}
      </Row>
      <Segmented
        label="Performance mode"
        value={perf}
        onChange={(v) => settings.set({ perf: v })}
        options={[
          ['lite', 'Lite'],
          ['medium', 'Medium'],
          ['full', 'Full'],
        ]}
      />
      <p className="mt-2 text-[13px] leading-snug text-dim">This stays where you put it: nothing in the app changes it by itself.</p>
      {perf !== 'full' && <p className="mt-2 text-[13px] leading-snug text-dim">The switches this mode holds off are marked below and keep their positions for when you go back to Full. Kept on this device only.</p>}
    </section>
  );
}

/** The newer features: each is off until it is switched on here. */
function LabsSection() {
  const labs = useStore(settings, (x) => x.labs);
  const all = LABS.every(([id]) => labs[id]);
  const setAll = (on: boolean) => settings.set({ labs: Object.fromEntries(LABS.map(([id]) => [id, on])) as typeof labs });
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-dim">New features</h3>
        <button onClick={() => setAll(!all)} className="rounded-full bg-white/10 px-3.5 py-2 text-[13px] font-bold transition hover:bg-white/20">
          {all ? 'Turn all off' : 'Turn all on'}
        </button>
      </div>
      {LABS.map(([id, name, what, where]) => (
        <Row key={id} title={name} hint={`${what}. ${where}.`} icon={<FlaskConical />}>
          <Switch on={labs[id]} onChange={(v) => settings.set({ labs: { ...labs, [id]: v } })} label={name} />
        </Row>
      ))}
    </section>
  );
}

function AppearanceSection() {
  const s = useStore(settings, (x) => x);
  const e = eff(s);
  const set = settings.set;
  const select = 'max-w-[11rem] rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold outline-none';
  return (
    <section>
      <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Appearance</h3>
      <Row title="UI style" hint={s.uiStyle === 'apple' ? 'In the manner of Apple Music: white pages, red accents, heavy black titles and a tab bar with red for the tab you are on. It is always light, so Theme is set aside while it is on.' : s.uiStyle === 'spotify' ? 'In the manner of Spotify: dark grey, green buttons, flat panels and a plain tab bar. It is always dark, so Theme is set aside while it is on.' : 'Plee Music’s own look: black, glass and pink.'} icon={<Palette />}>
        {null}
      </Row>
      <Segmented
        label="UI style"
        value={s.uiStyle}
        onChange={(uiStyle) => set({ uiStyle })}
        options={[
          ['plee', 'Plee'],
          ['apple', 'Apple Music-like'],
          ['spotify', 'Spotify-like'],
        ]}
      />
      <Row title="Scale up on big screens (4K)" hint="On a screen wider than 2200 pixels, such as a 4K monitor or TV at 100% scaling, everything is drawn larger in proportion and covers are loaded at up to twice the resolution." icon={<MonitorUp />}>
        <Switch on={s.bigScreen} onChange={(v) => set({ bigScreen: v })} label="Scale up on big screens" />
      </Row>
      <Row title="Theme" icon={<SunMoon />}>
        {null}
      </Row>
      <Segmented
        label="Theme"
        value={s.theme}
        onChange={(theme) => set({ theme })}
        options={[
          ['system', 'System'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ]}
      />
      <Row title="Font" hint={APP_FONTS.find((f) => f[0] === s.appFont)?.[2]} icon={<ALargeSmall />}>
        <select value={s.appFont} onChange={(e) => set({ appFont: e.target.value as AppFont })} aria-label="App font" className={select}>
          {APP_FONTS.map(([id, name]) => (
            <option key={id} value={id} className="bg-raise">
              {name}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Reduce motion" hint="Holds the player’s colours still and drops looping animations" icon={<CircleSlash2 />} lock={e.reduceMotion !== s.reduceMotion}>
        <Switch on={e.reduceMotion} onChange={(v) => set({ reduceMotion: v })} label="Reduce motion" disabled={e.reduceMotion !== s.reduceMotion} />
      </Row>
      <Row title="Reduce transparency" hint="Solid panels instead of frosted glass across the app" icon={<Droplet />} lock={e.reduceGlass !== s.reduceGlass}>
        <Switch on={e.reduceGlass} onChange={(v) => set({ reduceGlass: v })} label="Reduce transparency" disabled={e.reduceGlass !== s.reduceGlass} />
      </Row>
      <Row title="Turn off colour tinting" hint="Shows highlights such as the playing song and progress in plain white instead of the cover’s colours" icon={<Contrast />}>
        <Switch on={!s.tint} onChange={(v) => set({ tint: !v })} label="Turn off colour tinting" />
      </Row>
      <Row
        title="Liquid Glass"
        hint={!canBlur ? 'Needs a browser that can blur what is behind a panel' : s.reduceGlass ? 'Off while Reduce transparency is on' : 'A heavier blur with a glossy sheen and bright edges. Off is a plain frosted panel'}
        icon={<Sparkles />}
        lock={e.liquidGlass !== s.liquidGlass}
      >
        <Switch on={e.liquidGlass && canBlur && !e.reduceGlass} onChange={(v) => set({ liquidGlass: v })} label="Liquid Glass" disabled={!canBlur || e.reduceGlass || e.liquidGlass !== s.liquidGlass} />
      </Row>
      <Row title="Full-screen cover" hint="Runs the cover to the edges of the player instead of a square frame" icon={<Maximize2 />}>
        <Switch on={s.coverFull} onChange={(v) => set({ coverFull: v })} label="Full-screen cover" />
      </Row>
      <Row title="Album and playlist covers edge to edge" hint="Opens album and playlist pages with the cover across the top instead of in a frame" icon={<Expand />}>
        <Switch on={s.pageCoverFull} onChange={(v) => set({ pageCoverFull: v })} label="Album and playlist covers edge to edge" />
      </Row>
      <Row title="Show total duration" hint="Shows the song’s length beside the progress bar instead of the time remaining" icon={<Clock />}>
        <Switch on={s.totalTime} onChange={(v) => set({ totalTime: v })} label="Show total duration" />
      </Row>
      <Row title="Player style" hint={`${PLAYER_STYLES.find((p) => p[0] === s.playerStyle)?.[1] || 'Default'}: ${(PLAYER_STYLES.find((p) => p[0] === s.playerStyle)?.[2] || '').toLowerCase()}.`} icon={<Palette />}>
        <button onClick={() => ui.set({ settingsOpen: false, stylesOpen: true })} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Styles
        </button>
      </Row>
      <Dial id="np-gap" label="Player spacing" hint="How much room the player’s title, progress bar and buttons are given." value={s.playerGap} min={0.75} max={1.35} step={0.05} usual={1} show={(v) => (v < 0.95 ? 'Tight' : v > 1.05 ? 'Airy' : 'Usual')} onChange={(playerGap) => set({ playerGap })} />
      <Dial id="anim-speed" label="Animation speed" hint={e.reduceMotion ? 'Reduce motion is on, so animations are already cut short.' : 'How fast screens, cards and covers move. The lyrics keep time with the music whatever this is set to.'} value={s.animSpeed} min={0.5} max={2} step={0.05} usual={1} show={(v) => `×${v.toFixed(2)}`} onChange={(animSpeed) => set({ animSpeed })} />
      <Row title="Animated cover" hint="Plays the looping video some releases carry instead of the still cover: on a phone it fills the whole player, as it does in Apple Music. It comes from Apple Music’s motion artwork; most albums have none" icon={<Film />} lock={e.canvas !== s.canvas}>
        <Switch on={e.canvas} onChange={(v) => set({ canvas: v })} label="Animated cover" disabled={e.canvas !== s.canvas} />
      </Row>
      {e.canvas && (
        <Row title="Animated cover on mobile data" hint="Only Android Chrome tells a page it is on mobile data; other browsers always play it" icon={<Smartphone />}>
          <Switch on={s.canvasCell} onChange={(v) => set({ canvasCell: v })} label="Animated cover on mobile data" />
        </Row>
      )}
      <Row title="Artist signature" hint="Puts the artist’s handwritten signature on the player’s cover when Wikimedia Commons has one. Many artists have none" icon={<Signature />}>
        <Switch on={s.signature} onChange={(v) => set({ signature: v })} label="Artist signature" />
      </Row>
    </section>
  );
}

/** Which lyric providers are asked. At least one stays on. */
function LyricSources() {
  const on = useStore(settings, (s) => s.lyricProviders);
  const [open, setOpen] = useState(false);
  const toggle = (id: string, v: boolean) => {
    const next = LYRIC_PROVIDERS.map((p) => p[0]).filter((x) => (x === id ? v : on.includes(x)));
    if (!next.length) return toast('Keep at least one lyrics source on', 'error');
    settings.set({ lyricProviders: next });
  };
  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-4 py-2.5 text-left">
        <span className="grid w-6 shrink-0 place-items-center text-white/85">
          <Globe className="h-[22px] w-[22px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">Lyrics sources</span>
          <span className="block text-[13px] leading-snug text-dim">
            {LYRIC_PROVIDERS.filter((p) => on.includes(p[0]))
              .map((p) => p[1])
              .join(', ')}
          </span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-dim transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mb-2 ml-10 rounded-2xl bg-white/[0.06] px-4 py-1">
          {LYRIC_PROVIDERS.map(([id, name, about]) => (
            <Row key={id} title={name} hint={about}>
              <Switch on={on.includes(id)} onChange={(v) => toggle(id, v)} label={`Use ${name}`} />
            </Row>
          ))}
          <p className="pb-3 pt-1 text-xs leading-relaxed text-faint">
            Asked in this order; the first with word timing wins, and plain words are the last resort. A change applies from the next song. Genius, SimpMusic and Unison aren’t offered: they don’t answer requests from other apps.
          </p>
        </div>
      )}
    </>
  );
}

function LyricFontPicker() {
  const chosen = useStore(settings, (x) => x.lyricFont);
  const custom = useStore(customFont, (x) => x.name);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    setError('');
    try {
      await setCustomFont(f);
      settings.set({ lyricFont: 'custom' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tile = (on: boolean) => `rounded-2xl px-3 pb-2.5 pt-3 text-left transition ${on ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.14]'}`;
  return (
    <div className="pb-2">
      <p className="pb-2 pt-1 text-[15px] font-bold">Lyric font</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Lyric font">
        {LYRIC_FONTS.map((f) => (
          <button key={f.id} role="radio" aria-checked={chosen === f.id} onClick={() => settings.set({ lyricFont: f.id })} className={tile(chosen === f.id)}>
            <span className="block truncate text-[1.7rem] leading-none" style={{ fontFamily: f.family, textTransform: f.upper ? 'uppercase' : undefined, fontWeight: f.weight, letterSpacing: f.track }}>
              Were playin’
            </span>
            <span className={`mt-1.5 block text-xs font-bold ${chosen === f.id ? 'text-black/60' : 'text-dim'}`}>{f.name}</span>
          </button>
        ))}
      </div>

      <div className={`mt-2 flex flex-wrap items-center gap-3 ${tile(chosen === 'custom')}`}>
        <button
          role="radio"
          aria-checked={chosen === 'custom'}
          disabled={!custom}
          onClick={() => settings.set({ lyricFont: 'custom' })}
          className="min-w-0 flex-1 text-left disabled:cursor-default"
        >
          <span className="block truncate text-[1.7rem] leading-none" style={{ fontFamily: custom ? '"VerseCustom", serif' : undefined }}>
            {custom ? 'Were playin’' : 'Your own font'}
          </span>
          <span className={`mt-1.5 block truncate text-xs font-bold ${chosen === 'custom' ? 'text-black/60' : 'text-dim'}`}>
            {custom ? `${custom} · kept on this device` : 'Use a .ttf, .otf, .woff or .woff2 file from this device'}
          </span>
        </button>
        <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2,font/*" className="sr-only" tabIndex={-1} onChange={onFile} aria-label="Choose a font file" />
        <button onClick={() => file.current?.click()} disabled={busy} className="flex shrink-0 items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">
          {busy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} {custom ? 'Replace' : 'Choose file'}
        </button>
        {custom && (
          <button
            onClick={() => {
              void removeCustomFont();
              if (chosen === 'custom') settings.set({ lyricFont: 'sketch' });
            }}
            aria-label="Remove your font"
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${chosen === 'custom' ? 'bg-black/10 hover:bg-black/20' : 'bg-white/10 hover:bg-white/20'}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {chosen === 'custom' && !custom && <p className="mt-2 text-sm font-semibold text-amber">Your font file isn’t on this device, so lyrics use the serif style here. Choose the file again to use it.</p>}
      {error && (
        <p className="mt-2 text-sm font-semibold text-amber" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SourcesSection() {
  const prefs = useStore(sourcePrefs, (x) => x);
  const sources = useSources();
  return (
    <section>
      <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Sources</h3>
      <Row title="Search in" hint="Also on the row of source logos at the top of Search">
        <select
          value={prefs.search}
          onChange={(e) => sourcePrefs.set({ search: e.target.value as typeof prefs.search })}
          aria-label="Source to search"
          className="max-w-[12rem] rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold outline-none"
        >
          {sources.map((x) => (
            <option key={x.id} value={x.id} className="bg-raise">
              {x.name}
            </option>
          ))}
          <option value="auto" className="bg-raise">
            All sources
          </option>
        </select>
      </Row>

      <div className="py-2.5">
        <p className="flex items-center gap-2 text-[15px] font-bold">
          <SourceLogo id="ak" className="h-[18px] w-[18px]" /> Audiomack
        </p>
        <p className="mt-1 text-[13px] leading-snug text-dim">
          The main catalogue: Home, Explore, charts by genre, artists, albums and playlists. Songs play whole, as audio files, never as 30-second previews, and start quickly.
        </p>
      </div>

      {(
        [
          ['sc', 'SoundCloud (add-on)', 'Off until you switch it on under Library → Add-ons. SoundCloud, read the way the Mopidy-SoundCloud extension reads it: tracks play in SoundCloud’s own player, which stops when a phone’s screen goes off and takes no sound mods. Tracks kept for SoundCloud Go+ (a 30-second sample for everyone else) are played whole from Audiomack instead.'],
          ['ex', 'Lossless add-on', 'A server of the kind Echo Music’s Lossless Extension is. You run your own copy and give its address under Library → Add-ons; none comes with the app.'],
          ['rb', 'Radio Browser', 'Internet radio stations from all over the world, listed by a community. Stations play live: there is nothing to skip to, and no lyrics.'],
        ] as const
      ).map(([id, name, what]) => (
        <div key={id} className="py-2.5">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <SourceLogo id={id} className="h-[18px] w-[18px]" /> {name}
          </p>
          <p className="mt-1 text-[13px] leading-snug text-dim">{what} No source ever plays a 30-second sample.</p>
        </div>
      ))}

      <div className="py-2.5">
        <p className="text-[15px] font-bold">Around the web</p>
        <p className="mt-1 text-[13px] leading-snug text-dim">
          Every search also says where its song plays outside the app: the song itself on Audiomack, which plays whole songs to anyone, and what Wikipedia has written about it. Services that give visitors a 30-second sample are
          left out. This is done by searching and matching, not by an AI model.
        </p>
      </div>
    </section>
  );
}

/** Sharing what you listen to. Off until you turn it on; your profile link shows your recent songs to anyone who has it. */
function ActivitySharing({ userId, open }: { userId: string; open: boolean }) {
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api<{ sharing: boolean }>(`/api/social?action=profile&id=${userId}`).then(
      (r) => alive && setSharing(r.sharing),
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [userId, open]);

  const toggle = async (next: boolean) => {
    const before = sharing;
    setSharing(next);
    setError('');
    try {
      await api('/api/social', { method: 'PUT', body: { share: next } });
    } catch (e) {
      setSharing(before);
      setError((e as Error).message);
    }
  };
  const link = appUrl(`/u/${userId}`);
  return (
    <>
      <Row title="Share my listening activity" hint="People with your profile link, and friends who follow you, can see the songs you played lately. Songs on your own Navidrome server are never shown.">
        {sharing === null && !error ? <Spinner className="h-5 w-5" /> : <Switch on={!!sharing} onChange={(v) => void toggle(v)} label="Share my listening activity" />}
      </Row>
      {error && (
        <p className="pb-2 text-[13px] font-semibold text-amber" role="alert">
          Sharing couldn’t be updated: {error}
        </p>
      )}
      <Row title="Your profile link" hint={sharing ? 'Send it to friends so they can follow what you play.' : 'It shows nothing until sharing is on.'}>
        <span className="flex shrink-0 gap-2">
          <Link to={`/u/${userId}`} onClick={() => ui.set({ settingsOpen: false })} className="rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
            Open
          </Link>
          <button onClick={() => void share({ title: 'My listening on Plee Music', url: link })} className="rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
            Share
          </button>
        </span>
      </Row>
    </>
  );
}

const QUALITY: ['high' | 'normal', string][] = [
  ['high', 'High · Audiomack’s high-quality file'],
  ['normal', 'Normal · its ordinary file, less data'],
];

/** Quality ceilings per connection, and scrobbling to ListenBrainz. */
function PlaybackSection() {
  const s = useStore(settings, (x) => x);
  const lb = useStore(scrobble, (x) => x);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return setError('Paste your ListenBrainz user token.');
    setBusy(true);
    setError('');
    try {
      const user = await connectListenBrainz(token);
      setToken('');
      toast(`Scrobbling to ListenBrainz as ${user}`, 'ok');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const select = 'max-w-[58%] shrink-0 truncate rounded-full bg-white/10 px-3.5 py-2.5 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-white/60';
  return (
    <section>
      <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Playback</h3>
      <Row title="Quality on Wi-Fi" hint="Also used where the browser doesn’t say what the connection is (computers, iPhone).">
        <select value={s.qualityWifi} onChange={(e) => settings.set({ qualityWifi: e.target.value as 'high' | 'normal' })} aria-label="Quality on Wi-Fi" className={select}>
          {QUALITY.map(([v, label]) => (
            <option key={v} value={v} className="bg-raise">
              {label}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Quality on mobile data" hint="Applies from the next song.">
        <select value={s.qualityCell} onChange={(e) => settings.set({ qualityCell: e.target.value as 'high' | 'normal' })} aria-label="Quality on mobile data" className={select}>
          {QUALITY.map(([v, label]) => (
            <option key={v} value={v} className="bg-raise">
              {label}
            </option>
          ))}
        </select>
      </Row>
      {lb.token ? (
        <Row title={`ListenBrainz · ${lb.user || 'connected'}`} hint={lb.error || (lb.last ? `Last scrobbled: ${lb.last}` : 'A song is scrobbled once half of it (or four minutes) has played.')}>
          <button onClick={disconnectListenBrainz} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
            Disconnect
          </button>
        </Row>
      ) : (
        <form onSubmit={connect} className="py-3" noValidate>
          <label htmlFor="lb-token" className="block text-[15px] font-bold">
            Scrobble to ListenBrainz
          </label>
          <p className="mb-2 text-[13px] text-dim">Paste the user token from your ListenBrainz settings page. It is kept in this browser only.</p>
          <div className="flex gap-2">
            <input
              id="lb-token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="User token"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!error}
              aria-describedby={error ? 'lb-error' : undefined}
              className="min-w-0 flex-1 rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-white/60"
            />
            <button type="submit" disabled={busy} className="flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold text-black disabled:opacity-60">
              {busy && <Spinner className="h-4 w-4" />} Connect
            </button>
          </div>
          {error && (
            <p id="lb-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
              {error}
            </p>
          )}
        </form>
      )}
      <p className="pb-1 text-xs leading-relaxed text-faint">Last.fm: this app can’t scrobble to it directly, because Last.fm only takes scrobbles from apps it has given a key to, and this one has none. ListenBrainz can pass your listens on to Last.fm: connect the two in ListenBrainz’s settings.</p>
      <PresenceRow />
      <DiscordRow />
      <Row icon={<Puzzle />} title="Add-ons" hint="SoundCloud (after the Mopidy-SoundCloud extension), colour schemes from Spicetify’s themes, and a place to connect your own Lossless Extension server.">
        <Link to="/addons" onClick={() => ui.set({ settingsOpen: false })} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Open
        </Link>
      </Row>
      <Row icon={<Keyboard />} title="Keyboard shortcuts" hint="Every key the app listens for, with the ones your extensions add. The ? key shows it anywhere.">
        <button
          onClick={() => {
            ui.set({ settingsOpen: false });
            openShortcuts();
          }}
          className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20"
        >
          Show
        </button>
      </Row>
      <Row icon={<Sparkles />} title="Extras" hint="Thirty-seven habits and tools: lyrics on the mini player and lock screen, song notifications, a lag guard, shake to skip, a focus timer, cadence lock, skip memory, fade on pause, A–B repeat, backup and restore, and more.">
        <Link to="/extras" onClick={() => ui.set({ settingsOpen: false })} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Open
        </Link>
      </Row>
      <Row icon={<Download />} title="YouTube Music account" hint="Connect your YouTube Music channel: its picture becomes yours here, and its public playlists are added to your library and brought up to date each time you sign in. Read through InnerTube; no Google password is asked for.">
        <Link to="/ytmusic" onClick={() => ui.set({ settingsOpen: false })} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Connect
        </Link>
      </Row>
      <Row icon={<Download />} title="Import from another service" hint="Bring in a song, an album or a public playlist from Spotify, Apple Music, YouTube Music or Tidal, by its link.">
        <Link to="/import" onClick={() => ui.set({ settingsOpen: false })} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
          Import
        </Link>
      </Row>
    </section>
  );
}

/** Volume, Smart Mix and the sound-shaping switches. */
function AudioSection() {
  const s = useStore(settings, (x) => x);
  const e = eff(s);
  const learnt = useStore(analysis, (x) => x);
  const smartMix = s.transition === 'smartmix';
  return (
    <section>
      <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Audio</h3>
      <SoundMods />
      <Row icon={<Volume2 />} title="Volume normalization" hint="Evens out loudness between songs by turning the loud ones down, using the catalogue’s loudness figure for each song.">
        <Switch on={s.normalize} onChange={(v) => settings.set({ normalize: v })} label="Volume normalization" />
      </Row>
      {s.normalize && (
        <Row title="Off on phone speaker" hint="A web page can’t see which output is playing, so this leaves loudness alone on a phone unless the browser reports headphones or a speaker.">
          <Switch on={s.normalizeOffSpeaker} onChange={(v) => settings.set({ normalizeOffSpeaker: v })} label="Off on phone speaker" />
        </Row>
      )}
      <Row icon={<Sparkles />} title="Smart Mix" hint="Plays the best part of each song and mixes into the next, like a DJ set. Off plays whole songs with a crossfade.">
        <Switch on={smartMix} onChange={(v) => settings.set({ transition: v ? 'smartmix' : 'crossfade' })} label="Smart Mix" />
      </Row>
      {smartMix && (
        <Row title="Put songs in order" hint="When a Smart Mix is started, the songs are arranged so each is followed by the one nearest to it in tempo.">
          <Switch on={s.mixOrder} onChange={(v) => settings.set({ mixOrder: v })} label="Put songs in order" />
        </Row>
      )}
      <Row title="Cover transition" hint="The old cover dissolves into the new one when the song changes." lock={e.coverFx !== s.coverFx}>
        <Switch on={e.coverFx} onChange={(v) => settings.set({ coverFx: v })} label="Cover transition" disabled={e.coverFx !== s.coverFx} />
      </Row>
      {e.coverFx && (
        <Row title="Cover transition on the mini player" hint="Shows the same effect on the small player above the tabs.">
          <Switch on={s.miniCoverFx} onChange={(v) => settings.set({ miniCoverFx: v })} label="Cover transition on the mini player" />
        </Row>
      )}
      <Row
        icon={<CircleCheck />}
        title="Mix data"
        hint={`There is no model to download: mixing and loudness work from each song’s tempo, loudness and lyric timing. ${learnt.songs ? `${learnt.songs.toLocaleString()} ${learnt.songs === 1 ? 'song' : 'songs'} learnt, using ${learnt.bytes < 1024 * 1024 ? `${Math.max(1, Math.round(learnt.bytes / 1024))} KB` : `${(learnt.bytes / 1048576).toFixed(1)} MB`} on this device.` : 'Nothing is kept on this device yet.'}`}
      >
        <button
          disabled={!learnt.songs}
          onClick={() => {
            clearAnalysis();
            toast('Mix data deleted from this device', 'ok');
          }}
          className="shrink-0 rounded-full px-3 py-2 text-[15px] font-semibold text-[#ff8a80] transition hover:bg-white/10 disabled:opacity-40"
        >
          Delete
        </button>
      </Row>
      {smartMix && (
        <Row icon={<SlidersHorizontal />} title="Mix analysis" hint="How much background work may go into learning songs. High looks three songs ahead; Battery saver never measures a tempo itself." lock={e.automixPerf !== s.automixPerf}>
          <select
            aria-label="Mix analysis"
            disabled={e.automixPerf !== s.automixPerf}
            value={e.automixPerf}
            onChange={(e) => settings.set({ automixPerf: e.target.value as 'high' | 'balanced' | 'low' })}
            className="h-11 max-w-[11rem] shrink-0 rounded-full bg-white/10 px-3 text-sm font-bold outline-none"
          >
            <option value="high" className="bg-raise">
              High performance
            </option>
            <option value="balanced" className="bg-raise">
              Balanced
            </option>
            <option value="low" className="bg-raise">
              Battery saver
            </option>
          </select>
        </Row>
      )}
      <Row icon={<Moon />} title="Fade out before the sleep timer" hint="Turns the volume down smoothly over the last 60 seconds before the timer stops the music, so the silence doesn’t wake you.">
        <Switch on={s.sleepFade} onChange={(v) => settings.set({ sleepFade: v })} label="Fade out before the sleep timer" />
      </Row>
    </section>
  );
}

export default function SettingsSheet() {
  const open = useStore(ui, (s) => s.settingsOpen);
  const s = useStore(settings, (x) => x);
  const e = eff(s);
  const { user, signOut } = useAuth();
  const close = () => ui.set({ settingsOpen: false });
  // Brief: a section's name opens and closes it; a setting's name shows and hides its explanation.
  const fold = (ev: { target: EventTarget }) => {
    const el = ev.target as HTMLElement;
    const row = el.closest('.set-title')?.closest('.set-row');
    if (row) return void row.toggleAttribute('data-more');
    const head = el.closest('h3');
    const section = head?.closest('section');
    if (!head || !section || section.querySelector('h3') !== head) return;
    section.toggleAttribute('data-open');
    head.setAttribute('aria-expanded', String(section.hasAttribute('data-open')));
  };
  const foldKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && (ev.target as HTMLElement).tagName === 'H3') {
      ev.preventDefault();
      fold(ev);
    }
  };
  // Find a setting: only the rows whose name or explanation holds every word typed are left, in whatever section they are.
  const [find, setFind] = useState('');
  const [found, setFound] = useState(0);
  const body = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    root.querySelectorAll<HTMLElement>('section').forEach((sec) => {
      const name = (sec.querySelector('h3')?.textContent || '').toLowerCase();
      // A section whose own name matches is shown whole.
      const whole = words.length > 0 && words.every((w) => name.includes(w));
      let any = false;
      sec.querySelectorAll<HTMLElement>('.set-row').forEach((row) => {
        const hit = !words.length || whole || words.every((w) => (row.textContent || '').toLowerCase().includes(w));
        row.toggleAttribute('data-miss', !hit);
        if (hit) any = true;
        if (hit && words.length) n++;
      });
      sec.toggleAttribute('data-miss', words.length > 0 && !any && !whole);
    });
    setFound(n);
  }, [find, open, s.settingsBrief]);
  // The section names are made reachable from the keyboard, and say whether they are open.
  const mark = (root: HTMLDivElement | null) => {
    body.current = root;
    root?.querySelectorAll('section').forEach((sec) => {
      const head = sec.querySelector('h3');
      if (!head) return;
      if (s.settingsBrief) {
        head.tabIndex = 0;
        head.setAttribute('role', 'button');
        head.setAttribute('aria-expanded', String(sec.hasAttribute('data-open')));
      } else {
        head.removeAttribute('tabindex');
        head.removeAttribute('role');
        head.removeAttribute('aria-expanded');
      }
    });
  };

  return (
    <Sheet open={open} onClose={close} title="Settings" wide>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] leading-snug text-dim">{s.settingsBrief ? 'Touch a section to open it, and a setting’s name to read what it does.' : 'Every setting, with what it does.'}</p>
        <div className="segmented shrink-0" role="radiogroup" aria-label="How Settings is shown">
          <button role="radio" aria-checked={s.settingsBrief} onClick={() => settings.set({ settingsBrief: true })}>
            Brief
          </button>
          <button role="radio" aria-checked={!s.settingsBrief} onClick={() => settings.set({ settingsBrief: false })}>
            Full
          </button>
        </div>
      </div>
      <div className="sticky top-0 z-10 -mx-1 mb-2 px-1 pb-2 pt-1" style={{ background: 'var(--sheet-bg, var(--color-panel))' }}>
        <label className="flex h-11 items-center gap-2.5 rounded-full bg-white/10 px-4 focus-within:bg-white/[0.16]">
          <SearchIcon className="h-[18px] w-[18px] shrink-0 text-dim" />
          <input type="search" value={find} onChange={(ev) => setFind(ev.target.value)} placeholder="Find a setting: theme, crossfade, lyrics…" aria-label="Find a setting" className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:text-faint" />
          {find && (
            <button onClick={() => setFind('')} aria-label="Clear" className="shrink-0 text-dim">
              ✕
            </button>
          )}
        </label>
        {find.trim() && (
          <p className="mt-1.5 px-1 text-[13px] text-dim" role="status">
            {found ? `${found} setting${found === 1 ? '' : 's'} found` : 'No setting by that name. Try another word.'}
          </p>
        )}
      </div>
      <div className={`${s.settingsBrief ? 'set-brief' : 'space-y-8'} ${find.trim() ? 'set-find' : ''}`} onClick={s.settingsBrief ? fold : undefined} onKeyDown={s.settingsBrief ? foldKey : undefined} ref={mark}>
        <PerformanceSection />

        <AppearanceSection />

        <section>
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Privacy</h3>
          <Row
            icon={<EyeOff />}
            title="Incognito mode"
            hint="For playing music for someone else: children, a café, a party. Nothing played is added to your history, play counts, Replay or scrobbles, so it can’t shape your picks, radio stations or mixes. Stays on, on this device, until you turn it off."
          >
            <Switch on={s.incognito} onChange={(v) => settings.set({ incognito: v })} label="Incognito mode" />
          </Row>
        </section>

        <section>
          <h3 className="mb-3 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Between songs</h3>
          <ModePicker />
        </section>

        <section>
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Lyrics</h3>
          <Row title="Lyrics UI style" hint={LYRIC_UI.find((u) => u[0] === s.lyricFont)?.[2] || 'One of the typefaces below, shown the way Apple Music shows lyrics.'} icon={<Sparkles />}>
            <select value={LYRIC_UI.some((u) => u[0] === s.lyricFont) ? s.lyricFont : ''} onChange={(ev) => ev.target.value && settings.set({ lyricFont: ev.target.value })} aria-label="Lyrics UI style" className="max-w-[11rem] rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold outline-none">
              {LYRIC_UI.map(([id, name]) => (
                <option key={id} value={id} className="bg-raise">
                  {name}
                </option>
              ))}
              {!LYRIC_UI.some((u) => u[0] === s.lyricFont) && (
                <option value="" className="bg-raise">
                  A typeface (below)
                </option>
              )}
            </select>
          </Row>
          <LyricFontPicker />
          <Row title="Word-by-word highlight" hint="Sweeps across each word as it is sung, using real word timing when a provider has it. Off highlights whole lines." lock={e.wordGlide !== s.wordGlide}>
            <Switch on={e.wordGlide} onChange={(v) => settings.set({ wordGlide: v })} label="Word-by-word highlight" disabled={e.wordGlide !== s.wordGlide} />
          </Row>
          <Row title="Syllable highlight" hint="Lights each syllable in turn rather than each word. Timed by the lyric file where it times syllables (LyricsPlus, NetEase); otherwise shared out across the word." icon={<Baseline />}>
            <Switch on={s.lyricSyllables} onChange={(v) => settings.set({ lyricSyllables: v })} label="Syllable highlight" disabled={!e.wordGlide} />
          </Row>
          <div className="py-2.5">
            <p className="text-[15px] font-bold">Lyric animation</p>
            <p className="mb-2 text-[13px] leading-snug text-dim">Wave: the sung line sways. Pop: each word (or syllable) jumps as it is sung. Calm: nothing moves but the highlight.</p>
            <Segmented
              label="Lyric animation"
              value={e.reduceMotion ? 'calm' : s.lyricMotion}
              onChange={(lyricMotion) => settings.set({ lyricMotion })}
              options={[
                ['wave', 'Wave'],
                ['pop', 'Pop'],
                ['calm', 'Calm'],
              ]}
            />
          </div>
          <Row title="Hide lyrics" hint="Hides the line of lyrics on the player. The lyrics panel still opens" icon={<EyeOff />}>
            <Switch on={s.hideLyricLine} onChange={(v) => settings.set({ hideLyricLine: v })} label="Hide lyrics" />
          </Row>
          <Row title="Lyric shine" hint="Each word lights up as it is sung, as in Apple Music: a soft glow that swells on held notes, with the line standing in the cover’s light. Needs word-by-word lyrics" icon={<Sparkles />}>
            <Switch on={s.lyricShine} onChange={(v) => settings.set({ lyricShine: v })} label="Lyric shine" />
          </Row>
          <Row title="Blur unfocused lyrics" hint="Keeps the line being sung sharp and softens the rest" icon={<Droplets />} lock={e.lyricBlur !== s.lyricBlur}>
            <Switch on={e.lyricBlur} onChange={(v) => settings.set({ lyricBlur: v })} label="Blur unfocused lyrics" disabled={e.lyricBlur !== s.lyricBlur} />
          </Row>
          <LyricSources />
          <Row title="Show translation" hint="A translated line under each lyric line">
            <Switch on={s.showTranslation} onChange={(v) => settings.set({ showTranslation: v })} label="Show translation" />
          </Row>
          <Row title="Translation language" hint={s.lyricsLang === 'auto' ? `Follows this device’s language: ${langName(deviceLang(LANGS.map((l) => l[0])))}` : `${LANGS.length} languages`} icon={<Languages />}>
            <select
              value={s.lyricsLang}
              onChange={(e) => settings.set({ lyricsLang: e.target.value })}
              aria-label="Translation language"
              className="max-w-[12rem] rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold outline-none"
            >
              <option value="auto" className="bg-raise">
                Same as this device
              </option>
              {LANGS.map(([code, name, native]) => (
                <option key={code} value={code} className="bg-raise">
                  {name} · {native}
                </option>
              ))}
            </select>
          </Row>
        </section>

        <AudioSection />

        <LabsSection />

        <PlaybackSection />

        <SourcesSection />

        <section>
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Queue</h3>
          <Row title="Autoplay similar songs" hint="When the queue runs out, continue with similar songs from the catalogue">
            <Switch on={s.autoRadio} onChange={(v) => settings.set({ autoRadio: v })} label="Autoplay similar songs" />
          </Row>
        </section>

        <section>
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Account</h3>
          {user ? (
            <>
              <Row title={userName(user)} hint={`${user.email} · settings sync to this account`}>
                <button onClick={() => void signOut()} className="shrink-0 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold transition hover:bg-white/20">
                  Sign out
                </button>
              </Row>
              <ActivitySharing userId={user.id} open={open} />
            </>
          ) : (
            <Row title="Not signed in" hint="Sign in to keep likes, playlists, history and these settings">
              <Link to="/login" onClick={close} className="shrink-0 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold text-black">
                Sign in
              </Link>
            </Row>
          )}
        </section>

        {!inApp && (
        <section>
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-dim">Android app</h3>
          <Row
            icon={<Smartphone />}
            title="Plee Music for Android"
            hint="The whole app in one file (3.7 MB), built with Capacitor: it carries its own copy of these pages, keeps playing and mixing with the screen off, and puts the controls on the lock screen. It isn’t from the Play Store: Android will ask you to allow the install. Its settings and sign-in are its own, separate from the browser’s."
          >
            <a href="/plee-music.apk" download="plee-music.apk" className="flex shrink-0 items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-extrabold text-white transition hover:brightness-110">
              <Download className="h-4 w-4" /> APK
            </a>
          </Row>
        </section>
        )}

        <p className="text-xs leading-relaxed text-faint">
          Plee Music is open source under the MIT licence. Catalogue: Audiomack, whose songs play whole as audio files. Other sources: Radio Browser (live radio stations), and two add-ons that are off until you switch them on: SoundCloud (after the Mopidy-SoundCloud extension) and a server of the kind Echo Music’s Lossless Extension is. Colour schemes: the Spicetify community’s themes, Catppuccin and Dracula (MIT). Headphone corrections: AutoEq (MIT). A song imported from a link, or saved from a source the app used to have, is played whole from the same recording on Audiomack. Sound effects: myinstants.com.com. Album and song notes: Wikipedia, under CC BY-SA. YouTube Music (through InnerTube): public playlists and channel pictures for a connected account, and the fan uploads Remixy plays. Canvas: Apple Music motion artwork. Lyrics, with thanks to their providers: LyricsPlus (hosted by binimum, with Apple timing through lrc.red), BetterLyrics, NetEase, LRCLIB, KuGou, Megalobiz and Lyrics.ovh. Genius, SimpMusic and Unison aren’t used: they don’t answer requests from other apps. Ratings: Musicboard. Tempo: Deezer.
        </p>
      </div>
    </Sheet>
  );
}
