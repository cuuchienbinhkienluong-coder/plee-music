import { Deck, YT_STATE } from './yt';
import type { DbTrackRow } from './types';

export interface JamConfig {
  instId: string;
  vocalId: string;
  /** Playback rate of the acapella so its tempo matches the instrumental. */
  rate: number;
  /** Second of the instrumental where the first verse should land (the end of its intro). */
  instAnchor: number;
  /** Second of the acapella where its first verse starts. */
  vocalAnchor: number;
  instVol: number;
  vocalVol: number;
}

interface SavedSide {
  stem: DbTrackRow;
  song: DbTrackRow;
  bpm: number | null;
}

export interface SavedJam {
  id: string;
  user_id: string;
  owner_name: string | null;
  title: string;
  is_public: boolean;
  created_at: string;
  config: {
    inst: SavedSide;
    vocal: SavedSide;
    rate: number;
    instAnchor: number;
    vocalAnchor: number;
    instVol: number;
    vocalVol: number;
    /** Set when this was saved as a mashup: which part of song 1 the verse follows, which part of song 2 is taken, and the fine timing. */
    mash?: { after: number; take: number; nudge: number; offset: number; intro?: boolean; phrase?: number };
  };
}

export interface JamSnapshot {
  ready: boolean;
  loading: boolean;
  playing: boolean;
  pos: number;
  duration: number;
  vocalDuration: number;
  vocalLive: boolean;
  drift: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Keeps one player in step with another without the listener hearing it being done.
 *
 * Moving a player (a seek) makes it stop and buffer for a moment. Done every time it slips a little, that is a
 * stutter every couple of seconds. So a small slip is closed by running the player 5% fast or slow for a few seconds,
 * which can't be heard as a jump, and the player is only moved outright when it is far off, or while it is silent.
 * Its position is read several times before anything is decided: one reading is often wrong by a tenth of a second.
 */
export class Chaser {
  /** How far ahead (+) or behind (-) the player is, in seconds, averaged over the last few readings. */
  drift = 0;
  private n = 0;
  private nudge = 0;
  private nudgedAt = 0;
  private nudgedFrom = 0;
  private movedAt = 0;
  /** How much later than asked a move lands, learned from the moves made so far. */
  private lead = 0.12;
  private checkAt = 0;

  /** Forget what was measured: the player has just been started, or moved on purpose. */
  reset(now: number) {
    this.n = 0;
    this.drift = 0;
    this.movedAt = now;
    this.checkAt = 0;
  }

  private speed(d: Deck, rate: number, dir: number, now: number) {
    this.nudge = dir;
    this.nudgedAt = now;
    this.nudgedFrom = Math.abs(this.drift);
    d.setRate(Math.round((rate + dir * 0.05) * 100) / 100);
  }

  /** Put the player back to its own speed: it is being rested, or started afresh. */
  release(d: Deck, rate: number) {
    if (this.nudge) this.speed(d, rate, 0, 0);
    this.n = 0;
  }

  private move(d: Deck, want: number, rate: number, now: number) {
    if (this.nudge) this.speed(d, rate, 0, now);
    d.seek(Math.max(0, want + this.lead * rate));
    this.reset(now);
    this.checkAt = now + 1800;
  }

