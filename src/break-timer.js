const { EventEmitter } = require('node:events');

const SECOND = 1000;
// Ticks are at most a second apart, so a gap this long means the computer slept.
const SLEEP_GAP = 30 * SECOND;

/**
 * Decides when breaks start and end. It has three states:
 *
 *   working -> break -> working -> ...     (and either one -> paused -> working)
 *
 * Time left is always worked out from a fixed deadline on a clock that ignores
 * changes to the system time. Late or missed ticks therefore never add up to
 * drift, and changing the date, time zone or daylight saving has no effect.
 *
 * Emits 'change' when the state or schedule changes, and 'tick' as time passes.
 */
class BreakTimer extends EventEmitter {
  #intervalMs;
  #breakMs;
  #now;
  #setTimeout;
  #clearTimeout;
  #canBreak;
  #state = 'paused';
  #deadline = 0;
  #pausedRemaining;
  #lastTick = 0;
  #handle = null;

  constructor({
    intervalMs,
    breakMs,
    canBreak = () => true,
    now = () => performance.now(),
    setTimeout = globalThis.setTimeout,
    clearTimeout = globalThis.clearTimeout,
  }) {
    super();
    this.#intervalMs = intervalMs;
    this.#breakMs = breakMs;
    this.#canBreak = canBreak;
    this.#now = now;
    this.#setTimeout = setTimeout;
    this.#clearTimeout = clearTimeout;
    this.#pausedRemaining = intervalMs;
  }

  get state() {
    return this.#state;
  }

  get remainingMs() {
    if (this.#state === 'paused') return this.#pausedRemaining;
    return Math.max(0, this.#deadline - this.#now());
  }

  /** Starts counting, from where it was paused if it was paused. */
  resume() {
    if (this.#state === 'paused') this.#enter('working', this.#pausedRemaining);
  }

  /** Stops counting. Pausing during a break ends it, so resuming starts a full interval. */
  pause() {
    if (this.#state === 'paused') return;
    this.#pausedRemaining = this.#state === 'working' ? this.remainingMs : this.#intervalMs;
    this.#enter('paused');
  }

  startBreak() {
    if (this.#state !== 'break') this.#enter('break', this.#breakMs);
  }

  skipBreak() {
    if (this.#state === 'break') this.#enter('working', this.#intervalMs);
  }

  /** Begins a fresh interval. A paused timer stays paused. */
  restart() {
    this.#pausedRemaining = this.#intervalMs;
    this.#enter(this.#state === 'paused' ? 'paused' : 'working', this.#intervalMs);
  }

  setInterval(intervalMs) {
    if (intervalMs === this.#intervalMs) return;
    this.#intervalMs = intervalMs;
    // A break on screen finishes normally, and the new interval follows it.
    if (this.#state !== 'break') this.restart();
  }

  #enter(state, durationMs = 0) {
    this.#state = state;
    this.#deadline = this.#now() + durationMs;
    this.#lastTick = this.#now();
    this.#schedule();
    this.emit('change');
  }

  #schedule() {
    this.#clearTimeout(this.#handle);
    this.#handle = null;
    if (this.#state === 'paused') return;
    // Wake just as the number of whole seconds left changes.
    const delay = Math.ceil(this.remainingMs % SECOND) || SECOND;
    this.#handle = this.#setTimeout(() => this.#tick(), delay);
  }

  #tick() {
    const now = this.#now();
    const slept = now - this.#lastTick > SLEEP_GAP;
    this.#lastTick = now;

    if (slept) return this.restart();
    if (now < this.#deadline) {
      // Schedule before emitting, so an error in a listener cannot stop the clock.
      this.#schedule();
      this.emit('tick');
      return;
    }
    if (this.#state === 'working' && this.#mayBreak()) return this.startBreak();
    this.#enter('working', this.#intervalMs);
  }

  #mayBreak() {
    try {
      return this.#canBreak();
    } catch {
      return true;
    }
  }
}

module.exports = { BreakTimer };
