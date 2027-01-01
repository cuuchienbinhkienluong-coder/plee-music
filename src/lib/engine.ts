import { useEffect, useState, useSyncExternalStore } from 'react';
import { Deck, YT_STATE, NO_EFFECTS, type DjEffect, isEmbed, kindOf, setDjEffects, setDjFlavor, setDjBypass, setDjFilter, setDjPitch, setDjReverb, setDjStems, setDjTone, setVinylMode, soundToolsBlocked, soundToolsOn, soundTrim, type Flavor, type Stem } from './yt';
import { BASS_BOOST, FLAT } from './eq';
import { findStream, isGoPlus, isPodcast, knownLength, knownStream, needsStream, nextStream, resolveMedia, sourceName } from './sources';
import { onDevice } from './device';
import { cat } from './api';
import { eff, settings, toast, type TransitionMode } from './store';
import { getInfo, getTempo, peekInfo, onInfo, type TrackInfo } from './trackinfo';
import { foldBpm, tempoMatch } from './bpm';
import { highlight, inBatches, orderForFlow } from './smartmix';
import { sizedThumb, type Track } from './types';

export type View = 'audio' | 'video' | 'sing';
export type TransitionKind = 'crossfade' | 'smartmix';

export const KIND_LABEL: Record<TransitionKind, string> = {
  crossfade: 'AutoCrossfade',
  smartmix: 'Smart Mix',
};

export interface Plan {
  kind: TransitionKind;
  /** Position in the outgoing track where the incoming one enters. */
  startAt: number;
  /** Seconds the two tracks overlap. */
  length: number;
  /** Where the incoming track is entered. */
  bStart: number;
  reason: string;
  fallbackFrom?: TransitionKind;
  /** Smart Mix: the part of the outgoing song that is played. */
  window?: { start: number; end: number };
  /** Beatmatch: the speed the incoming song is played at so the two tempos agree, and those tempos. */
  match?: { rate: number; from: number; to: number };
}

export interface TransitionState {
  kind: TransitionKind;
  progress: number;
  from: Track;
  to: Track;
}

export interface Variant {
  kind: 'original' | 'video' | 'instrumental';
  videoId: string;
  title?: string;
  note?: string;
}

export interface EngineState {
  ready: boolean;
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  buffering: boolean;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  view: View;
  variant: Variant | null;
  plan: Plan | null;
  transition: TransitionState | null;
  /** Smart Mix is working out a song order. */
  ordering: boolean;
  /** DJ loop that is running: where it starts, how long it is, and how many beats that was taken to be. */
  djLoop: { start: number; length: number; beats: number } | null;
  /** DJ filter position: -1 full low-pass, 0 flat, 1 full high-pass. */
  djFilter: number;
  /** The DJ effects that are on: Echo, Flanger, Phaser, Gate, Crush. */
  djFx: Record<DjEffect, boolean>;
  /** Whether the song that is playing can go through the filter (a file whose host lets a page read it). */
  fxOk: boolean;
  /** Which stems are heard. */
  djStems: Record<Stem, boolean>;
  /** Pitch in semitones, tempo untouched. */
  djPitch: number;
  /** How much reverb is mixed in, 0 to 1. */
  djReverb: number;
  /** Vinyl mode: pitch follows the tempo slider. */
  djVinyl: boolean;
  /** Lo-fi, Vaporwave or Party, when one of them is the version in use. */
  djFlavor: Flavor;
  /** Chill / Lo-Fi: the top end softened, a little warmth added. */
  djChill: boolean;
  /** 8D: the sound drifts slowly from side to side. */
  djPan: boolean;
  /** "Original sound": the equalizer and every vibe are set aside while this is on. */
  bypass: boolean;
  /** How far the level is being brought down so a boost doesn't clip, in dB. */
  djTrim: number;
  /** The tempo the incoming song is being held at after a beatmatched mix (1 = its own). */
  matching: number;
  /** Set while a lossless file is playing, e.g. "FLAC". */
  quality: string | null;
  /** Sleep timer: a wall-clock time to stop at, or 'track' to stop when this song ends. */
  sleep: number | 'track' | null;
  /** The sleep timer is in its last minute and the volume is on its way down. */
  sleepFading: boolean;
  /** Web Audio has stopped on this device, so the sound tools are set aside until it runs again. */
  toolsPaused: boolean;
  blocked: boolean;
  error: string | null;
  active: number;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

// Which output is in use can only be guessed from the list of devices the browser admits to.
let externalOutput = false;
async function probeOutputs() {
  try {
    const outs = ((await navigator.mediaDevices?.enumerateDevices()) || []).filter((d) => d.kind === 'audiooutput');
    externalOutput = outs.length > 1 || outs.some((o) => /head|bluetooth|usb|wired|buds|pods|hdmi|cast/i.test(o.label));
  } catch {
    externalOutput = false;
  }
}
void probeOutputs();
navigator.mediaDevices?.addEventListener?.('devicechange', () => void probeOutputs());
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export interface MixOptions {
  /** Smart Mix: the share of each song that is played, in percent. */
  pct: number;
  /** Length of the next track, when the catalogue gave one. */
  nextDur: number;
  /** Where the playing track was entered. */
  entered: number;
  /** The listener moved past the fade-out point on purpose: let this song play to its end. */
  playOut: boolean;
  /** A reason this pair can only crossfade at the end. */
  fadeOnly?: string;
  /** Match the incoming song's tempo to the outgoing one during the mix. */
  beatmatch?: boolean;
}

/**
 * Decide how to get from track A to track B.
 * Everything here is derived from data we really have: where the synced lyrics put the hook and the ends
 * of lines, and the track length. No audio is analysed from the stream itself.
 */
export function makePlan(mode: TransitionMode, xf: number, dur: number, A: TrackInfo | undefined, B: TrackInfo | undefined, view: View, o: MixOptions): Plan | null {
  if (mode === 'off' || !dur) return null;
  const crossfade = (len: number, reason: string, fallbackFrom?: TransitionKind): Plan => {
    const L = clamp(len, 1.5, Math.max(1.5, dur * 0.25));
    return { kind: 'crossfade', startAt: Math.max(0, dur - L - 0.4), length: L, bStart: 0, reason, fallbackFrom };
  };
  if (mode === 'crossfade') return crossfade(xf, `${fmt(xf)}s equal-power fade`);

  // Smart Mix: leave this song at the end of its best part and enter the next one at the start of its own.
  if (view !== 'audio') return crossfade(xf, 'Smart Mix times its fades from the original recording, so video and Sing mode crossfade at the end', 'smartmix');
  if (o.fadeOnly) return crossfade(xf, o.fadeOnly, 'smartmix');
  const L = clamp(xf, 2, 12);
  // A song the listener moved on in by hand plays to its real end, long outro included.
  const a = o.playOut ? { start: 0, end: dur - 0.4, from: 'whole' as const } : highlight(dur, o.pct, A?.lyrics);
  const b = o.nextDur ? highlight(o.nextDur, o.pct, B?.lyrics) : null;
  const end = Math.min(a.end, dur - 0.4);
  // However a song was arrived at, at least twenty seconds of it are heard before it is mixed out.
  const startAt = clamp(end - L, Math.min(o.entered + 20, dur - L - 0.4), Math.max(0, dur - L - 0.4));
  const leave = o.playOut ? 'plays to the end' : a.from === 'whole' ? 'whole song' : a.from === 'hook' ? 'best part, around the hook' : a.from === 'lyrics' ? 'best part, by its lyrics' : 'best part, by length';
  const enter = !b ? 'from the top' : b.start > 0 ? `at ${clock(b.start)}` : 'from the top';
  // Beatmatch: when the two tempos are within 8% of each other, the next song is brought in at this one's tempo.
  let match: Plan['match'];
  if (o.beatmatch && A?.bpm && B?.bpm) {
    const m = tempoMatch(foldBpm(A.bpm), foldBpm(B.bpm));
    if (Math.abs(m.ratio - 1) <= 0.08 && Math.abs(m.ratio - 1) > 0.004) match = { rate: m.ratio, from: foldBpm(A.bpm), to: foldBpm(B.bpm) };
  }
  return {
    kind: 'smartmix',
    startAt,
    length: Math.min(L, Math.max(1.5, dur - startAt - 0.4)),
    bStart: b?.start ?? 0,
    reason: `Leaves at ${clock(startAt + L)} (${leave}) · next song enters ${enter}${match ? ` · beatmatched ${fmt(match.to)} → ${fmt(match.from)} BPM` : ''}${!A || !B ? ' · reading lyrics…' : ''}`,
    match,
    window: { start: Math.min(a.start, o.entered), end: startAt + L },
  };
}

const PREP = 14;
const onPhone = () => window.matchMedia('(pointer: coarse)').matches;
const VOLUME_KEY = 'verse.volume';
const VIBES_KEY = 'verse.vibes';
const SESSION_KEY = 'plee.session';
/** The one-tap versions of a song: the speed each plays at (the pitch follows it, as on a record) and how much room it is given. */
export type RemixKind = 'normal' | 'slowed' | 'nightcore' | 'daycore' | 'spedup' | 'lofi' | 'vaporwave' | 'party' | 'hall' | 'underwater' | 'radio' | '8d' | 'reverb' | 'spatial';
/** What each is made of: a speed, how much room, whether the pitch follows the speed (as on a record), and a character of its own (see Flavor in lib/yt). */
const REMIX: Record<RemixKind, { speed: number; reverb: number; vinyl?: boolean; flavor?: Flavor }> = {
  normal: { speed: 1, reverb: 0 },
  slowed: { speed: 0.8, reverb: 0.5, vinyl: true },
  nightcore: { speed: 1.25, reverb: 0, vinyl: true },
  daycore: { speed: 0.88, reverb: 0, vinyl: true },
  spedup: { speed: 1.12, reverb: 0, vinyl: true },
  lofi: { speed: 0.92, reverb: 0.15, vinyl: true, flavor: 'lofi' },
  vaporwave: { speed: 0.72, reverb: 0.4, vinyl: true, flavor: 'vaporwave' },
  party: { speed: 1, reverb: 0.1, flavor: 'party' },
  hall: { speed: 1, reverb: 0.75, flavor: 'hall' },
  underwater: { speed: 1, reverb: 0.35, flavor: 'underwater' },
  radio: { speed: 1, reverb: 0, flavor: 'radio' },
  '8d': { speed: 1, reverb: 0.3, flavor: '8d' },
  reverb: { speed: 1, reverb: 0.5 },
  spatial: { speed: 1, reverb: 0.2, flavor: 'spatial' },
};
const FLAVORS: Flavor[] = ['lofi', 'vaporwave', 'party', 'hall', 'underwater', 'radio', '8d', 'spatial'];
/** A sound mod of the listener's own making: a speed, whether the pitch follows it (as on a record), and how much room. */
export interface CustomMod {
  speed: number;
  vinyl: boolean;
  reverb: number;
}

interface Primed {
  ok: boolean;
  variant: Variant | null;
}

interface Running {
  alive: boolean;
  flipped: boolean;
  out: Deck;
  /** The incoming deck, once it has been asked to play (it is silent until the hand-over begins). */
  inn?: Deck;
}

class Engine {
  private decks: Deck[] = [];
  private active = 0;
  private subs = new Set<() => void>();
  private plan: Plan | null = null;
  private planKey = '';
  private frozenKey = '';
  private primed: Promise<Primed> | null = null;
  private trans: Running | null = null;
  private loadSeq = 0;
  /** Where the playing track was entered (0 unless it was mixed in or skipped to in a Smart Mix). */
  private enteredAt = 0;
  private playOut = false;
  private loopTimer = 0;
  private scratching = false;
  private rerouting = false;
  private duckV = 1;
  private braking = false;
  /** A song whose hand-over to the next one couldn't be started: it plays to its end instead. */
  private noBlend = '';
  private idleSince = 0;
  /** The load that has actually been handed to a player (looking a song up can take a while before that). */
  private issued = -1;
  private lastReroute = 0;
  private sleepFadeLen = 60;
  private matchSeq = 0;
  private pending: (() => void) | null = null;
  private override = new Map<string, string>();
  private tried = new Map<string, Set<string>>();
  private variants = new Map<string, Promise<Variant>>();
  private errorStreak = 0;
  private original: Track[] | null = null;
  private extending = false;
  private infoVersion = 0;
  /** Called whenever a new track starts (used for listening history). */
  onTrackStart: ((t: Track) => void) | null = null;
  /** With repeat-one on, stop at the end of each playing instead of starting again (see lib/more). */
  pauseOnRepeat = false;

