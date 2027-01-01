/* Playback decks: the official YouTube IFrame Player, SoundCloud's embedded player, and plain audio files. */
import { BANDS, BAND_Q, CHILL, FLAT, headroomDb, type Tone } from './eq';

import { forgetMedia, resolveMedia } from './sources';
import { settings } from './store';
import { API_BASE } from './native';

interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  setVolume(v: number): void;
  setPlaybackRate(r: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loader: Promise<YTNamespace> | null = null;

export function loadYT(): Promise<YTNamespace> {
  if (loader) return loader;
  loader = new Promise<YTNamespace>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT as YTNamespace);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      loader = null;
      reject(new Error('The YouTube player could not be loaded.'));
    };
    document.head.appendChild(s);
  });
  return loader;
}

export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

interface Waiter {
  pred: (s: number) => boolean;
  resolve: () => void;
  reject: (e: Error) => void;
  timer: number;
}

/* SoundCloud's embedded player (the only sanctioned way to play its tracks on another site). */
interface SCWidget {
  bind(event: string, fn: (e: { currentPosition?: number }) => void): void;
  load(url: string, opts: Record<string, unknown>): void;
  play(): void;
  pause(): void;
  seekTo(ms: number): void;
  setVolume(v: number): void;
  getDuration(cb: (ms: number) => void): void;
}
interface SCNamespace {
  Widget: ((el: HTMLIFrameElement) => SCWidget) & { Events: Record<string, string> };
}

let scLoader: Promise<SCNamespace> | null = null;
function loadSC(): Promise<SCNamespace> {
  const w = window as unknown as { SC?: SCNamespace };
  if (w.SC?.Widget) return Promise.resolve(w.SC);
  if (scLoader) return scLoader;
  scLoader = new Promise<SCNamespace>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://w.soundcloud.com/player/api.js';
    s.async = true;
    s.onload = () => (w.SC?.Widget ? resolve(w.SC) : reject(new Error('The SoundCloud player could not be loaded.')));
    s.onerror = () => {
      scLoader = null;
      reject(new Error('The SoundCloud player could not be loaded.'));
    };
    document.head.appendChild(s);
  });
  return scLoader;
}

/* Spotify's embedded player, driven through its iFrame API. It has no volume or speed control. */
interface SPController {
  loadUri(uri: string, preferVideo?: boolean, startAt?: number): void;
  play(): void;
  pause(): void;
  resume(): void;
  seek(seconds: number): void;
  destroy(): void;
  addListener(event: string, fn: (e: { data: { isPaused: boolean; isBuffering: boolean; duration: number; position: number } }) => void): void;
}
interface SPApi {
  createController(el: HTMLElement, opts: { uri: string; width: string; height: string }, cb: (c: SPController) => void): void;
}

let spLoader: Promise<SPApi> | null = null;
function loadSP(): Promise<SPApi> {
  if (spLoader) return spLoader;
  spLoader = new Promise<SPApi>((resolve, reject) => {
    (window as unknown as { onSpotifyIframeApiReady?: (api: SPApi) => void }).onSpotifyIframeApiReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://open.spotify.com/embed/iframe-api/v1';
    s.async = true;
    s.onerror = () => {
      spLoader = null;
      reject(new Error('The Spotify player could not be loaded.'));
    };
    document.head.appendChild(s);
  });
  return spLoader;
}

const SC_OPTS = { visual: true, hide_related: true, show_comments: false, show_user: true, show_reposts: false, show_teaser: false, buying: false, sharing: false, download: false };

/** Which player a track id needs: YouTube's, SoundCloud's, Spotify's, or a plain audio file. */
export type DeckKind = 'yt' | 'sc' | 'sp' | 'audio';
/* ------------------------------ processed audio ------------------------------ */
// Stereo widening, skip-silence and the DJ filter need the sound itself, which a page may only touch for files whose host
// allows it. Those files are played through a second audio element that is routed through Web Audio.

let actx: AudioContext | null = null;
export type Stem = 'vocals' | 'drums' | 'bass' | 'melody';
/** A sound mod with a character of its own. '' is none. */
export type Flavor = '' | 'lofi' | 'vaporwave' | 'party' | 'underwater' | 'radio' | 'hall' | '8d' | 'spatial';
interface Fx {
  analyser: AnalyserNode;
  widen(on: boolean): void;
  /** The DJ filter: below 0 a low-pass closes, above 0 a high-pass opens, 0 is flat. */
  filter(v: number): void;
  stems(on: Record<Stem, boolean>): void;
  /** Pitch in semitones, without changing the tempo. */
  pitch(semitones: number): void;
  reverb(amount: number): void;
  /** The equalizer, Chill and 8D panning, and how far the level comes down to make room for them. */
  tone(t: Tone, pan: boolean, trimDb: number, leveling: boolean): void;
  /** The level this player is heard at (fades, the volume control, loudness trims). */
  volume(v: number): void;
  /** A bass hand-over: how far this player's low end is taken out (0 none, 1 all of it). */
  bass(cut: number): void;
  /** Lo-fi, Vaporwave or Party: what each adds beyond the speed, the tone and the room (a record's crackle, a slow chorus, a wider picture). */
  flavor(f: Flavor): void;
  /** Light processing: a shorter room (the reverb is the heaviest thing here), for devices that stutter. */
  lite(on: boolean): void;
  /** Whether the song is sounding right now: the crackle stops with it. */
  live(playing: boolean): void;
  /** The DJ effects that are on, and how long a beat of the song is (in seconds), for the ones that keep time. */
  effects(on: Record<DjEffect, boolean>, beat: number): void;
}
/** The DJ effects that work on the sound itself (the filter and the brake are the other two: see the engine). */
export type DjEffect = 'echo' | 'flanger' | 'phaser' | 'gate' | 'crush';
export const NO_EFFECTS: Record<DjEffect, boolean> = { echo: false, flanger: false, phaser: false, gate: false, crush: false };
let djEffects: Record<DjEffect, boolean> = { ...NO_EFFECTS };
let djBeat = 0.5;
const anyEffect = () => Object.values(djEffects).some(Boolean);
let djFilter = 0;
let djTone: Tone = { eq: [...FLAT], chill: false };
let djPan = false;
let djLite = false;
/** "Original sound": everything that changes the sound is set aside while this is on. */
let djBypass = false;
let djStems: Record<Stem, boolean> = { vocals: true, drums: true, bass: true, melody: true };
let djPitch = 0;
let djReverb = 0;
/** Vinyl mode: pitch follows speed, as on a turntable. This one needs no access to the sound. */
let vinylMode = false;
/** Smart volume leveling: a compressor that brings quiet passages up and holds loud ones down. */
let djLeveling = false;
let djFlavor: Flavor = '';
let djMixFx = false;
/**
 * Web Audio isn't running on this device right now (some phones stop it when the screen locks).
 * While this is set, files play the plain way, without the sound tools, so the music keeps going.
 */
let fxBlocked = false;
const allFx = new Set<Fx>();

/** A second-order Butterworth filter; two in a row make the crossover between two stems. */
function butter(c: AudioContext, type: 'lowpass' | 'highpass', hz: number) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = -3.01; // Web Audio takes this in dB: -3 dB is the flat (Butterworth) response
  return f;
}

/** Four seconds of an old record: a faint hiss, and a pop about nine times a second, each a different size. */
function crackle(c: AudioContext) {
  const n = c.sampleRate * 4;
  const buf = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let pop = 0;
    for (let i = 0; i < n; i++) {
      if (Math.random() < 9 / c.sampleRate) pop = (Math.random() * 2 - 1) * (0.25 + Math.random() * 0.75);
      d[i] = (Math.random() * 2 - 1) * 0.05 + pop;
      pop *= 0.55;
    }
  }
  return buf;
}

/** A hall-like tail, made from decaying noise. */
function impulse(c: AudioContext, seconds: number) {
  const n = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6);
  }
  return buf;
}

/**
 * Pitch without tempo: two short delay lines whose length keeps sliding (which is what changes the pitch),
 * taking turns so each one's jump back happens while it is silent.
 */
