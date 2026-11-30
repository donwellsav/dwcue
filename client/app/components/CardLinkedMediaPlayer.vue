<template>
  <section v-if="linkedItem?.type === 'audio'" class="linked-player" aria-label="Assigned audio player" @click.stop>
    <audio ref="player" :src="audioUrl" preload="auto" @play="playing = true" @pause="playing = false" @ended="playing = false"
      @timeupdate="position = player?.currentTime || inPoint" @error="error = 'Assigned audio could not be played.'" />
    <div class="linked-player__heading">
      <span class="linked-player__kind">Assigned audio</span>
      <strong>{{ linkedItem.displayName }}</strong>
      <small>{{ status }}</small>
    </div>
    <div class="linked-player__transport">
      <Btn type="button" :icon="playing ? 'pause' : 'play_arrow'" :text="playing ? 'Pause' : 'Play'" :disabled="busy" @click="togglePlay" />
      <Btn type="button" icon="stop" text="Stop" :disabled="busy" @click="stop" />
      <span class="linked-player__time">{{ formatTime(position) }}</span>
      <input v-model.number="seekPosition" class="linked-player__seek" type="range" :min="inPoint" :max="outPoint" step="0.1"
        :aria-label="`Seek ${linkedItem.displayName}`" :disabled="busy || outPoint <= inPoint" @change="seek">
      <span class="linked-player__time">{{ formatTime(outPoint) }}</span>
    </div>
    <small class="linked-player__note">Independent of playlist cues and Play Next</small>
    <small v-if="error" class="linked-player__error" role="alert">{{ error }}</small>
  </section>
</template>

<script setup lang="ts">
import type { AudioItem, CardItem } from '~/types/project';
import Btn from './Btn.vue';

const props = defineProps<{ item: CardItem }>();
const { findItemByUuid } = useProject();
const server = useLiveplayServer();
const player = ref<HTMLAudioElement>();
const busy = ref(false);
const playing = ref(false);
const position = ref(0);
const seekPosition = ref(0);
const error = ref('');
const linkedItem = computed(() => {
  const item = props.item.linkedMediaUuid ? findItemByUuid(props.item.linkedMediaUuid) : null;
  return item?.type === 'audio' ? item as AudioItem : null;
});
const inPoint = computed(() => linkedItem.value?.inPoint || 0);
const outPoint = computed(() => linkedItem.value?.outPoint || linkedItem.value?.duration || 0);
const status = computed(() => playing.value ? 'Playing' : position.value > inPoint.value ? 'Paused' : 'Stopped');
const audioUrl = computed(() => {
  const item = linkedItem.value;
  if (!item) return '';
  const params = new URLSearchParams({ item_uuid: item.uuid, source_revision: '1' });
  if (server.projectSessionId) params.set('project_session_id', String(server.projectSessionId));
  if (server.effectiveAccessToken) params.set('access_token', String(server.effectiveAccessToken));
  return `${String(server.serverUrl || '').replace(/\/+$/, '')}/api/media?${params}`;
});
watch(audioUrl, () => {
  player.value?.pause();
  position.value = inPoint.value;
  seekPosition.value = inPoint.value;
  error.value = '';
});
watch(inPoint, value => { if (!playing.value) { position.value = value; seekPosition.value = value; } });
onBeforeUnmount(() => player.value?.pause());
function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
async function togglePlay() {
  const audio = player.value;
  if (!audio || busy.value) return;
  busy.value = true; error.value = '';
  try {
    if (playing.value) audio.pause();
    else {
      if (audio.currentTime < inPoint.value || audio.currentTime >= outPoint.value) audio.currentTime = inPoint.value;
      await audio.play();
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally { busy.value = false; }
}
function stop() {
  if (!player.value) return;
  player.value.pause();
  player.value.currentTime = inPoint.value;
  position.value = inPoint.value;
  seekPosition.value = inPoint.value;
}
function seek() {
  if (!player.value) return;
  player.value.currentTime = seekPosition.value;
  position.value = seekPosition.value;
}
</script>

<style scoped>
.linked-player { display: grid; gap: 6px; padding: 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2); }
.linked-player audio { display: none; }
.linked-player__heading { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; min-width: 0; }
.linked-player__heading strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.linked-player__kind, .linked-player__heading small, .linked-player__note { color: var(--text-muted); font-size: 11px; }
.linked-player__transport { display: flex; align-items: center; gap: 6px; min-width: 0; }
.linked-player__seek { flex: 1; min-width: 60px; accent-color: var(--accent); }
.linked-player__time { min-width: 38px; color: var(--text-muted); font-variant-numeric: tabular-nums; font-size: 11px; text-align: center; }
.linked-player__error { color: var(--danger); }
</style>
