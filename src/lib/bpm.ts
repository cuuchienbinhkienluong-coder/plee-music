/**
 * Measure tempo from a short audio clip in the browser.
 * Energy-flux onset envelope -> autocorrelation -> strongest beat period (with a gentle prior around 115 BPM).
 */
export function bpmFromSamples(data: Float32Array, sampleRate: number): number | null {
  const hop = Math.max(1, Math.round(sampleRate / 100)); // ~10 ms frames
  const win = hop * 2;
  const frames = Math.floor((data.length - win) / hop);
  if (frames < 600) return null;
  const fps = sampleRate / hop;

  const env = new Float32Array(frames);
  let prev = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    const off = i * hop;
    for (let j = 0; j < win; j++) {
      const v = data[off + j];
      sum += v * v;
    }
    const e = Math.log1p(200 * Math.sqrt(sum / win));
    env[i] = Math.max(0, e - prev);
    prev = e;
  }
  // Remove the slow-moving average so sustained loudness does not count as rhythm.
  const half = Math.round(fps * 0.4);
  const flat = new Float32Array(frames);
  let acc = 0;
  for (let i = 0; i < frames; i++) {
    acc += env[i];
    if (i >= half * 2) acc -= env[i - half * 2];
    const mean = acc / Math.min(i + 1, half * 2);
    flat[i] = Math.max(0, env[i] - mean);
  }

  const minLag = Math.floor((fps * 60) / 200);
  const maxLag = Math.ceil((fps * 60) / 60);
  const ac = (lag: number) => {
    let s = 0;
    const n = frames - lag;
    for (let i = 0; i < n; i++) s += flat[i] * flat[i + lag];
    return s / n;
  };
  const cache = new Map<number, number>();
  const acc2 = (lag: number) => {
    if (lag >= frames - 10) return 0;
    let v = cache.get(lag);
    if (v === undefined) {
      v = ac(lag);
      cache.set(lag, v);
    }
    return v;
  };

  let best = -1;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.75, 2));
    const score = (acc2(lag) + 0.6 * acc2(lag * 2) + 0.35 * acc2(lag * 3) + 0.25 * acc2(lag * 4)) * (0.55 + 0.45 * prior);
    if (score > best) {
      best = score;
      bestLag = lag;
    }
  }
  if (!bestLag || best <= 0) return null;

  // The frame grid is coarse (10 ms); refine using a long multiple of the period, where one frame is a tiny error.
  let refined = bestLag;
  for (const mult of [8, 4]) {
    const centre = bestLag * mult;
    if (centre + mult + 2 >= frames - 50) continue;
    let top = -1;
    let topLag = centre;
    for (let lag = centre - mult; lag <= centre + mult; lag++) {
      const v = acc2(lag);
      if (v > top) {
        top = v;
        topLag = lag;
      }
    }
    const a = acc2(topLag - 1);
    const b = acc2(topLag);
    const c = acc2(topLag + 1);
    const denom = a - 2 * b + c;
    const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    refined = (topLag + Math.max(-0.5, Math.min(0.5, shift))) / mult;
    break;
  }
  const bpm = (60 * fps) / refined;
  return bpm >= 50 && bpm <= 220 ? Math.round(bpm * 10) / 10 : null;
}

// Krumhansl's key profiles: how strongly each of the twelve notes belongs to a major and to a minor key.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Estimate the musical key of a clip: 0-11 are C to B major, 12-23 are C to B minor.
 * The energy at each note from C2 to B5 is added up by note name, and the result is matched to the key profiles.
 * An estimate: relative keys (C major / A minor) and fifths are the usual confusions.
 */
