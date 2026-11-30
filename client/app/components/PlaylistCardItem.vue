<template>
  <div class="playlist-card-item" :class="{ 'is-selected': selected, 'is-expanded': expanded, 'show-mode': showMode, 'is-dragging': dragging, 'drag-over-top': dragPosition === 'top', 'drag-over-bottom': dragPosition === 'bottom' }"
    :data-item-uuid="item.uuid" :style="{ '--item-depth': depth }" :draggable="!showMode"
    @click="select" @dragstart="dragStart" @dragend="dragging = false" @dragover="dragOver" @dragleave="dragPosition = null" @drop="drop">
    <span class="playlist-card-item__rail" :style="{ backgroundColor: item.color }" aria-hidden="true"></span>
    <button type="button" class="playlist-card-item__expand" :aria-expanded="expanded" :aria-controls="`card-details-${item.uuid}`"
      :aria-label="expanded ? 'Collapse card' : 'Expand card'" :title="expanded ? 'Collapse card' : 'Expand card'" @click.stop="toggleExpanded">
      <span class="material-symbols-rounded" aria-hidden="true">{{ expanded ? 'expand_more' : 'chevron_right' }}</span>
    </button>
    <span class="playlist-card-item__index">{{ formatItemIndex(item.index) }}</span>
    <span class="playlist-card-item__identity">
      <strong>{{ item.displayName }}</strong>
      <small>{{ item.linkedMediaUuid ? 'Card · assigned audio' : 'Card · independent' }}</small>
    </span>
    <span class="playlist-card-item__timing" :class="{ 'is-on': isOn }">
      <strong>{{ timingDisplay }}</strong><small>{{ timingLabel }}</small>
    </span>
    <span class="playlist-card-item__actions" @click.stop>
      <Btn type="button" icon="fast_forward" text="" :class="{ 'is-queued': queued }" title="Set this card as Up Next" aria-label="Set card as Up Next" :disabled="setNextItemPending" @click="setNextItem(item.uuid)" />
      <Btn v-if="!showMode" type="button" icon="settings" text="" title="Edit this playlist card" aria-label="Edit card" @click="editCard" />
      <Btn v-if="!showMode" type="button" icon="delete" text="" title="Delete this playlist card" aria-label="Delete card" @click="removeCard" />
    </span>
    <span v-if="error" class="playlist-card-item__error" role="alert">{{ error }}</span>
    <div v-if="expanded" :id="`card-details-${item.uuid}`" class="playlist-card-item__accordion" role="region" :aria-label="`${item.displayName} details`" @click.stop>
      <div class="playlist-card-item__top">
        <div class="playlist-card-item__preview-wrap">
          <CardThumbnail class="playlist-card-item__preview" :card="item.card" />
          <span class="playlist-card-item__live" :class="{ 'is-on': isOn }">{{ isOn ? 'ON AIR' : queued ? 'UP NEXT' : 'OFF' }}<b>{{ timingDisplay }}</b></span>
        </div>
        <section class="playlist-card-item__panel" aria-label="Playback">
          <h4>Playback</h4>
          <CardQuickEdit :item="item" section="playback" />
        </section>
      </div>
      <section v-if="item.card.timers.length" class="playlist-card-item__panel" aria-label="Timer">
        <h4>Timer<small v-if="timerDefinition"> · {{ timerDefinition.name }}</small></h4>
        <CardPlaylistTimerControls :card="item.card" />
        <CardQuickEdit v-if="!showMode" :item="item" section="timer" />
      </section>
      <section v-if="!showMode" class="playlist-card-item__panel" aria-label="Look">
        <h4>Look<button type="button" class="playlist-card-item__designer" @click="editCard">Open in designer</button></h4>
        <CardQuickEdit :item="item" section="look" />
      </section>
      <details v-if="!showMode || item.linkedMediaUuid" class="playlist-card-item__panel" :open="!!item.linkedMediaUuid">
        <summary><h4>Assigned audio<small> · {{ item.linkedMediaUuid ? 'independent player, not a cue' : 'none' }}</small></h4></summary>
        <CardQuickEdit v-if="!showMode" :item="item" section="audio" />
        <CardLinkedMediaPlayer :item="item" />
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { CardItem, PlaylistItem } from '~/types/project';
import type { CardModule } from '~/types/card';
import CardThumbnail from './cards/CardThumbnail.vue';
import CardQuickEdit from './CardQuickEdit.vue';
import CardLinkedMediaPlayer from './CardLinkedMediaPlayer.vue';
import CardPlaylistTimerControls from './cards/CardPlaylistTimerControls.vue';
import Btn from './Btn.vue';
import { useManualPlaylistPlayback } from '~/composables/useManualPlaylistPlayback';

