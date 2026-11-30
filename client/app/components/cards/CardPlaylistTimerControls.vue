<template>
  <section class="playlist-timer-controls" aria-label="Card timer controls" @click.stop>
    <label v-if="card.timers.length > 1" class="playlist-timer-controls__source">Timer
      <select v-model="timerId" aria-label="Timer to operate">
        <option v-for="timer in card.timers" :key="timer.id" :value="timer.id">{{ timer.name }}</option>
      </select>
    </label>
    <div class="playlist-timer-controls__readout">
      <strong role="timer" aria-live="off">{{ displayTime(state?.valueMs ?? initialValue) }}</strong>
      <small>{{ definition?.name }}{{ connected ? state?.running ? ' · Running' : ' · Stopped / paused' : ' · Switch ON to operate' }}</small>
      <small v-if="endsAt" class="playlist-timer-controls__ends">{{ endsAt }}</small>
    </div>
    <div class="playlist-timer-controls__set">
      <input v-model="timeEntry" type="text" inputmode="numeric" aria-label="Set timer time" placeholder="15:00"
        title="Enter seconds, minutes:seconds, or hours:minutes:seconds" :disabled="!canOperate" @keydown.enter.prevent="setTime" />
      <Btn type="button" text="Set" :disabled="!canOperate" @click="setTime" />
    </div>
    <div class="playlist-timer-controls__transport" role="group" aria-label="Timer operation">
      <Btn type="button" :icon="state?.running ? 'pause' : 'play_arrow'" :text="state?.running ? 'Pause' : 'Start'"
        :disabled="!canOperate || (state?.running && definition?.mode === 'target')"
        :title="state?.running && definition?.mode === 'target' ? 'Fixed-deadline timers cannot pause' : undefined"
        @click="operate(state?.running ? 'pause' : 'start')" />
      <Btn type="button" icon="restart_alt" text="" title="Reset timer" aria-label="Reset timer" :disabled="!canOperate" @click="operate('reset')" />
    </div>
    <div class="playlist-timer-controls__adjustments" role="group" aria-label="Adjust timer">
      <Btn type="button" icon="remove" text="" :title="`Remove ${stepLabel(step)}`" :aria-label="`Remove ${stepLabel(step)}`" :disabled="!canOperate" @click="operate('adjust', -step)" />
      <span class="playlist-timer-controls__steps" role="radiogroup" aria-label="Adjustment step">
        <button v-for="value in [5, 10, 15, 30, 60, 300, 600, 900]" :key="value" type="button" role="radio" :aria-checked="step === value" :class="{ chosen: step === value }" @click="step = value">{{ stepLabel(value) }}</button>
      </span>
      <Btn type="button" icon="add" text="" :title="`Add ${stepLabel(step)}`" :aria-label="`Add ${stepLabel(step)}`" :disabled="!canOperate" @click="operate('adjust', step)" />
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import type { CardDocument } from '~/types/card';
import Btn from '../Btn.vue';

const props = defineProps<{ card: CardDocument }>();
const { snapshot } = useCardStudio();
const timerId = ref(props.card.timers[0]?.id ?? '');
const timeEntry = ref('');
const step = ref(60);
const stepLabel = (seconds: number) => seconds < 60 ? `${seconds}s` : `${seconds / 60}m`;
const error = ref('');
const definition = computed(() => props.card.timers.find(timer => timer.id === timerId.value) ?? props.card.timers[0]);
const state = computed(() => definition.value && snapshot.value?.cardId === props.card.id
  ? snapshot.value.timers.find(timer => timer.id === definition.value!.id) : undefined);
// "Ends at": wall-clock time a running countdown (or deadline) reaches zero.
const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | undefined;
onMounted(() => { tick = setInterval(() => { now.value = Date.now(); }, 1000); });
onBeforeUnmount(() => { if (tick) clearInterval(tick); });
const endsAt = computed(() => {
  const mode = definition.value?.mode;
  if (!mode || mode === 'countup') return '';
  const remaining = state.value?.valueMs ?? (mode === 'target' ? (definition.value!.targetEpochMs - now.value) : definition.value!.durationSeconds * 1000);
  if (remaining <= 0) return 'Time is up';
  const running = mode === 'target' || state.value?.running;
  const end = new Date(now.value + remaining).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return running ? `Ends at ${end}` : `Would end at ${end} if started now`;
});
const connected = computed(() => snapshot.value?.cardId === props.card.id && !!state.value?.runId);
const canOperate = computed(() => connected.value && !!window.cardStudio);
const initialValue = computed(() => {
  const timer = definition.value;
  if (!timer) return undefined;
  return timer.mode === 'countup' ? 0 : timer.mode === 'target' ? timer.targetEpochMs - Date.now() : timer.durationSeconds * 1000;
});
let disposed = false;
let queue = Promise.resolve();
onBeforeUnmount(() => { disposed = true; });
watch(() => props.card.id, () => {
  timerId.value = props.card.timers[0]?.id ?? '';
  timeEntry.value = '';
  error.value = '';
});
watch(timerId, () => { timeEntry.value = ''; error.value = ''; });

