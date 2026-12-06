<template>
  <section class="card-music" aria-label="Card music" @click.stop @mousedown="keepPlayNextKeys">
    <button type="button" class="card-music__row card-music__switch" role="switch" @mousedown.prevent :aria-checked="item.autoPlayMusic !== false" :disabled="busy"
      @click="save(card => { card.autoPlayMusic = card.autoPlayMusic === false; })">
      <span><strong>Auto-play music</strong><small>Plays the ticked songs when this card goes on</small></span>
      <span class="card-music__track" :class="{ on: item.autoPlayMusic !== false }"><span /></span>
    </button>

    <div class="card-music__row card-music__player">
      <Btn type="button" :icon="mine && playing ? 'pause' : 'play_arrow'" text="" :aria-label="mine && playing ? 'Pause music' : 'Play music'"
        :title="mine && playing ? 'Pause' : 'Play'" :disabled="!selection.length" @click="mine && playing ? music.pause() : music.play(item)" />
      <Btn type="button" icon="stop" text="" aria-label="Stop music" title="Stop" :disabled="!mine" @click="music.stop()" />
      <Btn type="button" icon="skip_next" text="" aria-label="Next song" title="Next song" :disabled="!mine || music.queue.value.length < 2" @click="music.skip(item)" />
      <span class="card-music__now">
        <strong>{{ mine && song ? song.displayName : selection.length ? `${tracks.length} song${tracks.length === 1 ? '' : 's'} ticked` : 'No songs ticked' }}</strong>
        <small v-if="mine && song">{{ formatTime(music.position.value - music.inPoint(song)) }} / {{ formatTime(music.outPoint(song) - music.inPoint(song)) }}
          · {{ music.index.value + 1 }} of {{ music.queue.value.length }}</small>
      </span>
    </div>
    <input v-if="mine && song" class="card-music__seek" type="range" step="0.1" :min="music.inPoint(song)" :max="music.outPoint(song)"
      :value="music.position.value" :aria-label="`Seek ${song.displayName}`" @change="music.seek(Number(($event.target as HTMLInputElement).value))">

    <div class="card-music__row card-music__options">
      <label class="card-music__volume" :title="`Card music level ${volumeLabel}`">
        <span class="material-symbols-rounded" aria-hidden="true">volume_down</span>
        <!-- Never disabled, and it shows the level being dragged: a re-render while
             dragging would otherwise snap it back to the saved level. -->
        <input type="range" min="-60" max="12" step="0.5" :value="liveVolume ?? item.musicVolumeDb ?? 0" aria-label="Card music volume"
          @input="previewVolume" @change="commitVolume">
        <output>{{ volumeLabel }}</output>
      </label>
      <button type="button" class="card-music__toggle" role="switch" :aria-checked="!!item.musicShuffle" :class="{ on: item.musicShuffle }" :disabled="busy"
        @mousedown.prevent title="Play the ticked songs in random order" @click="save(card => { card.musicShuffle = !card.musicShuffle; })">
        <span class="material-symbols-rounded" aria-hidden="true">shuffle</span>Shuffle</button>
      <button type="button" class="card-music__toggle" role="switch" :aria-checked="!!item.musicLoop" :class="{ on: item.musicLoop }" :disabled="busy"
        @mousedown.prevent title="Start the list again after the last song while the card is on" @click="save(card => { card.musicLoop = !card.musicLoop; })">
        <span class="material-symbols-rounded" aria-hidden="true">repeat</span>Loop</button>
    </div>

    <ul class="card-music__list" aria-label="Songs for this card">
      <li v-for="entry in entries" :key="entry.item.uuid" :style="{ '--depth': entry.depth }">
        <label :class="{ 'is-playing': mine && song?.uuid === entry.item.uuid }">
          <input type="checkbox" @mousedown.prevent :checked="selection.includes(entry.item.uuid)" :disabled="busy || entry.inheritedFromGroup"
            :indeterminate.prop="entry.inheritedFromGroup" @change="toggle(entry.item.uuid)">
          <span class="card-music__swatch" :style="{ background: entry.item.color || 'var(--color-border)' }" />
          <span class="material-symbols-rounded" aria-hidden="true">{{ entry.item.type === 'group' ? 'folder' : 'music_note' }}</span>
          <span class="card-music__name">{{ entry.item.displayName }}</span>
          <small>{{ entry.item.type === 'group' ? `${entry.count} songs` : formatTime(trimmed(entry.item as AudioItem)) }}</small>
        </label>
      </li>
      <li v-if="!entries.length" class="card-music__empty">This show has no audio files yet.</li>
    </ul>
    <p v-if="music.error.value && mine" role="alert">{{ music.error.value }}</p>
  </section>