function shifter(c: AudioContext, input: AudioNode, output: AudioNode) {
  const P = 0.1; // seconds each delay line sounds for
  const n = Math.floor(P * c.sampleRate);
  const ramp = c.createBuffer(1, n, c.sampleRate);
  const win = c.createBuffer(1, n, c.sampleRate);
  for (let i = 0; i < n; i++) {
    ramp.getChannelData(0)[i] = i / n;
    win.getChannelData(0)[i] = 1 - Math.abs((2 * i) / n - 1);
  }
  const voices = [0, 1].map((k) => {
    const delay = c.createDelay(0.5);
    delay.delayTime.value = 0;
    const depth = c.createGain();
    depth.gain.value = 0;
    const level = c.createGain();
    level.gain.value = 0;
    const loop = (buffer: AudioBuffer) => {
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.start(0, k ? P / 2 : 0);
      return src;
    };
    loop(ramp).connect(depth).connect(delay.delayTime);
    loop(win).connect(level.gain);
    input.connect(delay).connect(level).connect(output);
    return { delay, depth };
  });
  return (semitones: number) => {
    const ratio = Math.pow(2, semitones / 12);
    const D = Math.abs(ratio - 1) * P;
    for (const v of voices) {
      // Up: the delay shrinks from D to nothing. Down: it grows from nothing to D.
      v.delay.delayTime.setValueAtTime(ratio > 1 ? D : 0, c.currentTime);
      v.depth.gain.setValueAtTime(ratio > 1 ? -D : D, c.currentTime);
    }
  };
}

/** After the compressor's own make-up gain a full-level song comes out a little hot: this brings it back under full level. */
const LEVELED_GAIN = 0.95;

