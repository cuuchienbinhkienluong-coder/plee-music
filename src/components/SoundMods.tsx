import { useEffect, useState, type FormEvent } from 'react';
import { AudioLines, Pin, RotateCcw, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { DjEffect } from '../lib/yt';
import { onInfo } from '../lib/trackinfo';
import { engine, useEngine } from '../lib/engine';
import { BANDS, MAX_DB, PRESETS, sameGains } from '../lib/eq';
import { resetSound } from '../lib/soundmods';
import { settings, toast, useStore } from '../lib/store';

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition disabled:opacity-40 ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
      <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[26px]' : 'left-1'}`} />
    </button>
  );
}

const VERSIONS = [
  ['normal', 'Original', 'As it was recorded'],
  ['slowed', 'Slowed + Reverb', '80% speed, lower, in a large room'],
  ['nightcore', 'Nightcore', '125% speed and higher'],
  ['daycore', 'Daycore', '88% speed and lower: the song, a little heavier and calmer'],
  ['spedup', 'Sped Up', '112% speed and higher: the quick version, without going as far as Nightcore'],
  ['lofi', 'Lo-fi', 'A touch slower, the top end softened, with the crackle of a worn record'],
  ['vaporwave', 'Vaporwave', '72% speed and much lower, washed in a slow chorus and a large room'],
  ['party', 'Party', 'More bass, a wider picture and an even, livelier level, as if a room were full'],
  ['hall', 'Concert Hall', 'At its own speed, in a very large room, spread wide: the back row of an arena'],
  ['underwater', 'Underwater', 'Muffled, as if heard through a wall or from the bottom of a pool'],
  ['radio', 'Old Radio', 'Only the middle of the sound, with a little hiss: a small speaker on a shelf'],
  ['8d', '8D', 'The sound travels slowly from one ear round to the other, in a little room. For headphones'],
  ['reverb', 'Reverb', 'At its own speed and pitch, in a large room'],
  ['spatial', 'Spatial', 'A wider picture: what is on one side is pushed out past the speakers, with a little room round it. Best on headphones. It is this app’s own widening, not Dolby Atmos'],
] as const;

/** The five DJ effects that are switched on and stay on: what each is called and what it does. */
const EFFECTS: [DjEffect, string, string][] = [
  ['echo', 'Echo', 'Repeats that trail off behind the song, in time with its beat'],
  ['flanger', 'Flanger', 'The slow jet-plane sweep'],
  ['phaser', 'Phaser', 'Moving notches in the sound: a swirl'],
  ['gate', 'Gate', 'The sound is chopped on and off, twice a beat'],
  ['crush', 'Crush', 'Cut to a few steps of loudness, like an old sampler'],
];

/**
 * The DJ effects: seven to play with while a song runs. Five are switched on and stay on (Echo, Flanger, Phaser,
 * Gate, Crush) and two happen once when pressed (Scratch, and Brake, which leaves the song stopped). With them,
 * the filter knob: to the left the top of the sound is closed off, to the right the bottom is.
 * All but Brake need the sound itself, like the room and the equalizer (see the note above).
 */