  private state: EngineState = {
    ready: false,
    queue: [],
    index: 0,
    current: null,
    playing: false,
    buffering: false,
    duration: 0,
    volume: clamp(Number(localStorage.getItem(VOLUME_KEY) ?? 1) || 0, 0, 1),
    shuffle: false,
    repeat: 'off',
    view: 'audio',
    variant: null,
    plan: null,
    transition: null,
    ordering: false,
    djLoop: null,
    djFilter: 0,
    djFx: { ...NO_EFFECTS },
    fxOk: false,
    djStems: { vocals: true, drums: true, bass: true, melody: true },
    djPitch: 0,
    djReverb: 0,
    djVinyl: false,
    djFlavor: '',
    djChill: false,
    djPan: false,
    bypass: false,
    djTrim: 0,
    matching: 1,
    quality: null,
    sleep: null,
    sleepFading: false,
    toolsPaused: false,
    blocked: false,
    error: null,
    active: 0,
  };

  /* ------------------------------ plumbing ------------------------------ */

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  };
  getState = () => this.state;

  private patch(p: Partial<EngineState>) {
    const before = this.state;
    this.state = { ...this.state, ...p };
    if (this.state.current !== before.current || this.state.playing !== before.playing) this.syncMediaSession(this.state.current !== before.current);
    this.subs.forEach((fn) => fn());
  }

  /**
   * Lock-screen and notification controls. They apply to tracks that play as audio files (Audiomack, and files
   * on this device), which also keep playing when the browser is in the background.
   * YouTube's player runs its own.
   */
  private syncMediaSession(trackChanged: boolean) {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const t = this.state.current;
    try {
      if (trackChanged) {
        // Several sizes of the cover, so the lock screen, the notification and a watch each pick the one that fits.
        const art = t?.thumb && /^https:/.test(t.thumb) ? [96, 192, 512].map((n) => ({ src: sizedThumb(t.thumb, n), sizes: `${n}x${n}` })) : [];
        ms.metadata = t ? new MediaMetadata({ title: t.title, artist: t.artist, album: t.album?.name || '', artwork: art }) : null;
      }
      ms.playbackState = !t ? 'none' : this.state.playing ? 'playing' : 'paused';
    } catch {
      /* older browsers */
    }
    this.syncPosition();
  }

  /** Tell the lock screen where the song is, so its progress bar is right and can be dragged. */
  private syncPosition() {
    const ms = navigator.mediaSession;
    if (!ms?.setPositionState || !this.decks.length || !this.state.current) return;
    const duration = this.state.duration;
    try {
      if (!(duration > 0) || !Number.isFinite(duration)) return ms.setPositionState();
      ms.setPositionState({ duration, position: clamp(this.now(), 0, duration), playbackRate: this.state.playing ? this.deck.rate || 1 : 1 });
    } catch {
      /* a position the browser won't take: leave the last one */
    }
  }

