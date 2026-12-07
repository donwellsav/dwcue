<template>
    <div class="card-panel">
    <div class="playlist-card-item__accordion" role="region" :aria-label="`${item.displayName} details`" @click.stop>
      <section v-if="item.card.timers.length" class="card-col card-col--clock" aria-label="Clock controls">
        <h4>Clock<small v-if="timerDefinition">{{ timerDefinition.name }}</small></h4>
        <CardPlaylistTimerControls :card="item.card" />
      </section>
      <section class="card-col card-col--preview" aria-label="Preview">
        <h4>Preview
          <span class="card-col__badge" :class="{ 'is-on': isOn, 'is-next': queued && !isOn }">{{ isOn ? 'On air' : queued ? 'Up next' : 'Off' }}</span></h4>
        <div class="playlist-card-item__preview card-col__live">
          <CardScene :document="item.card" :snapshot="isOn ? snapshot : null" :live="isOn" :project-bands="projectBands" />
        </div>
        <!-- Apply changes here, without opening the designer. On air it updates
             the output; off air it loads the card, unless another card is on air. -->
        <div class="card-col__actions">
          <Btn type="button" :icon="isOn ? 'cast' : 'check'" :text="updateNote || (isOn ? 'Update on output' : 'Apply changes')"
            :title="applyTitle" :disabled="updating || otherOnAir" @click="updateOnOutput" />
        </div>
        <div v-if="!showMode" class="card-col__actions">
          <Btn type="button" icon="content_copy" text="Duplicate" title="Duplicate this card in the playlist" @click="duplicateItems([item.uuid])" />
          <Btn type="button" icon="save" :text="savedNote || 'Save look'" title="Save this card's look to your card library" :disabled="saving" @click="saveLook" />
        </div>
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
    </div>
    <section class="card-col card-col--music card-panel__music" aria-label="Music">
      <h4>Music<small v-if="musicCount">{{ musicCount }} ticked</small></h4>
      <CardLinkedMediaPlayer :item="item" />
    </section>
  </div>
</template>

<script setup lang="ts">
// The playlist card's former dropdown, moved unchanged into the bottom panel.
import type { CardItem } from '~/types/project';
import CardScene from './CardScene.vue';
import { normalizeCountdownColorBands } from '~/types/project';
import CardPlaylistTimerControls from './CardPlaylistTimerControls.vue';
import CardQuickEdit from '../CardQuickEdit.vue';
import CardLinkedMediaPlayer from '../CardLinkedMediaPlayer.vue';
import { cardMusicSelection } from '~/composables/useCardMusic';
import { prepareCardForOutput } from '~/utils/cardOutput';

const props = defineProps<{ item: CardItem }>();
const { active, outputSelected, snapshot } = useCardStudio();
// Same warning colours the output uses.
const { currentProject, findItemByUuid } = useProject();
const projectBands = computed(() => normalizeCountdownColorBands(currentProject.value?.settings?.countdownColorBands));
const { effectiveNextUuid } = useAudioEngine();
const { uiMode } = useUiMode();
const showMode = computed(() => uiMode.value === 'playback');
const isOn = computed(() => outputSelected.value && active.value?.id === props.item.card.id);
const queued = computed(() => effectiveNextUuid.value === props.item.uuid);
const timerDefinition = computed(() => props.item.card.timers[0]);
// Ticked entries still in the show; a deleted song is not counted.
const musicCount = computed(() => cardMusicSelection(props.item).filter(uuid => findItemByUuid(uuid)).length);
const { duplicateItems } = useProject();
const saving = ref(false); const savedNote = ref('');
async function saveLook() {
  if (!window.cardStudio) return;
  saving.value = true;
  try {
    await window.cardStudio.savePreset(JSON.parse(JSON.stringify(toRaw(props.item.card))));
    savedNote.value = 'Saved ✓';
  } catch { savedNote.value = 'Save failed'; }
  finally { saving.value = false; setTimeout(() => { savedNote.value = ''; }, 2500); }
}
// Applying while a different card is on air would replace it on the output.
const otherOnAir = computed(() => outputSelected.value && !!active.value && active.value.id !== props.item.card.id);
const applyTitle = computed(() => otherOnAir.value
  ? 'Another card is on air; take it off before applying this card'
  : isOn.value ? 'Show this card\'s current changes on the video output' : 'Apply this card\'s changes');