function routeFx(a: HTMLAudioElement): Fx {
  actx ??= new AudioContext({ latencyHint: 'playback' });
  const c = actx;
  const src = c.createMediaElementSource(a);
  // Mono files are spread to both sides first, so the matrices below always have a left and a right.
  const stereo = c.createGain();
  stereo.channelCount = 2;
  stereo.channelCountMode = 'explicit';
  stereo.channelInterpretation = 'speakers';
  const split = c.createChannelSplitter(2);
  const merge = c.createChannelMerger(2);
  const lr = c.createGain();
  const rl = c.createGain();
  src.connect(stereo).connect(split);
  split.connect(merge, 0, 0);
  split.connect(merge, 1, 1);
  split.connect(lr, 0).connect(merge, 0, 1);
  split.connect(rl, 1).connect(merge, 0, 0);

  // ---- stems, by where a sound sits: the middle of the stereo picture split into three bands, plus the sides ----
  const whole = c.createGain(); // the untouched signal, used while every stem is on
  const parts = c.createGain(); // the stems, used once one of them is off
  parts.gain.value = 0;
  const mixed = c.createGain();
  merge.connect(whole).connect(mixed);
  const ms = c.createChannelSplitter(2);
  merge.connect(ms);
  const mid = c.createGain();
  mid.gain.value = 0.5;
  ms.connect(mid, 0);
  ms.connect(mid, 1);
  const side = c.createGain();
  const sidePos = c.createGain();
  sidePos.gain.value = 0.5;
  const sideNeg = c.createGain();
  sideNeg.gain.value = -0.5;
  ms.connect(sidePos, 0).connect(side);
  ms.connect(sideNeg, 1).connect(side);
  const LOW = 170;
  const HIGH = 5200;
  const g: Record<Stem, GainNode> = { bass: c.createGain(), vocals: c.createGain(), drums: c.createGain(), melody: c.createGain() };
  const centre = c.createGain();
  mid.connect(butter(c, 'lowpass', LOW)).connect(butter(c, 'lowpass', LOW)).connect(g.bass).connect(centre);
  const rest = butter(c, 'highpass', LOW);
  mid.connect(butter(c, 'highpass', LOW)).connect(rest);
  rest.connect(butter(c, 'lowpass', HIGH)).connect(butter(c, 'lowpass', HIGH)).connect(g.vocals).connect(centre);
  rest.connect(butter(c, 'highpass', HIGH)).connect(butter(c, 'highpass', HIGH)).connect(g.drums).connect(centre);
  side.connect(g.melody);
  const back = c.createChannelMerger(2);
  const flip = c.createGain();
  flip.gain.value = -1;
  centre.connect(back, 0, 0);
  centre.connect(back, 0, 1);
  g.melody.connect(back, 0, 0);
  g.melody.connect(flip).connect(back, 0, 1);
  back.connect(parts).connect(mixed);

  // ---- pitch ----
  const straight = c.createGain();
  const shifted = c.createGain();
  shifted.gain.value = 0;
  const post = c.createGain();
  mixed.connect(straight).connect(post);
  const setShift = shifter(c, mixed, shifted);
  shifted.connect(post);

  // ---- DJ filter, then the room ----
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 22000;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 10;
  post.connect(lp).connect(hp);

  // ---- equalizer, then the Chill vibe. At 0 dB each of these passes the sound through untouched. ----
  let tail: AudioNode = hp;
  const band = (type: BiquadFilterType, hz: number, q: number) => {
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.gain.value = 0;
    tail = tail.connect(f);
    return f;
  };
  const eq = BANDS.map((b) => band(b.type, b.at, BAND_Q));
  // A mix can hand the bass from one song to the next: each player has a shelf that can take its low end out.
  const mixLow = band('lowshelf', 190, 0.7);
  const chillCut = band('highshelf', CHILL.cutHz, 1);
  const chillWarm = band('peaking', CHILL.warmHz, CHILL.warmQ);

  // ---- 8D: the whole picture drifts slowly from one side to the other and back ----
  const panner = c.createStereoPanner();
  const drift = c.createOscillator();
  drift.frequency.value = 0.11; // once round in nine seconds
  const depth = c.createGain();
  depth.gain.value = 0;
  drift.connect(depth).connect(panner.pan);
  drift.start();
  tail = tail.connect(panner);

  // ---- the room, then the level: brought down to make room for a boost, with a soft limiter for what is left ----
  const send = c.createGain();
  send.gain.value = 0;
  const room = c.createConvolver();
  room.buffer = impulse(c, djLite ? 1.1 : 2.6);
  const level = c.createGain();
  // ---- DJ effects. Crush and Gate change the sound itself, so they sit in its path; Echo, Flanger and Phaser are
  //      copies of it, changed and added back. With all of them off the path is a straight wire. ----
  // Crush: the sound is cut to a few steps of loudness (as on an old sampler) and dulled a little.
  const clean = c.createGain();
  const crushed = c.createGain();
  crushed.gain.value = 0;
  const crusher = c.createWaveShaper();
  const steps = new Float32Array(4097);
  for (let i = 0; i < steps.length; i++) steps[i] = Math.round(((i / (steps.length - 1)) * 2 - 1) * 7) / 7;
  crusher.curve = steps;
  const crushLp = c.createBiquadFilter();
  crushLp.type = 'lowpass';
  crushLp.frequency.value = 5200;
  const fxMid = c.createGain();
  panner.connect(clean).connect(fxMid);
  panner.connect(crusher).connect(crushLp).connect(crushed).connect(fxMid);
  // Gate: the level is switched between full and nothing in time with the song (twice a beat).
  const gate = c.createGain();
  const chop = c.createOscillator();
  chop.type = 'square';
  chop.frequency.value = 4;
  const chopBy = c.createGain();
  chopBy.gain.value = 0;
  chop.connect(chopBy).connect(gate.gain);
  chop.start();
  fxMid.connect(gate);
  // Echo: repeats three quarters of a beat apart, each quieter and duller than the last. Switched off, the repeats already out die away.
  const echoIn = c.createGain();
  echoIn.gain.value = 0;
  const echo = c.createDelay(2);
  echo.delayTime.value = 0.375;
  const echoLp = c.createBiquadFilter();
  echoLp.type = 'lowpass';
  echoLp.frequency.value = 4200;
  const echoBack = c.createGain();
  echoBack.gain.value = 0.5;
  gate.connect(echoIn).connect(echo).connect(echoLp);
  echoLp.connect(echoBack).connect(echo);
  // Flanger: a copy a few thousandths of a second late, its lateness swept slowly, fed back on itself: the jet-plane sweep.
  const fl = c.createDelay(0.03);
  fl.delayTime.value = 0.0055;
  const flSweep = c.createOscillator();
  flSweep.frequency.value = 0.22;
  const flBy = c.createGain();
  flBy.gain.value = 0.002;
  flSweep.connect(flBy).connect(fl.delayTime);
  flSweep.start();
  const flBack = c.createGain();
  flBack.gain.value = 0.55;
  const flOut = c.createGain();
  flOut.gain.value = 0;
  gate.connect(fl);
  fl.connect(flBack).connect(fl);
  fl.connect(flOut);
  // Phaser: four filters that turn the phase round, swept together; added to the sound they cut moving notches in it.
  const phLfo = c.createOscillator();
  phLfo.frequency.value = 0.4;
  const phBy = c.createGain();
  phBy.gain.value = 700;
  phLfo.connect(phBy);
  phLfo.start();
  let phTail: AudioNode = gate;
  for (let i = 0; i < 4; i++) {
    const ap = c.createBiquadFilter();
    ap.type = 'allpass';
    ap.frequency.value = 1100;
    ap.Q.value = 0.6;
    phBy.connect(ap.frequency);
    phTail = phTail.connect(ap);
  }
  const phOut = c.createGain();
  phOut.gain.value = 0;
  phTail.connect(phOut);
  gate.connect(level);
  echoLp.connect(level);
  flOut.connect(level);
  phOut.connect(level);
  gate.connect(send).connect(room).connect(level);
  // ---- flavours ----
  // Vaporwave's chorus: a second copy a few hundredths of a second late, whose lateness sways slowly, so the two drift in and out of tune.
  const late = c.createDelay(0.05);
  late.delayTime.value = 0.018;
  const sway = c.createOscillator();
  sway.frequency.value = 0.31;
  const swayBy = c.createGain();
  swayBy.gain.value = 0.0045;
  sway.connect(swayBy).connect(late.delayTime);
  sway.start();
  const chorus = c.createGain();
  chorus.gain.value = 0;
  gate.connect(late).connect(chorus).connect(level);
  // Lo-fi's record: a quiet hiss with a pop now and then, four seconds long and played round and round.
  const record = c.createBufferSource();
  record.buffer = crackle(c);
  record.loop = true;
  const dust = c.createGain();
  dust.gain.value = 0;
  record.connect(dust).connect(level);
  record.start();
  let flav: Flavor = djFlavor;
  let fv = 0;
  // The record's crackle: Lo-fi has it, and Old radio a little less.
  const dusty = () => (flav === 'lofi' ? 0.07 : flav === 'radio' ? 0.045 : 0);
  let wide = false;
  let sounding = false;
  let toneGuard = false;
  let fxGuard = false;
  const setGuard = () => {
    const guard = toneGuard || fxGuard;
    to(direct.gain, guard ? 0 : 1, 0.02);
    to(guarded.gain, guard ? 1 : 0, 0.02);
  };
  // With nothing boosted the sound goes straight out. Otherwise it passes a limiter that is a straight line up to
  // 70% of full level and bends smoothly above that, so a peak is rounded off rather than chopped.
  const direct = c.createGain();
  const guarded = c.createGain();
  guarded.gain.value = 0;
  const RANGE = 4;
  const squeeze = c.createGain();
  squeeze.gain.value = 1 / RANGE;
  const limiter = c.createWaveShaper();
  const curve = new Float32Array(8193);
  for (let i = 0; i < curve.length; i++) {
    const x = ((i / (curve.length - 1)) * 2 - 1) * RANGE;
    const m = Math.abs(x);
    curve[i] = Math.sign(x) * (m <= 0.7 ? m : 0.7 + 0.29 * Math.tanh((m - 0.7) / 0.29));
  }
  limiter.curve = curve;
  limiter.oversample = '4x';
  // Smart volume leveling: a gentle compressor. It holds loud passages down and, through its make-up gain,
  // brings quiet ones up, so songs recorded at different levels come out closer together.
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -30;
  comp.knee.value = 20;
  comp.ratio.value = 3;
  comp.attack.value = 0.02;
  comp.release.value = 0.45;
  const dry = c.createGain();
  const levelled = c.createGain();
  levelled.gain.value = 0;
  const bus = c.createGain();
  level.connect(dry).connect(bus);
  level.connect(comp).connect(levelled).connect(bus);
  // The volume is the last thing in the chain, so turning it down is never undone by the leveler.
  const vol = c.createGain();
  bus.connect(direct).connect(vol);
  bus.connect(squeeze).connect(limiter).connect(guarded).connect(vol);
  vol.connect(c.destination);

  const analyser = c.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);
  const to = (p: AudioParam, v: number, t = 0.03) => p.setTargetAtTime(v, c.currentTime, t);
  let cur: Record<Stem, boolean> = { ...djStems };
  const plan = (at: number, tc: number) => {
    const v = cur.vocals;
    const d = cur.drums;
    const all = v && d && cur.bass && cur.melody;
    whole.gain.setTargetAtTime(all ? 1 : 0, at, tc);
    parts.gain.setTargetAtTime(all ? 0 : 1, at, tc);
    g.vocals.gain.setTargetAtTime(v ? 1 : 0, at, tc);
    g.drums.gain.setTargetAtTime(d ? 1 : 0, at, tc);
  };
  const fx: Fx = {
    analyser,
    // A little of the opposite side, inverted, is fed across: the middle stays put and the sides move outwards.
    bass(cut) {
      to(mixLow.gain, -30 * Math.max(0, Math.min(1, cut)), 0.06);
    },
    lite(on) {
      room.buffer = impulse(c, on ? 1.1 : 2.6);
    },
    flavor(f) {
      flav = f;
      to(chorus.gain, f === 'vaporwave' ? 0.5 : 0, 0.08);
      to(dust.gain, sounding ? dusty() : 0, 0.1);
      fx.widen(wide);
      fx.filter(fv);
    },
    live(playing) {
      if (playing === sounding) return;
      sounding = playing;
      to(dust.gain, playing ? dusty() : 0, 0.1);
    },
    widen(on) {
      wide = on;
      // Party and Concert hall open the picture out whatever the setting says.
      // Spatial opens it further still: what is only on one side is pushed out past the speakers.
      const v = flav === 'spatial' ? -0.42 : on || flav === 'party' || flav === 'hall' ? -0.26 : 0;
      to(lr.gain, v, 0.05);
      to(rl.gain, v, 0.05);
    },
    filter(v) {
      fv = v;
      // Underwater: everything above the low middle is taken away, as water does. Old radio: only the narrow band a small speaker carries.
      if (flav === 'underwater' || flav === 'radio') {
        to(lp.frequency, flav === 'radio' ? 3200 : 520, 0.08);
        to(hp.frequency, flav === 'radio' ? 380 : 10, 0.08);
        to(lp.Q, flav === 'radio' ? 0.9 : 2.2);
        to(hp.Q, 0.9);
        return;
      }
      // Both sweeps are exponential, the way a mixer's filter knob feels even across its travel.
      to(lp.frequency, v < 0 ? 22000 * Math.pow(160 / 22000, -v) : 22000);
      to(hp.frequency, v > 0 ? 20 * Math.pow(5000 / 20, v) : 10);
      to(lp.Q, v < 0 ? 1 + 3 * -v : 0.7);
      to(hp.Q, v > 0 ? 1 + 3 * v : 0.7);
    },
    stems(on) {
      cur = { ...on };
      to(g.bass.gain, on.bass ? 1 : 0, 0.02);
      to(g.melody.gain, on.melody ? 1 : 0, 0.02);
      plan(c.currentTime, 0.02);
    },
    pitch(semitones) {
      setShift(semitones);
      to(straight.gain, semitones ? 0 : 1, 0.02);
      to(shifted.gain, semitones ? 1 : 0, 0.02);
    },
    reverb(amount) {
      to(send.gain, amount, 0.08);
    },
    volume(v) {
      // Earlier moves that haven't finished are dropped first, so the level always ends on the last one asked for.
      vol.gain.cancelScheduledValues(c.currentTime);
      vol.gain.setTargetAtTime(v, c.currentTime, 0.012);
    },
    tone(t, pan, trimDb, leveling) {
      eq.forEach((f, i) => to(f.gain, t.eq[i] || 0, 0.04));
      to(chillCut.gain, t.chill ? CHILL.cutDb : 0, 0.04);
      to(chillWarm.gain, t.chill ? CHILL.warmDb : 0, 0.04);
      to(depth.gain, pan ? 0.55 : 0, 0.4);
      to(level.gain, Math.pow(10, -trimDb / 20), 0.04);
      to(dry.gain, leveling ? 0 : 1, 0.05);
      to(levelled.gain, leveling ? LEVELED_GAIN : 0, 0.05);
      // Anything that can raise the level goes out through the limiter.
      toneGuard = trimDb > 0 || leveling;
      setGuard();
    },
    effects(on, beat) {
      to(clean.gain, on.crush ? 0 : 1, 0.015);
      to(crushed.gain, on.crush ? 0.9 : 0, 0.015);
      // The gate rests at full level; switched on it sits at half and the square wave carries it to full and to nothing.
      to(gate.gain, on.gate ? 0.5 : 1, 0.01);
      to(chopBy.gain, on.gate ? 0.5 : 0, 0.01);
      to(chop.frequency, 2 / beat, 0.05);
      to(echo.delayTime, Math.min(1.9, beat * 0.75), 0.05);
      to(echoIn.gain, on.echo ? 0.7 : 0, 0.02);
      to(flOut.gain, on.flanger ? 0.7 : 0, 0.03);
      to(phOut.gain, on.phaser ? 0.85 : 0, 0.03);
      // The copies add to the level: with any of them on, the sound goes out through the limiter.
      fxGuard = on.echo || on.flanger || on.phaser;
      setGuard();
    },
  };
  lr.gain.value = rl.gain.value = settings.get().widen ? -0.26 : 0;
  fx.stems(djStems);
  fx.flavor(djFlavor);
  fx.effects(djBypass ? NO_EFFECTS : djEffects, djBeat);
  allFx.add(fx);
  applySound();
  return fx;
}
settings.subscribe(() => allFx.forEach((f) => f.widen(settings.get().widen)));
// "Reduce lag" in the sound mods: the room is made shorter on every player, at once.
djLite = settings.get().soundLite;
settings.subscribe(() => {
  const on = settings.get().soundLite;
  if (on === djLite) return;
  djLite = on;
  allFx.forEach((f) => f.lite(on));
});

