<template>
  <div class="card-properties-wrap">
  <div class="card-properties" :class="`card-properties--${mode}`">
    <section v-if="item.card.timers.length" class="card-col card-properties__clock" aria-label="Clock">
      <h4>Clock<small v-if="item.card.timers[0]">{{ item.card.timers[0].name }}</small></h4>
      <CardPlaylistTimerControls :card="item.card" />
    </section>
    <section class="card-col card-properties__preview" aria-label="Preview">
      <h4>Preview<span class="card-properties__badge" :class="{ 'is-on': isOn, 'is-next': queued && !isOn }">{{ isOn ? 'On air' : queued ? 'Up next' : 'Off' }}</span></h4>
      <CardThumbnail class="card-properties__thumb" :card="item.card" />
    </section>
    <section class="card-col" aria-label="Playback">
      <h4>Playback</h4>
      <CardQuickEdit :item="item" section="playback" />
    </section>
    <section v-if="mode === 'advanced' && item.card.timers.length" class="card-col" aria-label="Timer setup">
      <h4>Timer setup</h4>
      <CardQuickEdit :item="item" section="timer" />
    </section>
    <section v-if="mode === 'advanced'" class="card-col" aria-label="Look">
      <h4>Look<button type="button" class="card-properties__link" @click="editCard">Open in designer</button></h4>
      <CardQuickEdit :item="item" section="look" />
    </section>
  </div>
    <section class="card-col card-properties__side" aria-label="Music">
      <h4>Music<small v-if="musicCount">{{ musicCount }} ticked</small></h4>
      <CardLinkedMediaPlayer :item="item" :compact="mode === 'simple'" />
    </section>
  </div>
</template>

<script setup lang="ts">
import type { CardItem } from '~/types/project';
import CardThumbnail from './CardThumbnail.vue';
import CardPlaylistTimerControls from './CardPlaylistTimerControls.vue';
import CardQuickEdit from '../CardQuickEdit.vue';
import CardLinkedMediaPlayer from '../CardLinkedMediaPlayer.vue';
import { cardMusicSelection } from '~/composables/useCardMusic';

const props = defineProps<{ item: CardItem; mode: 'simple' | 'advanced' }>();
const { active, outputSelected } = useCardStudio();
const { effectiveNextUuid } = useAudioEngine();
const isOn = computed(() => outputSelected.value && active.value?.id === props.item.card.id);
const queued = computed(() => effectiveNextUuid.value === props.item.uuid);
const musicCount = computed(() => cardMusicSelection(props.item).length);
function editCard() { useCardEditRequest().open(`card-item:${props.item.uuid}`, false); }
</script>

<style scoped>
.card-properties-wrap { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 30%); align-items: stretch; gap: var(--spacing-xs, 6px); height: 100%; min-height: 0; }
.card-properties__side { margin: var(--spacing-xs, 6px) 0; overflow-y: auto; min-height: 0; }
.card-properties__side :deep(.card-music__list) { max-height: none; }
/* Same layout as the former card accordion: clock strip on top, bordered sections below. */
.card-properties { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); align-items: start; gap: var(--spacing-xs, 6px); min-width: 0; padding: var(--spacing-xs, 6px) 0; }
.card-col { display: grid; align-content: start; min-width: 0; background: var(--color-surface); border: 1px solid var(--color-border); }
.card-properties__clock { grid-column: 1 / -1; }
@container (max-width: 600px) { .card-properties--advanced .card-properties__music { grid-column: auto; } }
.card-col h4 { display: flex; align-items: center; gap: var(--spacing-xs, 6px); min-height: var(--settings-row-height, 32px); margin: 0; padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); color: var(--color-text-primary); font-size: var(--type-panel-title-size, 12px); font-weight: 600; border-bottom: 1px solid var(--color-border); }
.card-col h4 small { color: var(--color-text-secondary); font-size: var(--type-metadata-size, 11px); font-weight: 500; }
.card-properties__thumb { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #000; }
.card-properties__badge { margin-left: auto; padding: 1px 6px; color: var(--color-text-secondary); border: 1px solid var(--color-border); font-size: var(--type-metadata-size, 11px); font-weight: 600; }
.card-properties__badge.is-on { color: #fff; background: var(--color-danger); border-color: var(--color-danger); }
.card-properties__badge.is-next { color: var(--state-up-next-text); background: var(--state-up-next); border-color: var(--state-up-next); }
.card-properties__link { margin-left: auto; padding: 0; color: var(--color-accent); background: none; border: 0; font-size: var(--type-metadata-size, 11px); font-weight: 500; cursor: pointer; }
.card-col :deep(.playlist-timer-controls) { padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); }
</style>
