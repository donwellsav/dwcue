import { CardRuntime } from './card-runtime.mjs';

// Main-process ownership: opening, hiding or reopening a video window must not
// start another countdown. Groups retain one clock across their songs.
export class AssignedCardPlayback {
  session = null;
  runtimes = new Map();
  runs = new Map();
  clear() { this.runtimes.clear(); this.runs.clear(); }
  sync(session, scopes, enabled) {
    if (session !== this.session) { this.clear(); this.session = session; }
    const now = performance.now();
    for (const [key, run] of this.runs) {
      if (!scopes.has(key) && run.active) { run.active = false; run.lastSeen = now; }
    }
    for (const [key, scope] of scopes) {
      let run = this.runs.get(key);
      // A short engine follow handoff is still the same music run.
      if (!run || (!run.active && now - run.lastSeen > 750)) {
        run = { id: crypto.randomUUID(), active: true, started: false, lastSeen: now };
        this.runs.set(key, run); this.runtimes.delete(key);
      }
      run.active = true;
      const previous = this.runtimes.get(key);
      try {
        if (scope.card == null) { this.runtimes.delete(key); continue; }
        const signature = JSON.stringify(scope.card);
        if (previous && signature !== previous.signature) {
          previous.runtime.apply(scope.card);
          previous.signature = signature;
          // Also fence commands from before a design was replaced in this run.
          run.id = crypto.randomUUID();
        }
        if (scope.playing && !run.started) {
          // Consume the play edge even when auto is off or no card is assigned.
          // Assigning a design to music already playing must not start time.
          run.started = true;
          if (!enabled) continue;
          const runtime = previous?.runtime ?? new CardRuntime();
          if (!previous) runtime.apply(scope.card);
          for (const timer of runtime.getDocument().timers) runtime.operate(timer.id, 'start');
          this.runtimes.set(key, { signature, runtime });
        }
      } catch (error) {
        this.runtimes.delete(key);
        // A bad hidden card must never interrupt audio.
      } finally {
        if (scope.playing) run.started = true;
      }
    }
    return this.status();
  }
  status() {
    return { session: this.session, timers: [...this.runtimes].map(([key, value]) => ({
      key, runId: this.runs.get(key)?.id, active: this.runs.get(key)?.active === true, snapshot: value.runtime.snapshot(),
    })) };
  }
  operate(expected, timerId, action, seconds) {
    if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
        !['session', 'key', 'cardId', 'runId'].every(key => Object.hasOwn(expected, key) && typeof expected[key] === 'string' && expected[key].length > 0)) {
      throw new TypeError('An assigned timer needs its show, scope, card and run identity');
    }
    const run = this.runs.get(expected.key);
    const entry = this.runtimes.get(expected.key);
    if (this.session !== expected.session || !run?.active || run.id !== expected.runId ||
        !entry || entry.runtime.snapshot().cardId !== expected.cardId) {
      throw new Error('This assigned card or music run changed. Select the current runtime before operating it.');
    }
    if (action !== 'adjust' && action !== 'set' && seconds !== undefined) throw new TypeError('Only Adjust and Set accept a time value');
    entry.runtime.operate(timerId, action, seconds);
    return this.status();
  }
}
