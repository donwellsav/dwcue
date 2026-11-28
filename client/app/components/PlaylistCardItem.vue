<template>
  <div class="playlist-card-item" :class="{ 'is-selected': selected, 'show-mode': showMode, 'is-dragging': dragging, 'drag-over-top': dragPosition === 'top', 'drag-over-bottom': dragPosition === 'bottom' }"
    :data-item-uuid="item.uuid" :style="{ '--item-depth': depth }" :draggable="!showMode"
    @click="select" @dragstart="dragStart" @dragend="dragging = false" @dragover="dragOver" @dragleave="dragPosition = null" @drop="drop">
    <span class="playlist-card-item__rail" :style="{ backgroundColor: item.color }" aria-hidden="true"></span>
    <span class="playlist-card-item__index">{{ formatItemIndex(item.index) }}</span>
    <CardThumbnail class="playlist-card-item__preview" :card="item.card" />
    <span class="playlist-card-item__identity">
      <strong>{{ item.displayName }}</strong>
      <small>Card · independent</small>
    </span>
    <span v-if="error" class="playlist-card-item__error" role="alert">{{ error }}</span>
    <span class="playlist-card-item__actions" @click.stop>
      <Btn type="button" icon="fast_forward" text="" :class="{ 'is-queued': queued }" title="Set this card as Up Next" aria-label="Set card as Up Next" :disabled="setNextItemPending" @click="setNextItem(item.uuid)" />
      <Btn type="button" icon="play_arrow" text="" title="Show this card on video output" aria-label="Show card" :disabled="busy" @click="showCard" />
      <Btn v-if="!showMode" type="button" icon="settings" text="" title="Edit this playlist card" aria-label="Edit card" @click="editCard" />
      <Btn v-if="!showMode" type="button" icon="delete" text="" title="Delete this playlist card" aria-label="Delete card" @click="removeCard" />
    </span>
    <CardQuickEdit v-if="selected && !showMode" :item="item" />
  </div>
</template>

<script setup lang="ts">
import type { CardItem, PlaylistItem } from '~/types/project';
import CardThumbnail from './cards/CardThumbnail.vue';
import CardQuickEdit from './CardQuickEdit.vue';
import Btn from './Btn.vue';
import { useStandaloneCard } from '~/composables/useStandaloneCard';

const props = defineProps<{ item: CardItem; depth: number }>();
const { selectedItem, selectedItems, currentProject, findItemByUuid, findItemByIndex, removeItem, updateIndices, saveProject, toggleItemSelection, requestDeleteFromButton, formatItemIndex } = useProject();
const { effectiveNextUuid, setNextItem, setNextItemPending } = useAudioEngine();
const { showCard: showStandalone } = useStandaloneCard();
const { uiMode } = useUiMode();
const showMode = computed(() => uiMode.value === 'playback');
const selected = computed(() => selectedItem.value?.uuid === props.item.uuid);
const queued = computed(() => effectiveNextUuid.value === props.item.uuid);
const busy = ref(false);
const dragging = ref(false);
const dragPosition = ref<'top' | 'bottom' | null>(null);
const error = ref('');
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
async function showCard() {
  if (busy.value || !window.cardStudio) return;
  busy.value = true; error.value = '';
  try {
    await showStandalone(props.item);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally { busy.value = false; }
}
</script>

<style scoped>
.playlist-card-item { position: relative; display: grid; grid-template-columns: auto auto 96px minmax(0, 1fr) auto; align-items: center; gap: 10px; min-height: var(--playlist-row-height, 64px); margin: 3px 0 3px calc(var(--item-depth) * 18px); padding: 5px 8px 5px 0; overflow: hidden; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); cursor: default; }
.playlist-card-item.is-selected { border-color: var(--color-accent); background: var(--color-surface-selected); }
.playlist-card-item[draggable="true"] { cursor: grab; }
.playlist-card-item.is-dragging { opacity: .45; }
.playlist-card-item.drag-over-top { box-shadow: inset 0 3px 0 var(--color-accent); }
.playlist-card-item.drag-over-bottom { box-shadow: inset 0 -3px 0 var(--color-accent); }
.playlist-card-item__rail { align-self: stretch; width: 4px; }
.playlist-card-item__index { min-width: 28px; color: var(--color-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; text-align: end; }
.playlist-card-item__preview { width: 96px; height: 54px; overflow: hidden; border-radius: var(--radius-sm); background: #000; }
.playlist-card-item__identity { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
.playlist-card-item__identity strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.playlist-card-item__identity small { color: var(--color-text-secondary); }
.playlist-card-item__error { max-width: 260px; color: var(--color-danger); font-size: 12px; }
.playlist-card-item__actions { display: flex; align-items: center; gap: 4px; }
.playlist-card-item__actions .is-queued { color: var(--state-up-next-text); border-color: var(--state-up-next); background: var(--state-up-next); }
.playlist-card-item.show-mode .playlist-card-item__actions { margin-right: 4px; }
</style>