const props = defineProps<{ item: CardItem; depth: number }>();
const { selectedItem, selectedItems, currentProject, findItemByUuid, findItemByIndex, removeItem, updateIndices, saveProject, toggleItemSelection, requestDeleteFromButton, formatItemIndex } = useProject();
const { effectiveNextUuid, setNextItem, setNextItemPending } = useAudioEngine();
const { playNext: playNextPlaylistItem } = useManualPlaylistPlayback();
const { active, snapshot, outputSelected } = useCardStudio();
const { uiMode } = useUiMode();
const showMode = computed(() => uiMode.value === 'playback');
const selected = computed(() => selectedItem.value?.uuid === props.item.uuid);
const expandedCardUuid = useState<string>('playlist-card-accordion', () => '');
const expanded = computed(() => expandedCardUuid.value === props.item.uuid);
function toggleExpanded() { expandedCardUuid.value = expanded.value ? '' : props.item.uuid; }
const queued = computed(() => effectiveNextUuid.value === props.item.uuid);
const dragging = ref(false);
const dragPosition = ref<'top' | 'bottom' | null>(null);
const error = ref('');
const now = ref(Date.now());
const advancing = ref(false);
const previousTimerValues = new Map<string, number>();
const timerDefinition = computed(() => props.item.card.timers[0]);
const timerState = computed(() => {
  const definition = timerDefinition.value;
  return definition && snapshot.value?.cardId === props.item.card.id
    ? snapshot.value.timers.find(timer => timer.id === definition.id) : undefined;
});
const clockModule = computed(() => {
  let found: CardModule | undefined;
  const visit = (modules: CardModule[]) => { for (const module of modules) { if (!found && module.kind === 'clock') found = module; visit(module.children); } };
  visit(props.item.card.modules); return found;
});
const isOn = computed(() => outputSelected.value && active.value?.id === props.item.card.id);
function formatTimer(value: number) {
  const seconds = Math.ceil(Math.abs(value) / 1000); const pad = (part: number) => String(part).padStart(2, '0');
  return `${value < 0 ? '−' : ''}${seconds >= 3600 ? `${pad(Math.floor(seconds / 3600))}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
const timingDisplay = computed(() => {
  const definition = timerDefinition.value;
  if (definition) {
    const value = timerState.value?.valueMs ?? (definition.mode === 'countup' ? 0 : definition.mode === 'target' ? definition.targetEpochMs - now.value : definition.durationSeconds * 1000);
    return formatTimer(value);
  }
  const clock = clockModule.value;
  if (clock?.clockFormat === 'analog') return 'Analog';
  if (clock) {
    try { return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: clock.clockFormat === '12h', ...(clock.timeZone ? { timeZone: clock.timeZone } : {}) }).format(now.value); }
    catch { return 'Clock'; }
  }
  return 'Card';
});
const timingLabel = computed(() => timerDefinition.value
  ? isOn.value ? timerState.value?.running ? 'ON · Running' : 'ON · Paused' : 'Timer'
  : clockModule.value ? isOn.value ? 'ON · Clock' : 'Clock' : isOn.value ? 'ON' : 'Independent');
