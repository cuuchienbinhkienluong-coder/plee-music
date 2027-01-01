import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Puzzle, Blocks, Brush, Cloud, ExternalLink, Headphones, Search, ListPlus, Gem, Palette, Unplug, X } from 'lucide-react';
import { EXTENSIONS, exts, openShortcuts, setOpt, type ExtDef } from '../lib/extensions';
import { bridge, check } from '../lib/bridge';
import { LIST as X100, x100 } from '../lib/x100';
import { AUTOEQ } from '../lib/autoeqData';
import { addons, connectLossless, cssProblem, isLight, parseColorIni, putAutoEq, putSpice, safeMode, spiceScheme } from '../lib/addons';
import { SPICE_SCHEMES, type SpiceScheme } from '../lib/spiceSchemes';
import { sourcePrefs } from '../lib/sources';
import { settings, toast, useStore } from '../lib/store';
import { Spinner, TopBar } from '../components/ui';

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative h-8 w-[54px] shrink-0 rounded-full transition ${on ? 'bg-[#30d158]' : 'bg-white/25'}`}>
      <span className={`absolute top-1 h-6 w-8 rounded-full bg-[#fff] shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-all ${on ? 'left-[18px]' : 'left-1'}`} />
    </button>
  );
}
const card = 'glass-soft rounded-3xl p-4 sm:p-5';
const field = 'h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-[15px] font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]';
const btn = 'flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition disabled:opacity-60';
const from = (href: string, text: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-bold text-fg underline-offset-2 [overflow-wrap:anywhere] hover:underline">
    {text} <ExternalLink className="inline h-3 w-3 align-[-1px]" />
  </a>
);

function Swatch({ s, on, onPick }: { s: SpiceScheme; on: boolean; onPick: () => void }) {
  return (
    <button role="radio" aria-checked={on} onClick={onPick} title={`${s.pack} · ${s.name}`} className={`overflow-hidden rounded-2xl text-left ring-2 transition ${on ? 'ring-white' : 'ring-transparent hover:ring-white/40'}`} style={{ background: `#${s.c.main}` }}>
      <span className="flex h-9">
        <i className="flex-1" style={{ background: `#${s.c.sidebar || s.c.main}` }} />
        <i className="flex-1" style={{ background: `#${s.c.card || s.c.player || s.c.main}` }} />
        <i className="flex-1" style={{ background: `#${s.c.button}` }} />
      </span>
      <span className="block truncate px-2.5 py-1.5 text-[12px] font-bold" style={{ color: `#${s.c.text}` }}>
        {s.name}
        <em className="block truncate text-[10px] font-semibold not-italic" style={{ color: `#${s.c.subtext || s.c.text}` }}>
          {s.pack}
        </em>
      </span>
    </button>
  );
}