export function keyFromSamples(data: Float32Array, sampleRate: number): number | null {
  const step = Math.max(1, Math.floor(sampleRate / 5500));
  const sr = sampleRate / step;
  const n = Math.floor(data.length / step);
  const N = 4096;
  if (n < N * 4) return null;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += data[i * step + k];
    x[i] = sum / step;
  }
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const frame = new Float32Array(N);
  const chroma = new Float64Array(12);
  for (let start = 0; start + N <= n; start += N) {
    for (let i = 0; i < N; i++) frame[i] = x[start + i] * hann[i];
    for (let midi = 36; midi <= 83; midi++) {
      const coeff = 2 * Math.cos((2 * Math.PI * 440 * Math.pow(2, (midi - 69) / 12)) / sr);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < N; i++) {
        const s0 = frame[i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      chroma[midi % 12] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2));
    }
  }
  const mean = chroma.reduce((a, v) => a + v, 0) / 12;
  if (!(mean > 1e-6)) return null;
  const fit = (profile: number[], tonic: number) => {
    const pm = profile.reduce((a, v) => a + v, 0) / 12;
    let num = 0;
    let dc = 0;
    let dp = 0;
    for (let i = 0; i < 12; i++) {
      const c = chroma[(i + tonic) % 12] - mean;
      const q = profile[i] - pm;
      num += c * q;
      dc += c * c;
      dp += q * q;
    }
    return num / Math.sqrt(dc * dp || 1);
  };
  let best = -2;
  let key = 0;
  for (let tonic = 0; tonic < 12; tonic++) {
    const maj = fit(MAJOR, tonic);
    const min = fit(MINOR, tonic);
    if (maj > best) [best, key] = [maj, tonic];
    if (min > best) [best, key] = [min, 12 + tonic];
  }
  return key;
}

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** A key's place on the Camelot wheel DJs mix by: neighbours on the wheel sound right together. */
export function camelot(key: number): { n: number; minor: boolean } {
  const minor = key >= 12;
  const pc = key % 12;
  return { n: ((((minor ? pc + 3 : pc) * 7) % 12) + 7) % 12 + 1, minor };
}
export const keyName = (key: number) => `${NOTES[key % 12]}${key >= 12 ? 'm' : ''} · ${camelot(key).n}${key >= 12 ? 'A' : 'B'}`;
/** 0 for the same key, 1 for keys that mix cleanly (relative major/minor, or one step round the wheel), 2 for the rest. */
export function keyDistance(a: number, b: number): number {
  if (a === b) return 0;
  const x = camelot(a);
  const y = camelot(b);
  const around = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12);
  if ((around === 0 && x.minor !== y.minor) || (around === 1 && x.minor === y.minor)) return 1;
  return 2;
}

/** Measure a clip (a 30-second preview): its tempo, and its key when `withKey` is asked for. */
export async function analyseClip(url: string, withKey: boolean): Promise<{ bpm: number | null; key: number | null } | null> {
  const Ctx: typeof OfflineAudioContext | undefined =
    window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctx) return null;
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  const ctx = new Ctx(1, 2, 22050);
  const audio = await ctx.decodeAudioData(buf);
  const n = audio.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i] / audio.numberOfChannels;
  }
  return { bpm: bpmFromSamples(mono, audio.sampleRate), key: withKey ? keyFromSamples(mono, audio.sampleRate) : null };
}

/** Fold a tempo into 70-140 BPM so half-time and double-time readings compare as equal. */
export function foldBpm(bpm: number): number {
  let b = bpm;
  while (b < 70) b *= 2;
  while (b >= 140) b /= 2;
  return b;
}

/**
 * How to play track B so its tempo matches track A.
 * YouTube only accepts playback rates in 5% steps, so `residual` is the mismatch left after the nearest step.
 */
export function tempoMatch(bpmA: number, bpmB: number) {
  let ratio = bpmA / bpmB;
  while (ratio > 1.42) ratio /= 2;
  while (ratio < 0.705) ratio *= 2;
  const rate = Math.round(Math.round(ratio / 0.05) * 5) / 100;
  const residual = Math.abs(ratio / rate - 1);
  return { ratio, rate, residual, ok: rate >= 0.9 && rate <= 1.1 };
}