let clockInterval: ReturnType<typeof setInterval> | undefined;
onMounted(() => { if (clockModule.value) clockInterval = setInterval(() => { now.value = Date.now(); }, 1000); });
onBeforeUnmount(() => clearInterval(clockInterval));
function dragStart(event: DragEvent) {
  if (showMode.value || !event.dataTransfer) return;
  dragging.value = true;
  event.dataTransfer.effectAllowed = 'copyMove';
  event.dataTransfer.setData('item-uuid', props.item.uuid);
  if (selectedItems.value.has(props.item.uuid)) event.dataTransfer.setData('selected-items', JSON.stringify([...selectedItems.value]));
}
function dragOver(event: DragEvent) {
  if (showMode.value || !event.dataTransfer) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = event.dataTransfer.types.includes('quickplay-uuid') ? 'copy' : 'move';
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  dragPosition.value = event.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
}
function drop(event: DragEvent) {
  if (showMode.value || !currentProject.value) return;
  event.preventDefault(); event.stopPropagation(); dragPosition.value = null;
  const uuid = event.dataTransfer?.getData('item-uuid');
  if (!uuid) return;
  let ids = [uuid];
  const selectedData = event.dataTransfer?.getData('selected-items');
  if (selectedData) {
    try {
      const parsed = JSON.parse(selectedData);
      if (Array.isArray(parsed) && parsed.length) ids = [...new Set(parsed.filter((item): item is string => typeof item === 'string'))];
    } catch {}
  }
  if (ids.includes(props.item.uuid)) return;
  const moving = ids.flatMap(id => { const item = findItemByUuid(id); return item ? [item] : []; });
  if (!moving.length) return;
  const containsTarget = (item: PlaylistItem): boolean => item.uuid === props.item.uuid || (item.type === 'group' && item.children.some(containsTarget));
  if (moving.some(containsTarget)) return;
  for (const item of moving) removeItem(item.uuid);
  const target = findItemByUuid(props.item.uuid);
  if (!target) return;
  let parentArray = currentProject.value.items;
  if (target.index.length > 1) {
    const parent = findItemByIndex(target.index.slice(0, -1));
    if (parent?.type === 'group') parentArray = parent.children;
  }
  const targetPosition = parentArray.findIndex(item => item.uuid === target.uuid);
  if (targetPosition < 0) return;
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const after = event.clientY - rect.top >= rect.height / 2;
  parentArray.splice(targetPosition + (after ? 1 : 0), 0, ...moving);
  updateIndices(currentProject.value.items);
  void saveProject();
}
function select(event: MouseEvent) {
  if (showMode.value) return;
  toggleItemSelection(props.item.uuid, event.ctrlKey || event.metaKey, event.shiftKey);
}
function editCard() {
  useCardEditRequest().open(`card-item:${props.item.uuid}`, false);
}
function removeCard() {
  requestDeleteFromButton(props.item.uuid, 'playlist');
}
watch(snapshot, value => {
  if (!value || value.cardId !== props.item.card.id) { previousTimerValues.clear(); return; }
  for (const timer of value.timers) {
    const key = `${timer.id}:${timer.runId}`;
    const previous = previousTimerValues.get(key);
    previousTimerValues.set(key, timer.valueMs);
    if (!isOn.value || value.origin !== 'playlist' || !props.item.advanceOnTimerEnd || advancing.value || timer.mode === 'countup' || !timer.running) continue;
    if (previous !== undefined && previous > 0 && timer.valueMs <= 0) {
      advancing.value = true;
      void playNextPlaylistItem().catch(cause => { error.value = cause instanceof Error ? cause.message : String(cause); advancing.value = false; });
      break;
    }
  }
});
watch(isOn, on => { if (!on) { advancing.value = false; previousTimerValues.clear(); } });
</script>