/**
 * Where a catalogue song's file is fetched from when its sound has to be read (a sound tool is on): through the app's
 * own server, since the catalogue's file server doesn't let a page read what it plays.
 */
const throughServer = (id: string) => `${API_BASE}/api/sources?action=audio&id=${encodeURIComponent(id)}`;
const canGoThrough = (id: string | null) => /^ak:\d{1,14}$/.test(id || '');

const arm = (on: boolean) => {
  if (on) void actx?.resume();
};

const NEUTRAL: Tone = { eq: [...FLAT], chill: false };
/** How far the level is being brought down right now so a boost doesn't clip, in dB. */
export const soundTrim = () => (djBypass ? 0 : headroomDb(djTone, djReverb));

/** Send every sound setting to every processed player, or the neutral ones while "Original sound" is on. */
function applySound() {
  const off = djBypass;
  const trim = soundTrim();
  allFx.forEach((f) => {
    f.filter(off ? 0 : djFilter);
    f.pitch(off ? 0 : djPitch);
    f.reverb(off ? 0 : djReverb);
    f.tone(off ? NEUTRAL : djTone, !off && djPan, trim, !off && djLeveling);
  });
}

/** Set the DJ filter on every processed player (-1 full low-pass … 0 flat … 1 full high-pass). */
export function setDjFilter(v: number) {
  djFilter = v;
  arm(!!v);
  applySound();
}
/** The equalizer's band gains, Chill, and the 8D drift. */
export function setDjTone(t: Tone, pan: boolean, leveling = false) {
  djTone = { eq: [...t.eq], chill: t.chill };
  djPan = pan;
  djLeveling = leveling;
  arm(pan || t.chill || t.eq.some((g) => g !== 0));
  applySound();
}
/** A mix that shapes the sound itself: songs go through Web Audio while it is on. */
export function setMixFx(on: boolean) {
  djMixFx = on;
  arm(on);
}
/** Lo-fi, Vaporwave or Party ('' for none): the part of each that isn't a speed, a tone or a room. */
export function setDjFlavor(f: Flavor) {
  djFlavor = f;
  arm(!!f);
  allFx.forEach((x) => x.flavor(djBypass ? '' : f));
}
/** The DJ effects that are on, and the length of a beat of the song that is playing (for the echo and the gate). */
export function setDjEffects(on: Record<DjEffect, boolean>, beat: number) {
  djEffects = { ...on };
  djBeat = Math.min(1.5, Math.max(0.25, beat || 0.5));
  arm(anyEffect());
  allFx.forEach((x) => x.effects(djBypass ? NO_EFFECTS : djEffects, djBeat));
}
/** "Original sound": set every change to the sound aside (true), or bring them back (false). */
export function setDjBypass(on: boolean) {
  djBypass = on;
  allFx.forEach((x) => x.flavor(on ? '' : djFlavor));
  allFx.forEach((x) => x.effects(on ? NO_EFFECTS : djEffects, djBeat));
  applySound();
}
/** Which stems are heard. */
export function setDjStems(on: Record<Stem, boolean>) {
  djStems = { ...on };
  arm(!(on.vocals && on.drums && on.bass && on.melody));
  allFx.forEach((f) => f.stems(djStems));
}
/** Pitch in semitones, leaving the tempo alone. */
export function setDjPitch(semitones: number) {
  djPitch = semitones;
  arm(!!semitones);
  applySound();
}
/** How much of the sound is sent to the reverb (0 to 1). */
export function setDjReverb(amount: number) {
  djReverb = amount;
  arm(amount > 0);
  applySound();
}
const vinylSubs = new Set<() => void>();
/** Vinyl mode: speed and pitch move together, as on a turntable. */
export function setVinylMode(on: boolean) {
  vinylMode = on;
  vinylSubs.forEach((fn) => fn());
}
// Browsers start an audio context suspended until the page has been touched.
window.addEventListener('pointerdown', () => void (actx?.state === 'suspended' && actx.resume()), { passive: true });

/** Hosts known to let a page read their audio (needed for the processed path). */
const readable = (url: string) => url.startsWith('blob:') || url.startsWith('/') || originOf(url) === window.location.origin || /^https:\/\/([a-z0-9-]+\.)*(saavncdn\.com|archive\.org|hearthis\.at|audius\.co)\//.test(url) || readableOrigins.has(originOf(url));
/** Other hosts a source has said let a page read their audio. */
const readableOrigins = new Set<string>();
const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};
/**
 * Whether a file should go through Web Audio. (cleanFx: a caller may ask for that; it is what lets the vocals be taken out of a
 * song for the length of a word), and so does the equalizer. With neither, the sound is the file's own, untouched.
 */
let cleanFx = false;
export function setCleanFx(on: boolean) {
  cleanFx = on;
}
export function soundToolsOn(): boolean {
  // An equalizer that isn't flat, reverb, a pitch shift, or a part taken out (vocal removal).
  const whole = djStems.vocals && djStems.drums && djStems.bass && djStems.melody;
  return cleanFx || djMixFx || djFilter !== 0 || anyEffect() || djFlavor !== '' || djTone.chill || djPan || djTone.eq.some((g) => g !== 0) || djReverb > 0 || djPitch !== 0 || !whole;
}
const wantsFx = (url: string) => !fxBlocked && soundToolsOn() && readable(url);

/* Keeping the music going when Web Audio stops. Some phones suspend it when the screen locks or another app
   takes the sound; a file that is routed through it then plays on in silence. Once a second, while such a file
   is playing, the audio clock is checked. If it has stopped it is asked to resume, and if it won't, files go
   back to playing the plain way (see fxBlocked) until it runs again. */
