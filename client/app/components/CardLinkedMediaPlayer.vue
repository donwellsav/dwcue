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

    <ul v-if="!compact" class="card-music__list" aria-label="Songs for this card">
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

const props = defineProps<{ item: CardItem; compact?: boolean }>();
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