const updating = ref(false); const updateNote = ref('');
async function updateOnOutput() {
  if (!window.cardStudio || otherOnAir.value) return;
  updating.value = true;
  try {
    const card = await prepareCardForOutput(props.item.card, currentProject.value?.settings.countdownColorBands);
    // Another card went on air meanwhile: never replace it.
    if (otherOnAir.value) return;
    // Keep it a playlist card on air: running timers carry on.
    await window.cardStudio.apply(card, 'playlist');
    updateNote.value = 'Updated ✓';
  } catch (cause) {
    updateNote.value = 'Update failed';
    console.warn('[card] update on output failed', cause);
  } finally { updating.value = false; setTimeout(() => { updateNote.value = ''; }, 2500); }
}
function editCard() { useCardEditRequest().open(`card-item:${props.item.uuid}`, false); }
</script>

<style scoped>
/* Left: even grid of sections under a full-width clock. Right: full-height music. */
.card-panel { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 32%); align-items: stretch; gap: var(--spacing-sm, 8px); height: 100%; min-height: 0; padding: var(--spacing-xs, 6px) 0; }
.playlist-card-item__accordion { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: min-content; align-content: start; gap: var(--spacing-sm, 8px); min-width: 0; min-height: 0; overflow-y: auto; cursor: default; }
@container (min-width: 1100px) { .playlist-card-item__accordion { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.card-col { display: flex; flex-direction: column; min-width: 0; background: var(--color-surface); border: 1px solid var(--color-border); }
.card-col--clock { grid-column: 1 / -1; }
.card-panel__music { min-height: 0; overflow: hidden; }
.card-panel__music :deep(.card-music) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.card-panel__music :deep(.card-music__list) { flex: 1; max-height: none; min-height: 0; }
.card-col h4 { display: flex; flex: none; align-items: center; gap: var(--spacing-xs, 6px); min-height: var(--settings-row-height, 32px); margin: 0; padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); color: var(--color-text-primary); font-size: var(--type-panel-title-size, 12px); font-weight: 600; border-bottom: 1px solid var(--color-border); }
.card-col h4 small { color: var(--color-text-secondary); font-size: var(--type-metadata-size, 11px); font-weight: 500; }
.card-col__badge { margin-left: auto; padding: 1px 6px; color: var(--color-text-secondary); border: 1px solid var(--color-border); font-size: var(--type-metadata-size, 11px); font-weight: 600; }
.card-col__badge.is-on { color: #fff; background: var(--color-danger); border-color: var(--color-danger); }
.card-col__badge.is-next { color: var(--state-up-next-text); background: var(--state-up-next); border-color: var(--state-up-next); }
.card-col__link { margin-left: auto; padding: 0; color: var(--color-accent); background: none; border: 0; font-size: var(--type-metadata-size, 11px); font-weight: 500; cursor: pointer; }
.playlist-card-item__preview { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #000; }
.card-col :deep(.playlist-timer-controls) { padding: var(--spacing-xs, 4px) var(--spacing-sm, 8px); border: 0; border-radius: 0; background: transparent; }
.card-col :deep(.linked-player__kind), .card-col :deep(.linked-player__note) { display: none; }
@container (max-width: 720px) { .card-panel { grid-template-columns: 1fr; height: auto; } .playlist-card-item__accordion { grid-template-columns: 1fr; } }
.card-col__actions { display: grid; grid-template-columns: 1fr; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--color-border); }
.card-col__actions :deep(.btn) { justify-content: center; min-height: var(--panel-control-height, 30px); }
.card-col__live { position: relative; }
.card-col__live :deep(.card-scene) { position: absolute; inset: 0; }
</style>