<style scoped>
.playlist-card-item { position: relative; display: grid; grid-template-columns: auto auto auto minmax(0, 1fr) auto auto; align-items: center; gap: 10px; min-height: 44px; margin: 3px 0 3px calc(var(--item-depth) * 18px); padding: 5px 8px 5px 0; overflow: hidden; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); cursor: default; }
.playlist-card-item.is-selected { border-color: var(--color-accent); background: var(--color-surface-selected); }
.playlist-card-item[draggable="true"] { cursor: grab; }
.playlist-card-item.is-dragging { opacity: .45; }
.playlist-card-item.drag-over-top { box-shadow: inset 0 3px 0 var(--color-accent); }
.playlist-card-item.drag-over-bottom { box-shadow: inset 0 -3px 0 var(--color-accent); }
.playlist-card-item__rail { align-self: stretch; width: 4px; }
.playlist-card-item__index { min-width: 28px; color: var(--color-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; text-align: end; }
.playlist-card-item__preview { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--radius-sm); background: #000; }
.playlist-card-item__expand { display: grid; place-items: center; width: 26px; height: 26px; padding: 0; color: var(--color-text-secondary); background: transparent; border: 0; border-radius: var(--control-radius); }
.playlist-card-item__expand:hover { color: var(--color-text-primary); background: var(--color-surface-hover); }
.playlist-card-item__accordion { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); align-items: start; gap: 8px; padding: 10px; background: var(--color-background); border-top: 1px solid var(--color-border); cursor: default; container-type: inline-size; }
.playlist-card-item__top { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(180px, 260px) minmax(0, 1fr); gap: 8px; }
.playlist-card-item__preview-wrap { position: relative; }
.playlist-card-item__live { position: absolute; left: 6px; bottom: 6px; display: flex; align-items: center; gap: 6px; padding: 2px 7px; color: #fff; background: rgba(0, 0, 0, .7); border-radius: 4px; font-size: 10px; font-weight: 700; letter-spacing: .04em; }
.playlist-card-item__live b { font: 600 12px var(--font-mono); font-variant-numeric: tabular-nums; letter-spacing: 0; }
.playlist-card-item__live.is-on { background: var(--color-danger, #d33); }
.playlist-card-item__panel { display: grid; align-content: start; gap: 8px; min-width: 0; padding: 8px 10px 10px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
.playlist-card-item__panel h4 { display: flex; align-items: center; gap: 4px; margin: 0; color: var(--color-text-primary); font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.playlist-card-item__panel h4 small { color: var(--color-text-secondary); font-weight: 500; letter-spacing: 0; text-transform: none; }
.playlist-card-item__panel summary { list-style: none; cursor: pointer; }
.playlist-card-item__panel summary::-webkit-details-marker { display: none; }
.playlist-card-item__panel summary h4::before { content: '▸'; color: var(--color-text-secondary); }
.playlist-card-item__panel[open] summary h4::before { content: '▾'; }
.playlist-card-item__panel :deep(.playlist-timer-controls), .playlist-card-item__panel :deep(.linked-player) { padding: 0; border: 0; background: transparent; }
.playlist-card-item__panel :deep(.linked-player__kind) { display: none; }
.playlist-card-item__designer { margin-left: auto; padding: 2px 6px; color: var(--color-accent); background: transparent; border: 0; font-size: 11px; letter-spacing: 0; text-transform: none; cursor: pointer; }
@container (max-width: 520px) { .playlist-card-item__top { grid-template-columns: 1fr; } }
.playlist-card-item__identity { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
.playlist-card-item__identity strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.playlist-card-item__identity small { color: var(--color-text-secondary); }
.playlist-card-item__error { grid-column: 1 / -1; max-width: none; color: var(--color-danger); font-size: 12px; }
.playlist-card-item__timing { display: flex; min-width: 82px; flex-direction: column; align-items: flex-end; font-variant-numeric: tabular-nums; }
.playlist-card-item__timing strong { font-size: 16px; line-height: 1.1; white-space: nowrap; }
.playlist-card-item__timing small { color: var(--color-text-secondary); white-space: nowrap; }
.playlist-card-item__timing.is-on strong { color: var(--color-accent); }
.playlist-card-item__actions { display: flex; align-items: center; gap: 4px; }
.playlist-card-item__actions .is-queued { color: var(--state-up-next-text); border-color: var(--state-up-next); background: var(--state-up-next); }
.playlist-card-item.show-mode .playlist-card-item__actions { margin-right: 4px; }
</style>
