// Pure timing transitions. The main process supplies monotonic and epoch clocks;
// rendering, layout history and preset serialization must not own live time.
const MODES = new Set(['countdown', 'countup', 'target']);
const END_BEHAVIORS = new Set(['hold', 'overtime']);
export const CARD_TIMER_ADJUSTMENTS = Object.freeze([-900, -600, -300, -60, -30, -15, -10, -5, 5, 10, 15, 30, 60, 300, 600, 900]);
const ADJUSTMENTS = new Set(CARD_TIMER_ADJUSTMENTS);

function number(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new TypeError(`${label} must be a finite safe number`);
  }
  return value;
}
function own(object, key, fallback) {
  return Object.hasOwn(object, key) ? object[key] : fallback;
}
function clocks(clock) {
  if (!clock || typeof clock !== 'object') throw new TypeError('A clock snapshot is required');
  number(clock.monotonicMs, 'monotonicMs');
  number(clock.epochMs, 'epochMs');
}
function state(timer) {
  if (!timer || !MODES.has(timer.mode) || !END_BEHAVIORS.has(timer.endBehavior)
    || typeof timer.running !== 'boolean') throw new TypeError('Invalid timer state');
  for (const key of ['durationMs', 'valueMs', 'anchorMs', 'targetEpochMs']) number(timer[key], key);
  if (timer.durationMs < 0) throw new RangeError('Duration must not be negative');
}
function snapshot(timer) {
  state(timer);
  return Object.freeze({ ...timer });
}
function bounded(timer, value) {
  return timer.mode === 'countup' || timer.endBehavior === 'hold' ? Math.max(0, value) : value;
}

export function createCardTimer(config, clock) {
  clocks(clock);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new TypeError('Timer configuration is required');
  const mode = own(config, 'mode', 'countdown');
  const endBehavior = own(config, 'endBehavior', 'hold');
  if (!MODES.has(mode) || !END_BEHAVIORS.has(endBehavior)) throw new TypeError('Unknown timer mode or end behavior');
  const durationMs = number(own(config, 'durationSeconds', 600), 'durationSeconds') * 1000;
  number(durationMs, 'durationMs');
  if (durationMs < 0) throw new RangeError('Duration must not be negative');
  const targetEpochMs = number(own(config, 'targetEpochMs', clock.epochMs + durationMs), 'targetEpochMs');
  return snapshot({ mode, endBehavior, durationMs, targetEpochMs, running: false,
    valueMs: mode === 'countup' ? 0 : mode === 'target' ? bounded({ mode, endBehavior }, targetEpochMs - clock.epochMs) : durationMs,
    anchorMs: clock.monotonicMs });
}

export function cardTimerValue(timer, clock) {
  state(timer);
  clocks(clock);
  if (!timer.running) return timer.valueMs;
  if (timer.mode === 'target') return bounded(timer, number(timer.targetEpochMs - clock.epochMs, 'remaining time'));
  const elapsed = clock.monotonicMs - timer.anchorMs;
  if (elapsed < 0) throw new RangeError('Monotonic clock moved backwards');
  return bounded(timer, number(timer.valueMs + (timer.mode === 'countup' ? elapsed : -elapsed), 'timer value'));
}

export function startCardTimer(timer, clock) {
  state(timer);
  clocks(clock);
  if (timer.running) return timer;
  return snapshot({ ...timer, running: true, anchorMs: clock.monotonicMs });
}

export function pauseCardTimer(timer, clock) {
  state(timer);
  clocks(clock);
  if (timer.mode === 'target') throw new RangeError('A target-time timer has a fixed deadline; it cannot pause');
  if (!timer.running) return timer;
  return snapshot({ ...timer, valueMs: cardTimerValue(timer, clock), running: false, anchorMs: clock.monotonicMs });
}

export function resetCardTimer(timer, clock) {
  state(timer);
  return createCardTimer({ mode: timer.mode, endBehavior: timer.endBehavior,
    durationSeconds: timer.durationMs / 1000, targetEpochMs: timer.targetEpochMs }, clock);
}

export function setCardTimer(timer, seconds, clock) {
  state(timer);
  clocks(clock);
  const requestedSeconds = number(seconds, 'timer value');
  if (requestedSeconds < 0) throw new RangeError('Timer value must not be negative');
  const valueMs = number(requestedSeconds * 1000, 'timer value milliseconds');
  const targetEpochMs = timer.mode === 'target' ? number(clock.epochMs + valueMs, 'targetEpochMs') : timer.targetEpochMs;
  // Preserve running/paused state and the authored duration. A running duration
  // timer continues from the new value; a deadline moves to the requested remaining time.
  return snapshot({ ...timer, targetEpochMs, valueMs, anchorMs: clock.monotonicMs });
}

export function adjustCardTimer(timer, seconds, clock) {
  state(timer);
  clocks(clock);
  if (!ADJUSTMENTS.has(seconds)) throw new RangeError('Unsupported timer adjustment');
  const delta = seconds * 1000;
  const targetEpochMs = timer.mode === 'target' ? number(timer.targetEpochMs + delta, 'targetEpochMs') : timer.targetEpochMs;
  const valueMs = timer.mode === 'target'
    ? bounded(timer, number(targetEpochMs - clock.epochMs, 'remaining time'))
    : bounded(timer, number(cardTimerValue(timer, clock) + delta, 'timer value'));
  return snapshot({ ...timer, targetEpochMs, valueMs, anchorMs: clock.monotonicMs });
}
