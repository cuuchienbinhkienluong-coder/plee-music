import { api, qs } from './api';
import type { AutoEqPreset } from './autoeqData';
import { SPICE_SCHEMES, type SpiceScheme } from './spiceSchemes';
import { createStore, settings } from './store';

/**
 * Add-ons: things made for other players, made to work here.
 *   extender     "Extend this playlist": songs that go with the ones in a playlist (see components/PlaylistExtender).
 *   soundcloud   SoundCloud as a source, read the way the Mopidy-SoundCloud extension reads it (see api/_clients.js).
 *   autoeq       a headphone correction from the AutoEq project, set on the app's own equalizer.
 *   css          a style sheet of the listener's own, laid over the app (a user style).
 *   spice        a colour scheme from the Spicetify community's themes, or one pasted in as a color.ini.
 *   lossless     an add-on server of the kind Echo Music's Lossless Extension is: the listener runs their own copy
 *                and gives its address here (see api/addon.js). None comes with the app.
 */
export interface AddonsState {
  soundcloud: boolean;
  /** "Extend this playlist" on your playlists (after the AudioMuse-AI Playlist Extender). */
  extender: boolean;
  /** The id of the Spicetify scheme in use ('' for none; 'custom' for the one pasted in). */
  spice: string;
  custom: SpiceScheme | null;
  lossless: { base: string; name: string; version: string; quality: 'lossless' | 'high' | 'low' } | null;
  /** AutoEq: the headphones whose correction is on the equalizer ('' for none), and what the equalizer was set to before. */
  autoeq: string;
  eqBefore: { on: boolean; gains: number[] } | null;
  /** A style sheet of the listener's own, and whether it is applied. */
  css: string;
  cssOn: boolean;
}
const KEY = 'plee.addons';
const DEFAULTS: AddonsState = { soundcloud: false, extender: false, spice: '', custom: null, lossless: null, autoeq: '', eqBefore: null, css: '', cssOn: false };
function read(): AddonsState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
export const addons = createStore<AddonsState>(read());
addons.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(addons.get()));
  } catch {
    /* kept for this visit only */
  }
});

/* ------------------------------ Spicetify colour schemes ------------------------------ */

const HEX = /^[0-9a-f]{6}$/i;
/** Read a Spicetify color.ini: every scheme in it that names at least its text, its ground and its button. */
export function parseColorIni(text: string): SpiceScheme[] {
  const out: SpiceScheme[] = [];
  let cur: SpiceScheme | null = null;
  for (const raw of text.split(/\r?\n/).slice(0, 4000)) {
    const line = raw.trim();
    const head = /^\[([^\]]{1,40})\]$/.exec(line);
    if (head) {
      cur = { id: 'custom', name: head[1], pack: 'Pasted', c: {} };
      out.push(cur);
      continue;
    }
    const kv = /^([a-z-]{2,30})\s*=\s*#?([0-9a-fA-F]{6})\b/.exec(line);
    if (kv && cur) cur.c[kv[1]] = kv[2].toLowerCase();
  }
  return out.filter((s) => HEX.test(s.c.text || '') && HEX.test(s.c.main || '') && HEX.test(s.c.button || ''));
}
const lum = (h: string) => (0.2126 * parseInt(h.slice(0, 2), 16) + 0.7152 * parseInt(h.slice(2, 4), 16) + 0.0722 * parseInt(h.slice(4, 6), 16)) / 255;
/** A scheme on a light ground: the app's pages are drawn for a dark one, so these are turned away. */
export const isLight = (s: SpiceScheme) => lum(s.c.main) > 0.4;
export const spiceScheme = (st: AddonsState): SpiceScheme | null => (st.spice === 'custom' ? st.custom : SPICE_SCHEMES.find((s) => s.id === st.spice) || null);