function operate(action: 'start' | 'pause' | 'reset' | 'adjust' | 'set', seconds?: number) {
  const cardId = props.card.id;
  const selectedTimerId = definition.value?.id;
  const runId = state.value?.runId;
  if (!selectedTimerId || !runId || !canOperate.value) return;
  error.value = '';
  queue = queue.then(async () => {
    if (disposed || snapshot.value?.cardId !== cardId) return;
    if (snapshot.value.timers.find(timer => timer.id === selectedTimerId)?.runId !== runId) {
      throw new Error('This timer was reset. Try the control again.');
    }
    await window.cardStudio!.timer(selectedTimerId, action, seconds, cardId, runId);
  }).catch(cause => {
    if (!disposed) error.value = cause instanceof Error ? cause.message : String(cause);
  });
}
function setTime() {
  const parts = timeEntry.value.trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some(part => !/^\d+$/.test(part))) {
    error.value = 'Enter seconds, minutes:seconds, or hours:minutes:seconds.';
    return;
  }
  const numbers = parts.map(Number);
  const minutes = parts.length > 1 ? numbers[parts.length - 2]! : 0;
  const seconds = numbers[parts.length - 1]!;
  if ((parts.length > 1 && seconds > 59) || (parts.length > 2 && minutes > 59)) {
    error.value = 'Minutes and seconds must be between 0 and 59.';
    return;
  }
  const desired = parts.length === 1 ? numbers[0]! : parts.length === 2 ? numbers[0]! * 60 + seconds : numbers[0]! * 3600 + minutes * 60 + seconds;
  if (desired !== Math.round((state.value?.valueMs ?? 0) / 1000)) operate('set', desired);
}
function displayTime(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return definition.value ? formatDuration(definition.value.durationSeconds) : '—';
  const seconds = Math.ceil(Math.abs(value) / 1000);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${value < 0 ? '−' : ''}${seconds >= 3600 ? `${pad(Math.floor(seconds / 3600))}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
function formatDuration(value: number) {
  const seconds = Math.max(0, Math.round(value));
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${seconds >= 3600 ? `${pad(Math.floor(seconds / 3600))}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
</script>

<style scoped>
.playlist-timer-controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-xs, 6px) var(--spacing-sm, 10px); min-width: 0; }
.playlist-timer-controls__source { display: flex; align-items: center; gap: 4px; color: var(--color-text-primary); font-size: var(--type-metadata-size, 11px); font-weight: 600; }
.playlist-timer-controls__source select { height: var(--panel-control-height, 30px); padding: 3px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.playlist-timer-controls__readout { display: grid; gap: 0; min-width: 96px; }
.playlist-timer-controls__readout strong { font: 600 22px var(--font-mono); font-variant-numeric: tabular-nums; line-height: 1.1; white-space: nowrap; }
.playlist-timer-controls__readout small { color: var(--color-text-secondary); font-size: var(--type-metadata-size, 11px); white-space: nowrap; }
.playlist-timer-controls__set, .playlist-timer-controls__transport, .playlist-timer-controls__adjustments { display: flex; gap: 4px; }
.playlist-timer-controls__set input { width: 72px; height: var(--panel-control-height, 30px); padding: 3px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: 500 13px var(--font-mono); font-variant-numeric: tabular-nums; }
.playlist-timer-controls__adjustments { flex-wrap: wrap; margin-left: auto; }
:deep(.btn) { min-height: var(--panel-control-height, 30px); padding: 3px 8px; white-space: nowrap; }
.playlist-timer-controls__adjustments { align-items: center; }
.playlist-timer-controls__steps { display: inline-flex; border: 1px solid var(--color-border); border-radius: var(--control-radius); overflow: hidden; }
.playlist-timer-controls__steps button { min-width: 34px; min-height: var(--panel-control-height, 30px); padding: 0 6px; color: var(--color-text-secondary); background: var(--color-background); border: 0; font-size: var(--type-metadata-size, 11px); font-weight: 600; }
.playlist-timer-controls__steps button + button { border-left: 1px solid var(--color-border); }
.playlist-timer-controls__steps button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); }
p { flex-basis: 100%; margin: 0; color: var(--color-danger); font-size: 12px; }
.playlist-timer-controls__ends { color: var(--color-accent) !important; font-weight: 600; }
</style>
