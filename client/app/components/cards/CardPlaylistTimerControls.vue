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
    </div>
    <div class="playlist-timer-controls__set">
      <input v-model="timeEntry" type="text" inputmode="numeric" aria-label="Set timer time" placeholder="15:00"
        title="Enter seconds, minutes:seconds, or hours:minutes:seconds" :disabled="!canOperate" @keydown.enter.prevent="setTime" />
      <Btn type="button" text="Set" :disabled="!canOperate" @click="setTime" />
    </div>
    <div class="playlist-timer-controls__transport" role="group" aria-label="Timer operation">
      <Btn type="button" text="Start" :disabled="!canOperate" @click="operate('start')" />
      <Btn type="button" text="Pause" :disabled="!canOperate || definition?.mode === 'target'"
        :title="definition?.mode === 'target' ? 'Fixed-deadline timers cannot pause' : undefined" @click="operate('pause')" />
      <Btn type="button" text="Reset" :disabled="!canOperate" @click="operate('reset')" />
    </div>
    <div class="playlist-timer-controls__adjustments" role="group" aria-label="Adjust timer">
      <Btn v-for="seconds in [-30, -60, -300, -600, 30, 60, 300, 600]" :key="seconds" type="button"
        :text="`${seconds > 0 ? '+' : '−'}${Math.abs(seconds) < 60 ? '30s' : `${Math.abs(seconds) / 60}m`}`"
        :disabled="!canOperate" @click="operate('adjust', seconds)" />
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
const error = ref('');
const definition = computed(() => props.card.timers.find(timer => timer.id === timerId.value) ?? props.card.timers[0]);
const state = computed(() => definition.value && snapshot.value?.cardId === props.card.id
  ? snapshot.value.timers.find(timer => timer.id === definition.value!.id) : undefined);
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
.playlist-timer-controls { display: grid; grid-template-columns: auto minmax(105px, auto) auto; align-items: center; gap: 7px; min-width: 0; padding: 8px; border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
.playlist-timer-controls__source { display: grid; gap: 3px; color: var(--color-text-secondary); font-size: 11px; }
.playlist-timer-controls__source select { height: var(--panel-control-height, 30px); padding: 3px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.playlist-timer-controls__readout { display: grid; gap: 2px; min-width: 0; }
.playlist-timer-controls__readout strong { font: 600 20px var(--font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.playlist-timer-controls__readout small { overflow: hidden; color: var(--color-text-secondary); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.playlist-timer-controls__set, .playlist-timer-controls__transport { display: flex; gap: 4px; }
.playlist-timer-controls__set input { width: 76px; min-width: 0; height: var(--panel-control-height, 30px); padding: 3px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: 500 13px var(--font-mono); font-variant-numeric: tabular-nums; }
.playlist-timer-controls__transport { grid-column: 1 / -1; }
.playlist-timer-controls__adjustments { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; }
:deep(.btn) { min-height: var(--panel-control-height, 30px); padding: 3px 6px; }
p { grid-column: 1 / -1; margin: 0; color: var(--color-danger); font-size: 12px; }
@container (max-width: 620px) {
  .playlist-timer-controls { grid-template-columns: 1fr auto; }
  .playlist-timer-controls__set { grid-column: 1 / -1; }
  .playlist-timer-controls__adjustments { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
</style>