  /**
   * Call often while the player should be playing. `want` is where it should be right now and `rate` the speed it
   * is meant to run at. While `quiet` (the player can't be heard) it is simply moved into place.
   */
  follow(d: Deck, want: number, rate: number, now: number, quiet = false) {
    // Buffering or paused: where it says it is means nothing yet.
    if (d.state !== YT_STATE.PLAYING) {
      this.n = 0;
      return;
    }
    if (now - this.movedAt < 700) return; // just moved: let it settle
    const off = d.time() - want;
    this.n++;
    this.drift = this.n === 1 ? off : this.drift * 0.75 + off * 0.25;
    if (this.n < 4) return;
    if (this.checkAt && now > this.checkAt) {
      // The last move has settled: whatever it is still off by is how much the next one should allow for.
      this.lead = clamp(this.lead - this.drift * 0.7, 0, 0.9);
      this.checkAt = 0;
    }
    const a = Math.abs(this.drift);
    if (quiet) {
      if (a > 0.09 && now - this.movedAt > 1100) this.move(d, want, rate, now);
      return;
    }
    // Far off, or a change of speed that this player has ignored for eight seconds: only a move will do.
    const stuck = this.nudge !== 0 && now - this.nudgedAt > 8000 && a > 0.3 && a > this.nudgedFrom - 0.08;
    if ((a > 1.2 && now - this.movedAt > 3500) || (stuck && now - this.movedAt > 6000)) return this.move(d, want, rate, now);
    if (this.nudge === 0 && a > 0.07) this.speed(d, rate, this.drift > 0 ? -1 : 1, now);
    // Close enough, or it has gone past: back to its own speed.
    else if (this.nudge !== 0 && (a < 0.025 || Math.sign(this.drift) === this.nudge)) this.speed(d, rate, 0, now);
  }
}

export const EMPTY_SNAPSHOT: JamSnapshot = { ready: false, loading: false, playing: false, pos: 0, duration: 0, vocalDuration: 0, vocalLive: false, drift: 0 };

/**
 * Two YouTube players run as one: the instrumental is the clock, and the acapella is held at
 * vocalAnchor + (instrumentalTime - instAnchor) * rate, starting late when its verse has to wait for the beat.
 */
export class JamSession {
  inst: Deck;
  vocal: Deck;
  cfg: JamConfig | null = null;
  playing = false;
  ready = false;
  loading = false;
  /** Called when one side's upload refuses to play (so the page can try the next candidate). */
  onError: ((side: 'inst' | 'vocal', code: number) => void) | null = null;

  private seq = 0;
  private timer = 0;
  private startTimer = 0;
  private lastFix = 0;
  private drift = 0;
  private chase = new Chaser();
  /** The acapella is being replaced while the beat keeps going. */
  private swapping = false;
  private playedAt = 0;

  constructor(instEl: HTMLElement, vocalEl: HTMLElement) {
    this.inst = new Deck(instEl);
    this.vocal = new Deck(vocalEl);
  }

  async init() {
    await Promise.all([this.inst.init(), this.vocal.init()]);
    this.bind();
  }

  /** Listen to the two players. Called again when the remix takes them back from a mashup, which uses the same two. */
  bind() {
    this.vocal.onState = null;
    this.inst.onError = (c) => this.onError?.('inst', c);
    this.vocal.onError = (c) => this.onError?.('vocal', c);
    this.inst.onState = (s) => {
      if (this.inst.priming) return;
      if (s === YT_STATE.ENDED) {
        this.pause();
        this.inst.seek(0);
      } else if (s === YT_STATE.PAUSED && this.playing && performance.now() - this.playedAt > 900) {
        // Paused by the browser or the phone, not by us. (A pause that arrives just after play was asked for is
        // the tail end of loading the upload, which starts and stops it once.)
        this.pause();
      }
    };
  }

  private want(tau: number): number {
    const c = this.cfg as JamConfig;
    return c.vocalAnchor + (tau - c.instAnchor) * c.rate;
  }

  async load(cfg: JamConfig): Promise<boolean> {
    const seq = ++this.seq;
    this.halt();
    this.swapping = false;
    this.cfg = cfg;
    this.ready = false;
    this.loading = true;
    try {
      await Promise.all([this.inst.prime(cfg.instId, 0), this.vocal.prime(cfg.vocalId, Math.max(0, this.want(0)))]);
      if (seq !== this.seq) return false;
      this.inst.setRate(1);
      this.vocal.setRate(this.cfg.rate);
      this.ready = true;
      return true;
    } catch {
      return false;
    } finally {
      if (seq === this.seq) this.loading = false;
    }
  }

  /**
   * Put different vocals over the beat that is loaded. While the remix is playing the beat carries on
   * and the new vocals come in at the right place once they have loaded; otherwise both are loaded afresh.
   */
  async swapVocal(cfg: JamConfig): Promise<boolean> {
    if (!this.ready || !this.playing || !this.cfg || this.cfg.instId !== cfg.instId) return this.load(cfg);
    const seq = ++this.seq;
    clearTimeout(this.startTimer);
    this.startTimer = 0;
    this.cfg = cfg;
    this.swapping = true;
    this.loading = true;
    let ok = false;
    try {
      await this.vocal.prime(cfg.vocalId, Math.max(0, this.want(this.inst.time())));
      ok = seq === this.seq;
      if (ok) this.vocal.setRate(cfg.rate);
    } catch {
      ok = false;
    }
    if (seq === this.seq) {
      this.swapping = false;
      this.loading = false;
      if (ok) this.resync(true);
    }
    return ok;
  }

