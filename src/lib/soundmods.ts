import { engine } from './engine';
import { FLAT } from './eq';
import { settings } from './store';
import './discord'; // the hooks set before this one are chained, not replaced

/**
 * Back to the original sound: the song as it was recorded, at its own speed, with nothing boosted or taken out.
 * `flat` also puts the equalizer's sliders back to zero (a reset by hand); without it the equalizer is only switched
 * off and keeps its settings (the reset between songs).
 */
export function resetSound(flat: boolean) {
  engine.remix('normal');
  engine.clearDjFx();
  engine.setStem('vocals', true);
  settings.set({ bassBoost: false, eqOn: false, ...(flat ? { eqGains: [...FLAT] } : {}) });
}

/** Whether anything in the sound mods is changing the sound right now. */
export function soundChanged(): boolean {
  const s = settings.get();
  const e = engine.getState();
  return engine.remixKind() !== 'normal' || e.djFilter !== 0 || Object.values(e.djFx).some(Boolean) || !e.djStems.vocals || s.bassBoost || (s.eqOn && s.eqGains.some((g) => g !== 0));
}

// "Stay" off: what was set for one song goes back to the original when the next one starts.
let last = '';
const before = engine.onTrackStart;
engine.onTrackStart = (t) => {
  before?.(t);
  if (last && last !== t.videoId && !settings.get().soundStay && soundChanged()) resetSound(false);
  last = t.videoId;
};
