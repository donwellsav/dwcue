<template>
    <div class="playlist-card-item__accordion" role="region" :aria-label="`${item.displayName} details`" @click.stop>
      <section v-if="item.card.timers.length" class="card-col card-col--clock" aria-label="Clock controls">
        <h4>Clock<small v-if="timerDefinition">{{ timerDefinition.name }}</small></h4>
        <CardPlaylistTimerControls :card="item.card" />
      </section>
      <section class="card-col card-col--preview" aria-label="Preview">
        <h4>Preview<span class="card-col__badge" :class="{ 'is-on': isOn, 'is-next': queued && !isOn }">{{ isOn ? 'On air' : queued ? 'Up next' : 'Off' }}</span></h4>
        <CardThumbnail class="playlist-card-item__preview" :card="item.card" />
      </section>
      <section class="card-col" aria-label="Playback">
        <h4>Playback</h4>
        <CardQuickEdit :item="item" section="playback" />
      </section>
      <section v-if="item.card.timers.length && !showMode" class="card-col" aria-label="Timer setup">
        <h4>Timer setup</h4>
        <CardQuickEdit :item="item" section="timer" />
      </section>
      <section v-if="!showMode" class="card-col" aria-label="Look">
        <h4>Look<button type="button" class="card-col__link" @click="editCard">Open in designer</button></h4>
        <CardQuickEdit :item="item" section="look" />
      </section>
      <section class="card-col card-col--music" aria-label="Music">
        <h4>Music<small v-if="musicCount">{{ musicCount }} ticked</small></h4>
        <CardLinkedMediaPlayer :item="item" />
      </section>
    </div>
</template>

<script setup lang="ts">
// The playlist card's former dropdown, moved unchanged into the bottom panel.
import type { CardItem } from '~/types/project';
import CardThumbnail from './CardThumbnail.vue';
import CardPlaylistTimerControls from './CardPlaylistTimerControls.vue';
import CardQuickEdit from '../CardQuickEdit.vue';
import CardLinkedMediaPlayer from '../CardLinkedMediaPlayer.vue';
import { cardMusicSelection } from '~/composables/useCardMusic';

const props = defineProps<{ item: CardItem }>();
const { active, outputSelected } = useCardStudio();
const { effectiveNextUuid } = useAudioEngine();
const { uiMode } = useUiMode();
const showMode = computed(() => uiMode.value === 'playback');
const isOn = computed(() => outputSelected.value && active.value?.id === props.item.card.id);
const queued = computed(() => effectiveNextUuid.value === props.item.uuid);
const timerDefinition = computed(() => props.item.card.timers[0]);
const musicCount = computed(() => cardMusicSelection(props.item).length);
function editCard() { useCardEditRequest().open(`card-item:${props.item.uuid}`, false); }
</script>

<style scoped>
.playlist-card-item__preview { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--radius-sm); background: #000; }
.playlist-card-item__accordion { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); align-items: start; gap: var(--spacing-xs, 6px); padding: var(--spacing-sm, 8px); background: var(--color-background); cursor: default; }
.card-col { display: grid; align-content: start; min-width: 0; background: var(--color-surface); border: 1px solid var(--color-border); }
.card-col--clock { grid-column: 1 / -1; }
.card-col h4 { display: flex; align-items: center; gap: var(--spacing-xs, 6px); min-height: var(--settings-row-height, 32px); margin: 0; padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); color: var(--color-text-primary); font-size: var(--type-panel-title-size, 12px); font-weight: 600; border-bottom: 1px solid var(--color-border); }
.card-col h4 small { color: var(--color-text-secondary); font-size: var(--type-metadata-size, 11px); font-weight: 500; }
.card-col__badge { margin-left: auto; padding: 1px 6px; color: var(--color-text-secondary); border: 1px solid var(--color-border); font-size: var(--type-metadata-size, 11px); font-weight: 600; }
.card-col__badge.is-on { color: #fff; background: var(--color-danger); border-color: var(--color-danger); }
.card-col__badge.is-next { color: var(--state-up-next-text); background: var(--state-up-next); border-color: var(--state-up-next); }
.card-col__link { margin-left: auto; padding: 0; color: var(--color-accent); background: none; border: 0; font-size: var(--type-metadata-size, 11px); font-weight: 500; cursor: pointer; }
.card-col--preview .playlist-card-item__preview { border-radius: 0; }
.card-col :deep(.playlist-timer-controls) { padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); border: 0; border-radius: 0; background: transparent; }
.card-col--music { grid-column: span 2; }
@media (max-width: 700px) { .card-col--music { grid-column: auto; } }
.card-col :deep(.linked-player) { padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); border: 0; border-top: 1px solid var(--color-border); border-radius: 0; background: transparent; }
.card-col :deep(.linked-player__kind), .card-col :deep(.linked-player__note) { display: none; }
</style>
