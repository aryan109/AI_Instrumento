/**
 * Practice clock (plan L2.2): the one mapping between host time (ms, the performance.now() domain
 * that Web MIDI and key events use), song seconds and song ticks under a tempo scale.
 *
 * Piecewise linear: every start, pause, resume or tempo change re-anchors at an exact host time,
 * so song time is continuous across all of them. Deterministic: callers pass host times (or inject
 * `now`), which is what keeps scoring testable. The scoring code only ever compares host times or
 * song times produced here.
 */

export interface PracticeClockOptions {
  /** host clock in ms; defaults to performance.now() */
  now?: () => number;
  /** song seconds → ticks (e.g. TempoMapCore.secToTick), for tick read-outs */
  secToTick?: (sec: number) => number;
  tickToSec?: (tick: number) => number;
}

interface Anchor {
  host: number;
  song: number;
  scale: number;
}

export class PracticeClock {
  private anchor: Anchor = { host: 0, song: 0, scale: 1 };
  private running = false;
  private pending: { atSong: number; scale: number } | null = null;
  private readonly now: () => number;

  constructor(private readonly opts: PracticeClockOptions = {}) {
    this.now = opts.now ?? (() => performance.now());
  }

  get isRunning() {
    return this.running;
  }
  get tempoScale() {
    return this.anchor.scale;
  }

  /** start (or restart) at song second `atSong`, at host time `atHost` */
  start(atSong: number, atHost = this.now(), scale = this.anchor.scale) {
    this.anchor = { host: atHost, song: atSong, scale: clampScale(scale) };
    this.pending = null;
    this.running = true;
  }

  pause(atHost = this.now()) {
    if (!this.running) return;
    this.anchor = { host: atHost, song: this.songAt(atHost), scale: this.anchor.scale };
    this.running = false;
  }

  resume(atHost = this.now()) {
    if (this.running) return;
    this.anchor = { ...this.anchor, host: atHost };
    this.running = true;
  }

  seek(song: number, atHost = this.now()) {
    this.anchor = { ...this.anchor, host: atHost, song };
  }

  /**
   * Change the tempo scale. With `atSong` (e.g. the next bar line), the change takes effect exactly
   * when the song reaches that point (plan L2.4 safe-boundary rule); otherwise immediately.
   */
  setTempoScale(scale: number, atHost = this.now(), atSong?: number) {
    const s = clampScale(scale);
    this.applyPending(atHost);
    if (atSong !== undefined && this.running && atSong > this.songAt(atHost)) {
      this.pending = { atSong, scale: s };
      return;
    }
    this.anchor = { host: atHost, song: this.songAt(atHost), scale: s };
  }

  /** song seconds at a host time (ms) */
  songAt(host: number): number {
    const a = this.anchorFor(host);
    if (!this.running) return a.song;
    return a.song + ((host - a.host) / 1000) * a.scale;
  }

  /** host time (ms) at which the song reaches `song` seconds (assuming it keeps running) */
  hostAt(song: number): number {
    let a = this.anchor;
    if (this.pending && song >= this.pending.atSong) {
      const switchHost = a.host + ((this.pending.atSong - a.song) / a.scale) * 1000;
      a = { host: switchHost, song: this.pending.atSong, scale: this.pending.scale };
    }
    return a.host + ((song - a.song) / a.scale) * 1000;
  }

  get songNow(): number {
    return this.songAt(this.now());
  }

  tickAt(host: number): number {
    if (!this.opts.secToTick) throw new Error('PracticeClock: no secToTick mapping');
    return this.opts.secToTick(this.songAt(host));
  }

  hostAtTick(tick: number): number {
    if (!this.opts.tickToSec) throw new Error('PracticeClock: no tickToSec mapping');
    return this.hostAt(this.opts.tickToSec(tick));
  }

  /** the anchor in effect at `host`, taking a pending boundary change into account */
  private anchorFor(host: number): Anchor {
    const a = this.anchor;
    if (this.running && this.pending) {
      const switchHost = a.host + ((this.pending.atSong - a.song) / a.scale) * 1000;
      if (host >= switchHost) return { host: switchHost, song: this.pending.atSong, scale: this.pending.scale };
    }
    return a;
  }

  private applyPending(host: number) {
    if (this.pending) {
      const a = this.anchorFor(host);
      if (a !== this.anchor) {
        this.anchor = a;
        this.pending = null;
      }
    }
  }
}

const clampScale = (s: number) => Math.max(0.1, Math.min(2, s));