function ExtRow({ def }: { def: ExtDef }) {
  const on = useStore(exts, (s) => !!s.on[def.id]);
  const st = useStore(exts, (s) => s);
  const status = on && def.status ? def.status(st) : '';
  const list = on && def.list ? def.list(st) : [];
  const small = 'h-9 rounded-full bg-white/10 px-3.5 text-[13px] font-bold transition hover:bg-white/20';
  return (
    <li className="border-b border-white/[0.08] py-3.5 last:border-0" data-ext={def.id}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-extrabold leading-tight">{def.name}</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-dim">{def.about}</p>
          <a href={def.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 text-[12px] font-semibold text-faint underline-offset-2 hover:text-fg hover:underline">
            <span className="truncate">After {def.by}</span> <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>
        <Switch on={on} onChange={(v) => exts.set((s) => ({ on: { ...s.on, [def.id]: v } }))} label={def.name} />
      </div>
      {on && (def.options || def.actions || status || list.length > 0) && (
        <div className="mt-2.5 grid gap-2">
          {def.options?.map((o) => {
            const value = st.opt[def.id]?.[o.key] ?? o.def;
            const name = `${def.name}: ${o.label}`;
            return (
              <label key={o.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold">
                {o.kind === 'toggle' ? (
                  <input type="checkbox" checked={!!value} onChange={(e) => setOpt(def.id, o.key, e.target.checked)} aria-label={name} className="h-[18px] w-[18px] accent-[var(--color-accent)]" />
                ) : null}
                <span className={o.kind === 'toggle' ? '' : 'text-dim'}>{o.label}</span>
                {o.kind === 'number' && (
                  <>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={o.min}
                      max={o.max}
                      value={Number(value)}
                      onChange={(e) => setOpt(def.id, o.key, Math.min(o.max, Math.max(o.min, Math.round(Number(e.target.value) || 0))))}
                      aria-label={name}
                      className="h-9 w-20 rounded-full bg-white/10 px-3 text-center font-mono outline-none focus:bg-white/[0.16]"
                    />
                    {o.unit && <span className="text-dim">{o.unit}</span>}
                  </>
                )}
                {o.kind === 'text' && <input type="text" value={String(value)} onChange={(e) => setOpt(def.id, o.key, e.target.value.slice(0, o.max))} placeholder={o.placeholder} maxLength={o.max} aria-label={name} autoCorrect="off" spellCheck={false} className="h-10 min-w-[12rem] flex-1 rounded-full bg-white/10 px-4 font-semibold outline-none placeholder:text-faint focus:bg-white/[0.16]" />}
                {o.kind === 'select' && (
                  <select value={String(value)} onChange={(e) => setOpt(def.id, o.key, e.target.value)} aria-label={name} className="h-9 rounded-full bg-white/10 px-3 font-bold outline-none">
                    {o.choices.map(([v, l]) => (
                      <option key={v} value={v} className="bg-raise">
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            );
          })}
          {def.actions && (
            <div className="flex flex-wrap gap-2">
              {def.actions.map((a) => (
                <button key={a.label} onClick={a.run} className={small}>
                  {a.label}
                </button>
              ))}
            </div>
          )}
          {status && (
            <p role="status" className="text-[13px] font-semibold text-dim">
              {status}
            </p>
          )}
          {list.length > 0 && (
            <ul className="grid gap-1">
              {list.map((x) => (
                <li key={x.key} className="flex items-center gap-2 rounded-xl bg-white/[0.06] py-1 pl-3 pr-1 text-[13px]">
                  {x.onOpen ? (
                    <button onClick={x.onOpen} className="min-w-0 flex-1 truncate py-1.5 text-left font-semibold hover:underline">
                      {x.label}
                    </button>
                  ) : (
                    <span className="min-w-0 flex-1 truncate py-1.5 font-semibold">{x.label}</span>
                  )}
                  <button onClick={x.onRemove} aria-label={`Remove ${x.label}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-fg">
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** Add-ons: things made for other players, made to work here. */
export default function AddonsPage() {
  const a = useStore(addons, (x) => x);
  const current = spiceScheme(a);
  const [ini, setIni] = useState('');
  const [iniError, setIniError] = useState('');
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [busy, setBusy] = useState(false);
  const [phones, setPhones] = useState('');
  const [css, setCss] = useState(a.css);
  const [cssError, setCssError] = useState('');
  const [find, setFind] = useState('');
  const [onlyOn, setOnlyOn] = useState(false);
  const extOn = useStore(exts, (s) => s.on);
  const eqGains = useStore(settings, (s) => s.eqGains);
  const eqOn = useStore(settings, (s) => s.eqOn);
  const wanted = find.trim().toLowerCase();
  const shownExts = EXTENSIONS.filter((e) => (!onlyOn || extOn[e.id]) && (!wanted || `${e.name} ${e.about} ${e.by}`.toLowerCase().includes(wanted)));
  const onCount = EXTENSIONS.filter((e) => extOn[e.id]).length;
  const bridgeOn = useStore(bridge, (b) => b.on);
  const bridgeVersion = useStore(bridge, (b) => b.version);
  const x100On = useStore(x100, (s) => X100.filter((x) => s.on[x.id]).length);
  useEffect(() => void check(), []);
  const q = phones.trim().toLowerCase();
  const shownPhones = AUTOEQ.filter((h) => !q || h.name.toLowerCase().includes(q)).slice(0, q ? 12 : 8);
  const worn = AUTOEQ.find((h) => h.name === a.autoeq);
  // The correction is still what the equalizer holds (it may have been changed by hand since).
  const wornIntact = !!worn && eqOn && worn.gains.every((g, i) => Math.abs(Math.max(-12, Math.min(12, g)) - eqGains[i]) < 0.06);

  const saveCss = (e: FormEvent) => {
    e.preventDefault();
    const problem = cssProblem(css);
    if (problem) return setCssError(problem);
    setCssError('');
    addons.set({ css, cssOn: !!css.trim() });
    toast(css.trim() ? 'Your style sheet is on' : 'Your style sheet is empty, so nothing is applied', 'ok');
  };

  const paste = (e: FormEvent) => {
    e.preventDefault();
    const found = parseColorIni(ini);
    if (!found.length) return setIniError('No colour scheme was found in that. Paste the whole of a theme’s color.ini: a [name] line, then lines such as “main = 121212”.');
    const dark = found.find((s) => !isLight(s));
    if (!dark) return setIniError('That scheme is a light one. The pages here are drawn for a dark ground, so only dark schemes can be put on.');
    setIniError('');
    putSpice('custom', dark);
    toast(`“${dark.name}” is on`, 'ok');
  };
  const connect = (e: FormEvent) => {
    e.preventDefault();
    if (!/^https:\/\/\S+\.\S+/.test(url.trim())) return setUrlError('Paste the address of your own deployment, starting with https://');
    setUrlError('');
    setBusy(true);
    connectLossless(url.trim()).then(
      (name) => {
        setUrl('');
        toast(`Connected to “${name}”. It is now in the list of sources`, 'ok');
      },
      (err: Error) => setUrlError(err.message),
    ).finally(() => setBusy(false));
  };

  return (
    <>
      <TopBar kicker="Library" title="Add-ons" />
      <p className="mb-5 max-w-3xl text-[14px] leading-relaxed text-dim">Things made for other players, made to work here. Each says plainly what it is and what it can’t do. Everything on this page is kept on this device.</p>

      <div className="grid gap-4">
        <section className={card} aria-labelledby="ad-sc">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#ff5500]/20 text-[#ff7a33]">
              <Cloud className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-sc" className="text-[17px] font-extrabold leading-tight">
                SoundCloud
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                After {from('https://github.com/mopidy/mopidy-soundcloud', 'mopidy-soundcloud')}, the SoundCloud extension of the Mopidy music server. That extension is Python and runs inside Mopidy, so it can’t be put into a web page; this does what it does: searches SoundCloud’s public catalogue with the public key SoundCloud’s own
                pages carry, with no account. SoundCloud no longer hands out the plain audio files the extension was written to fetch, so tracks play in SoundCloud’s own player: that stops when a phone’s screen goes off, and the sound mods
                don’t reach it. Tracks SoundCloud keeps for SoundCloud Go+, of which everyone else hears a 30-second sample, are played whole from the same recording on Audiomack instead (as an audio file); one that Audiomack hasn’t got can’t be played.
              </p>
            </div>
            <Switch
              on={a.soundcloud}
              onChange={(v) => {
                addons.set({ soundcloud: v });
                if (!v && sourcePrefs.get().search === 'sc') sourcePrefs.set({ search: 'auto' });
                toast(v ? 'SoundCloud is now in the list of sources' : 'SoundCloud is off', 'ok');
              }}
              label="SoundCloud add-on"
            />
          </div>
          {a.soundcloud && (
            <Link to="/search" onClick={() => sourcePrefs.set({ search: 'sc' })} className="mt-3 inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-[13px] font-bold hover:bg-white/20">
              Search SoundCloud
            </Link>
          )}
        </section>

        <section className={card} aria-labelledby="ad-px">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <ListPlus className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-px" className="text-[17px] font-extrabold leading-tight">
                Playlist Extender
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                After {from('https://github.com/rendyhd/audiomuse-ai-playlist-extender', 'audiomuse-ai-playlist-extender')}, a plug-in for AudioMuse-AI, which runs on your own server beside Jellyfin, Navidrome or Plex and suggests songs from an analysis of the sound of your own files. It can’t be installed in a
                web app, and there is no such analysis here. This is its Playlist Expander written again for this player: open one of your playlists and press Extend. Songs from the playlist are taken as seeds, each with an influence you can set (Normal, Boost, Strong or Focus), songs that go with them are
                looked up in the catalogue, the ones several seeds agree on come first, duplicates are left out, and you can listen before adding. Its Smart Search by mood, key and energy isn’t included.
              </p>
            </div>
            <Switch
              on={a.extender}
              onChange={(v) => {
                addons.set({ extender: v });
                toast(v ? 'Your playlists now have an Extend panel' : 'Playlist Extender is off', 'ok');
              }}
              label="Playlist Extender"
            />
          </div>
          {a.extender && (
            <Link to="/library" className="mt-3 inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-[13px] font-bold hover:bg-white/20">
              Open your playlists
            </Link>
          )}
        </section>

        <section className={card} aria-labelledby="ad-eq">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Headphones className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-eq" className="text-[17px] font-extrabold leading-tight">
                AutoEq headphone correction
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                {from('https://github.com/jaakkopasanen/AutoEq', 'AutoEq')} works out, from measurements of a pair of headphones, the equalizer settings that bring them close to a neutral target. Its published ten-band results for {AUTOEQ.length} popular models are included here (MIT). Choosing yours puts those
                gains on this app’s own equalizer, which has the same ten bands; gains beyond ±12 dB are held there, and the two outermost bands are shelves here, so it is a close fit and not an exact one. Like the equalizer, it reaches songs played as files (Audiomack), and not SoundCloud’s player.
              </p>
            </div>
            {a.autoeq && (
              <button
                onClick={() => {
                  putAutoEq(null);
                  toast('The equalizer is back to how you had it', 'ok');
                }}
                className={`${btn} !h-10 bg-white/10 hover:bg-white/20`}
              >
                Take off
              </button>
            )}
          </div>
          {worn && (
            <div className="mt-3 rounded-2xl bg-white/[0.07] p-3" role="status">
              <p className="text-[14px] font-bold">
                {worn.name} <span className="font-semibold text-dim">· measured by {worn.by}</span>
              </p>
              <p className="mt-0.5 font-mono text-[12px] text-dim">{worn.gains.map((g) => `${g > 0 ? '+' : ''}${Math.max(-12, Math.min(12, g))}`).join('  ')} dB</p>
              {!wornIntact && <p className="mt-1 text-[12px] font-semibold text-amber">The equalizer has been changed since, so it no longer holds exactly this correction.</p>}
            </div>
          )}
          <label className="mt-3 flex h-11 items-center gap-2.5 rounded-full bg-white/10 px-4">
            <Search className="h-4 w-4 shrink-0 text-dim" />
            <input value={phones} onChange={(e) => setPhones(e.target.value)} placeholder="Find your headphones" aria-label="Find your headphones" autoCorrect="off" spellCheck={false} maxLength={60} className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:text-faint" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Headphones">
            {shownPhones.map((h) => (
              <button
                key={h.name}
                role="radio"
                aria-checked={a.autoeq === h.name}
                onClick={() => {
                  putAutoEq(h);
                  toast(`The equalizer is set for the ${h.name}`, 'ok');
                }}
                className={`rounded-full px-3.5 py-2 text-[13px] font-bold transition ${a.autoeq === h.name ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
              >
                {h.name}
              </button>
            ))}
            {!shownPhones.length && <p className="text-[13px] text-dim">None of the {AUTOEQ.length} models here is called that. AutoEq itself lists thousands more.</p>}
            {!q && <p className="self-center text-[12px] text-faint">…and {AUTOEQ.length - shownPhones.length} more: type a name.</p>}
          </div>
        </section>

        <section className={card} aria-labelledby="ad-css">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Brush className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-css" className="text-[17px] font-extrabold leading-tight">
                Your own style sheet
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                The idea of {from('https://github.com/openstyles/stylus', 'Stylus')}, the browser extension for user styles, and of a Spicetify theme’s user.css: write CSS of your own and it is laid over the app on this device. Nothing may be fetched from other sites (no @import, and url(…) only for data:
                addresses), so a style pasted from somewhere can’t send anything out. If a style ever makes the app unusable, open the site with <span className="font-mono text-fg">?safe</span> at the end of its address and it is left off.
              </p>
            </div>
            <Switch on={a.cssOn} onChange={(v) => addons.set({ cssOn: v })} label="Your own style sheet" />
          </div>
          {safeMode && (
            <p role="status" className="mt-3 rounded-2xl bg-amber/15 p-3 text-[13px] font-semibold text-amber">
              Safe mode: the address has ?safe in it, so your style sheet is not being applied.
            </p>
          )}
          <form onSubmit={saveCss} noValidate className="mt-3">
            <label htmlFor="ad-css-box" className="text-[13px] font-bold">
              CSS
            </label>
            <textarea
              id="ad-css-box"
              value={css}
              onChange={(e) => setCss(e.target.value)}
              rows={6}
              maxLength={20000}
              spellCheck={false}
              placeholder={'/* for example */\n.dock-glass { border-radius: 18px; }\nmain h1 { letter-spacing: 0.02em; }'}
              aria-invalid={!!cssError}
              aria-describedby={cssError ? 'ad-css-err' : undefined}
              className="mt-1.5 block w-full rounded-2xl bg-white/10 p-3 font-mono text-[13px] outline-none placeholder:text-faint focus:bg-white/[0.16]"
            />
            {cssError && (
              <p id="ad-css-err" role="alert" className="mt-1.5 text-[13px] font-semibold text-amber">
                {cssError}
              </p>
            )}
            <button type="submit" className={`${btn} mt-2 bg-accent text-white`}>
              Save and apply
            </button>
          </form>
        </section>

        <section className={card} aria-labelledby="ad-sp">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Palette className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-sp" className="text-[17px] font-extrabold leading-tight">
                Spicetify colour schemes
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                {from('https://github.com/spicetify', 'Spicetify')} changes how the Spotify desktop app looks and adds extensions to it. Its extensions are written against Spotify’s own app and can’t run anywhere else; its themes’ colour schemes can be used, and these are the dark ones from three of the community’s themes
                ({from('https://github.com/spicetify/spicetify-themes', 'spicetify-themes')}, MIT), with the dark flavours of {from('https://github.com/catppuccin/spicetify', 'Catppuccin')} and {from('https://github.com/dracula/spicetify', 'Dracula')} (both MIT). Choosing one switches to the Spotify-like look and gives it those colours. A theme’s own stylesheet isn’t used: it is written for Spotify’s pages, not these.
              </p>
            </div>
            {current && (
              <button onClick={() => putSpice('')} className={`${btn} !h-10 bg-white/10 hover:bg-white/20`}>
                Take off
              </button>
            )}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6" role="radiogroup" aria-label="Spicetify colour scheme">
            {SPICE_SCHEMES.map((s) => (
              <Swatch key={s.id} s={s} on={a.spice === s.id} onPick={() => putSpice(s.id)} />
            ))}
            {a.custom && <Swatch s={a.custom} on={a.spice === 'custom'} onPick={() => putSpice('custom', a.custom!)} />}
          </div>
          <form onSubmit={paste} noValidate className="mt-4">
            <label htmlFor="ad-ini" className="text-[13px] font-bold">
              Or paste a theme’s color.ini
            </label>
            <textarea id="ad-ini" value={ini} onChange={(e) => setIni(e.target.value)} rows={4} maxLength={20000} spellCheck={false} placeholder={'[MyScheme]\ntext = ffffff\nsubtext = b3b3b3\nmain = 121212\nsidebar = 000000\nplayer = 181818\ncard = 282828\nbutton = 1db954'} aria-invalid={!!iniError} aria-describedby={iniError ? 'ad-ini-err' : undefined} className="mt-1.5 block w-full rounded-2xl bg-white/10 p-3 font-mono text-[13px] outline-none placeholder:text-faint focus:bg-white/[0.16]" />
            {iniError && (
              <p id="ad-ini-err" role="alert" className="mt-1.5 text-[13px] font-semibold text-amber">
                {iniError}
              </p>
            )}
            <button type="submit" className={`${btn} mt-2 bg-accent text-white`}>
              Use these colours
            </button>
          </form>
        </section>

        <section className={card} aria-labelledby="ad-bridge" data-bridge={bridgeOn}>
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Puzzle className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-bridge" className="text-[17px] font-extrabold leading-tight">
                Plee Bridge <span className="text-[13px] font-bold text-faint">browser extension</span>
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                A small extension for Chrome, Edge, Brave and other Chromium browsers on a computer. With it, Pleetube asks for videos from your own browser, and they play in Pleetube’s own player: quality up to 4K, sound only, dubbing, frame by frame, zoom, VR and volume levelling. Every word of a transcript has its own time, a video can be dubbed from translated captions, and Pleeterest searches the whole of Pinterest. Without it, videos still play, behind Pleetube’s own controls.
              </p>
            </div>
          </div>
          <p className={`mt-3 rounded-2xl px-3.5 py-2.5 text-[13px] font-bold ${bridgeOn ? 'bg-[#30d158]/15 text-[#30d158]' : 'bg-white/[0.06] text-dim'}`} role="status">
            {bridgeOn ? `Plee Bridge ${bridgeVersion} is installed and answering.` : 'Not installed in this browser.'}
          </p>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-snug text-dim">
            <li>
              <a href="/plee-bridge.zip" download className="font-bold text-fg underline underline-offset-2">
                Download plee-bridge.zip
              </a>{' '}
              and unzip it. You get a folder called plee-bridge.
            </li>
            <li>
              Open <span className="font-mono text-fg">chrome://extensions</span> and switch on <span className="font-bold text-fg">Developer mode</span> (top right).
            </li>
            <li>
              Press <span className="font-bold text-fg">Load unpacked</span> and choose the plee-bridge folder.
            </li>
            <li>Come back to this tab and reload it. This line turns green.</li>
          </ol>
          <p className="mt-3 text-[12px] leading-snug text-faint">What it may do, and nothing more: ask the video service five kinds of question and Pinterest one (a search) for this site, without your cookies, and hand back the answers. If you installed version 1.0, download it again for 1.1 and press the reload arrow on its card in chrome://extensions. It keeps nothing and sends nothing anywhere else. Its four files are short and plain to read. It isn’t in the Chrome Web Store, and phones’ browsers don’t take extensions.</p>
        </section>

        <section className={card} aria-labelledby="ad-x100">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent text-white">
              <Blocks className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-x100" className="text-[17px] font-extrabold leading-tight">
                {X100.length} extensions for Plee, Pleetube and Pleeterest
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">Made for this app: keys to steer a video, chapters, a study timer, a spoiler shield, a colour filter for pictures, mood boards, a talking DJ, one search for all three, everything in one backup file, and more. {x100On} on.</p>
            </div>
          </div>
          <Link to="/extensions" className={`${btn} mt-3 inline-flex bg-accent text-white`}>
            Open the extensions
          </Link>
        </section>

        <section className={card} aria-labelledby="ad-ext">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Blocks className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-ext" className="text-[17px] font-extrabold leading-tight">
                Extensions <span className="text-[13px] font-bold text-faint">{EXTENSIONS.length}</span>
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                {EXTENSIONS.length} small things to switch on, each modelled on an extension or plug-in published on GitHub: most for Spicetify, a few for Pear Desktop (the YouTube Music desktop app). Those are written against other programs and can’t be loaded anywhere else, so none of their code runs here: each is
                written again for this player to do what its page says. The link under each one goes to the project it follows. Press <span className="font-mono text-fg">?</span> anywhere for the keys they add.
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex h-11 min-w-[12rem] flex-1 items-center gap-2.5 rounded-full bg-white/10 px-4">
              <Search className="h-4 w-4 shrink-0 text-dim" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an extension" aria-label="Find an extension" autoCorrect="off" spellCheck={false} maxLength={60} className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:text-faint" />
            </label>
            <button onClick={() => setOnlyOn(!onlyOn)} aria-pressed={onlyOn} className={`h-11 shrink-0 rounded-full px-4 text-[13px] font-bold transition ${onlyOn ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}>
              Switched on · {onCount}
            </button>
            <button onClick={openShortcuts} className="h-11 shrink-0 rounded-full bg-white/10 px-4 text-[13px] font-bold transition hover:bg-white/20">
              Keys
            </button>
          </div>
          <ul className="mt-2">
            {shownExts.map((e) => (
              <ExtRow key={e.id} def={e} />
            ))}
          </ul>
          {!shownExts.length && <p className="py-6 text-center text-[14px] text-dim">{onlyOn && !wanted ? 'No extension is switched on yet.' : 'No extension matches that.'}</p>}
        </section>

        <section className={card} aria-labelledby="ad-ll">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10">
              <Gem className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="ad-ll" className="text-[17px] font-extrabold leading-tight">
                Lossless Extension
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                {from('https://github.com/EchoMusicApp/lossless-extension', 'lossless-extension')} is an add-on for the Echo Music app: a small server that you put up yourself (on Cloudflare Workers or Vercel, as its page explains) and that finds FLAC streams through other people’s services. No copy of it comes with this
                app and none is run for you. Put up your own, paste its address here, and it becomes a source: its songs are searched and played as audio files. What it finds, and whether it keeps working, is up to the services it relies on. Songs it sends as segmented or locked streams can’t be played in a web page.
              </p>
            </div>
          </div>
          {a.lossless ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.07] p-3">
              <div className="min-w-[10rem] flex-1">
                <p className="truncate text-[15px] font-bold">
                  {a.lossless.name} {a.lossless.version && <span className="font-mono text-[12px] font-medium text-dim">v{a.lossless.version}</span>}
                </p>
                <p className="truncate font-mono text-[12px] text-dim">{a.lossless.base}</p>
              </div>
              <select aria-label="Quality asked of the add-on" value={a.lossless.quality} onChange={(e) => addons.set({ lossless: { ...a.lossless!, quality: e.target.value as 'lossless' | 'high' | 'low' } })} className="h-10 rounded-full bg-white/10 px-3 text-sm font-bold outline-none">
                <option value="lossless">Lossless</option>
                <option value="high">High</option>
                <option value="low">Low</option>
              </select>
              <button
                onClick={() => {
                  addons.set({ lossless: null });
                  if (sourcePrefs.get().search === 'ex') sourcePrefs.set({ search: 'auto' });
                  toast('The add-on is disconnected', 'ok');
                }}
                className={`${btn} !h-10 bg-white/10 hover:bg-white/20`}
              >
                <Unplug className="h-4 w-4" /> Disconnect
              </button>
            </div>
          ) : (
            <form onSubmit={connect} noValidate className="mt-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://lossless-extension.your-name.workers.dev" aria-label="Address of your Lossless Extension" aria-invalid={!!urlError} aria-describedby={urlError ? 'ad-url-err' : undefined} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={300} className={field} />
                <button type="submit" disabled={busy} className={`${btn} bg-accent text-white`}>
                  {busy && <Spinner className="h-4 w-4" />} Connect
                </button>
              </div>
              {urlError && (
                <p id="ad-url-err" role="alert" className="mt-1.5 text-[13px] font-semibold text-amber">
                  {urlError}
                </p>
              )}
            </form>
          )}
        </section>
      </div>
    </>
  );
}