</template>

<script setup lang="ts">
import type { AudioItem, CardItem, PlaylistItem } from '~/types/project';
import Btn from './Btn.vue';
import { cardMusicSelection, useCardMusic } from '~/composables/useCardMusic';

const props = defineProps<{ item: CardItem }>();
const { currentProject, saveProject } = useProject();
const music = useCardMusic();
music.install();
const busy = ref(false);
const selection = computed(() => cardMusicSelection(props.item));
const tracks = computed(() => music.tracksFor(props.item));
const mine = computed(() => music.ownerUuid.value === props.item.uuid);
const playing = music.playing;
const song = music.current;

/** The show's songs and groups, in playlist order with group nesting. */
const entries = computed(() => {
  const out: { item: PlaylistItem; depth: number; count: number; inheritedFromGroup: boolean }[] = [];
  const picked = new Set(selection.value);
  const count = (item: PlaylistItem): number => item.type === 'audio' ? 1 : item.type === 'group' ? item.children.reduce((sum, child) => sum + count(child), 0) : 0;
  const walk = (items: PlaylistItem[], depth: number, inherited: boolean) => {
    for (const item of items) {
      if (item.type !== 'audio' && item.type !== 'group') continue;
      if (item.type === 'group' && !count(item)) continue;
      out.push({ item, depth, count: count(item), inheritedFromGroup: inherited });
      if (item.type === 'group') walk(item.children, depth + 1, inherited || picked.has(item.uuid));
    }
  };
  walk(currentProject.value?.items ?? [], 0, false);
  return out;
});
const trimmed = (track: AudioItem) => music.outPoint(track) - music.inPoint(track);
function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
const liveVolume = ref<number | null>(null);
// Same range as the card's playlist row: -60 (off) to +12 dB.
const volumeLabel = computed(() => {
  const db = liveVolume.value ?? props.item.musicVolumeDb ?? 0;
  return db <= -60 ? 'Off' : `${db > 0 ? '+' : ''}${Number(db.toFixed(1))} dB`;
});
const sliderLevel = (event: Event) => Math.min(12, Math.max(-60, Number((event.target as HTMLInputElement).value)));
function previewVolume(event: Event) {
  liveVolume.value = sliderLevel(event);
  music.setVolume(props.item, liveVolume.value);
}
function commitVolume(event: Event) {
  liveVolume.value = null;
  // Not through save(): that drops a change made while another save is in flight.
  props.item.musicVolumeDb = sliderLevel(event);
  void saveProject();
  (event.target as HTMLElement).blur();
}
async function save(update: (card: CardItem) => void) {
  if (busy.value) return;
  busy.value = true;
  update(props.item);
  await saveProject();
  busy.value = false;
}
// Space/Enter stay Play Next shortcuts: card controls never keep keyboard focus after a click.
function keepPlayNextKeys(event: MouseEvent) {
  const target = event.target as HTMLElement;
  // Never a slider: cancelling its mousedown stops it from being dragged at
  // all (the "locked" volume). The slider gives the keyboard back on release.
  if (target.closest('input[type="range"]')) return;
  if (target.closest('button, input[type="checkbox"], label')) event.preventDefault();
}
function toggle(uuid: string) {
  void save(card => {
    const next = new Set(cardMusicSelection(card));
    if (next.has(uuid)) next.delete(uuid); else next.add(uuid);
    card.musicUuids = [...next];
    card.linkedMediaUuid = undefined;
  });
}
</script>