const decks = new Set<Deck>();
let ctxWatch = { at: 0, t: 0, strikes: 0 };
function ctxRunning(): boolean {
  if (!actx) return false;
  const now = performance.now();
  const wall = (now - ctxWatch.at) / 1000;
  const moved = actx.currentTime - ctxWatch.t;
  const ok = actx.state === 'running' && (wall < 0.5 || moved > wall * 0.3);
  if (wall >= 0.5) ctxWatch = { ...ctxWatch, at: now, t: actx.currentTime };
  return ok;
}
function watchContext() {
  if (!actx) return;
  const using = [...decks].some((d) => d.usingFx());
  if (fxBlocked) {
    // Try to get it back whenever the page is in front.
    if (document.hidden) return;
    void actx.resume().catch(() => {});
    if (ctxRunning()) {
      fxBlocked = false;
      ctxWatch.strikes = 0;
    }
    return;
  }
  if (!using) {
    ctxWatch = { at: performance.now(), t: actx.currentTime, strikes: 0 };
    return;
  }
  if (ctxRunning()) {
    ctxWatch.strikes = 0;
    return;
  }
  void actx.resume().catch(() => {});
  if (++ctxWatch.strikes >= 2) fxBlocked = true;
}
window.setInterval(watchContext, 1000);
document.addEventListener('visibilitychange', () => {
  // Look sooner than the next tick when the page goes to the background or comes back.
  window.setTimeout(watchContext, 600);
});
/** True while Web Audio can't run and files are playing the plain way instead. */
export const soundToolsBlocked = () => fxBlocked;

// Audiomack songs and files on this device are audio files, SoundCloud songs play in its embedded player, and bare video ids in YouTube's.
export const kindOf = (id: string): DeckKind => (id.startsWith('sc:') ? 'sc' : /^[a-z]{2}:/.test(id) ? 'audio' : 'yt');
/** Players that belong to another service and are embedded as they are. */
export const isEmbed = (kind: DeckKind) => kind === 'sc' || kind === 'sp';

/**
 * One playback deck with interpolated time, a gain stage and promise helpers.
 * It drives whichever player the loaded track needs (a YouTube, SoundCloud or Spotify player, or an
 * audio element) and reports them all in YouTube's state numbers.
 */
export class Deck {
  player: YTPlayer | null = null;
  ready = false;
  state: number = YT_STATE.UNSTARTED;
  videoId: string | null = null;
  kind: DeckKind = 'yt';
  rate = 1;
  gain = 1;
  master = 1;
  /** True while the deck is being loaded silently for an upcoming transition. */
  priming = false;
  /** Seconds between asking for playback and the player reporting it (running average). */
  latency = 0.09;
  /** Set when the file being played is lossless, e.g. "FLAC". */
  quality: string | null = null;
  /** Why the last load failed, when the reason is known. */
  lastError: string | null = null;
  onState: ((s: number) => void) | null = null;
  /** Called as a file plays, a few times a second. Unlike a page's timers, it isn't slowed down while the page is in the background. */
  onTime: (() => void) | null = null;
  onError: ((code: number) => void) | null = null;

  private lastT = 0;
  private lastAt = 0;
  private waiters: Waiter[] = [];
  private playAskedAt = 0;
  private el: HTMLElement;
  private wrap: HTMLElement | null;
  private audio: HTMLAudioElement | null = null;
  /** The two audio elements a deck can use: a plain one, and one routed through Web Audio. */
  private plain: HTMLAudioElement | null = null;
  private fxEl: HTMLAudioElement | null = null;
  private fx: Fx | null = null;
  private quietMs = 0;
  private skipping = false;
  private lastSeen = -1;
  private buf = new Float32Array(2048);
  /** Seconds of silence skipped in the song that is loaded. */
  skipped = 0;
  /** Volume trim on top of the fade and master stages: loudness normalization and the sleep-timer fade. */
  trim = 1;
  /** True while the audio element is being pointed at a new file (its pause/emptied events mean nothing then). */
  private swapping = false;
  /** Set just before a load that only moves the playing song from one path to the other (see loadAudio). */
  handover = false;
  private carrying = false;
  private loadSeq = 0;
  private sc: SCWidget | null = null;
  private scFrame: HTMLIFrameElement | null = null;
  private scDur = 0;
  private sp: SPController | null = null;
  private spFrame: HTMLElement | null = null;
  private spDur = 0;
  private spReady: Promise<void> | null = null;
  private spUri = '';
  /** Spotify's player reports "paused at 0" before it starts; this tells that apart from a real pause. */
  private spStarted = false;

  constructor(el: HTMLElement) {
    this.el = el;
    this.wrap = el.parentElement;
    vinylSubs.add(this.onVinyl);
    decks.add(this);
    this.stallTimer = window.setInterval(() => this.watchStall(), 1000);
  }

  /**
   * True for the app's own players, which start without a YouTube player (most songs are files). One is made the
   * first time a YouTube Music song is played.
   */
  private noTube = false;
  private tube: Promise<void> | null = null;
  private tubeUp = false;
  private needTube(): Promise<void> {
    return (this.tube ??= Promise.race([this.init(), new Promise<void>((_ok, no) => window.setTimeout(() => no(new Error('timeout')), 15000))]).then(() => {
      this.tubeUp = true;
    }));
  }
  initPlain(): Promise<void> {
    this.noTube = true;
    this.ready = true;
    return Promise.resolve();
  }