  /** Lock-screen, notification, headset and keyboard media keys. */
  private bindMediaKeys() {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const on = (action: MediaSessionAction, fn: (d: MediaSessionActionDetails) => void) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* this browser doesn't offer that button */
      }
    };
    on('play', () => !this.state.playing && this.toggle());
    on('pause', () => this.pause());
    on('stop', () => this.pause());
    on('previoustrack', () => this.prev());
    on('nexttrack', () => this.next());
    on('seekto', (d) => typeof d.seekTime === 'number' && this.seek(d.seekTime));
    on('seekbackward', (d) => this.seek(Math.max(0, this.now() - (d.seekOffset || 10))));
    on('seekforward', (d) => this.seek(this.now() + (d.seekOffset || 10)));
  }

  private get deck(): Deck {
    return this.decks[this.active];
  }

  /** Hand the engine its player mounts: two decks, so one song can be brought in while the other goes out. */
  attach(els: HTMLElement[]) {
    if (this.decks.length) return;
    this.decks = els.map((el) => new Deck(el));
    this.decks.forEach((d, i) => {
      d.onState = (s) => this.onDeckState(i, s);
      d.onError = () => void this.onDeckError(i);
      // A page's timers are slowed to once a second (or less) in the background; the playing file's own clock is not.
      d.onTime = () => {
        if (document.hidden && i === this.active) this.tick();
      };
      d.setMaster(this.curve(this.state.volume));
    });
    // The app's own two players are given no YouTube player: they play files and SoundCloud's player.
    Promise.all(this.decks.map((d) => d.initPlain()))
      .then(() => {
        this.decks.forEach((d) => d.setMaster(this.curve(this.state.volume)));
        this.patch({ ready: true });
        this.pending?.();
        this.pending = null;
      })
      .catch((e: Error) => this.patch({ error: e.message, playing: false, buffering: false }));
    window.setInterval(() => this.tick(), 100);
    this.bindMediaKeys();
    document.addEventListener('visibilitychange', () => this.onVisibility());
    document.addEventListener('visibilitychange', () => document.hidden && this.saveSession());
    window.addEventListener('pagehide', () => this.saveSession());
    window.setInterval(() => this.state.playing && this.saveSession(), 15000);
    this.restoreSession();
    onInfo(() => this.infoVersion++);
    // The sound tools were removed: whatever they had saved (Chill, 8D, pitch, reverb) is cleared, and songs play as they are.
    try {
      // With "Stay" on, the version of the song (Slowed, Nightcore…) and the vocal remover come back as they were left.
      const kept = settings.get().soundStay ? JSON.parse(localStorage.getItem(VIBES_KEY) || 'null') : null;
      if (kept && typeof kept === 'object') {
        // A character that isn't one of the versions (from an older build): back at the original sound.
        const flavor: Flavor = FLAVORS.includes(kept.djFlavor) ? kept.djFlavor : '';
        const old = !!kept.djFlavor && !flavor;
        const reverb = !old && typeof kept.djReverb === 'number' ? clamp(kept.djReverb, 0, 1) : 0;
        const vinyl = !old && kept.djVinyl === true;
        if (old) settings.set({ speed: 1 });
        this.patch({ djVinyl: vinyl, djReverb: reverb, djFlavor: flavor, djPan: flavor === '8d' });
        setDjFlavor(flavor);
        setVinylMode(vinyl);
        setDjReverb(reverb * 0.7);
      } else {
        localStorage.removeItem(VIBES_KEY);
        // Without it, a version's speed isn't carried into the next visit without the rest of it.
        if (Object.values(REMIX).some((r) => r.speed !== 1 && r.speed === settings.get().speed)) settings.set({ speed: 1 });
      }
    } catch {
      /* private mode */
    }
    this.syncTone();
    settings.subscribe(() => {
      this.infoVersion++;
      this.syncTone();
        // A new playback speed applies to the song that is playing.
      if (!this.scratching && !this.braking && !this.trans && this.state.matching === 1 && this.decks.length && Math.abs(this.deck.rate - this.speed) > 0.001) this.deck.setRate(this.speed);
    });
  }

  now(): number {
    // A session picked up from last time shows where it stopped, until it is played.
    if (this.resumeAt && this.decks.length && !this.deck.videoId) return this.resumeAt;
    return this.decks.length ? this.deck.time() : 0;
  }

  /* ---- Picking up where the listener left off ----
     What is playing (the queue around it, which song, and how far in) is written down every quarter of a minute and
     whenever the app is put away or closed. The next time the app is opened it is all there again, paused at that
     place: pressing play carries on. */
  private resumeAt = 0;
  private saveSession() {
    const { queue, index, current } = this.state;
    if (!current || settings.get().incognito) return;
    const from = Math.max(0, index - 20);
    const slim = (t: Track) => ({ videoId: t.videoId, title: t.title, artist: t.artist, album: t.album ? { name: t.album.name } : null, thumb: t.thumb, duration: t.duration || 0, url: t.url });
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ q: queue.slice(from, from + 120).map(slim), i: index - from, t: Math.floor(this.now()), at: Date.now() }));
    } catch {
      /* storage is full or blocked: nothing is kept this time */
    }
  }
  private restoreSession() {
    if (this.state.current) return;
    try {
      const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      const queue = (Array.isArray(raw?.q) ? raw.q : []).filter((t: Track) => t && typeof t.videoId === 'string' && typeof t.title === 'string') as Track[];
      const index = Number(raw?.i);
      const current = queue[index];
      if (!current) return;
      this.resumeAt = Math.max(0, Number(raw.t) || 0);
      this.patch({ queue, index, current, duration: current.duration || 0, playing: false, buffering: false });
    } catch {
      /* nothing kept, or it can't be read */
    }
  }

  /** The current track with the best duration we know (catalogue shelves often omit it). */
  lookupTrack(): Track | null {
    const c = this.state.current;
    if (!c) return null;
    return { ...c, duration: c.duration || Math.round(this.state.duration) || 0 };
  }

  /* ------------------------------- queue ------------------------------- */

  /**
   * Play these tracks. `view` opens them in that view (music videos are played with "video"); the view the
   * listener had is put back the next time something is played without one.
   */
  playQueue(tracks: Track[], index = 0, view?: View) {
    const list = tracks.filter((t) => t && t.videoId);
    if (!list.length) return;
    if (view && view !== this.state.view) {
      this.viewBefore ??= this.state.view;
      this.patch({ view });
    } else if (!view && this.viewBefore) {
      if (this.viewBefore !== this.state.view) this.patch({ view: this.viewBefore });
      this.viewBefore = null;
    }
    let i = clamp(index, 0, list.length - 1);
    let queue = list;
    this.original = null;
    if (this.state.shuffle) {
      this.original = list;
      queue = [list[i], ...shuffled(list.filter((_, k) => k !== i))];
      i = 0;
    }
    this.patch({ queue, index: i });
    void this.loadCurrent();
  }

  playTrack(track: Track) {
    this.playQueue([track], 0);
  }

  jumpTo(index: number) {
    if (index < 0 || index >= this.state.queue.length) return;
    this.patch({ index });
    void this.loadCurrent();
  }

  addNext(track: Track) {
    if (!this.state.current) return this.playTrack(track);
    const q = this.state.queue.filter((t, i) => i === this.state.index || t.videoId !== track.videoId);
    const at = q.findIndex((t) => t.videoId === this.state.current!.videoId);
    q.splice(at + 1, 0, track);
    this.patch({ queue: q, index: at });
    toast(`Playing “${track.title}” next`, 'ok');
  }

  addToQueue(tracks: Track[]) {
    if (!tracks.length) return;
    if (!this.state.current) return this.playQueue(tracks, 0);
    const have = new Set(this.state.queue.map((t) => t.videoId));
    const fresh = tracks.filter((t) => !have.has(t.videoId));
    this.patch({ queue: [...this.state.queue, ...fresh] });
    toast(fresh.length ? `Added ${fresh.length === 1 ? `“${fresh[0].title}”` : `${fresh.length} songs`} to the queue` : 'Already in the queue', 'ok');
  }

  removeAt(index: number) {
    if (index === this.state.index) return;
    const queue = this.state.queue.filter((_, i) => i !== index);
    this.patch({ queue, index: index < this.state.index ? this.state.index - 1 : this.state.index });
  }

  toggleShuffle() {
    const s = this.state;
    if (!s.shuffle) {
      this.original = s.queue;
      const rest = shuffled(s.queue.filter((_, i) => i !== s.index));
      this.patch({ shuffle: true, queue: s.current ? [s.current, ...rest] : rest, index: 0 });
    } else {
      const queue = this.original && this.original.length >= s.queue.length ? this.original : s.queue;
      const index = Math.max(0, queue.findIndex((t) => t.videoId === s.current?.videoId));
      this.original = null;
      this.patch({ shuffle: false, queue, index });
    }
  }

  cycleRepeat() {
    const order: EngineState['repeat'][] = ['off', 'all', 'one'];
    this.patch({ repeat: order[(order.indexOf(this.state.repeat) + 1) % 3] });
  }

  private nextIndex(): number {
    const { index, queue, repeat } = this.state;
    if (index + 1 < queue.length) return index + 1;
    return repeat === 'all' && queue.length > 1 ? 0 : -1;
  }

  peekNext(): Track | null {
    const i = this.nextIndex();
    return i < 0 ? null : this.state.queue[i];
  }

  /* ------------------------------ transport ------------------------------ */

  /**
   * Which kind of player a track will use: Audiomack songs are audio files, SoundCloud songs play in SoundCloud's player. A Spotube
   * song (or one saved from a source that is gone) plays from whichever source has the recording; until that is known it is taken for a file.
   */
  private kindFor(id: string) {
    const o = this.override.get(id) || (needsStream(id) ? knownStream(id) : null);
    return o ? kindOf(o) : needsStream(id) ? 'audio' : kindOf(id);
  }

  private async resolveVariant(track: Track): Promise<Variant> {
    // Spotube's songs, and songs saved from a source the app no longer has, are played from the same recording on Audiomack.
    if (onDevice(track.videoId)) this.override.delete(track.videoId); // the copy on this device is played instead
    const needs = needsStream(track.videoId);
    let missing = false;
    if (needs && !this.override.has(track.videoId)) {
      const stream = await findStream(track).catch(() => null);
      if (stream) this.override.set(track.videoId, stream.id);
      else missing = true;
    }
    // Out of sight, a phone won't let SoundCloud's player start a new track, and the queue would stop there. When
    // Audiomack has the same recording, that is played instead (a file can be started from the background).
    if (document.hidden && !needs && kindOf(track.videoId) !== 'audio' && !this.override.has(track.videoId)) {
      const stream = await findStream(track).catch(() => null);
      if (stream) {
        this.override.set(track.videoId, stream.id);
        return { kind: 'original', videoId: stream.id, note: `Played from ${stream.source}: ${kindOf(track.videoId) === 'yt' ? 'YouTube' : 'SoundCloud'}’s player can’t be started while the app is out of sight.` };
      }
    }
    const base = this.override.get(track.videoId) || track.videoId;
    if (missing) throw new Error(isGoPlus(track.videoId) ? 'SoundCloud keeps this track for SoundCloud Go+ and gives everyone else a 30-second sample; no copy of it was found on Audiomack to play instead.' : 'No copy of this song was found on Audiomack, which is where songs from other places are played from.');
    return { kind: 'original', videoId: base };
  }

  /** Load the song the queue points at, from `at` seconds. `fresh` is false when the same song is only being loaded again. */
  private async loadCurrent(at = 0, fresh = at === 0) {
    const track = this.state.queue[this.state.index];
    if (!track) return;
    const seq = ++this.loadSeq;
    this.resumeAt = 0;
    this.abortTransition();
    this.stopLoop();
    this.matchSeq++;
    this.noBlend = '';
    this.idleSince = 0;
    this.enteredAt = fresh ? at : 0;
    this.playOut = false;
    this.plan = null;
    this.planKey = '';
    this.frozenKey = '';
    this.primed = null;
    this.patch({ current: track, playing: true, buffering: true, duration: track.duration || 0, plan: null, transition: null, matching: 1, quality: null, error: null, blocked: false, variant: null });
    const go = async () => {
      let variant: Variant;
      try {
        variant = await this.resolveVariant(track);
      } catch (err) {
        if (seq === this.loadSeq) this.unplayable(track, (err as Error).message);
        return;
      }
      if (seq !== this.loadSeq) return;
      const d = this.deck;
      this.decks.forEach((x) => x !== d && x.videoId && x.stop());
      d.setRate(this.speed);
      d.setGain(1);
      d.load(variant.videoId, at);
      this.patch({ variant });
      this.issued = seq;
      this.watchForBlock(d);
    };
    // Until the players are ready the load waits its turn.
    if (this.state.ready) void go();
    else
      this.pending = () => {
        void go();
      };
    if (fresh) this.onTrackStart?.(track);
    this.warm();
    void this.maybeExtend();
  }

  /** A browser may refuse to start sound without a touch: if the player hasn't started after a few seconds, say so and wait for one. */
  private watchForBlock(d: Deck) {
    const seq = this.loadSeq;
    window.setTimeout(
      () => {
        if (seq === this.loadSeq && this.deck === d && this.state.playing && (d.state === YT_STATE.UNSTARTED || d.state === YT_STATE.CUED)) this.patch({ blocked: true, playing: false, buffering: false });
      },
      isEmbed(d.kind) || d.kind === 'yt' ? 9000 : 5000,
    );
  }

  toggle() {
    if (!this.state.current || !this.decks.length) return;
    const d = this.deck;
    if (this.state.error || !d.videoId) return void this.loadCurrent(this.resumeAt, true);
    if (this.state.blocked) {
      d.play();
      this.watchForBlock(d);
      return this.patch({ blocked: false, playing: true });
    }
    if (this.state.playing) {
      this.abortTransition();
      this.deck.pause();
      this.patch({ playing: false, buffering: false });
    } else {
      d.play();
      this.patch({ playing: true });
    }
  }

  pause() {
    if (this.state.playing) this.toggle();
  }

  /** On to the next song. `auto` is true when the song ended by itself (then the end of the queue is no news). */
  next(auto = false) {
    const i = this.nextIndex();
    if (i < 0) {
      // The only song in the queue, with repeat on: "next" is that song again, from its start.
      if (this.state.repeat !== 'off' && this.state.queue.length === 1 && this.decks.length) {
        this.deck.seek(0);
        if (!this.state.playing) this.deck.play();
        return;
      }
      if (auto) this.patch({ playing: false, buffering: false });
      else toast('That’s the end of the queue');
      return;
    }
    this.patch({ index: i });
    const to = this.state.queue[i];
    const s = settings.get();
    // Skipped by hand with Smart Mix on: the next song comes in at its highlight.
    const at = !auto && s.transition === 'smartmix' && this.state.view === 'audio' && to?.duration ? highlight(to.duration, s.mixLength, peekInfo(to.videoId)?.lyrics).start : 0;
    void this.loadCurrent(at, true);
  }

  prev() {
    if (!this.state.current) return;
    if (this.now() > 3 || this.state.index === 0) return this.seek(0);
    this.patch({ index: this.state.index - 1 });
    void this.loadCurrent();
  }

  seek(t: number) {
    if (!this.state.current || !this.decks.length) return;
    // Nothing is loaded yet (a session picked up from last time): the place to start from is moved instead.
    if (!this.deck.videoId) {
      this.resumeAt = clamp(t, 0, Math.max(0, (this.state.duration || t) - 0.5));
      return this.patch({});
    }
    this.abortTransition();
    this.stopLoop();
    const st = settings.get();
    if (st.transition === 'smartmix' && this.state.view === 'audio') {
      // Moved to within twenty seconds of where the mix would begin: the song is left to play out instead.
      const dur = this.state.duration || this.deck.duration();
      const mixAt = this.plan?.kind === 'smartmix' ? this.plan.startAt : dur ? highlight(dur, st.mixLength, peekInfo(this.state.current.videoId)?.lyrics).end - clamp(st.crossfadeSec, 2, 12) : Infinity;
      if (t > mixAt - 20) this.playOut = true;
    }
    this.deck.seek(clamp(t, 0, Math.max(0, (this.state.duration || t) - 0.5)));
    window.setTimeout(() => this.syncPosition(), 60);
  }

  /** How the volume slider's position becomes loudness: as it is, unless something (the Exponential Volume extension) says otherwise. */
  private curve: (v: number) => number = (v) => v;
  setVolumeCurve(fn: ((v: number) => number) | null) {
    this.curve = fn || ((v) => v);
    this.decks.forEach((d) => d.setMaster(this.curve(this.state.volume)));
  }

  setVolume(v: number) {
    const vol = clamp(v, 0, 1);
    this.decks.forEach((d) => d.setMaster(this.curve(vol)));
    // Written down once the slider has come to rest, not at every step of the drag.
    clearTimeout(this.volumeSave);
    this.volumeSave = window.setTimeout(() => {
      try {
        localStorage.setItem(VOLUME_KEY, String(this.state.volume));
      } catch {
        /* private mode */
      }
    }, 300);
    if (vol !== this.state.volume) this.patch({ volume: vol });
  }

  private hiddenAt = 0;
  private stalled = 0;
  private leavePauseSeen = false;
  /** A pause nobody here asked for. On a phone, the first one just after the page is put away is the phone's doing: the song is picked up again on return. */
  private onForeignPause(d: Deck) {
    if (d !== this.deck || d.state !== YT_STATE.PAUSED || !this.state.playing || this.trans) return;
    if (!(d.kind !== 'audio' && onPhone() && document.hidden && !this.leavePauseSeen && performance.now() - this.hiddenAt < 6000)) return this.patch({ playing: false, buffering: false });
    this.leavePauseSeen = true;
    this.stalled = Date.now();
    void this.carryOn(d);
  }
  /**
   * The app was left and the phone stopped another service's player (SoundCloud's): a page isn't allowed to
   * keep those going out of sight. Where Audiomack has the same recording, the song carries on from there, from the
   * place it had reached: a file can be played with the app in the background. Where it hasn't, the song waits, and
   * goes on when the app is come back to (see onVisibility). Either way nothing is reported as an error.
   */
  private async carryOn(d: Deck) {
    const track = this.state.current;
    if (!track || d.kind === 'audio' || this.state.view === 'video') return;
    const seq = this.loadSeq;
    const at = d.time();
    const stream = await findStream(track).catch(() => null);
    if (!stream || kindOf(stream.id) !== 'audio' || seq !== this.loadSeq || d !== this.deck || !document.hidden || !this.state.playing || d.state === YT_STATE.PLAYING) return;
    this.override.set(track.videoId, stream.id);
    this.stalled = 0;
    d.load(stream.id, Math.max(0, at - 0.3));
    this.patch({ buffering: true, variant: { kind: 'original', videoId: stream.id, note: `Carried on from ${stream.source}: ${d.kind === 'yt' ? 'YouTube' : 'SoundCloud'}’s player stops when the app is left.` } });
  }

  private onVisibility() {
    if (document.hidden) {
      this.hiddenAt = performance.now();
      this.leavePauseSeen = false;
      return;
    }
    const d = this.deck;
    const away = this.stalled ? Date.now() - this.stalled : 0;
    this.stalled = 0;
    if (!this.state.playing || !d || d.state !== YT_STATE.PAUSED || this.trans) return;
    // Away for more than a quarter of an hour: the song stays paused.
    if (away > 900 * 1000) return this.patch({ playing: false, buffering: false });
    if (away) this.backgroundTip();
    d.play();
    window.setTimeout(() => {
      if (this.deck === d && this.state.playing && d.state === YT_STATE.PAUSED && !this.trans) this.patch({ playing: false, buffering: false });
    }, 1800);
  }

  private backgroundTip() {
    try {
      const shown = Number(localStorage.getItem('verse.bgTip') || 0);
      if (shown >= 3) return;
      localStorage.setItem('verse.bgTip', String(shown + 1));
    } catch {
      return;
    }
    toast('Your phone paused the music when you left the browser. To keep listening outside it, press play on the lock screen or in the notification shade.', 'info', 9000);
  }

  private onDeckState(i: number, state: number) {
    const d = this.decks[i];
    if (i !== this.active || d.priming) return;
    if (state === YT_STATE.PLAYING) {
      this.errorStreak = 0;
      this.stalled = 0;
      this.patch({ playing: true, buffering: false, blocked: false, duration: d.duration() || this.state.duration, quality: d.quality });
    } else if (state === YT_STATE.BUFFERING) this.patch({ buffering: true });
    else if (state === YT_STATE.PAUSED) {
      if (!this.trans && this.state.playing) window.setTimeout(() => this.onForeignPause(d), 350);
    } else if (state === YT_STATE.ENDED) {
      if (this.trans) return;
      if (this.state.sleep === 'track') {
        this.patch({ sleep: null, playing: false, buffering: false });
        toast('Sleep timer: stopped at the end of the song', 'ok');
      } else if (this.state.repeat === 'one' || (this.state.repeat === 'all' && this.state.queue.length === 1)) {
        // Repeat one; or repeat all with a single song in the queue, which comes to the same thing.
        d.seek(0);
        // "Pause on repeat": the song is put back at its start and waits there.
        if (this.pauseOnRepeat) {
          d.pause();
          this.patch({ playing: false, buffering: false });
        } else d.play();
      } else this.next(true);
    }
  }

  private async onDeckError(i: number) {
    const d = this.decks[i];
    if (i !== this.active || d.priming) return; // a failed pre-load simply means no blend; the track is retried when its turn comes
    const track = this.state.current;
    if (!track) return;
    const seq = this.loadSeq;
    const tried = this.tried.get(track.videoId) || new Set<string>([track.videoId]);
    this.tried.set(track.videoId, tried);
    if (d.videoId) tried.add(d.videoId);
    // A song that is played from somewhere else (a Spotube song, or one saved from a source that is gone):
    // when the place it was found won't play it, the next place that has the same recording is tried.
    // The same goes for a song YouTube's or SoundCloud's own player refuses (many aren't allowed outside youtube.com).
    if ((needsStream(track.videoId) || kindOf(track.videoId) !== 'audio') && tried.size < 7) {
      const other = await nextStream(track, tried).catch(() => null);
      if (seq !== this.loadSeq) return;
      if (other) {
        tried.add(other.id);
        this.override.set(track.videoId, other.id);
        d.load(other.id, 0);
        return this.patch({ variant: { kind: 'original', videoId: other.id, note: `The first copy of this song wouldn’t play, so this is the same recording from ${other.source}.` } });
      }
    }
    if (seq !== this.loadSeq) return;
    this.errorStreak++;
    if (this.errorStreak >= 3 || this.nextIndex() < 0) {
      return this.patch({
        playing: false,
        buffering: false,
        error: d.lastError || (d.kind === 'yt' ? 'YouTube wouldn’t play this song here. Its owner may not allow it outside youtube.com, or YouTube may be asking this device to sign in.' : `${sourceName(d.videoId || track.videoId)} couldn’t play this track.`),
      });
    }
    toast(`“${track.title}” can’t be played here — skipping`, 'error');
    this.next(true);
  }

  /**
   * SoundCloud gives some regions only a 30-second sample of a song it plays whole elsewhere. The same recording is
   * then looked for somewhere that has all of it, and played from there, from the start.
   */
  private async onSample(d: Deck) {
    const track = this.state.current;
    if (!track || d !== this.deck) return;
    const seq = this.loadSeq;
    const tried = this.tried.get(track.videoId) || new Set<string>([track.videoId]);
    this.tried.set(track.videoId, tried);
    if (d.videoId) tried.add(d.videoId);
    const other = await nextStream(track, tried).catch(() => null);
    if (seq !== this.loadSeq || d !== this.deck || this.trans) return;
    if (!other) return this.patch({ variant: { kind: 'original', videoId: d.videoId || track.videoId, note: 'SoundCloud only gives your region a 30-second sample of this song, and no other source has it in full.' } });
    tried.add(other.id);
    this.override.set(track.videoId, other.id);
    d.load(other.id, 0);
    this.patch({ variant: { kind: 'original', videoId: other.id, note: `SoundCloud only gives your region a 30-second sample of this song, so this is the whole recording from ${other.source}.` } });
  }

  /** A song that can't be played at all: skip it (up to five in a row), or stop and say why. */
  private unplayable(track: Track, message: string) {
    this.errorStreak++;
    if (this.errorStreak >= 5 || this.nextIndex() < 0) {
      // Whatever was playing before is stopped too: the screen now shows this song, and it isn't the one sounding.
      this.decks.forEach((d) => d.videoId && d.stop());
      return this.patch({ playing: false, buffering: false, error: message || 'This song can’t be played.' });
    }
    toast(`“${track.title}” can’t be played here — skipping`, 'error');
    this.next(true);
  }

  /* ----------------------------- transitions ----------------------------- */

  private warm() {
    const mode = settings.get().transition;
    const next = this.peekNext();
    // Where the next song's file is, is asked now rather than when it is due: it then starts without that wait.
    if (next && this.kindFor(next.videoId) === 'audio' && !needsStream(next.videoId)) void resolveMedia(next.videoId).catch(() => null);
    if (next && mode === 'smartmix') {
      void getInfo(next);
      // "High performance": learn the two songs after that as well, so a skip still lands on a planned mix.
      if (eff(settings.get()).automixPerf === 'high') for (const t of this.state.queue.slice(this.state.index + 2, this.state.index + 4)) void getInfo(t);
    }
    // Have the next file's address ready, so the hand-over is quick even when the app is in the background.
    if (next && !needsStream(next.videoId) && this.kindFor(next.videoId) === 'audio') void resolveMedia(next.videoId).catch(() => {});
    if (next && needsStream(next.videoId)) void findStream(next).then((st) => (st && kindOf(st.id) === 'audio' ? resolveMedia(st.id) : null)).catch(() => null);
  }

  private async maybeExtend() {
    const s = this.state;
    if (!settings.get().autoRadio || this.extending || !s.current || s.queue.length - s.index > 2 || s.queue.length > 400 || s.repeat !== 'off') return;
    const seed = s.current;
    if (!seed.title || isPodcast(seed.videoId)) return;
    this.extending = true;
    try {
      const r = await cat.next(seed);
      const have = new Set(this.state.queue.map((t) => t.videoId));
      const fresh = r.tracks.filter((t) => !have.has(t.videoId)).slice(0, 25);
      if (fresh.length) this.patch({ queue: [...this.state.queue, ...fresh] });
    } catch {
      /* radio is a nicety */
    } finally {
      this.extending = false;
    }
  }

  private get speed() {
    return this.state.bypass ? 1 : settings.get().speed || 1;
  }

  /** How far the playing song is turned down: loudness normalization, and the fade before the sleep timer stops. */
  private trimNow(cur: Track): number {
    const s = settings.get();
    let v = 1;
    if (s.normalize && !(s.normalizeOffSpeaker && onPhone() && !externalOutput)) {
      const info = peekInfo(cur.videoId);
      if (!info) void getInfo(cur);
      // The catalogue's figure is the change that brings a song to its reference loudness. A web page can
      // only turn things down, so songs are levelled to 6 dB above that reference and quiet ones are left alone.
      else if (typeof info.gain === 'number') v *= Math.min(1, 10 ** ((info.gain + 6) / 20));
    }
    const until = this.state.sleep;
    let fading = false;
    if (s.sleepFade && until && this.state.playing) {
      const left = typeof until === 'number' ? (until - Date.now()) / 1000 : this.state.duration ? this.state.duration - this.now() : 999;
      // The last minute (or all of it, if less than a minute was asked for) fades away. The curve is steeper than a
      // straight line because the ear hears level in ratios: this way it sounds like a steady turn of the knob.
      if (left < this.sleepFadeLen) {
        fading = true;
        v *= Math.pow(clamp(left / this.sleepFadeLen, 0, 1), 1.7);
      }
    }
    if (fading !== this.state.sleepFading) this.patch({ sleepFading: fading });
    return v;
  }

  /** What the active player has loaded (null before the players exist). */
  stats() {
    return this.decks.length ? this.deck.stats() : null;
  }

  /** Stop after `minutes`, at the end of this song ('track'), or cancel (null). */
  setSleep(v: number | 'track' | null) {
    // The fade takes the last 60 seconds, or everything that is left when that is less.
    const left = v === 'track' ? Math.max(1, (this.state.duration || 0) - this.now()) : typeof v === 'number' ? v * 60 : 60;
    this.sleepFadeLen = Math.min(60, left);
    this.patch({ sleep: typeof v === 'number' ? Date.now() + v * 60000 : v });
  }

  private tick() {
    const cur = this.state.current;
    if (!cur || !this.decks.length) return;
    if (typeof this.state.sleep === 'number' && Date.now() >= this.state.sleep) {
      this.patch({ sleep: null });
      if (this.state.playing) {
        this.pause();
        toast('Sleep timer: playback stopped', 'ok');
      }
      return;
    }
    const d = this.deck;
    if (!d.ready) return;
    d.setTrim(this.trimNow(cur) * this.duckV);
    const fxOk = d.canProcess();
    if (fxOk !== this.state.fxOk) this.patch({ fxOk });
    const toolsPaused = soundToolsBlocked() && soundToolsOn();
    if (toolsPaused !== this.state.toolsPaused) this.patch({ toolsPaused });
    if (++this.ticks % 10 === 0) this.syncPosition();
    // Nothing has started although the song is meant to be playing (a phone that wants a tap first, say):
    // after six seconds the play button is shown rather than a song that isn't sounding.
    if (this.state.playing && !this.trans && this.issued === this.loadSeq && (d.state === YT_STATE.UNSTARTED || d.state === YT_STATE.CUED)) {
      if (!this.idleSince) this.idleSince = performance.now();
      else if (performance.now() - this.idleSince > (isEmbed(d.kind) ? 10000 : 6000)) {
        this.idleSince = 0;
        this.patch({ blocked: true, playing: false, buffering: false });
      }
    } else this.idleSince = 0;
    // A file on the wrong path: a sound tool was switched on (so it moves to Web Audio), or Web Audio has stopped
    // on this device (so it moves back to plain playback and the music carries on).
    if (this.state.playing && d.state === YT_STATE.PLAYING && d.misrouted()) this.reroute();
    const dur = d.duration();
    // SoundCloud's player reporting about half a minute for a song known to be longer: it is only giving a sample.
    if (d.kind === 'sc' && d.state === YT_STATE.PLAYING && !this.trans && dur > 5 && dur < 32 && d.videoId && this.sampleSeen !== d.videoId) {
      const real = cur.duration || knownLength(cur.videoId);
      if (real > 45 || (!real && dur > 29 && dur < 31)) {
        this.sampleSeen = d.videoId;
        void this.onSample(d);
      }
    }
    if (dur && d.state === YT_STATE.PLAYING && Math.abs(dur - this.state.duration) > 0.5) this.patch({ duration: dur });
    // Outside a mix the playing song is always at full level. If a fade was interrupted and left it down
    // (a run of quick seeks can do that), it is put back within half a second rather than playing on in silence.
    if (!this.trans && !this.braking && !this.scratching && d.gain < 1 && d.state === YT_STATE.PLAYING) {
      if (++this.lowTicks >= 5) {
        this.lowTicks = 0;
        d.setGain(1);
      }
    } else this.lowTicks = 0;
    if (!this.state.playing || this.trans || d.state !== YT_STATE.PLAYING) return;
    const s = settings.get();
    const next = this.peekNext();
    // Playing in the background on a phone. Files carry on being mixed there: Smart Mix and crossfades work with the
    // screen off or the browser put away. YouTube's and SoundCloud's players can't be started from the background,
    // so songs either side of one of those follow one another with no blend until the app is open again.
    if (document.hidden && onPhone() && !(d.kind === 'audio' && next && this.kindFor(next.videoId) === 'audio')) {
      if (this.plan || this.state.plan) {
        this.plan = null;
        this.planKey = '';
        this.frozenKey = '';
        this.primed = null;
        this.patch({ plan: null });
      }
      return;
    }


    // Spotify's player has no volume to fade, so songs either side of it simply follow one another.
    const cutOnly = !!next && (d.kind === 'sp' || this.kindFor(next.videoId) === 'sp');
    // Crossfade at 0 seconds is gapless: the next song starts as this one ends. A song that is to be the last one doesn't blend either.
    const gapless = s.transition === 'crossfade' && s.crossfadeSec < 0.5;
    if (s.transition === 'off' || gapless || this.state.sleep === 'track' || this.noBlend === cur.videoId || !next || this.state.repeat === 'one' || dur < 30 || cutOnly) {
      if (this.plan || this.state.plan) {
        this.plan = null;
        this.planKey = '';
        this.patch({ plan: null });
      }
      return;
    }
    if (s.transition !== 'crossfade') {
      void getInfo({ ...cur, duration: cur.duration || Math.round(dur) });
      void getInfo(next);
    }

    // Once decks are loaded for a plan it is locked, unless the next track or the mode changes.
    const lock = [next.videoId, s.transition, s.crossfadeSec, s.mixLength, s.mixBeatmatch, this.playOut, this.state.view].join('|');
    if (this.frozenKey && this.frozenKey !== lock) {
      this.frozenKey = '';
      this.primed = null;
      this.planKey = '';
    }
    const key = [cur.videoId, lock, this.infoVersion, Math.round(dur)].join('|');
    if (key !== this.planKey && !this.frozenKey) {
      this.planKey = key;
      const sc = d.kind === 'sc' || this.kindFor(next.videoId) === 'sc';
      // Podcast episodes are played back to back, whole: nothing is mixed into or out of one.
      this.plan = isPodcast(cur.videoId) || isPodcast(next.videoId) ? null : makePlan(s.transition, s.crossfadeSec, dur, peekInfo(cur.videoId), peekInfo(next.videoId), this.state.view, {
        pct: s.mixLength,
        nextDur: next.duration || 0,
        entered: this.enteredAt,
        playOut: this.playOut,
        // Only files can be played at any speed; YouTube's player moves in coarse steps.
        beatmatch: s.mixBeatmatch && d.kind === 'audio' && this.kindFor(next.videoId) === 'audio',
        fadeOnly: sc ? 'SoundCloud’s player is slow to start part-way through a song, so its tracks crossfade at the end' : undefined,
      });
      this.patch({ plan: this.plan });
    }
    const plan = this.plan;
    // A DJ loop holds the song where it is: nothing is lined up or mixed until it is let go.
    if (!plan || this.state.djLoop || this.scratching) return;
    const now = d.time();
    if (now >= plan.startAt - PREP && !this.primed) {
      this.frozenKey = lock;
      this.primed = this.prepare(plan, next);
    }
    if (now >= plan.startAt - 0.35 && dur - now > 1.2 && this.primed) void this.runTransition(plan, next, now > plan.startAt + 1.5);
  }

  /** Load the next track silently, ahead of time, at the point where it will come in. */
  private async prepare(plan: Plan, next: Track): Promise<Primed> {
    const seq = this.loadSeq;
    const idle = this.decks[1 - this.active];
    try {
      const variant = await this.resolveVariant(next);
      if (seq !== this.loadSeq) return { ok: false, variant };
      await idle.prime(variant.videoId, plan.bStart);
      return { ok: seq === this.loadSeq, variant };
    } catch {
      return { ok: false, variant: null };
    }
  }

  private abortTransition() {
    const tr = this.trans;
    if (!tr) return;
    tr.alive = false;
    this.trans = null;
    this.decks.forEach((d) => d.setBass(0));
    if (!tr.flipped) {
      // Still on the outgoing track. If the next one had been started ahead of the hand-over, it is put away again.
      tr.inn?.stop();
      return;
    }
    tr.out.stop();
    this.deck.setGain(1);
    this.deck.setRate(this.speed);
    this.matchSeq++;
    this.patch({ transition: null, matching: 1 });
  }

  private ramp(tr: Running, seconds: number, fn: (p: number) => void): Promise<boolean> {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const id = window.setInterval(() => {
        if (!tr.alive) {
          clearInterval(id);
          return resolve(false);
        }
        const p = Math.min(1, (performance.now() - t0) / (seconds * 1000));
        fn(p);
        if (p >= 1) {
          clearInterval(id);
          resolve(true);
        }
      }, 50);
    });
  }

  private async runTransition(plan: Plan, next: Track, late: boolean) {
    if (this.trans || !this.primed) return;
    const out = this.deck;
    const inn = this.decks[1 - this.active];
    const tr: Running = { alive: true, flipped: false, out };
    this.trans = tr;
    const seq = this.loadSeq;

    const primed = await Promise.race([this.primed, sleep(5000).then(() => null)]);
    if (!tr.alive || seq !== this.loadSeq) return;
    if (!primed?.ok) {
      // The next track is not ready: let this one finish and cut over normally.
      this.trans = null;
      this.plan = null;
      this.patch({ plan: null });
      return;
    }

    const kind = plan.kind;
    let length = plan.length;
    if (late) length = clamp(out.duration() - out.time() - 0.4, 0.8, Math.max(0.8, settings.get().crossfadeSec));
    else {
      while (tr.alive && out.time() < plan.startAt) await sleep(10);
      if (!tr.alive) return;
    }

    // Start the next song, silently, and make sure it really is playing before anything is handed over to it.
    // A phone may refuse to start a second player, and a file can fail to arrive; fading this song out on the
    // strength of a song that never started would leave silence. If it doesn't start, this song plays to its
    // end and the next one follows on this same player, the ordinary way.
    const from = this.state.current as Track;
    const hold = kind === 'smartmix' && !late && plan.match && inn.kind === 'audio' ? plan.match.rate : 1;
    inn.setRate(this.speed * hold);
    inn.setGain(0);
    tr.inn = inn;
    inn.play();
    const t0 = performance.now();
    const at0 = inn.time();
    while (tr.alive && performance.now() - t0 < 3000 && !(inn.state === YT_STATE.PLAYING && (inn.kind !== 'audio' || inn.time() > at0 + 0.03))) await sleep(30);
    if (!tr.alive || seq !== this.loadSeq) return;
    if (!(inn.state === YT_STATE.PLAYING && (inn.kind !== 'audio' || inn.time() > at0 + 0.03))) {
      inn.stop();
      // In the background some phones won't start a second player. The mix is then done on the one that is
      // playing: this song is faded down where the mix would have begun, and the next one starts on the same
      // player at the point it would have come in. Its timing is kept; only the overlap is lost.
      if (document.hidden && kind === 'smartmix' && !late && out.state === YT_STATE.PLAYING) {
        await this.ramp(tr, 1.2, (p) => out.setGain(Math.cos(p * (Math.PI / 2))));
        if (!tr.alive || seq !== this.loadSeq) return;
        this.trans = null;
        const ni = this.nextIndex();
        if (ni < 0) return void out.setGain(1);
        this.patch({ index: ni });
        return void this.loadCurrent(plan.bStart, true);
      }
      this.trans = null;
      this.plan = null;
      this.primed = null;
      this.noBlend = from.videoId;
      this.patch({ plan: null });
      // If this song ran out while waiting, move on now: its "ended" came while the hand-over was pending.
      if (out.state === YT_STATE.ENDED || (out.duration() > 0 && out.duration() - out.time() < 0.3)) this.next(true);
      return;
    }
    if (late || out.duration() - out.time() < length + 0.4) length = clamp(out.duration() - out.time() - 0.4, 0.8, Math.max(0.8, length));

    // The incoming track becomes "now playing" the moment it enters the mix.
    const ni = this.nextIndex();
    tr.flipped = true;
    this.active = 1 - this.active;
    this.enteredAt = plan.bStart;
    this.playOut = false;
    this.plan = null;
    this.planKey = '';
    this.frozenKey = '';
    this.primed = null;
    const show = (progress: number) => this.patch({ transition: { kind, progress, from, to: next } });
    this.patch({
      index: ni < 0 ? this.state.index : ni,
      current: next,
      duration: next.duration || inn.duration() || 0,
      variant: primed.variant,
      quality: inn.quality,
      plan: null,
      playing: true,
      buffering: false,
      active: this.active,
      matching: hold,
      transition: null,
    });
    show(0);
    this.onTrackStart?.(next);
    this.warm();
    void this.maybeExtend();

    const half = Math.PI / 2;
    if (kind === 'smartmix') {
      // The way a DJ rides two faders: the new song is up to full first, then the old one is taken out.
      await this.ramp(tr, length, (p) => {
        inn.setGain(Math.sin(Math.min(1, p / 0.62) * half));
        out.setGain(p < 0.38 ? 1 : Math.cos(((p - 0.38) / 0.62) * half));
        show(p);
      });
    } else {
      await this.ramp(tr, length, (p) => {
        out.setGain(Math.cos(p * half));
        inn.setGain(Math.sin(p * half));
        show(p);
      });
    }

    if (!tr.alive) return; // aborted: abortTransition() already cleaned up
    this.trans = null;
    out.stop();
    inn.setGain(1);
    this.patch({ transition: null });

    // After a beatmatched mix the new song eases back to its own tempo over four seconds.
    if (hold !== 1) {
      const mine = ++this.matchSeq;
      for (let k = 1; k <= 40; k++) {
        await sleep(100);
        if (mine !== this.matchSeq || this.deck !== inn) return;
        const r = hold + (1 - hold) * (k / 40);
        inn.setRate(this.speed * r);
        if (k % 8 === 0) this.patch({ matching: k === 40 ? 1 : r });
      }
    }
  }

  /* ------------------------------- Smart Mix ------------------------------- */

  /** Put these songs after the one that is playing, in place of what was waiting there. */
  replaceUpcoming(tracks: Track[]) {
    const s = this.state;
    this.original = null;
    this.plan = null;
    this.planKey = '';
    this.patch({ shuffle: false, queue: [...s.queue.slice(0, s.index + 1), ...tracks], plan: null });
    this.warm();
  }

  /** Start a Smart Mix of these songs: a random opener, the rest put in an order that flows, each song shortened to its best part. */
  smartMix(tracks: Track[]) {
    const list = tracks.filter((t) => t && t.videoId);
    if (!list.length) return;
    const s = settings.get();
    if (s.transition !== 'smartmix') settings.set({ transition: 'smartmix' });
    const first = Math.floor(Math.random() * list.length);
    this.original = null;
    this.patch({ shuffle: false, queue: [list[first], ...list.filter((_, k) => k !== first)], index: 0 });
    void this.loadCurrent();
    if (list.length > 3 && s.mixOrder) void this.optimizeOrder(true, true);
    toast(`Smart Mix: ${list.length} ${list.length === 1 ? 'song' : 'songs'}${s.mixLength < 100 ? `, the best ${s.mixLength}% of each` : ''}`, 'ok');
  }

  /**
   * Reorder the songs that are waiting so each is followed by the one nearest to it in tempo.
   * Returns how many were given a place by tempo. `fresh` adds some chance, for a different mix each time.
   */
  async optimizeOrder(fresh = false, quiet = false): Promise<number> {
    const head = this.state.current;
    if (!head || this.state.ordering) return 0;
    const picked = this.state.queue.slice(this.state.index + 1, this.state.index + 41);
    if (picked.length < 3) {
      if (!quiet) toast('Queue a few more songs and they can be put in order');
      return 0;
    }
    this.patch({ ordering: true });
    try {
      const all = [head, ...picked];
      const tempos = await inBatches(all, 3, (t) => getTempo(t).catch(() => null));
      const bpm = new Map(all.map((t, k) => [t, tempos[k]?.bpm ?? null]));
      const keys = new Map(all.map((t, k) => [t, tempos[k]?.key ?? null]));
      // The queue may have moved on while tempos were being read: only songs still waiting are moved.
      const s = this.state;
      const waiting = s.queue.slice(s.index + 1);
      const chosen = new Set(picked);
      const movable = waiting.filter((t) => chosen.has(t));
      const seed = (s.current && bpm.get(s.current)) || bpm.get(head) || null;
      const ordered = orderForFlow(movable, (t) => bpm.get(t), seed, fresh, (t) => keys.get(t), (s.current && keys.get(s.current)) ?? null);
      this.original = null;
      this.patch({ shuffle: false, queue: [...s.queue.slice(0, s.index + 1), ...ordered, ...waiting.filter((t) => !chosen.has(t))] });
      this.warm();
      const placed = movable.filter((t) => bpm.get(t)).length;
      const keyed = movable.filter((t) => keys.get(t) != null).length;
      if (!quiet) toast(placed ? `Order set by tempo${keyed ? ' and key' : ''} for ${placed} of ${movable.length} songs` : 'No tempo is known for these songs, so the order is unchanged', placed ? 'ok' : undefined);
      return placed;
    } finally {
      this.patch({ ordering: false });
    }
  }

  /** Discover more: add songs similar to what is queued, up to twice as many again. Returns how many were added. */
  async expand(): Promise<number> {
    const s = this.state;
    if (!s.current || this.extending) return 0;
    this.extending = true;
    try {
      const seeds = [s.current, ...shuffled(s.queue.filter((t) => t !== s.current && t.title)).slice(0, 2)];
      const found = await Promise.allSettled(seeds.map((t) => cat.next(t)));
      const lists = found.map((r) => (r.status === 'fulfilled' ? r.value.tracks : []));
      const have = new Set(this.state.queue.map((t) => t.videoId));
      const room = clamp(this.state.queue.length * 2, 10, 60);
      const fresh: Track[] = [];
      // One from each seed in turn, so the additions aren't all in the vein of a single song.
      for (let i = 0; fresh.length < room && lists.some((l) => i < l.length); i++) {
        for (const l of lists) {
          const t = l[i];
          if (!t || have.has(t.videoId) || fresh.length >= room) continue;
          have.add(t.videoId);
          fresh.push(t);
        }
      }
      if (fresh.length) this.patch({ queue: [...this.state.queue, ...fresh] });
      return fresh.length;
    } finally {
      this.extending = false;
    }
  }

  /* ------------------------------- DJ effects ------------------------------- */

  private stopLoop() {
    clearInterval(this.loopTimer);
    this.loopTimer = 0;
    if (this.state.djLoop) this.patch({ djLoop: null });
  }

  /** Loop the next `beats` beats from here, until it is let go (null). With no tempo known, 120 BPM is assumed. */
  setLoop(beats: number | null) {
    this.stopLoop();
    const cur = this.state.current;
    if (!beats || !cur || !this.decks.length) return;
    const d = this.deck;
    if (isEmbed(d.kind) || this.trans) return;
    const bpm = peekInfo(cur.videoId)?.bpm;
    const length = beats * (60 / (bpm ? foldBpm(bpm) : 120));
    const start = d.time();
    this.patch({ djLoop: { start, length, beats } });
    this.loopTimer = window.setInterval(() => {
      const L = this.state.djLoop;
      if (!L || this.deck !== d) return this.stopLoop();
      if (d.time() >= L.start + L.length) d.seek(L.start);
    }, 20);
  }

  /** Pick the playing file up again at the same spot on the path it should be on (through Web Audio, or plain). */
  private reroute() {
    const d = this.deck;
    const now = performance.now();
    if (!d.videoId || this.trans || this.scratching || this.braking || this.state.djLoop || now - this.lastReroute < 2500) return;
    this.lastReroute = now;
    d.handover = true;
    d.load(d.videoId, d.time());
  }

  /** A sound tool was switched on: make sure the song that is playing can be reached by it. */
  private armFx() {
    if (!this.decks.length || !this.state.playing) return;
    const d = this.deck;
    if (d.misrouted()) this.reroute();
  }

  /** The DJ filter: below 0 a low-pass closes over the music, above 0 a high-pass thins it out. 0 is flat. */
  /** How long a beat of the song that is playing is, at the speed it is playing at: the echo and the gate keep time with it. */
  private beat(): number {
    const bpm = this.state.current ? peekInfo(this.state.current.videoId)?.bpm : 0;
    return 60 / ((bpm ? foldBpm(bpm) : 120) * (settings.get().speed || 1));
  }
  /** Switch one of the DJ effects on or off. */
  setDjFx(name: DjEffect, on: boolean) {
    const djFx = { ...this.state.djFx, [name]: on };
    this.patch({ djFx });
    setDjEffects(djFx, this.beat());
    if (on) this.armFx();
  }
  /** The tempo may have become known, or the song changed: the effects that keep time are set to it again. */
  syncDjFx() {
    if (Object.values(this.state.djFx).some(Boolean)) setDjEffects(this.state.djFx, this.beat());
  }
  /** Every DJ effect off, and the filter back to the middle. */
  clearDjFx() {
    this.patch({ djFx: { ...NO_EFFECTS } });
    setDjEffects(NO_EFFECTS, this.beat());
    this.setFilter(0);
  }
  setFilter(v: number) {
    const f = Math.abs(v) < 0.05 ? 0 : clamp(v, -1, 1);
    setDjFilter(f);
    this.patch({ djFilter: f });
    if (f) this.armFx();
  }

  /** Turn one stem on or off. At least one always stays on. */
  setStem(stem: Stem, on: boolean) {
    const next = { ...this.state.djStems, [stem]: on };
    if (!Object.values(next).some(Boolean)) return;
    this.setStems(next);
  }

  setStems(next: Record<Stem, boolean>) {
    setDjStems(next);
    this.patch({ djStems: next });
    if (Object.values(next).some((v) => !v)) this.armFx();
    this.saveVibes();
  }

  /** Pitch in semitones (-12 to 12), leaving the tempo where it is. */
  setPitch(semitones: number) {
    const v = clamp(Math.round(semitones), -12, 12);
    setDjPitch(v);
    this.patch({ djPitch: v });
    if (v) this.armFx();
    this.saveVibes();
  }

  setReverb(amount: number) {
    const v = clamp(amount, 0, 1);
    setDjReverb(v * 0.7);
    this.patch({ djReverb: v });
    if (v) this.armFx();
    this.syncTone();
    this.saveVibes();
  }

  /** Vinyl mode: pitch rises and falls with the tempo, as it does when a record is sped up or slowed down. */
  setVinyl(on: boolean) {
    setVinylMode(on);
    this.patch({ djVinyl: on });
    this.saveVibes();
  }

  /**
   * One-tap versions of a song, all of them a tempo with the pitch following it, as on a record:
   * Nightcore (faster and higher), Daycore (slower and lower), Slowed + Reverb, or back to how it was recorded.
   */
  remix(kind: RemixKind) {
    // Some have something of their own beyond a speed and a room: the sound that travels, the wider picture, the crackle, the muffle (see lib/yt).
    const flavor: Flavor = REMIX[kind].flavor || '';
    setDjFlavor(flavor);
    this.patch({ djFlavor: flavor });
    this.setPan(kind === '8d');
    this.setPitch(0);
    this.setVinyl(!!REMIX[kind].vinyl);
    this.setReverb(REMIX[kind].reverb);
    settings.set({ speed: REMIX[kind].speed });
    this.syncTone();
    if (flavor) this.armFx();
    this.saveVibes();
  }
  /** The listener's own sound mod: any speed from half to double, with the pitch following it or kept, in as much room as asked for. */
  custom(mod: CustomMod) {
    setDjFlavor('');
    this.patch({ djFlavor: '' });
    this.setPan(false);
    this.setPitch(0);
    this.setVinyl(mod.vinyl);
    this.setReverb(clamp(mod.reverb, 0, 1));
    settings.set({ speed: clamp(Math.round(mod.speed * 100) / 100, 0.5, 2) });
    this.syncTone();
    this.saveVibes();
  }

  private ticks = 0;
  private lowTicks = 0;
  /** The view that was in use before a music video switched it to "video". */
  private viewBefore: View | null = null;
  private sampleSeen = '';
  private toneKey = '';
  private volumeSave = 0;
  /** Send the equalizer (from the settings) and the tone vibes to the players, when any of them has changed. */
  private syncTone() {
    const s = settings.get();
    // The equalizer, with Bass Boost added on top of it (held to +12 dB a band).
    // Party brings its own bass and a livelier level; Lo-fi and Vaporwave soften the top end.
    const { djPan, djFlavor } = this.state;
    const party = djFlavor === 'party';
    const eq = FLAT.map((_, i) => clamp((s.eqOn ? s.eqGains[i] || 0 : 0) + (s.bassBoost || party ? BASS_BOOST[i] : 0), -12, 12));
    const djChill = this.state.djChill || djFlavor === 'lofi' || djFlavor === 'vaporwave';
    const leveling = s.leveling || party;
    const key = `${eq.join(',')}|${djChill}|${djPan}|${leveling}`;
    if (key !== this.toneKey) {
      this.toneKey = key;
      setDjTone({ eq, chill: djChill }, djPan, leveling);
      if (leveling || djPan || djChill || eq.some((g) => g !== 0)) this.armFx();
    }
    const djTrim = soundTrim();
    if (djTrim !== this.state.djTrim) this.patch({ djTrim });
  }

  /** The vibes and the tempo tools are kept on this device, so they are still set after the page is reloaded. */
  private saveVibes() {
    const { djChill, djPan, djPitch, djReverb, djVinyl, djFlavor } = this.state;
    try {
      localStorage.setItem(VIBES_KEY, JSON.stringify({ djChill, djPan, djPitch, djReverb, djVinyl, djFlavor, vocalsOut: !this.state.djStems.vocals }));
    } catch {
      /* private mode */
    }
  }
  /** Chill / Lo-Fi: softens the top end and adds a little warmth. */
  setChill(on: boolean) {
    this.patch({ djChill: on });
    this.syncTone();
    this.saveVibes();
  }

  /** 8D: the sound drifts slowly from one side to the other. */
  setPan(on: boolean) {
    this.patch({ djPan: on });
    this.syncTone();
    this.saveVibes();
  }

  /** "Original sound": set the equalizer and every vibe aside to hear the song as recorded (true), or bring them back (false). */
  setBypass(on: boolean) {
    this.patch({ bypass: on });
    setDjBypass(on);
    this.syncTone();
    if (this.decks.length && !this.scratching && !this.braking && !this.trans) this.deck.setRate(this.speed);
  }

  /** Put everything about the sound back to how the song was recorded: tempo, pitch, reverb, the vibes, the DJ filter and the equalizer. */
  resetSound() {
    this.remix('normal');
    this.setFilter(0);
    this.patch({ djChill: false, djPan: false });
    this.saveVibes();
    settings.set({ eqOn: false });
    this.setBypass(false);
  }

  /** Vinyl brake: the record slows to a stop, pitch dropping with it, and playback is left paused. */
  async vinylBrake(): Promise<void> {
    if (!this.decks.length || this.braking || !this.state.playing) return;
    const d = this.deck;
    this.abortTransition();
    this.stopLoop();
    this.braking = true;
    const from = d.rate;
    try {
      if (d.kind === 'audio') d.setVinyl(true);
      for (let k = 1; k <= 26 && this.deck === d && this.state.playing; k++) {
        const p = k / 26;
        // Only files can be slowed smoothly; the other players just fade.
        if (d.kind === 'audio') d.setRate(Math.max(0.09, from * (1 - p) ** 1.6));
        d.setGain(p < 0.55 ? 1 : Math.cos(((p - 0.55) / 0.45) * (Math.PI / 2)));
        await sleep(45);
      }
    } finally {
      if (this.deck === d && this.state.playing) {
        d.pause();
        this.patch({ playing: false, buffering: false });
      }
      d.setVinyl(false);
      d.setRate(this.speed);
      d.setGain(1);
      this.braking = false;
    }
  }

  /** A quick scratch on the spot: the record is pushed forward and dragged back three times, pitch following speed. Files only. */
  async scratch(): Promise<boolean> {
    if (!this.decks.length || this.scratching || this.trans || !this.state.playing) return false;
    const d = this.deck;
    if (d.kind !== 'audio') return false;
    this.scratching = true;
    const t0 = d.time();
    d.setVinyl(true);
    try {
      for (const [rate, ms] of [[2.3, 85], [0.45, 125], [2.3, 85], [0.45, 125], [2.5, 70], [0.4, 150]]) {
        if (this.deck !== d || d.videoId == null) break;
        d.seek(Math.max(0, t0 - 0.04));
        d.setRate(rate);
        await sleep(ms);
      }
    } finally {
      d.setVinyl(false);
      d.setRate(this.speed);
      if (this.deck === d && !this.trans) d.seek(t0);
      this.scratching = false;
    }
    return true;
  }


  /** Which one-tap version is on, read back from the speed, the reverb and the vinyl switch. */
  remixKind(): RemixKind | 'custom' {
    const speed = settings.get().speed;
    const { djVinyl, djReverb, djFlavor } = this.state;
    if (djFlavor === '8d' || djFlavor === 'spatial') return speed === 1 ? djFlavor : 'custom';
    if (speed === 1 && !djReverb && !djFlavor) return 'normal';
    if (djVinyl && speed === 0.8 && djReverb === 0.5 && !djFlavor) return 'slowed';
    if (djVinyl && speed === 1.25 && !djReverb && !djFlavor) return 'nightcore';
    if (!djVinyl && speed === 1 && djReverb === 0.5 && !djFlavor) return 'reverb';
    // The rest are told by all four of the things they are made of.
    for (const [k, v] of Object.entries(REMIX) as [RemixKind, (typeof REMIX)[RemixKind]][]) if ((v.flavor || '') === djFlavor && v.speed === speed && v.reverb === djReverb && !!v.vinyl === djVinyl) return k;
    return 'custom';
  }

  /** Turn the music down under an announcement (true), and bring it back (false). */
  duck(on: boolean) {
    this.duckTo(on ? 0.28 : 1, 0);
  }

  private duckRamp = 0;
  /** Bring the music to a share of its level (0 to 1) over some milliseconds: used to hear another song come in over it. */
  duckTo(level: number, ms: number) {
    clearInterval(this.duckRamp);
    const from = this.duckV;
    const to = clamp(level, 0, 1);
    const apply = (v: number) => {
      this.duckV = v;
      const d = this.decks.length ? this.deck : null;
      if (d && this.state.current) d.setTrim(this.trimNow(this.state.current) * this.duckV);
    };
    if (ms <= 0 || from === to) return apply(to);
    const t0 = performance.now();
    this.duckRamp = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / ms);
      apply(from + (to - from) * p);
      if (p >= 1) clearInterval(this.duckRamp);
    }, 40);
  }
}

function shuffled<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const engine = new Engine();

export function useEngine<S>(selector: (s: EngineState) => S): S {
  return useSyncExternalStore(engine.subscribe, () => selector(engine.getState()));
}

/** Playback position, refreshed a few times a second (lyrics run their own animation-frame loop). */
export function usePosition(fps = 4): number {
  const [t, setT] = useState(() => engine.now());
  const lite = useSyncExternalStore(settings.subscribe, () => settings.get().perf === 'lite');
  useEffect(() => {
    // Lite mode redraws clocks and progress bars half as often.
    const id = window.setInterval(() => setT(engine.now()), 1000 / (lite ? Math.max(1, fps / 2) : fps));
    return () => clearInterval(id);
  }, [fps, lite]);
  return t;
}
