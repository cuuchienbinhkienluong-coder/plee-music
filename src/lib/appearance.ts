import { eff, settings, type Settings } from './store';
import { setThumbScale } from './types';

/** Whether this browser can blur what is behind a panel (the glass looks need it). */
export const canBlur = typeof CSS !== 'undefined' && (CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)'));

const dark = window.matchMedia('(prefers-color-scheme: dark)');

/** The language lyrics are translated into when the setting says "same as this device". */
export function deviceLang(codes: string[]): string {
  for (const raw of navigator.languages?.length ? navigator.languages : [navigator.language || 'en']) {
    const l = raw.toLowerCase();
    const exact = codes.find((c) => c.toLowerCase() === l);
    if (exact) return exact;
    const base = l.split('-')[0];
    const hit = codes.find((c) => c.toLowerCase() === (base === 'he' ? 'iw' : base)) || codes.find((c) => c.toLowerCase().split('-')[0] === base);
    if (hit) return hit;
  }
  return 'en';
}

/** True when the browser says this is a mobile-data connection. Only Android Chrome reports it; anything else counts as Wi-Fi. */
export function onCellular(): boolean {
  return (navigator as Navigator & { connection?: { type?: string } }).connection?.type === 'cellular';
}

/** The width, in CSS pixels, from which a screen counts as big: wider than any laptop, as a 4K monitor at 100% scaling is. Keep in step with index.css. */
const BIG_FROM = 2200;

/** Put the appearance settings on the page: the stylesheet does the rest from these attributes. */
function apply(raw: Settings) {
  const s = eff(raw);
  const root = document.documentElement;
  root.dataset.perf = s.perf;
  // Lite asks for smaller pictures: less to download, decode and keep in memory.
  // On a big screen everything is drawn larger (see "Big screens" in index.css), so pictures are asked for larger too.
  const big = s.bigScreen && window.innerWidth >= BIG_FROM ? Math.min(2.5, window.innerWidth / 1920) : 1;
  root.dataset.big = s.bigScreen ? 'on' : 'off';
  setThumbScale((s.perf === 'lite' ? 0.6 : 1) * big);
  root.dataset.ui = s.uiStyle;
  // The Spotify-like style is a dark one and the Apple Music-like style a light one: neither has the other version.
  const theme = s.uiStyle === 'spotify' ? 'dark' : s.uiStyle === 'apple' ? 'light' : s.theme === 'system' ? (dark.matches ? 'dark' : 'light') : s.theme;
  root.dataset.theme = theme;
  root.dataset.font = s.appFont;
  root.dataset.motion = s.reduceMotion ? 'reduced' : 'full';
  root.dataset.glass = s.reduceGlass || !canBlur ? 'solid' : s.liquidGlass ? 'liquid' : 'plain';
  root.dataset.tint = s.tint ? 'on' : 'off';
  root.dataset.lyricBlur = s.lyricBlur ? 'on' : 'off';
  root.style.setProperty('--np-gap', String(s.playerGap));
  animSpeed = s.reduceMotion ? 1 : s.animSpeed;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.uiStyle === 'spotify' ? '#121212' : s.uiStyle === 'apple' ? '#ffffff' : theme === 'light' ? '#f2f2f6' : '#000000');
}

/**
 * Animation speed. Every animation and transition the stylesheet starts is run faster or slower as it begins. Two
 * things are left at their own pace: anything inside the lyrics (the words are timed to the music) and anything marked
 * data-own-pace (the turning record, the progress of a song).
 */
let animSpeed = 1;
function pace(e: Event) {
  if (animSpeed === 1) return;
  const el = e.target as Element | null;
  if (!el?.getAnimations || el.closest('.lyrics-scroll, [data-own-pace]')) return;
  for (const a of el.getAnimations()) if (a.playbackRate !== animSpeed) a.playbackRate = animSpeed;
}
document.addEventListener('animationstart', pace, true);
document.addEventListener('transitionrun', pace, true);

apply(settings.get());
/* The page's look is set again only when a setting that shapes it has changed. (It used to be set again on every
   change to any setting: dragging the equalizer or the crossfade slider restyled the whole page at each step.) */
let looked = '';
const look = () => {
  const s = settings.get();
  const key = JSON.stringify([s.uiStyle, s.theme, s.appFont, s.reduceMotion, s.reduceGlass, s.liquidGlass, s.tint, s.lyricBlur, s.playerGap, s.animSpeed, s.perf, s.bigScreen]);
  if (key === looked) return;
  looked = key;
  apply(s);
};
look();
settings.subscribe(look);
dark.addEventListener('change', () => apply(settings.get()));
// A window dragged to a bigger screen (or made wider) is measured again.
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => apply(settings.get()), 250);
});
