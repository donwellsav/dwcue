<template>
  <article class="quickplay-tile quickplay-card-tile" :class="{ 'show-mode': showMode, 'is-dragging': dragging }"
    :draggable="!showMode" @dragstart="dragStart" @dragend="dragging = false">
    <div class="quickplay-topline">
      <b class="quickplay-index">{{ position + 1 }}</b>
      <span class="quickplay-card-tile__kind">CARD</span>
      <button v-if="!showMode" type="button" class="quickplay-control quickplay-remove-button" aria-label="Remove card from QuickPlay"
        title="Remove card from QuickPlay" @click.stop="emit('remove')"><span class="material-symbols-rounded" aria-hidden="true">close</span></button>
    </div>
    <button type="button" class="quickplay-card-tile__show" :disabled="busy" title="Switch this card on and start its timers" @click="show">
      <CardThumbnail :card="item.card" />
      <strong>{{ item.displayName }}</strong>
      <span class="quickplay-card-tile__on">ON</span>
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
  </article>
</template>

<script setup lang="ts">
import type { CardItem } from '~/types/project';
import CardThumbnail from './cards/CardThumbnail.vue';
import { useStandaloneCard } from '~/composables/useStandaloneCard';
const props = defineProps<{ item: CardItem; position: number; hotkey?: unknown }>();
const emit = defineEmits<{ remove: [] }>();
const { uiMode } = useUiMode();
const showMode = computed(() => uiMode.value === 'playback');
const busy = ref(false);
const dragging = ref(false);
const error = ref('');
function dragStart(event: DragEvent) {
  if (!event.dataTransfer) return;
  dragging.value = true;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('quickplay-uuid', props.item.uuid);
  event.dataTransfer.setData('quickplay-slot', String(props.position));
}
async function show() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await useStandaloneCard().showCard(props.item); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { busy.value = false; }
}
</script>

<style scoped>
.quickplay-card-tile { position: relative; display: flex; min-height: 0; flex-direction: column; padding: 6px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden; }
.quickplay-topline { display: flex; align-items: center; gap: 6px; min-height: 24px; }
.quickplay-index { font-variant-numeric: tabular-nums; }
.quickplay-card-tile__kind { color: var(--color-text-secondary); font-size: 9px; letter-spacing: .08em; }
.quickplay-remove-button { margin-left: auto; }
.quickplay-card-tile__show { position: relative; display: flex; flex: 1; min-height: 0; flex-direction: column; align-items: stretch; justify-content: center; gap: 5px; padding: 4px; color: inherit; background: transparent; border: 0; text-align: start; }
.quickplay-card-tile__show :deep(.card-thumbnail) { width: 100%; min-height: 40px; flex: 1; background: #000; border-radius: var(--radius-sm); }
.quickplay-card-tile__show strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.quickplay-card-tile__show > .quickplay-card-tile__on { position: absolute; right: 8px; bottom: 8px; padding: 3px 7px; color: white; background: rgb(0 0 0 / .72); border-radius: var(--control-radius); font-size: 11px; font-weight: 700; }
.quickplay-card-tile p { margin: 3px 0 0; color: var(--color-danger); font-size: 10px; }
.quickplay-card-tile.is-dragging { opacity: .45; }
</style>