<style scoped>
.card-music { display: grid; min-width: 0; }
.card-music__row { display: grid; align-items: center; gap: var(--spacing-xs, 6px); min-height: var(--settings-row-height, 32px); padding: 4px var(--spacing-sm, 8px); border-bottom: 1px solid var(--color-border); }
.card-music__options { grid-template-columns: minmax(0, 1fr) auto auto; }
.card-music__volume { display: flex; align-items: center; gap: 6px; min-width: 0; }
.card-music__volume input { flex: 1; min-width: 60px; accent-color: var(--color-accent); }
.card-music__volume output { min-width: 44px; font: 11px var(--font-mono); color: var(--color-text-secondary); text-align: right; }
.card-music__volume .material-symbols-rounded, .card-music__toggle .material-symbols-rounded { font-size: 16px; }
.card-music__toggle { display: inline-flex; align-items: center; gap: 3px; min-height: 26px; padding: 0 8px; color: var(--color-text-secondary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font-size: var(--type-metadata-size, 11px); font-weight: 600; cursor: pointer; }
.card-music__toggle.on { color: var(--color-accent-contrast, #fff); background: var(--color-accent); border-color: var(--color-accent); }
.card-music__switch { grid-template-columns: minmax(0, 1fr) auto; width: 100%; color: var(--color-text-primary); text-align: left; background: none; border-width: 0 0 1px; font: inherit; font-size: var(--type-metadata-size, 11px); cursor: pointer; }
.card-music__switch span:first-child { display: grid; gap: 1px; }
.card-music__switch small { color: var(--color-text-secondary); }
.card-music__track { position: relative; width: 30px; height: 16px; border-radius: 8px; background: var(--color-control); box-shadow: inset 0 0 0 1px var(--color-border-strong); transition: background-color var(--transition-base); }
.card-music__track > span { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; transition: transform var(--transition-base); }
.card-music__track.on { background: var(--color-accent); }
.card-music__track.on > span { transform: translateX(14px); }
.card-music__player { grid-template-columns: auto auto auto minmax(0, 1fr); }
.card-music__player :deep(.btn) { min-height: var(--panel-control-height, 30px); padding: 3px 6px; }
.card-music__now { display: grid; min-width: 0; }
.card-music__now strong { overflow: hidden; font-size: var(--type-metadata-size, 11px); text-overflow: ellipsis; white-space: nowrap; }
.card-music__now small { color: var(--color-text-secondary); font: 11px var(--font-mono); font-variant-numeric: tabular-nums; }
.card-music__seek { width: calc(100% - 2 * var(--spacing-sm, 8px)); margin: 4px var(--spacing-sm, 8px); accent-color: var(--color-accent); }
.card-music__list { max-height: 220px; margin: 0; padding: 2px 0; overflow-y: auto; list-style: none; }
.card-music__list label { display: grid; grid-template-columns: auto 4px auto minmax(0, 1fr) auto; align-items: center; gap: 6px; min-height: 26px;
  padding: 0 var(--spacing-sm, 8px) 0 calc(var(--spacing-sm, 8px) + var(--depth) * 14px); font-size: var(--type-metadata-size, 11px); cursor: pointer; }
.card-music__list label:hover { background: var(--color-surface-hover); }
.card-music__list label.is-playing { color: var(--color-accent); font-weight: 600; }
.card-music__list input { width: 15px; height: 15px; margin: 0; accent-color: var(--color-accent); }
.card-music__swatch { align-self: stretch; margin: 5px 0; }
.card-music__list .material-symbols-rounded { color: var(--color-text-secondary); font-size: 15px; }
.card-music__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card-music__list small { color: var(--color-text-secondary); font-variant-numeric: tabular-nums; }
.card-music__empty { padding: 8px; color: var(--color-text-secondary); font-size: 11px; }
p { margin: 0; padding: 4px var(--spacing-sm, 8px); color: var(--color-danger); font-size: 11px; }
</style>