/** The scheme's colours are handed to the page; the rules that use them are in index.css ("Spicetify colour schemes"). */
function paint() {
  const root = document.documentElement;
  const s = spiceScheme(addons.get());
  const names = ['text', 'subtext', 'main', 'sidebar', 'player', 'card', 'button', 'button-active', 'on-button'];
  if (!s) {
    delete root.dataset.spice;
    names.forEach((n) => root.style.removeProperty(`--sp-${n}`));
    return;
  }
  const c = s.c;
  const set = (n: string, v: string) => root.style.setProperty(`--sp-${n}`, `#${v}`);
  set('text', c.text);
  set('subtext', c.subtext || c.text);
  set('main', c.main);
  set('sidebar', c.sidebar || c.main);
  set('player', c.player || c.sidebar || c.main);
  set('card', c.card || c.player || c.sidebar || c.main);
  set('button', c.button);
  set('button-active', c['button-active'] || c.button);
  // Words on the button are black or white, whichever can be read against it.
  set('on-button', lum(c.button) > 0.55 ? '000000' : 'ffffff');
  root.dataset.spice = 'on';
}
/** Put a scheme on (it sits on the Spotify-like look, which is switched to), or take it off with ''. */
export function putSpice(id: string, custom?: SpiceScheme) {
  addons.set(custom ? { spice: 'custom', custom } : { spice: id });
  if (id && settings.get().uiStyle !== 'spotify') settings.set({ uiStyle: 'spotify' });
}
paint();
addons.subscribe(paint);

/* ------------------------------ AutoEq: a correction for your headphones ------------------------------ */

/** Put a headphone correction on the equalizer (its gains held to what the equalizer allows), or take it off with null. */
export function putAutoEq(preset: AutoEqPreset | null) {
  const a = addons.get();
  if (!preset) {
    if (a.eqBefore) settings.set({ eqOn: a.eqBefore.on, eqGains: a.eqBefore.gains });
    return addons.set({ autoeq: '', eqBefore: null });
  }
  const s = settings.get();
  addons.set({ autoeq: preset.name, eqBefore: a.eqBefore || { on: s.eqOn, gains: [...s.eqGains] } });
  settings.set({ eqOn: true, eqGains: preset.gains.map((g) => Math.max(-12, Math.min(12, Math.round(g * 10) / 10))) });
}

/* ------------------------------ a style sheet of your own ------------------------------ */

/** The site opened with ?safe in its address leaves your style sheet off, in case one has made the app unusable. */
export const safeMode = /[?&]safe\b/.test(location.search);
/** What is wrong with a style sheet, or '' when it can be used. Anything that would fetch from elsewhere is turned away. */
export function cssProblem(css: string): string {
  if (css.length > 20000) return 'That is more than 20,000 characters. Trim it down.';
  if (/@import/i.test(css)) return 'A style sheet here can’t use @import: it would load styles from another site.';
  if (/url\(\s*['"]?(?!data:)/i.test(css)) return 'A style sheet here can’t fetch pictures or fonts from other sites with url(…). Only data: addresses are allowed.';
  if (/<\/?style|<script/i.test(css)) return 'Paste the styles only, without any <style> tags.';
  return '';
}
function applyCss() {
  const a = addons.get();
  const want = a.cssOn && !safeMode && !cssProblem(a.css) ? a.css : '';
  let el = document.getElementById('plee-user-css') as HTMLStyleElement | null;
  if (!want) return void el?.remove();
  if (!el) {
    el = document.createElement('style');
    el.id = 'plee-user-css';
    document.head.appendChild(el);
  }
  if (el.textContent !== want) el.textContent = want;
}
applyCss();
addons.subscribe(applyCss);

/* ------------------------------ the Lossless Extension's kind of add-on ------------------------------ */

export async function connectLossless(address: string): Promise<string> {
  const m = await api<{ base: string; name: string; version: string }>(`/api/addon?${qs({ op: 'manifest', base: address })}`);
  addons.set({ lossless: { base: m.base, name: m.name, version: m.version, quality: addons.get().lossless?.quality || 'lossless' } });
  return m.name;
}
export const addonQuery = (extra: Record<string, string | undefined>) => {
  const a = addons.get().lossless;
  if (!a) throw new Error('No add-on is connected. Connect one under Library → Add-ons.');
  return `/api/addon?${qs({ base: a.base, quality: a.quality, ...extra })}`;
};