  /** Change alignment, tempo or levels without reloading the videos. */
  update(patch: Partial<Pick<JamConfig, 'rate' | 'instAnchor' | 'vocalAnchor' | 'instVol' | 'vocalVol'>>) {
    if (!this.cfg) return;
    const before = this.cfg;
    this.cfg = { ...before, ...patch };
    if (!this.ready) return;
    if (this.cfg.rate !== before.rate) this.vocal.setRate(this.cfg.rate);
    if (this.playing) {
      this.inst.setGain(this.cfg.instVol);
      if (this.vocal.state === YT_STATE.PLAYING && !this.swapping) this.vocal.setGain(this.cfg.vocalVol);
    }
    if (this.cfg.rate !== before.rate || this.cfg.instAnchor !== before.instAnchor || this.cfg.vocalAnchor !== before.vocalAnchor) this.resync(true);
  }

  play() {
    if (!this.ready || !this.cfg) return;
    this.playing = true;
    this.playedAt = performance.now();
    this.inst.setGain(this.cfg.instVol);
    this.inst.play();
    this.resync(true);
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.resync(false), 100);
  }

  private halt() {
    this.playing = false;
    clearInterval(this.timer);
    clearTimeout(this.startTimer);
    this.timer = 0;
    this.startTimer = 0;
  }

  pause() {
    this.halt();
    if (this.inst.ready) this.inst.pause();
    if (this.vocal.ready) this.vocal.pause();
  }

  seek(tau: number) {
    if (!this.ready) return;
    const t = Math.max(0, Math.min(tau, Math.max(0, this.inst.duration() - 1)));
    this.inst.seek(t);
    this.resync(true, t);
  }

  private resync(force: boolean, tau = this.inst.time()) {
    const c = this.cfg;
    if (!c || !this.ready || this.swapping) return;
    const now = performance.now();
    const w = this.want(tau);
    const vd = this.vocal.duration();
    clearTimeout(this.startTimer);
    this.startTimer = 0;

    if (w < -0.25) {
      // The vocal has not come in yet: hold it at the top and start it exactly on time.
      if (this.vocal.state === YT_STATE.PLAYING || force) {
        this.vocal.setGain(0);
        this.vocal.pause();
        this.vocal.seek(0);
      }
      this.chase.release(this.vocal, c.rate);
      this.drift = 0;
      if (this.playing) {
        const wait = (-w / c.rate - this.vocal.latency) * 1000;
        if (wait < 1500) {
          this.startTimer = window.setTimeout(() => {
            if (!this.playing) return;
            this.vocal.setGain(c.vocalVol);
            this.vocal.play();
            this.lastFix = performance.now();
            this.chase.reset(this.lastFix);
          }, Math.max(0, wait));
        }
      }
      return;
    }
    if (vd && w > vd - 0.25) {
      if (this.vocal.state === YT_STATE.PLAYING) this.vocal.pause();
      this.chase.release(this.vocal, c.rate);
      this.drift = 0;
      return;
    }
    if (!this.playing) {
      if (force) this.vocal.seek(Math.max(0, w));
      return;
    }
    const live = this.vocal.state === YT_STATE.PLAYING || this.vocal.state === YT_STATE.BUFFERING;
    if (!live || force) {
      if (now - this.lastFix < 400 && !force) return; // just asked it to start; give it a moment
      this.chase.release(this.vocal, c.rate);
      this.vocal.setGain(c.vocalVol);
      this.vocal.seek(Math.max(0, w + this.vocal.latency * c.rate));
      this.vocal.play();
      this.lastFix = now;
      this.chase.reset(now);
      return;
    }
    // The vocals are brought back into step by a small change of speed, not by moving them (see Chaser).
    this.chase.follow(this.vocal, w, c.rate, now);
    this.drift = this.chase.drift;
  }

  snapshot(): JamSnapshot {
    return {
      ready: this.ready,
      loading: this.loading,
      playing: this.playing,
      pos: this.inst.ready ? this.inst.time() : 0,
      duration: this.inst.duration(),
      vocalDuration: this.vocal.duration(),
      vocalLive: this.vocal.state === YT_STATE.PLAYING,
      drift: this.drift,
    };
  }

  destroy() {
    this.seq++;
    this.halt();
    this.inst.destroy();
    this.vocal.destroy();
  }
}
