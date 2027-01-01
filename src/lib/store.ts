import { useSyncExternalStore } from 'react';
import type { Track } from './types';

export interface Store<T> {
  get(): T;
  set(patch: Partial<T> | ((s: T) => Partial<T>)): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...next };
      // One listener failing must not stop the others, or break whoever made the change.
      subs.forEach((fn) => {
        try {
          fn();
        } catch (err) {
          console.error('A settings listener failed:', err);
        }
      });
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function useStore<T, S>(store: Store<T>, selector: (s: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}

/* ------------------------------ settings ------------------------------ */

export type TransitionMode = 'off' | 'crossfade' | 'smartmix';

export type Perf = 'lite' | 'medium' | 'full';

/**
 * The settings as they apply right now. The performance mode holds the heavier effects off, on top of the
 * listener's own switches (which keep their positions for when the mode is set back to Full).
 */
export function eff(s: Settings): Settings {
  if (s.perf === 'medium') return { ...s, liquidGlass: false, canvas: false, lyricBlur: false, automixPerf: s.automixPerf === 'high' ? 'balanced' : s.automixPerf };
  if (s.perf === 'lite') return { ...s, liquidGlass: false, reduceGlass: true, reduceMotion: true, canvas: false, coverFx: false, miniCoverFx: false, lyricBlur: false, wordGlide: false, automixPerf: 'low' };
  return s;
}

export interface Settings {
  transition: TransitionMode;
  crossfadeSec: number;
  /** Bumped when a default changes and should reach people who already have settings saved. */
  rev: number;
  lyricsLang: string;
  showTranslation: boolean;
  autoRadio: boolean;
  wordGlide: boolean;
  /** Lyric font style: one of LYRIC_FONT_IDS. */
  lyricFont: string;
  /** Play the album's animated canvas behind the Now Playing screen when it has one. */
  canvas: boolean;
  /** Playback speed, 0.5 to 2. */
  speed: number;
  /** Highest stream quality to ask for on Wi-Fi and on mobile data. */
  qualityWifi: 'high' | 'normal';
  qualityCell: 'high' | 'normal';
  /** Show the technical read-out on the playback panel. */
  nerd: boolean;
  /** Even out loudness between songs, using the catalogue's loudness figure for each one. */
  normalize: boolean;
  /** Leave loudness alone when the phone's own speaker seems to be the output. */
  normalizeOffSpeaker: boolean;
  /** Animate the cover from one song to the next (in the player, and in the mini player). */
  coverFx: boolean;
  miniCoverFx: boolean;
  /** Smart Mix: the share of each song that is played, in percent (100 = whole songs). */
  mixLength: 25 | 35 | 50 | 100;
  /** Smart Mix: put the queue in an order that flows when a mix is started. */
  mixOrder: boolean;
  /** Smart Mix: bring the next song in at the tempo of the one that is playing. */
  mixBeatmatch: boolean;
  /** The sung words of the lyrics glow as they are sung. */
  lyricShine: boolean;
  /** Settings shows section names only, and a setting's explanation when its name is touched. */
  settingsBrief: boolean;
  /**
   * Performance mode, for phones that stutter. "full" is everything; "medium" drops the heaviest effects;
   * "lite" drops blur and animation altogether. Kept on this device, as devices differ.
   */
  perf: Perf;
  /** Smart volume leveling: a compressor that brings quiet songs up and holds loud ones down. */
  leveling: boolean;
  /** Equalizer: on or bypassed, the gain of each band in dB, and the listener's own saved presets. */
  eqOn: boolean;
  eqGains: number[];
  eqPresets: { name: string; gains: number[] }[];
  /** Bass Boost: a low shelf on top of the equalizer. */
  bassBoost: boolean;
  /** The listener's own sound mod (see Sound mods → Custom). */
  customMod: { speed: number; vinyl: boolean; reverb: number };
  /** Sound mods stay on from song to song (and visit to visit). Off: they go back to the original sound when the next song starts. */
  soundStay: boolean;
  /** Sound mods → Reduce lag: lighter processing (a shorter reverb), for devices that stutter with a mod on. */
  soundLite: boolean;
  /** How the player looks (see components/PlayerStyles). */
  playerStyle: string;
  /** Incognito: nothing that is played is remembered or counted. Kept on this device only. */
  incognito: boolean;
  /** How much background work may go into learning a song's tempo. */
  automixPerf: 'high' | 'balanced' | 'low';
  /** Speed through stretches of silence longer than a second. */
  skipSilence: boolean;
  /** Fade the volume down over the last 30 seconds before the sleep timer stops playback. */
  sleepFade: boolean;
  /** Widen the stereo image. */
  widen: boolean;
  /* ----- appearance ----- */
  theme: 'system' | 'light' | 'dark';
  /** The look of the app: its own, or one in the manner of Spotify (dark grey, green, flat). */
  uiStyle: 'plee' | 'spotify' | 'apple';
  /** On very wide screens (4K at 100% scaling), draw everything larger in proportion. */
  bigScreen: boolean;
  appFont: AppFont;
  /** Stop looping and drifting animations and shorten the rest. */
  reduceMotion: boolean;
  /** Solid panels instead of frosted glass. */
  reduceGlass: boolean;
  /** Tint the player's highlights with the cover's colours (off = plain white). */
  tint: boolean;
  /** The heavier glass: strong blur, saturation and a light edge. */
  liquidGlass: boolean;
  /** The player's cover runs edge to edge (off = a framed square). */
  coverFull: boolean;
  /** Album and playlist pages open with the cover edge to edge. */
  pageCoverFull: boolean;
  /** Show the song's length at the right of the progress bar (off = time remaining). */
  totalTime: boolean;
  /** How much room the player's controls are given: 0.75 (tight) to 1.35 (airy). */
  playerGap: number;
  /** How fast the interface's animations run: 0.5 (slow) to 2 (fast). */
  animSpeed: number;
  /** Light each syllable in turn, not each word. */
  lyricSyllables: boolean;
  /** How the sung line moves: swaying, each word popping as it is sung, or still. */
  lyricMotion: 'wave' | 'pop' | 'calm';
  /** The newer features, each switched on by the listener (see LABS). */
  labs: Record<LabId, boolean>;
  /** Play the animated canvas on mobile data too. */
  canvasCell: boolean;
  /** Show the artist's handwritten signature on the player's cover. */
  signature: boolean;
  /** Hide the line of lyrics on the player. */
  hideLyricLine: boolean;
  /** Blur the lyric lines that aren't being sung. */
  lyricBlur: boolean;
  /** Lyric providers in use (ids from LYRIC_PROVIDERS). */
  lyricProviders: string[];
}

/** The newer features. Each is off until the listener switches it on in Settings; [id, name, what it does, where it shows up]. */
export const LABS = [
  ['radar', 'Remix Radar', 'While a song plays, suggests songs whose tempo and key fit it, lets you hear the hand-over, and opens the pair in Remixy', 'In the player, under Playback options'],
  ['feel', 'Find by feel', 'Describe a feeling (“rainy night, beat getting stronger”, “Drake meets jazz”) and get songs with the reason for each', 'A “By feel” button on Search'],
  ['verse', 'Verse Switch', 'In a Remixy mashup, drag where the verse starts along the song’s timeline, and undo a move', 'In Remixy, under “How the two are joined”'],
  ['bsides', 'B-sides', 'On an artist’s page, their lesser-known songs, collaborations and singles outside the albums', 'A “B-sides” button on artist pages'],
  ['moments', 'Song moments', 'Mark moments in a song (beat drop, favourite verse, a good transition), come back to them, and use them as cue points in Remixy', 'In the player, under Playback options, and in Library'],
] as const;
export type LabId = (typeof LABS)[number][0];

/** How the player looks: [id, name, what it is]. The first is the app's own player; the others are layouts of their own (components/PlayerStyles). */
export const PLAYER_STYLES = [
  ['default', 'Flagship', 'The app’s own player: the cover, the title, the bar and the big buttons, with the line being sung underneath'],
  ['turntable', 'Turntable', 'The cover as a record turning under the arm, the buttons down the side'],
  ['fullvideo', 'Full video', 'The picture over the whole screen, turned on its side like a film; tap for the controls and the music video'],
  ['ipod', 'iPod', 'A classic iPod: a little screen, and a click wheel that turns the volume'],
  ['bedside', 'Bedside', 'The song small at the top, and the time of day in large figures'],
  ['poster', 'Poster', 'The cover melting into its own colour, with the words lighting up one by one as they are sung'],
  ['timeline', 'Timeline', 'Two big clocks, how far and how long; the lighter band they meet at comes down as the song plays'],
  ['lyricstage', 'Lyrics stage', 'The words being sung, large, above the two clocks'],
  ['spotify', 'Spotify', 'The look of Spotify’s player: the cover’s colour fading to black, shuffle and repeat beside a white play button, the lyrics on a card'],
  ['apple', 'Apple Music', 'The look of Apple Music’s player: a soft wash of the cover’s colours, the cover in a frame that draws back on pause, and a volume bar'],
  ['macbook', 'MacBook lyrics', 'Apple Music as it is on a Mac with the lyrics open: the cover and the buttons on the left, the lyrics large on the right, the line being sung bright and the rest soft; press a line to go to it'],
] as const;

/** The lyric looks that are a whole way of showing the lyrics, not only a typeface: [id, name, what it looks like]. */
export const LYRIC_UI = [
  ['apple', 'Apple Music', 'Large lines; each word fills and glows as it is sung, and the other lines are blurred'],
  ['spotify', 'Spotify', 'Bold lines on a block of the cover’s colour: black until sung, white after'],
  ['ytm', 'YouTube Music', 'Centred lines in grey; the one being sung is white'],
  ['focus', 'Focus', 'Only the line being sung and the one after it, very large, in the middle'],
] as const;
export const LYRIC_FONT_IDS = ['apple', 'spotify', 'ytm', 'focus', 'sketch', 'serif', 'marker', 'poster', 'type', 'clean', 'custom'];

export type AppFont = 'default' | 'system' | 'rounded' | 'serif' | 'mono';
export const APP_FONTS: [AppFont, string, string][] = [
  ['default', 'Default', 'Inter with Funnel Display titles'],
  ['system', 'System', 'Your device’s own font: SF Pro on Apple devices, Roboto on Android'],
  ['rounded', 'Rounded', 'Nunito'],
  ['serif', 'Serif', 'A book serif'],
  ['mono', 'Mono', 'DM Mono'],
];
/** Where lyrics are looked for, in the order they are trusted. */
export const LYRIC_PROVIDERS: [string, string, string][] = [
  ['lp', 'LyricsPlus', 'Word-timed. Hosted by binimum, with Apple timing through lrc.red'],
  ['bl', 'BetterLyrics', 'Word-timed'],
  ['ne', 'NetEase', 'Word-timed for much of its catalogue, line-timed for the rest'],
  ['lr', 'LRCLIB', 'Line-timed and plain lyrics'],
  ['kg', 'KuGou', 'Line-timed'],
  ['mb', 'Megalobiz', 'Line-timed'],
  ['ov', 'Lyrics.ovh', 'Plain words with no timing, asked last'],
];
const PROVIDER_IDS = LYRIC_PROVIDERS.map((p) => p[0]);

export const DEFAULT_SETTINGS: Settings = {
  transition: 'crossfade',
  mixLength: 50,
  mixOrder: true,
  mixBeatmatch: true,
  lyricShine: true,
  settingsBrief: true,
  perf: 'full',
  leveling: false,
  eqOn: false,
  eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoost: false,
  customMod: { speed: 1.1, vinyl: true, reverb: 0.15 },
  soundStay: true,
  soundLite: false,
  playerStyle: 'default',
  eqPresets: [],
  incognito: false,
  crossfadeSec: 6,
  rev: 6,
  lyricsLang: 'es',
  showTranslation: false,
  autoRadio: true,
  wordGlide: true,
  lyricFont: 'apple',
  canvas: !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
  speed: 1,
  qualityWifi: 'high',
  qualityCell: 'normal',
  nerd: false,
  normalize: true,
  normalizeOffSpeaker: true,
  coverFx: true,
  miniCoverFx: true,
  automixPerf: 'balanced',
  skipSilence: false,
  sleepFade: true,
  widen: false,
  theme: 'dark',
  uiStyle: 'plee',
  bigScreen: true,
  appFont: 'default',
  reduceMotion: false,
  reduceGlass: false,
  tint: true,
  liquidGlass: true,
  coverFull: true,
  pageCoverFull: false,
  totalTime: true,
  playerGap: 1,
  animSpeed: 1,
  lyricSyllables: false,
  lyricMotion: 'wave',
  labs: { radar: false, feel: false, verse: false, bsides: false, moments: false },
  canvasCell: true,
  signature: false,
  hideLyricLine: false,
  lyricBlur: true,
  lyricProviders: PROVIDER_IDS,
};

const KEY = 'verse.settings';

export function sanitizeSettings(raw: unknown): Partial<Settings> {
  const r = (raw || {}) as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if (['off', 'crossfade', 'smartmix'].includes(r.transition as string)) out.transition = r.transition as TransitionMode;
  // Automix is gone: whoever had it keeps whole songs, crossfaded.
  else if (['smart', 'automix', 'automix1', 'automix2'].includes(r.transition as string)) out.transition = 'crossfade';
  if (r.mixLength === 25 || r.mixLength === 35 || r.mixLength === 50 || r.mixLength === 100) out.mixLength = r.mixLength;
  if (typeof r.mixOrder === 'boolean') out.mixOrder = r.mixOrder;
  if (typeof r.mixBeatmatch === 'boolean') out.mixBeatmatch = r.mixBeatmatch;
  if (typeof r.lyricShine === 'boolean') out.lyricShine = r.lyricShine;
  if (typeof r.settingsBrief === 'boolean') out.settingsBrief = r.settingsBrief;
  if (typeof r.incognito === 'boolean') out.incognito = r.incognito;
  const gains = (v: unknown): number[] | null => (Array.isArray(v) && v.length === 10 && v.every((g) => typeof g === 'number' && g >= -12 && g <= 12) ? v.map((g: number) => Math.round(g * 2) / 2) : null);
  // Volume leveling, stereo widening and skip silence were removed: what was saved for them is left behind.
  if (r.perf === 'lite' || r.perf === 'medium' || r.perf === 'full') out.perf = r.perf;
  // The Bass Boost preset was removed: an equalizer left on it goes back to flat.
  if (Array.isArray(r.eqPresets)) out.eqPresets = r.eqPresets.filter((p) => p && typeof p.name === 'string' && p.name.trim() && gains(p.gains)).slice(0, 12).map((p) => ({ name: String(p.name).trim().slice(0, 24), gains: gains(p.gains)! }));
  if (typeof r.crossfadeSec === 'number' && r.crossfadeSec >= 0 && r.crossfadeSec <= 12) out.crossfadeSec = r.crossfadeSec;
  if (typeof r.lyricsLang === 'string' && r.lyricsLang.length <= 6) out.lyricsLang = r.lyricsLang;
  if (r.theme === 'system' || r.theme === 'light' || r.theme === 'dark') out.theme = r.theme;
  if (APP_FONTS.some((f) => f[0] === r.appFont)) out.appFont = r.appFont as AppFont;
  if (typeof r.playerGap === 'number' && r.playerGap >= 0.75 && r.playerGap <= 1.35) out.playerGap = Math.round(r.playerGap * 20) / 20;
  if (typeof r.animSpeed === 'number' && r.animSpeed >= 0.5 && r.animSpeed <= 2) out.animSpeed = Math.round(r.animSpeed * 20) / 20;
  if (r.lyricMotion === 'wave' || r.lyricMotion === 'pop' || r.lyricMotion === 'calm') out.lyricMotion = r.lyricMotion;
  if (r.labs && typeof r.labs === 'object') out.labs = Object.fromEntries(LABS.map(([id]) => [id, (r.labs as Record<string, unknown>)[id] === true])) as Record<LabId, boolean>;
  // (Bass Boost is gone: it stays off whatever was kept.)
  const cm = r.customMod as { speed?: unknown; vinyl?: unknown; reverb?: unknown } | undefined;
  if (cm && typeof cm.speed === 'number' && cm.speed >= 0.5 && cm.speed <= 2 && typeof cm.reverb === 'number' && cm.reverb >= 0 && cm.reverb <= 1) out.customMod = { speed: Math.round(cm.speed * 100) / 100, vinyl: cm.vinyl !== false, reverb: Math.round(cm.reverb * 100) / 100 };
  if (typeof r.soundStay === 'boolean') out.soundStay = r.soundStay;
  if (typeof r.soundLite === 'boolean') out.soundLite = r.soundLite;
  if (typeof r.playerStyle === 'string' && PLAYER_STYLES.some((p) => p[0] === r.playerStyle)) out.playerStyle = r.playerStyle;
  // (The style that was called Cover is now Poster.)
  else if (r.playerStyle === 'cover') out.playerStyle = 'poster';
  if (r.uiStyle === 'plee' || r.uiStyle === 'spotify' || r.uiStyle === 'apple') out.uiStyle = r.uiStyle;
  if (typeof r.bigScreen === 'boolean') out.bigScreen = r.bigScreen;
  if (typeof r.lyricSyllables === 'boolean') out.lyricSyllables = r.lyricSyllables;
  // The equalizer is back (it was taken out for a while): it shapes songs that are files on this device.
  if (typeof r.eqOn === 'boolean' && (r.rev as number) >= 5) out.eqOn = r.eqOn;
  if (gains(r.eqGains) && (r.rev as number) >= 5) out.eqGains = gains(r.eqGains)!;
  if (Array.isArray(r.lyricProviders)) {
    // Providers added in revision 5 (NetEase, Lyrics.ovh) are switched on for lists saved before they existed.
    const picked = PROVIDER_IDS.filter((id) => (r.lyricProviders as unknown[]).includes(id) || (!((r.rev as number) >= 5) && (id === 'ne' || id === 'ov')));
    if (picked.length) out.lyricProviders = picked;
  }
  for (const k of ['reduceMotion', 'reduceGlass', 'tint', 'liquidGlass', 'coverFull', 'pageCoverFull', 'totalTime', 'canvasCell', 'signature', 'hideLyricLine', 'lyricBlur'] as const)
    if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  // The Apple Music look became the lyric font in revision 3: the old default (Sketch) gives way to it once. Any other choice is kept.
  if (LYRIC_FONT_IDS.includes(r.lyricFont as string) && !(r.lyricFont === 'sketch' && !((r.rev as number) >= 3))) out.lyricFont = r.lyricFont as string;
  // Revision 4 took the sound tools away. A speed left behind by one of them (Slowed, Nightcore) goes back to normal once.
  if (typeof r.speed === 'number' && r.speed >= 0.5 && r.speed <= 2 && (r.rev as number) >= 4) out.speed = Math.round(r.speed * 100) / 100;
  for (const k of ['qualityWifi', 'qualityCell'] as const) if (r[k] === 'high' || r[k] === 'normal') out[k] = r[k];
  if (r.automixPerf === 'high' || r.automixPerf === 'balanced' || r.automixPerf === 'low') out.automixPerf = r.automixPerf;
  for (const k of ['showTranslation', 'autoRadio', 'wordGlide', 'canvas', 'nerd', 'normalize', 'normalizeOffSpeaker', 'coverFx', 'miniCoverFx', 'sleepFade'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  return out;
}

function readSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...sanitizeSettings(JSON.parse(localStorage.getItem(KEY) || '{}')) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const settings = createStore<Settings>(readSettings());
// The stylesheet switches lyric fonts on this attribute.
document.documentElement.dataset.lyricFont = settings.get().lyricFont;
/* Settings are written down a moment after the last change, not at every step of a slider being dragged (each write
   turns the whole of the settings into text and stores it, which holds the screen up). Leaving the page writes at once. */
let saveSoon = 0;
const saveSettings = () => {
  clearTimeout(saveSoon);
  saveSoon = 0;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings.get()));
  } catch {
    /* private mode */
  }
};
settings.subscribe(() => {
  const font = settings.get().lyricFont;
  if (document.documentElement.dataset.lyricFont !== font) document.documentElement.dataset.lyricFont = font;
  clearTimeout(saveSoon);
  saveSoon = window.setTimeout(saveSettings, 350);
});
window.addEventListener('pagehide', () => saveSoon && saveSettings());
document.addEventListener('visibilitychange', () => document.hidden && saveSoon && saveSettings());

/* --------------------------------- ui --------------------------------- */

export interface Toast {
  id: number;
  msg: string;
  kind: 'info' | 'error' | 'ok';
}

export interface UiState {
  np: boolean;
  npTab: 'lyrics' | 'queue' | 'mix' | 'sound';
  settingsOpen: boolean;
  stylesOpen: boolean;
  /** The music video being watched (see components/MusicVideo), or null. */
  mv: { track: Track } | null;
  /** The Styles picker: the player's looks side by side. */
  videoSlot: { x: number; y: number; w: number; h: number } | null;
  toasts: Toast[];
  addTo: Track[] | null;
}

export const ui = createStore<UiState>({ np: false, npTab: 'lyrics', settingsOpen: false, stylesOpen: false, mv: null, videoSlot: null, toasts: [], addTo: null });

let toastId = 0;
export function toast(msg: string, kind: Toast['kind'] = 'info', ms = kind === 'error' ? 6000 : 3800) {
  const id = ++toastId;
  ui.set((s) => ({ toasts: [...s.toasts.filter((t) => t.msg !== msg).slice(-2), { id, msg, kind }] }));
  window.setTimeout(() => ui.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}