  async init(): Promise<void> {
    const YT = await loadYT();
    await new Promise<void>((resolve) => {
      this.player = new YT.Player(this.el, {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => {
            this.ready = true;
            this.applyVolume();
            // A speed that was set before the player was ready.
            if (this.kind === 'yt' && this.rate !== 1) this.yt('setPlaybackRate', this.rate);
            resolve();
          },
          onStateChange: (e: { data: number }) => this.handleState(e.data, 'yt'),
          onError: (e: { data: number }) => {
            if (this.kind !== 'yt') return;
            this.fail(e.data, null);
          },
          onPlaybackRateChange: (e: { data: number }) => {
            if (this.kind !== 'yt') return;
            this.sample();
            this.rate = e.data;
          },
        },
      });
    });
  }

  private fail(code: number, message: string | null) {
    this.lastError = message;
    const err = new Error(message || `Player error ${code}`);
    this.flush((w) => w.reject(err));
    this.onError?.(code);
  }

  private handleState(s: number, from: DeckKind) {
    if (from !== this.kind) return; // a player that is no longer in use on this deck
    this.sample();
    this.state = s;
    if (s === YT_STATE.PLAYING && this.playAskedAt) {
      const d = (performance.now() - this.playAskedAt) / 1000;
      if (d > 0.01 && d < 0.6) this.latency = this.latency * 0.6 + d * 0.4;
      this.playAskedAt = 0;
    }
    const hit = this.waiters.filter((w) => w.pred(s));
    this.waiters = this.waiters.filter((w) => !hit.includes(w));
    hit.forEach((w) => {
      clearTimeout(w.timer);
      w.resolve();
    });
    this.onState?.(s);
  }

  private flush(fn: (w: Waiter) => void) {
    const all = this.waiters;
    this.waiters = [];
    all.forEach((w) => {
      clearTimeout(w.timer);
      fn(w);
    });
  }

  /** Resolve the next time the player reports a state matching `pred`. */
  until(pred: (s: number) => boolean, ms: number): Promise<void> {
    if (pred(this.state)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const w: Waiter = {
        pred,
        resolve,
        reject,
        timer: window.setTimeout(() => {
          this.waiters = this.waiters.filter((x) => x !== w);
          reject(new Error('The player did not respond in time.'));
        }, ms),
      };
      this.waiters.push(w);
    });
  }

  /**
   * Call a method of YouTube's player, if it has it. The player object exists from the moment it is created,
   * but its methods only arrive once it reports ready, and they go again when it is destroyed. A call made
   * outside that window does nothing instead of throwing.
   */
  private yt<T = unknown>(name: string, ...args: unknown[]): T | undefined {
    const p = this.player as unknown as Record<string, unknown> | null;
    const fn = p?.[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return (fn as (...a: unknown[]) => T).apply(p, args);
    } catch {
      return undefined;
    }
  }

  private sample() {
    if (this.kind !== 'yt' || !this.ready || !this.player) return;
    const t = this.yt<number>('getCurrentTime');
    if (typeof t === 'number' && t !== this.lastT) {
      this.lastT = t;
      this.lastAt = performance.now();
    }
  }

  /** Current position, interpolated between the player's own updates. */
  time(): number {
    if (this.kind === 'audio') return this.audio?.currentTime || 0;
    this.sample();
    if (this.state === YT_STATE.PLAYING && this.lastAt) return this.lastT + ((performance.now() - this.lastAt) / 1000) * this.rate;
    return this.lastT;
  }

  duration(): number {
    if (this.kind === 'audio') return this.audio && Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    if (this.kind === 'sc') return this.scDur;
    if (this.kind === 'sp') return this.spDur;
    return (this.ready && this.yt<number>('getDuration')) || 0;
  }

  /** Hand the deck over to another kind of player, silencing the one it was using. */
  private use(kind: DeckKind) {
    if (kind === this.kind) return;
    this.silence();
    this.kind = kind;
    if (isEmbed(kind)) this.rate = 1; // these players have no speed control
    if (kind === 'yt') this.yt('setPlaybackRate', this.rate);
    if (this.scFrame) this.scFrame.style.display = kind === 'sc' ? 'block' : 'none';
    if (this.spFrame) this.spFrame.style.display = kind === 'sp' ? 'block' : 'none';
  }

  private silence() {
    if (this.kind === 'yt') this.yt('stopVideo');
    else if (this.kind === 'sc') this.sc?.pause();
    else if (this.kind === 'sp') this.sp?.pause();
    else if (this.audio) {
      this.swapping = true;
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
  }

  private begin(id: string, start: number): number {
    this.use(kindOf(id));
    this.videoId = id;
    this.quality = null;
    this.lastError = null;
    this.lastT = start;
    this.lastAt = 0;
    this.state = YT_STATE.UNSTARTED;
    return ++this.loadSeq;
  }

  load(videoId: string, start = 0) {
    if (!this.player && !this.noTube) return;
    const seq = this.begin(videoId, start);
    this.playAskedAt = performance.now();
    if (this.kind === 'yt') {
      if (this.noTube && !this.tubeUp) {
        this.handleState(YT_STATE.BUFFERING, 'yt');
        return void this.needTube().then(
          () => seq === this.loadSeq && this.yt('loadVideoById', { videoId, startSeconds: start }),
          () => {
            this.tube = null;
            if (seq === this.loadSeq) this.fail(2000, 'YouTube’s player couldn’t be loaded. Check the connection, or whether something is blocking youtube.com.');
          },
        );
      }
      return void this.yt('loadVideoById', { videoId, startSeconds: start });
    }
    // SoundCloud's player never says when it is blocked or can't play, so it only counts as started once it reports playing.
    if (this.kind === 'audio') this.handleState(YT_STATE.BUFFERING, 'audio');
    const job = this.kind === 'sc' ? this.loadSC(videoId, start, true, seq) : this.kind === 'sp' ? this.loadSpotify(videoId, start, true, seq) : this.loadAudio(videoId, start, true, seq);
    job.catch((e: Error) => {
      if (seq !== this.loadSeq) return;
      if (e.name === 'NotAllowedError') this.state = YT_STATE.UNSTARTED; // the browser wants a tap first
      else if (e.name !== 'AbortError') this.fail(isEmbed(this.kind) ? 2100 : 2000, e.message);
    });
  }

  /** Load silently, then hold paused at `start` so playback can begin the instant it is needed. */
  async prime(videoId: string, start: number): Promise<void> {
    if (!this.player && !this.noTube) throw new Error('Player not ready');
    this.priming = true;
    this.setGain(0);
    try {
      const seq = this.begin(videoId, start);
      if (this.kind === 'yt') {
        if (this.noTube && !this.tubeUp) await this.needTube();
        this.yt('loadVideoById', { videoId, startSeconds: start });
        await this.until((s) => s === YT_STATE.PLAYING, 10000);
        this.yt('pauseVideo');
        this.yt('seekTo', start, true);
      } else {
        await (this.kind === 'sc' ? this.loadSC(videoId, start, false, seq) : this.kind === 'sp' ? this.loadSpotify(videoId, start, false, seq) : this.loadAudio(videoId, start, false, seq));
        this.state = YT_STATE.PAUSED;
      }
      this.lastT = start;
      this.lastAt = 0;
    } finally {
      this.priming = false;
    }
  }

  /* ------------------------------ audio files ------------------------------ */

  private ensureAudio(processed = false): HTMLAudioElement {
    const have = processed ? this.fxEl : this.plain;
    if (have) return this.pick(have);
    const a = new Audio();
    a.preload = 'auto';
    if (processed) a.crossOrigin = 'anonymous';
    a.addEventListener('playing', () => {
      if (this.audio !== a) return;
      this.swapping = false;
      this.handleState(YT_STATE.PLAYING, 'audio');
    });
    a.addEventListener('waiting', () => this.audio === a && !this.swapping && this.handleState(YT_STATE.BUFFERING, 'audio'));
    a.addEventListener('pause', () => this.audio === a && !this.swapping && !a.ended && this.handleState(YT_STATE.PAUSED, 'audio'));
    a.addEventListener('ended', () => this.audio === a && this.handleState(YT_STATE.ENDED, 'audio'));
    a.addEventListener('timeupdate', () => this.audio === a && this.onTime?.());
    a.addEventListener('error', () => {
      if (this.audio !== a || this.kind !== 'audio' || !a.getAttribute('src')) return;
      // The download broke off part-way (code 2), or what arrived couldn't be decoded (3): pick the song up again
      // from where it stopped. If it was paused at the time, that happens when play is next pressed.
      const midway = (a.error?.code === 2 || a.error?.code === 3) && !this.priming;
      if (midway && (this.state === YT_STATE.PAUSED || this.recover())) return;
      this.fail(2000 + (a.error?.code || 0), a.error?.code === 4 ? 'This browser can’t play that file, or the source no longer has it.' : 'The file stopped loading. Check your connection.');
    });
    if (processed) {
      this.fxEl = a;
      this.fx = routeFx(a);
      window.setInterval(() => this.watchSilence(), 100);
    } else this.plain = a;
    return this.pick(a);
  }

  /** Make `a` the element this deck plays through, emptying the other one. */
  private pick(a: HTMLAudioElement): HTMLAudioElement {
    const old = this.audio;
    // During a hand-over the old path is left sounding; it is put away once the new one has started (see loadAudio).
    if (old && old !== a && !this.carrying) {
      old.pause();
      old.removeAttribute('src');
      old.load();
    }
    this.audio = a;
    return a;
  }

  /** Skip silence: once a second of it has gone by, run through the rest at 8× until sound returns. */
  private watchSilence() {
    const a = this.audio;
    this.fx?.live(this.usingFx());
    const stop = () => {
      this.quietMs = 0;
      if (this.skipping) {
        this.skipping = false;
        if (a) a.playbackRate = this.rate;
      }
    };
    if (!a || a !== this.fxEl || !this.fx || this.kind !== 'audio' || a.paused || !settings.get().skipSilence) return stop();
    const moved = a.currentTime !== this.lastSeen;
    const step = moved && this.lastSeen >= 0 ? Math.max(0, a.currentTime - this.lastSeen) : 0;
    this.lastSeen = a.currentTime;
    // A stalled download is not silence, and nor is a fade.
    if (!moved || this.outV < 0.25 || a.duration - a.currentTime < 0.6) return stop();
    this.fx.analyser.getFloatTimeDomainData(this.buf);
    let peak = 0;
    for (let i = 0; i < this.buf.length; i++) peak = Math.max(peak, Math.abs(this.buf[i]));
    if (peak > 0.0025) return stop(); // about -52 dB
    this.quietMs += 100;
    if (this.skipping) this.skipped += step * (1 - 1 / 8);
    else if (this.quietMs >= 1000) {
      this.skipping = true;
      a.playbackRate = 8;
    }
  }

  private async loadAudio(id: string, start: number, autoplay: boolean, seq: number): Promise<void> {
    this.swapping = true;
    // The same song is moving between plain playback and Web Audio (a sound tool was switched on or off): it keeps
    // sounding where it is until the other path has started, so there is no silence in between.
    const old = this.audio;
    const carry = this.handover && autoplay && !!old && !old.paused && !old.ended;
    this.handover = false;
    if (!carry) old?.pause();
    const media = await resolveMedia(id);
    if (seq !== this.loadSeq) return void (carry && old?.pause());
    // Files whose host lets a page read them can go through the processed path (stereo widening, skip silence).
    if (media.readable) readableOrigins.add(originOf(media.url));
    // A sound tool has to read the sound. A catalogue song's own file can't be read by a page, so while a tool is on
    // the file is fetched through the app's server instead, which makes it readable.
    let url = media.url;
    if (!fxBlocked && soundToolsOn() && !readable(url) && canGoThrough(id)) {
      url = throughServer(id);
      if (API_BASE) readableOrigins.add(originOf(url));
    }
    const processed = wantsFx(url);
    this.carrying = carry;
    const a = this.ensureAudio(processed);
    this.carrying = false;
    if (processed) void actx?.resume();
    this.skipped = 0;
    this.skipping = false;
    this.quietMs = 0;
    this.lastSeen = -1;
    this.quality = media.quality;
    if (carry && old && a !== old) {
      // Started a third of a second ahead of where the song is now, which is about how long it takes to start.
      a.src = url;
      a.playbackRate = this.rate;
      this.setVinyl(false);
      a.currentTime = old.currentTime + 0.33;
      this.applyVolume();
      let swapped = false;
      const swap = () => {
        if (swapped) return;
        swapped = true;
        a.removeEventListener('playing', swap);
        const at = old.currentTime;
        old.pause();
        old.removeAttribute('src');
        old.load();
        // Only a gap one would hear is closed; a nearer miss is left alone rather than paid for with another wait.
        if (seq === this.loadSeq && this.audio === a && Math.abs(a.currentTime - at) > 0.25) a.currentTime = at;
      };
      a.addEventListener('playing', swap);
      window.setTimeout(swap, 8000);
      return a.play().catch((e: Error) => {
        swap();
        if (e.name === 'NotAllowedError') throw e;
      });
    }
    if (carry) old?.pause();
    a.src = url;
    a.playbackRate = this.rate; // a new file resets the element's speed
    this.setVinyl(false);
    if (start > 0) a.currentTime = start;
    this.applyVolume();
    if (autoplay) {
      // Only a refusal to autoplay is reported from here; a file that can't be played arrives through the element's error event.
      return a.play().catch((e: Error) => {
        if (e.name === 'NotAllowedError') throw e;
      });
    }
    await new Promise<void>((resolve, reject) => {
      const done = (fn: () => void) => {
        clearTimeout(timer);
        a.removeEventListener('canplay', ok);
        a.removeEventListener('error', bad);
        fn();
      };
      const ok = () => done(resolve);
      const bad = () => done(() => reject(new Error('That file could not be loaded.')));
      const timer = window.setTimeout(bad, 15000);
      a.addEventListener('canplay', ok);
      a.addEventListener('error', bad);
    });
    this.swapping = false;
  }

  /* ------------------------------- SoundCloud ------------------------------- */

  private async loadSC(id: string, start: number, autoplay: boolean, seq: number): Promise<void> {
    const url = `https://api.soundcloud.com/tracks/${encodeURIComponent(id.slice(3))}`;
    this.scDur = 0;
    const SC = await loadSC();
    if (seq !== this.loadSeq) return;
    const ready = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('SoundCloud’s player didn’t respond.')), 15000);
      const ok = () => {
        clearTimeout(timer);
        resolve();
      };
      if (this.sc) return this.sc.load(url, { ...SC_OPTS, auto_play: false, callback: ok });
      if (!this.wrap) return reject(new Error('Player not ready'));
      const f = document.createElement('iframe');
      f.allow = 'autoplay; encrypted-media';
      f.title = 'SoundCloud player';
      f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;display:block';
      f.src = `https://w.soundcloud.com/player/?${new URLSearchParams({ url, auto_play: 'false', ...Object.fromEntries(Object.entries(SC_OPTS).map(([k, v]) => [k, String(v)])) })}`;
      this.wrap.appendChild(f);
      this.scFrame = f;
      const w = SC.Widget(f);
      const E = SC.Widget.Events;
      w.bind(E.READY, ok);
      w.bind(E.PLAY, () => this.handleState(YT_STATE.PLAYING, 'sc'));
      w.bind(E.PAUSE, () => this.handleState(YT_STATE.PAUSED, 'sc'));
      w.bind(E.FINISH, () => this.handleState(YT_STATE.ENDED, 'sc'));
      w.bind(E.PLAY_PROGRESS, (e) => {
        if (this.kind !== 'sc' || typeof e?.currentPosition !== 'number') return;
        this.lastT = e.currentPosition / 1000;
        this.lastAt = performance.now();
      });
      w.bind(E.ERROR, () => this.kind === 'sc' && this.fail(2100, 'SoundCloud couldn’t play this track here.'));
      this.sc = w;
    });
    await ready;
    if (seq !== this.loadSeq || !this.sc) return;
    this.sc.getDuration((ms) => {
      if (seq === this.loadSeq) this.scDur = ms / 1000;
    });
    this.applyVolume();
    if (start > 0) this.sc.seekTo(start * 1000);
    if (autoplay) this.sc.play();
  }

  /* --------------------------------- Spotify --------------------------------- */

  private async loadSpotify(id: string, start: number, autoplay: boolean, seq: number): Promise<void> {
    const uri = `spotify:track:${id.slice(3)}`;
    this.spDur = 0;
    this.spStarted = false;
    const api = await loadSP();
    if (seq !== this.loadSeq) return;
    // One Spotify player per deck, created the first time it is needed.
    this.spReady ??= new Promise<void>((resolve, reject) => {
      if (!this.wrap) return reject(new Error('Player not ready'));
      const timer = window.setTimeout(() => reject(new Error('Spotify’s player didn’t respond.')), 15000);
      const box = document.createElement('div');
      box.style.cssText = 'position:absolute;inset:0;background:#121212';
      const holder = document.createElement('div');
      box.appendChild(holder);
      this.wrap.appendChild(box);
      this.spFrame = box;
      this.spUri = uri;
      api.createController(holder, { uri, width: '100%', height: '100%' }, (c) => {
        this.sp = c;
        c.addListener('playback_update', (e) => this.onSpotify(e.data));
        c.addListener('ready', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    });
    try {
      await this.spReady;
    } catch (e) {
      this.spReady = null;
      this.spFrame?.remove();
      this.spFrame = null;
      throw e;
    }
    const sp = this.sp;
    if (seq !== this.loadSeq || !sp) return;
    if (uri !== this.spUri || start > 0) sp.loadUri(uri, false, start);
    this.spUri = uri;
    if (autoplay) sp.play();
  }

  private onSpotify(d: { isPaused: boolean; isBuffering: boolean; duration: number; position: number }) {
    if (this.kind !== 'sp') return;
    if (d.duration > 0) this.spDur = d.duration / 1000;
    this.lastT = d.position / 1000;
    this.lastAt = performance.now();
    // Spotify's player doesn't announce the end of a song: its position simply reaches the length and stays there.
    if (d.duration > 0 && d.position >= d.duration - 200) {
      if (this.spStarted) {
        this.spStarted = false;
        this.handleState(YT_STATE.ENDED, 'sp');
      }
      return;
    }
    let next: number;
    if (!d.isPaused) {
      this.spStarted = true;
      next = d.isBuffering ? YT_STATE.BUFFERING : YT_STATE.PLAYING;
    } else {
      if (!this.spStarted) return; // loaded but not started yet
      next = YT_STATE.PAUSED;
    }
    if (next !== this.state) this.handleState(next, 'sp');
  }

  /** What is actually loaded, for the technical read-out. */
  stats() {
    const a = this.kind === 'audio' ? this.audio : null;
    const src = a?.currentSrc || '';
    let buffered = 0;
    if (a) for (let i = 0; i < a.buffered.length; i++) if (a.buffered.start(i) <= a.currentTime + 0.5) buffered = Math.max(buffered, a.buffered.end(i) - a.currentTime);
    return { processed: !!a && a === this.fxEl, skipped: this.skipped, trim: this.trim, kind: this.kind, id: this.videoId, src, local: src.startsWith('blob:'), buffered: Math.max(0, buffered), rate: this.rate, quality: this.quality, state: this.state };
  }

  /* -------------------------------- transport -------------------------------- */

  play() {
    this.playAskedAt = performance.now();
    // A file whose download broke off while it was paused is fetched again from where it stopped.
    if (this.kind === 'audio' && this.audio?.error && this.videoId) return void this.load(this.videoId, this.audio.currentTime || this.lastT || 0);
    if (this.kind === 'audio') void this.audio?.play().catch(() => {});
    else if (this.kind === 'sc') this.sc?.play();
    else if (this.kind === 'sp') {
      if (this.spStarted) this.sp?.resume();
      else this.sp?.play();
    }
    else this.yt('playVideo');
  }

  pause() {
    this.sample();
    if (this.kind === 'audio') this.audio?.pause();
    else if (this.kind === 'sc') this.sc?.pause();
    else if (this.kind === 'sp') this.sp?.pause();
    else this.yt('pauseVideo');
  }

  stop() {
    this.flush((w) => w.reject(new Error('stopped')));
    this.loadSeq++;
    this.silence();
    if (this.kind !== 'yt') this.state = YT_STATE.CUED;
    this.videoId = null;
    this.quality = null;
    this.lastT = 0;
    this.lastAt = 0;
  }

  seek(t: number) {
    this.lastT = t;
    this.lastAt = performance.now();
    if (this.kind === 'audio') {
      if (this.audio) this.audio.currentTime = t;
    } else if (this.kind === 'sc') this.sc?.seekTo(t * 1000);
    else if (this.kind === 'sp') this.sp?.seek(t);
    else this.yt('seekTo', t, true);
  }

  setRate(r: number) {
    if ((!this.player && !this.noTube) || isEmbed(this.kind) || Math.abs(r - this.rate) < 0.001) return;
    this.sample();
    // The speed is remembered even if YouTube's player isn't ready yet; it is handed over when it is.
    this.rate = r;
    if (this.kind === 'audio') {
      if (this.audio) this.audio.playbackRate = r;
    } else this.yt('setPlaybackRate', r);
  }

  setGain(g: number) {
    this.gain = Math.max(0, Math.min(1, g));
    this.applyVolume();
  }

  /** Take this player's low end out (1) or give it back (0). Only a file going through Web Audio has one to take. */
  setBass(cut: number) {
    this.fx?.bass(cut);
  }
  private lowBins: Uint8Array<ArrayBuffer> | null = null;
  /** How much energy the low end (kick and bass, 40 to 160 Hz) holds right now, 0 to 1. Null when the sound can't be read. */
  lowEnergy(): number | null {
    if (!this.fx || !this.usingFx() || !actx) return null;
    const an = this.fx.analyser;
    const bins = (this.lowBins ??= new Uint8Array(new ArrayBuffer(an.frequencyBinCount)));
    an.getByteFrequencyData(bins);
    const hz = actx.sampleRate / an.fftSize;
    let sum = 0;
    let n = 0;
    for (let i = Math.max(1, Math.round(40 / hz)); i <= Math.round(160 / hz); i++, n++) sum += bins[i];
    return n ? sum / n / 255 : 0;
  }

  /** Whether the file that is loaded could go through Web Audio (its host lets a page read it). */
  canProcess(): boolean {
    // A file a page may read, or a catalogue song (which is fetched through the app's server once a sound tool is on).
    return this.kind === 'audio' && !!this.audio && (readable(this.audio.currentSrc || this.audio.src || '') || canGoThrough(this.videoId));
  }

  /** A file is playing through Web Audio right now. */
  usingFx(): boolean {
    const a = this.audio;
    return this.kind === 'audio' && !!a && a === this.fxEl && !!a.getAttribute('src') && !a.paused && !a.ended;
  }

  /**
   * The file that is loaded is on the wrong path for what is wanted now: it should move to Web Audio because a
   * sound tool has been switched on, or back to plain playback because Web Audio has stopped running.
   */
  misrouted(): boolean {
    const a = this.audio;
    if (this.kind !== 'audio' || !a || !this.videoId || this.priming) return false;
    const src = a.currentSrc || a.src || '';
    // A sound tool was switched on while a catalogue song plays from its own file, which can't be read: it is loaded again, through the server.
    if (!fxBlocked && soundToolsOn() && src && !readable(src) && canGoThrough(this.videoId)) return true;
    if (!src || !readable(src)) return false;
    const onFx = a === this.fxEl;
    return wantsFx(src) ? !onFx : onFx && fxBlocked;
  }

  /* A file that stops arriving. Networks drop, and a phone moving between Wi-Fi and mobile data leaves the
     download hanging. Rather than report an error and skip the song, it is picked up again from the same spot,
     with a freshly looked-up address, up to three times in two minutes. */
  private recoveries: number[] = [];
  private stuck = { t: -1, since: 0 };
  private recover(): boolean {
    const id = this.videoId;
    if (this.kind !== 'audio' || !id || this.priming) return false;
    const now = performance.now();
    this.recoveries = this.recoveries.filter((t) => now - t < 120000);
    if (this.recoveries.length >= 3) return false;
    this.recoveries.push(now);
    const at = Math.max(0, (this.audio?.currentTime || this.lastT || 0) - 0.2);
    forgetMedia(id);
    this.stuck = { t: -1, since: 0 };
    this.handleState(YT_STATE.BUFFERING, 'audio');
    const seq = this.loadSeq;
    window.setTimeout(() => seq === this.loadSeq && this.videoId === id && this.load(id, at), 300 * this.recoveries.length);
    return true;
  }
  private watchStall() {
    const a = this.audio;
    if (this.kind !== 'audio' || !a || !this.videoId || this.priming || a.paused || a.ended || !a.getAttribute('src') || (this.state !== YT_STATE.PLAYING && this.state !== YT_STATE.BUFFERING)) {
      this.stuck = { t: -1, since: 0 };
      return;
    }
    const now = performance.now();
    if (a.currentTime !== this.stuck.t) this.stuck = { t: a.currentTime, since: now };
    // Twelve seconds without moving, with nothing buffered ahead: the download has hung.
    else if (now - this.stuck.since > 12000 && a.readyState < 3) this.recover();
  }


  /** Vinyl-style speed: pitch follows speed, as it does under a DJ's hand. Used only while scratching. */
  setVinyl(on: boolean) {
    const keep = !(on || vinylMode);
    for (const a of [this.plain, this.fxEl] as ((HTMLAudioElement & { mozPreservesPitch?: boolean; webkitPreservesPitch?: boolean }) | null)[]) {
      if (!a) continue;
      a.preservesPitch = keep;
      a.mozPreservesPitch = keep;
      a.webkitPreservesPitch = keep;
    }
  }

  setMaster(v: number) {
    this.master = Math.max(0, Math.min(1, v));
    this.applyVolume();
  }

  setTrim(v: number) {
    const t = Math.max(0, Math.min(1, v));
    if (Math.abs(t - this.trim) < 0.004) return;
    this.trim = t;
    this.applyVolume();
  }

  /** The level this deck is heard at, after fades, the volume control and loudness trims. */
  private outV = 1;
  private applyVolume() {
    const v = this.gain * this.master * this.trim;
    this.outV = v;
    if (this.ready) this.yt('setVolume', Math.round(100 * v));
    // A file going through Web Audio is turned up and down at the end of that chain (so the leveler can't undo it,
    // and so it works on phones that don't let a page set an audio element's volume). The element itself stays at full.
    if (this.audio && this.audio === this.fxEl && this.fx) {
      this.fx.volume(v);
      if (this.audio.volume !== 1) this.audio.volume = 1;
    } else if (this.audio) this.audio.volume = v;
    this.sc?.setVolume(Math.round(100 * v));
  }

  private onVinyl = () => this.setVinyl(false);
  private stallTimer = 0;

  destroy() {
    this.flush((w) => w.reject(new Error('destroyed')));
    this.loadSeq++;
    clearInterval(this.stallTimer);
    vinylSubs.delete(this.onVinyl);
    decks.delete(this);
    try {
      this.audio?.pause();
      this.audio?.removeAttribute('src');
      this.scFrame?.remove();
      this.sp?.destroy();
      this.spFrame?.remove();
      this.player?.destroy();
    } catch {
      /* already gone */
    }
    this.player = null;
    this.audio = this.plain = this.fxEl = null;
    this.sc = null;
    this.sp = null;
    this.ready = false;
  }
}

/** Wait until a wall-clock moment (performance.now() based) with a few ms of precision. */
export function waitUntil(at: number, alive: () => boolean = () => true): Promise<boolean> {
  return new Promise((resolve) => {
    const step = () => {
      if (!alive()) return resolve(false);
      const left = at - performance.now();
      if (left <= 1) return resolve(true);
      window.setTimeout(step, left > 30 ? left - 20 : Math.max(0, left - 2));
    };
    step();
  });
}
