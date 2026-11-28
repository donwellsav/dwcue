<template>
  <section v-if="options.length" class="card-timer-controls" aria-label="Operating timers">
    <label class="runtime-choice">Operate
      <select v-model="runtimeKey" aria-label="Timer runtime" :title="selected?.label || 'Selected runtime unavailable'">
        <option v-if="!selected" :value="runtimeKey" disabled>{{ runtimeKey ? 'Selected runtime unavailable' : 'Choose a runtime…' }}</option>
        <option v-for="option in options" :key="option.key" :value="option.key">{{ option.label }}</option>
      </select>
    </label>
    <template v-if="selected">
      <label>Timer<select :value="source?.id || sourceId" aria-label="Timer source" @change="sourceId = ($event.target as HTMLSelectElement).value">
        <option v-if="sourceId && !source" :value="sourceId" disabled>Selected timer unavailable</option>
        <option v-for="timer in selected.document.timers" :key="timer.id" :value="timer.id">{{ timer.name || 'Unnamed timer' }}</option>
      </select></label>
      <div class="timer-readout"><strong role="timer" aria-live="off" :aria-label="`Time for ${source?.name || 'selected source'}`">{{ displayTime(state?.valueMs) }}</strong><small>{{ !source ? 'Choose another timer' : !state?.runId ? 'Waiting for native state' : state.running ? 'Running' : 'Stopped / paused' }}</small></div>
      <div class="timer-set"><input v-model="timeEntry" type="text" inputmode="numeric" aria-label="Set timer time" placeholder="15:00" title="Enter seconds, minutes:seconds, or hours:minutes:seconds" :disabled="!connected || !state?.runId" @keydown.enter.prevent="setTime" /><Btn type="button" text="Set" :disabled="!connected || !state?.runId" @click="setTime" /></div>
      <div class="timer-transport" role="group" aria-label="Timer operation">
        <Btn v-for="action in ['start', 'pause', 'reset'] as const" :key="action" type="button" :text="action === 'start' ? 'Start' : action === 'pause' ? 'Pause' : 'Reset'"
          :disabled="!connected || !state?.runId || (action === 'pause' && state.mode === 'target')"
          :title="action === 'pause' && state?.mode === 'target' ? 'Fixed-deadline timers cannot pause. Reset stops the timer.' : undefined" @click="operate(action)" />
      </div>
      <div class="timer-adjustments" role="group" aria-label="Adjust selected timer">
        <Btn v-for="seconds in [-30, -60, -300, -600, 30, 60, 300, 600]" :key="seconds" type="button" :text="`${seconds > 0 ? '+' : '−'}${Math.abs(seconds) < 60 ? '30 sec' : `${Math.abs(seconds) / 60} min`}`"
          :disabled="!connected || !state?.runId" @click="operate('adjust', seconds)" />
      </div>
    </template>
    <p v-else role="status">{{ runtimeKey ? 'That card or music run is no longer available. Choose the runtime you want to operate.' : 'Choose the applied, playlist or group clock you want to operate.' }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { AssignedCardTimers, AssignedCardTimerTarget, CardDocument, CardSnapshot } from '~/types/card';
import Btn from '../Btn.vue';
const props = defineProps<{ manualCard: CardDocument | null; manualSnapshot: CardSnapshot | null; assigned: AssignedCardTimers; connected: boolean }>();
const { currentProject, findItemByUuid, projectHydrationStatus } = useProject();
const server = useLiveplayServer();
type RuntimeOption = { key: string; label: string; document: CardDocument; snapshot: CardSnapshot | null; target: AssignedCardTimerTarget | null };
const runtimeKey = useState('cards-operating-runtime', () => '');
const sourceId = ref('');
const timeEntry = ref('');
const error = ref('');
const options = computed<RuntimeOption[]>(() => {
  const result: RuntimeOption[] = [];
  if (props.manualCard?.timers.length) result.push({ key: 'manual', label: `Applied · ${props.manualCard.name}`, document: props.manualCard,
    snapshot: props.manualSnapshot?.cardId === props.manualCard.id ? props.manualSnapshot : null, target: null });
  if (!server.connected || server.cueStartsBlocked || projectHydrationStatus.value !== 'ready' || !server.projectSessionId || props.assigned.session !== server.projectSessionId) return result;
  for (const entry of props.assigned.timers) {
    if (!entry.active || !entry.runId || !entry.snapshot.timers.length) continue;
    const group = entry.key.startsWith('group:') ? findItemByUuid(entry.key.slice(6)) : null;
    const document = entry.key === 'playlist' ? currentProject.value?.settings.videoStandbyCard : group?.type === 'group' ? group.card : null;
    if (!document?.timers.length || document.id !== entry.snapshot.cardId) continue;
    result.push({ key: entry.key, label: `${entry.key === 'playlist' ? 'Playlist' : `Group · ${group!.displayName}`} · ${document.name}`, document,
      snapshot: entry.snapshot, target: { session: server.projectSessionId, key: entry.key, cardId: document.id, runId: entry.runId } });
  }
  return result;
});
// The only available clock needs no extra selection on first use. Once a
// runtime is chosen, its disappearance must not select another clock for us.
watch(options, available => { if (!runtimeKey.value && available.length === 1) runtimeKey.value = available[0]!.key; }, { immediate: true });
// A vanished assignment never falls through to the manual clock.
const selected = computed(() => options.value.find(option => option.key === runtimeKey.value));
const source = computed(() => selected.value?.document.timers.find(timer => timer.id === sourceId.value));
const state = computed(() => selected.value?.snapshot?.timers.find(timer => timer.id === source.value?.id));
watch([runtimeKey, () => selected.value?.document.timers], ([key, timers], previous) => {
  if (key !== previous?.[0]) {
    sourceId.value = timers?.[0]?.id || '';
    timeEntry.value = '';
    error.value = '';
  } else if (!sourceId.value && timers?.length) sourceId.value = timers[0]!.id;
}, { immediate: true });
let disposed = false;
watch(sourceId, () => { timeEntry.value = ''; error.value = ''; });
let queue = Promise.resolve();
onBeforeUnmount(() => { disposed = true; });
function operate(action: 'start' | 'pause' | 'reset' | 'adjust' | 'set', seconds?: number) {
  const expected = selected.value;
  const timerId = source.value?.id;
  const timerRunId = state.value?.runId;
  if (!expected || !timerId || !timerRunId || !props.connected) return;
  error.value = '';
  // Capture the clicked scope/source before queuing, not after the operator
  // changes selection. Accepted repeated adjustments remain in their order.
  queue = queue.then(async () => {
    if (disposed) return;
    const current = options.value.find(option => option.key === expected.key);
    if (!props.connected || !current || current.document.id !== expected.document.id ||
        JSON.stringify(current.target) !== JSON.stringify(expected.target) || current.snapshot?.timers.find(timer => timer.id === timerId)?.runId !== timerRunId) {
      throw new Error('The selected card or music run changed. Timer command was not sent.');
    }
    const api = window.cardStudio;
    if (!api) throw new Error('Native timer controls are unavailable.');
    if (expected.target) await api.assignedTimer(expected.target, timerId, action, seconds);
    else await api.timer(timerId, action, seconds, expected.document.id, timerRunId);
  }).catch(cause => { if (!disposed) error.value = cause instanceof Error ? cause.message : String(cause); });
}
function setTime() {
  const valueMs = state.value?.valueMs;
  if (valueMs === undefined) return;
  const parts = timeEntry.value.trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some(part => !/^\d+$/.test(part))) {
    error.value = 'Enter time as seconds, minutes:seconds, or hours:minutes:seconds.'; return;
  }
  const numbers = parts.map(Number);
  const minutes = parts.length > 1 ? numbers[parts.length - 2]! : 0;
  const seconds = numbers[parts.length - 1]!;
  if ((parts.length > 1 && seconds > 59) || (parts.length > 2 && minutes > 59)) {
    error.value = 'Minutes and seconds must be between 0 and 59.'; return;
  }
  const desiredSeconds = parts.length === 1 ? numbers[0]! : parts.length === 2 ? numbers[0]! * 60 + seconds : numbers[0]! * 3600 + minutes * 60 + seconds;
  if (desiredSeconds !== Math.round(valueMs / 1000)) operate('set', desiredSeconds);
}
function displayTime(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const seconds = Math.ceil(Math.abs(value) / 1000);
  const pad = (part: number) => String(part).padStart(2, '0');
  return (value < 0 ? '−' : '') + (seconds >= 3600 ? `${pad(Math.floor(seconds / 3600))}:` : '') + `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
</script>

<style scoped>
.card-timer-controls { display: grid; grid-template-columns: minmax(145px, 1fr) minmax(115px, 150px) auto auto auto minmax(230px, auto); align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
label { display: grid; gap: 3px; min-width: 0; font-size: 11px; color: var(--color-text-primary); }
select { width: 100%; min-width: 0; height: var(--panel-control-height, 30px); padding: 3px 6px; border: 1px solid var(--color-border); border-radius: var(--control-radius); color: var(--color-text-primary); background: var(--color-background); text-overflow: ellipsis; }
select:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.timer-readout { display: grid; gap: 3px; white-space: nowrap; }
[role=timer] { font: 600 20px var(--font-mono); font-variant-numeric: tabular-nums; min-width: 7ch; }
small { font-size: 10px; color: var(--color-text-primary); }
.timer-transport { display: flex; gap: 4px; }
.timer-set { display: flex; align-items: center; gap: 4px; }
.timer-set input { width: 76px; min-width: 0; height: var(--panel-control-height, 30px); padding: 3px 6px; border: 1px solid var(--color-border); border-radius: var(--control-radius); color: var(--color-text-primary); background: var(--color-background); font: 500 13px var(--font-mono); font-variant-numeric: tabular-nums; }
.timer-adjustments { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
:deep(.btn) { min-height: var(--panel-control-height, 30px); padding: 3px 6px; }
p { margin: 0; font-size: 12px; }
p[role=alert] { grid-column: 1 / -1; border-inline-start: 3px solid var(--color-danger); padding-inline-start: 6px; }
@container (max-width: 820px) { .card-timer-controls { grid-template-columns: minmax(130px, 1fr) minmax(110px, 1fr) auto auto; } .timer-adjustments { grid-column: 1 / -1; grid-template-columns: repeat(8, minmax(0, 1fr)); } }
@container (max-width: 520px) { .card-timer-controls { grid-template-columns: 1fr 1fr; } .timer-adjustments { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
