import { validateCardDocument } from './card-document.mjs';
import { createCardTimer, cardTimerValue, startCardTimer, pauseCardTimer, resetCardTimer, adjustCardTimer, setCardTimer } from './card-timer.mjs';

const ACTIONS = new Set(['start', 'pause', 'reset', 'adjust', 'set']);
// Run identities fence stale commands within this owner, not across sessions.
// A module-wide sequence never repeats after clear/reapply or between runtimes,
// and also works in non-secure browser outputs without crypto.randomUUID.
let timerRunSequence = 0n;

/** Main-process owner. Applying design is transactional and never starts time. */
export class CardRuntime {
  #document = null;
  #timers = new Map();
  #origin = 'designer';
  #clock;
  constructor(clock = () => ({ monotonicMs: performance.now(), epochMs: Date.now() })) {
    this.#clock = clock;
  }
  getDocument() {
    return this.#document ? structuredClone(this.#document) : null;
  }
  apply(document, origin = 'designer') {
    if (!['playlist', 'quickplay', 'designer'].includes(origin)) throw new TypeError('Unknown card playback origin');
    const next = validateCardDocument(document);
    if (this.#document?.id === next.id) {
      const retainedIds = new Set(next.timers.map(timer => timer.id));
      for (const [id, timer] of this.#timers) {
        if (timer.running && !retainedIds.has(id)) {
          const name = this.#document.timers.find(source => source.id === id)?.name || id;
          throw new Error(`Pause or reset ${name} before removing its timer source`);
        }
      }
    }
    const now = this.#clock();
    const timers = new Map();
    for (const definition of next.timers) {
      const previous = this.#document?.id === next.id ? this.#timers.get(definition.id) : undefined;
      if (previous?.running && previous.mode !== definition.mode) {
        throw new Error(`Pause or reset ${definition.name} before changing its timing mode`);
      }
      // Retain live state even when editing setup; Reset explicitly adopts the
      // new setup. Applying a different card ID always creates stopped sources.
      timers.set(definition.id, previous && previous.mode === definition.mode
        ? previous : Object.freeze({ ...createCardTimer(definition, now), runId: String(++timerRunSequence) }));
    }
    this.#document = next;
    this.#origin = origin;
    this.#timers = timers;
    return this.snapshot();
  }
  clear() {
    this.#document = null;
    this.#origin = 'designer';
    this.#timers.clear();
  }
  operate(timerId, action, seconds) {
    if (!ACTIONS.has(action)) throw new TypeError('Unknown timer operation');
    const timer = this.#timers.get(timerId);
    if (!timer) throw new TypeError('Unknown timer source');
    const now = this.#clock();
    let next;
    switch (action) {
      case 'start': next = startCardTimer(timer, now); break;
      case 'pause': next = pauseCardTimer(timer, now); break;
      case 'adjust': next = adjustCardTimer(timer, seconds, now); break;
      case 'set': next = setCardTimer(timer, seconds, now); break;
      case 'reset': {
        const definition = this.#document.timers.find(t => t.id === timerId);
        next = definition ? createCardTimer(definition, now) : resetCardTimer(timer, now);
        break;
      }
    }
    // Reset and repeated adjustments keep the same clock identity.
    this.#timers.set(timerId, Object.freeze({ ...next, runId: timer.runId }));
    return this.snapshot();
  }
  get running() {
    return [...this.#timers.values()].some(t => t.running);
  }
  snapshot() {
    const now = this.#clock();
    return { cardId: this.#document?.id ?? null, sampledEpochMs: now.epochMs, origin: this.#origin,
      timers: [...this.#timers].map(([id, timer]) => ({ id, runId: timer.runId, mode: timer.mode, running: timer.running,
        valueMs: cardTimerValue(timer, now), durationMs: timer.durationMs,
        targetEpochMs: timer.targetEpochMs, endBehavior: timer.endBehavior })) };
  }
}
