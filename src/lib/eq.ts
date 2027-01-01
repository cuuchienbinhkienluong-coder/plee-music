/** The equalizer's bands, its presets, and the sums that show its curve and keep a boost from clipping. */

export interface Band {
  /** The frequency the band is named for. */
  hz: number;
  /** Where the filter itself is set. A shelf reaches half its gain at its corner, so the corner sits past the named frequency. */
  at: number;
  name: string;
  type: 'lowshelf' | 'peaking' | 'highshelf';
}
export const BANDS: Band[] = [
  { hz: 31, at: 31, name: '31', type: 'lowshelf' },
  { hz: 62, at: 62, name: '62', type: 'peaking' },
  { hz: 125, at: 125, name: '125', type: 'peaking' },
  { hz: 250, at: 250, name: '250', type: 'peaking' },
  { hz: 500, at: 500, name: '500', type: 'peaking' },
  { hz: 1000, at: 1000, name: '1k', type: 'peaking' },
  { hz: 2000, at: 2000, name: '2k', type: 'peaking' },
  { hz: 4000, at: 4000, name: '4k', type: 'peaking' },
  { hz: 8000, at: 8000, name: '8k', type: 'peaking' },
  { hz: 16000, at: 16000, name: '16k', type: 'highshelf' },
];
/** Bands an octave apart, each about an octave wide. */
export const BAND_Q = 1.4;
export const MAX_DB = 12;
export const FLAT = BANDS.map(() => 0);

/** The equalizer's own presets, one for each kind of music. The listener's saved ones are kept with the settings. */
export const PRESETS: { name: string; gains: number[] }[] = [
  { name: 'Flat', gains: FLAT },
  { name: 'Pop', gains: [-1, 1, 3, 3, 1, 0, 1, 2, 3, 2] },
  { name: 'Rock', gains: [4, 3, 2, 0, -1, -1, 1, 3, 4, 4] },
  { name: 'Hip-Hop', gains: [6, 5, 3, 1, -1, -1, 1, 0, 2, 3] },
  { name: 'EDM', gains: [6, 5, 2, 0, -2, 0, 1, 3, 4, 5] },
  { name: 'R&B', gains: [3, 5, 4, 1, -2, -1, 2, 2, 3, 3] },
  { name: 'Jazz', gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { name: 'Classical', gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  { name: 'Acoustic', gains: [3, 3, 2, 1, 1, 1, 2, 3, 2, 1] },
  { name: 'Vocal', gains: [-3, -2, -1, 1, 3, 4, 4, 3, 1, 0] },
  { name: 'Late Night', gains: [-6, -4, -2, 0, 1, 2, 2, 1, -1, -3] },
];
/** Bass Boost: a lift below about 150 Hz, added on top of whatever the equalizer is set to. */
export const BASS_BOOST = [7, 6, 3.5, 1, 0, 0, 0, 0, 0, 0];

/** The Chill vibe's two filters, which sit after the equalizer. */
export const CHILL = { cutHz: 5000, cutDb: -7, warmHz: 250, warmDb: 2.5, warmQ: 0.8 };

export const sameGains = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.05);

const FS = 48000;
/** Gain in dB of one filter at one frequency. The formulas are the ones browsers build their filters from. */
function filterDb(type: Band['type'], f0: number, gainDb: number, q: number, f: number): number {
  if (!gainDb) return 0;
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / FS;
  const cos = Math.cos(w0);
  let b: number[];
  let a: number[];
  if (type === 'peaking') {
    const al = Math.sin(w0) / (2 * q);
    b = [1 + al * A, -2 * cos, 1 - al * A];
    a = [1 + al / A, -2 * cos, 1 - al / A];
  } else {
    const k = Math.sin(w0) * Math.SQRT1_2 * 2 * Math.sqrt(A); // 2·alpha·sqrt(A), with a shelf slope of 1
    if (type === 'lowshelf') {
      b = [A * (A + 1 - (A - 1) * cos + k), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - k)];
      a = [A + 1 + (A - 1) * cos + k, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - k];
    } else {
      b = [A * (A + 1 + (A - 1) * cos + k), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - k)];
      a = [A + 1 - (A - 1) * cos + k, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - k];
    }
  }
  const w = (2 * Math.PI * f) / FS;
  const mag = (c: number[]) => Math.hypot(c[0] + c[1] * Math.cos(w) + c[2] * Math.cos(2 * w), c[1] * Math.sin(w) + c[2] * Math.sin(2 * w));
  return 20 * Math.log10(mag(b) / mag(a));
}

export interface Tone {
  /** Gain of each equalizer band, in dB. */
  eq: number[];
  chill: boolean;
}

/** What the equalizer and the tone vibes together do to a frequency, in dB. */
export function responseDb(t: Tone, f: number): number {
  let db = 0;
  BANDS.forEach((band, i) => (db += filterDb(band.type, band.at, t.eq[i] || 0, BAND_Q, f)));
  if (t.chill) db += filterDb('highshelf', CHILL.cutHz, CHILL.cutDb, 1, f) + filterDb('peaking', CHILL.warmHz, CHILL.warmDb, CHILL.warmQ, f);
  return db;
}

/** Sixty frequencies from 20 Hz to 20 kHz, evenly spaced to the ear. */
export const CURVE_HZ = Array.from({ length: 60 }, (_, i) => 20 * Math.pow(1000, i / 59));

/** The largest boost anywhere in the range, in dB (0 when nothing is boosted). */
export const peakBoost = (t: Tone) => Math.max(0, ...CURVE_HZ.map((f) => responseDb(t, f)));

/**
 * How far the level is brought down so a boost doesn't clip: most of the largest boost, plus room for the reverb's tail.
 * A soft limiter after it catches what is left.
 */
export const headroomDb = (t: Tone, reverb: number) => Math.round((peakBoost(t) * 0.7 + reverb * 2.5) * 10) / 10;