function DjEffects() {
  const fx = useEngine((x) => x.djFx);
  const filter = useEngine((x) => x.djFilter);
  const playing = useEngine((x) => x.playing);
  const id = useEngine((x) => x.current?.videoId || '');
  const fxOk = useEngine((x) => x.fxOk);
  // The echo and the gate keep time with the song: set again when the song changes or its tempo becomes known.
  useEffect(() => {
    engine.syncDjFx();
    return onInfo(() => engine.syncDjFx());
  }, [id]);
  const pad = (on: boolean) => `h-12 rounded-2xl text-[14px] font-extrabold transition active:scale-95 disabled:opacity-40 ${on ? 'bg-accent text-white shadow-[0_0_22px_var(--color-accent)]' : 'bg-white/10 hover:bg-white/20'}`;
  return (
    <section className="mt-5" aria-labelledby="dj-fx">
      <h3 id="dj-fx" className="flex items-center gap-2 text-[17px] font-extrabold">
        DJ effects
      </h3>
      <p className="mb-2.5 mt-0.5 text-[13px] leading-snug text-dim">Seven to play with while the song runs. The first five stay on until you press them again; Scratch and Brake happen once.</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label="DJ effects">
        {EFFECTS.map(([name, label, about]) => (
          <button key={name} aria-pressed={fx[name]} title={about} aria-label={`${label}: ${about}`} onClick={() => engine.setDjFx(name, !fx[name])} className={pad(fx[name])}>
            {label}
          </button>
        ))}
        <button
          title="The record is pushed and dragged back three times, on the spot"
          aria-label="Scratch: the record is pushed and dragged back three times, on the spot"
          disabled={!playing}
          onClick={() => void engine.scratch().then((ok) => !ok && toast('Scratch works on songs that play as files', 'info'))}
          className={pad(false)}
        >
          Scratch
        </button>
        <button title="The song slows to a stop, falling in pitch, like a record when the turntable is switched off" aria-label="Brake: the song slows to a stop, like a record when the turntable is switched off" disabled={!playing} onClick={() => void engine.vinylBrake()} className={pad(false)}>
          Brake
        </button>
      </div>
      <label className="mt-3 block">
        <span className="flex items-center justify-between text-sm font-bold">
          Filter <span className="font-mono text-white/70">{filter === 0 ? 'Off' : filter < 0 ? `Low-pass ${Math.round(-filter * 100)}%` : `High-pass ${Math.round(filter * 100)}%`}</span>
        </span>
        <input type="range" className="bar thumb" min={-1} max={1} step={0.02} value={filter} style={{ ['--fill' as string]: `${((filter + 1) / 2) * 100}%` }} onChange={(e) => engine.setFilter(Number(e.target.value))} onDoubleClick={() => engine.setFilter(0)} aria-label="DJ filter: left closes the top of the sound, right closes the bottom, the middle is off" />
      </label>
      {!fxOk && Object.values(fx).some(Boolean) && (
        <p className="mt-2 text-[13px] font-semibold text-amber" role="status">
          This song is played by another service’s player, which doesn’t let the app reach the sound: the effects wait for a song that does.
        </p>
      )}
    </section>
  );
}

/**
 * Sound mods: the song as it was recorded, Slowed + Reverb, Nightcore, Daycore, Sped Up, Lo-fi, Vaporwave, Party,
 * Concert Hall, Underwater, Old Radio, 8D, Reverb, Spatial, or a mod of the listener's own making (any
 * speed from half to double, the pitch following it or kept, and as much room as wanted); and a ten-band equalizer
 * with save slots, which the AutoEq add-on also sets.
 *
 * The speeds work on anything that plays. The room and the equalizer are a Web Audio chain and need the sound
 * itself: a song kept on this device can be read as it is; a catalogue song is fetched through the app's own
 * server while one of them is on, which is what lets a page read it (see lib/yt.ts).
 */
export default function SoundMods() {
  const s = useStore(settings, (x) => x);
  const current = useEngine((x) => x.current);
  const fxOk = useEngine((x) => x.fxOk);
  const stems = useEngine((x) => x.djStems);
  // Read again whenever the pieces a version is made of change.
  useEngine((x) => `${x.djVinyl}|${x.djReverb}`);
  const kind = engine.remixKind();
  const djOn = useEngine((x) => x.djFilter !== 0 || Object.values(x.djFx).some(Boolean));
  const changed = kind !== 'normal' || djOn || !stems.vocals || s.bassBoost || (s.eqOn && s.eqGains.some((g) => g !== 0));
  // The Custom controls are shown once Custom is chosen, and stay while it is being set (even at 100% with no room).
  const [making, setMaking] = useState(false);
  const custom = kind === 'custom' || making;
  const mod = s.customMod;
  const setMod = (next: Partial<typeof mod>) => {
    const to = { ...mod, ...next };
    settings.set({ customMod: to });
    engine.custom(to);
  };
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const all = [...PRESETS, ...s.eqPresets];
  const preset = all.find((p) => sameGains(p.gains, s.eqGains));
  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().slice(0, 24);
    if (!n) return setError('Give the slot a name: a genre, a pair of headphones, a room.');
    if (PRESETS.some((p) => p.name.toLowerCase() === n.toLowerCase())) return setError('That name belongs to a built-in preset. Choose another.');
    if (s.eqPresets.length >= 12 && !s.eqPresets.some((p) => p.name === n)) return setError('All twelve slots are full. Delete one first.');
    settings.set({ eqPresets: [...s.eqPresets.filter((p) => p.name !== n), { name: n, gains: [...s.eqGains] }] });
    setName('');
    setError('');
    toast(`Saved the equalizer as “${n}”`, 'ok');
  };
  const chip = (on: boolean) => `shrink-0 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${on ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`;
  const row = 'flex items-center justify-between gap-4 py-2.5';
  const icon = 'grid w-6 shrink-0 place-items-center text-white/85 [&>svg]:h-[22px] [&>svg]:w-[22px]';

  return (
    <div className="py-2.5">
      <div className="flex items-center gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-[15px] font-bold">
          <AudioLines className="h-[22px] w-[22px] shrink-0" /> Sound mods
        </p>
        <button
          role="switch"
          aria-checked={s.soundStay}
          onClick={() => settings.set({ soundStay: !s.soundStay })}
          title={s.soundStay ? 'These stay on for every song, and are still set when you come back' : 'These apply to this song only: the next song starts with the original sound'}
          className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition ${s.soundStay ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
        >
          <Pin className="h-4 w-4" fill={s.soundStay ? 'currentColor' : 'none'} /> Stay
        </button>
        <button
          onClick={() => {
            resetSound(true);
            toast('Back to the original sound', 'ok');
          }}
          disabled={!changed}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20 disabled:opacity-40"
        >
          <RotateCcw className="h-4 w-4" /> Reset
        </button>
      </div>
      <p className="mt-1 text-[12px] font-semibold text-dim" role="status">
        {s.soundStay ? 'Stay is on: what you set here is kept for every song.' : 'Stay is off: the next song starts with the original sound.'}
      </p>
      <p className="mb-2.5 mt-0.5 text-[13px] leading-snug text-dim">{(!making && VERSIONS.find((v) => v[0] === kind)?.[2]) || 'A sound mod of your own: set its speed, its pitch and its room below'}.</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Version of the song">
        {VERSIONS.map(([id, label]) => (
          <button
            key={id}
            role="radio"
            aria-checked={!making && kind === id}
            onClick={() => {
              setMaking(false);
              engine.remix(id);
            }}
            className={chip(!making && kind === id)}
          >
            {label}
          </button>
        ))}
        <button
          role="radio"
          aria-checked={custom}
          onClick={() => {
            setMaking(true);
            engine.custom(mod);
          }}
          className={chip(custom)}
        >
          Custom
        </button>
      </div>
      {custom && (
        <div className="mt-3 rounded-2xl bg-white/[0.06] p-3.5" role="group" aria-label="Custom sound mod">
          <label className="block">
            <span className="flex items-center justify-between text-sm font-bold">
              Speed <span className="font-mono text-white/70">{Math.round(mod.speed * 100)}%</span>
            </span>
            <input type="range" className="bar thumb" min={0.5} max={2} step={0.05} value={mod.speed} style={{ ['--fill' as string]: `${((mod.speed - 0.5) / 1.5) * 100}%` }} onChange={(e) => setMod({ speed: Number(e.target.value) })} aria-label="Custom speed" />
          </label>
          <label className="mt-3 block">
            <span className="flex items-center justify-between text-sm font-bold">
              Reverb <span className="font-mono text-white/70">{mod.reverb ? `${Math.round(mod.reverb * 100)}%` : 'none'}</span>
            </span>
            <input type="range" className="bar thumb" min={0} max={1} step={0.05} value={mod.reverb} style={{ ['--fill' as string]: `${mod.reverb * 100}%` }} onChange={(e) => setMod({ reverb: Number(e.target.value) })} aria-label="Custom reverb" />
          </label>
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold">Pitch follows the speed</p>
              <p className="text-[12px] leading-snug text-dim">On: faster is higher and slower is lower, as on a record. Off: the song keeps its pitch.</p>
            </div>
            <Switch on={mod.vinyl} onChange={(v) => setMod({ vinyl: v })} label="Pitch follows the speed" />
          </div>
          <p className="mt-2.5 text-[12px] leading-snug text-dim">Your mod is kept: choosing Custom again brings it back as you left it.</p>
        </div>
      )}
      <DjEffects />

      <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl bg-white/[0.06] px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-[14px] font-bold">Reduce lag</p>
          <p className="text-[12px] leading-snug text-dim">Lighter processing for a phone that stutters or crackles with a mod on: the room (the heaviest part of Reverb, 8D, Spatial and Slowed) is made less than half as long. The speeds cost nothing either way.</p>
        </div>
        <Switch on={s.soundLite} onChange={(v) => settings.set({ soundLite: v })} label="Reduce lag" />
      </div>
      <p className="mt-2 px-1 text-[12px] leading-snug text-faint">Dolby Atmos isn’t offered: it needs songs that were mixed in Atmos and a licensed decoder, and no source here carries them. Spatial is the nearest thing a web page can do with a stereo song.</p>

      <p className={`mt-3 rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold leading-snug ${current && fxOk ? 'bg-[#30d158]/15 text-[#7ee2a0]' : 'bg-white/[0.06] text-dim'}`} role="status">
        {!current
          ? 'Everything here shapes the song as it plays. While a mod is on, a catalogue song is fetched through the app’s own server, which is what lets its sound be shaped.'
          : fxOk
            ? 'Everything here reaches this song.'
            : 'This song is playing in another service’s player, whose sound a page can’t reach: the speeds work, but the reverb and the equalizer don’t.'}
      </p>

      <div className={row}>
        <span className={icon}>
          <SlidersHorizontal />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold">Equalizer</p>
          <p className="text-[13px] leading-snug text-dim">Ten bands, an octave apart, with presets by genre and slots of your own.</p>
        </div>
        <Switch on={s.eqOn} onChange={(v) => settings.set({ eqOn: v })} label="Equalizer" />
      </div>
      {s.eqOn && (
        <div className="ml-0 rounded-2xl bg-white/[0.06] p-3 sm:ml-10 sm:p-4">
          <div className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Equalizer preset">
            {all.map((p) => (
              <button key={p.name} role="radio" aria-checked={preset?.name === p.name} onClick={() => settings.set({ eqGains: [...p.gains] })} className={chip(preset?.name === p.name)}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="eq-ten grid grid-cols-10 gap-0.5">
            {BANDS.map((b, i) => (
              <label key={b.hz} className="flex flex-col items-center gap-1.5 text-center">
                <span className="font-mono text-[10px] text-dim">{s.eqGains[i] > 0 ? '+' : ''}{s.eqGains[i]}</span>
                <input type="range" min={-MAX_DB} max={MAX_DB} step={0.5} value={s.eqGains[i]} onChange={(e) => settings.set({ eqGains: s.eqGains.map((g, k) => (k === i ? Number(e.target.value) : g)) })} aria-label={`${b.hz >= 1000 ? `${b.hz / 1000} kilohertz` : `${b.hz} hertz`}`} className="eq-band" />
                <span className="font-mono text-[10px] font-bold">{b.name}</span>
              </label>
            ))}
          </div>
          <form onSubmit={save} noValidate className="mt-4">
            <label htmlFor="eq-slot" className="mb-1 block text-xs font-bold text-dim">
              Save these settings as a slot
            </label>
            <div className="flex gap-2">
              <input id="eq-slot" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="My rock, My headphones…" aria-invalid={!!error} aria-describedby={error ? 'eq-slot-error' : undefined} className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm font-semibold outline-none placeholder:text-faint focus:bg-white/[0.15]" />
              <button type="submit" className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-sm font-extrabold text-black">
                <Save className="h-4 w-4" /> Save
              </button>
            </div>
            {error && (
              <p id="eq-slot-error" role="alert" className="mt-2 text-[13px] font-semibold text-amber">
                {error}
              </p>
            )}
          </form>
          {s.eqPresets.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Your slots">
              {s.eqPresets.map((p) => (
                <li key={p.name} className="flex items-center rounded-full bg-white/10 pl-3.5 text-[13px] font-bold">
                  {p.name}
                  <button onClick={() => settings.set({ eqPresets: s.eqPresets.filter((x) => x.name !== p.name) })} aria-label={`Delete the slot ${p.name}`} className="grid h-9 w-9 place-items-center rounded-full text-dim hover:text-fg">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
