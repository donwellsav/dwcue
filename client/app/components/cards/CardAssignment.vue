<template>
  <div ref="root" class="card-assignment" aria-label="Card use">
    <label class="card-assignment__toggle"><input type="checkbox" :checked="automatic" :disabled="disabled" @change="setAutomatic(($event.target as HTMLInputElement).checked)">Show card when no video</label>
    <label class="card-assignment__target">Use for
      <select v-model="target" :disabled="disabled" aria-label="Use card for">
        <option v-if="editing?.destination.startsWith('card-item:')" :value="editing.destination">This playlist card</option>
        <option value="playlist">Playlist standby</option>
        <option value="playlist-all">All audio in playlist</option>
        <option v-if="selectedAudio" :value="`cue:${selectedAudio.uuid}`">Selected audio · {{ formatItemIndex(selectedAudio.index) }} {{ selectedAudio.displayName }}</option>
        <optgroup v-if="groups.length" label="Groups"><option v-for="group in groups" :key="group.uuid" :value="`group:${group.uuid}`">{{ formatItemIndex(group.index) }} {{ group.displayName }}</option></optgroup>
        <optgroup v-if="visibleCues.length" label="Audio files"><option v-for="cue in visibleCues" :key="cue.uuid" :value="`cue:${cue.uuid}`">{{ formatItemIndex(cue.index) }} {{ cue.displayName }}</option></optgroup>
        <option v-else-if="audioSearch" disabled>No matching audio files</option>
      </select>
    </label>
    <input v-if="cues.length > 8" v-model="audioSearch" class="card-assignment__find" type="search" placeholder="Find audio…" aria-label="Find audio file"
      :disabled="disabled" @keydown.enter.prevent="chooseFirstAudio">
    <Btn type="button" :text="assigned ? 'Replace assigned card' : 'Use this card'" :disabled="disabled || unavailable" @click="assign(false)" />
    <span class="card-assignment__current" :title="assigned?.name">{{ assigned ? `Using: ${assigned.name}` : 'No card assigned' }}</span>
    <Btn v-if="assigned && target !== 'playlist-all'" type="button" text="Edit assigned" :disabled="disabled" @click="editAssigned" />
    <Btn v-if="assigned && !target.startsWith('card-item:')" type="button" icon="close" text="" aria-label="Remove assigned card" title="Remove assigned card" :disabled="disabled" @click="assign(true)" />
    <p v-if="error" role="alert">{{ error }}</p><p v-else-if="message" role="status">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import type { CardDocument } from '~/types/card';
import type { AudioItem, GroupItem } from '~/types/project';
import type { CardDestination } from '~/composables/useCardAssignments';
import Btn from '../Btn.vue';

const { card, unavailable = false, fontDocument } = defineProps<{ card: CardDocument; unavailable?: boolean; fontDocument?: Document }>();
const emit = defineEmits<{ destinationChange: [] }>();
const { currentProject, projectEpoch, selectedItem, getAllItemsFlat, formatItemIndex, saveProject, autoSaveEnabled } = useProject();
const server = useLiveplayServer();
const assignments = useCardAssignments();
const { editing, open } = useCardEditRequest();
const root = ref<HTMLElement | null>(null);
const target = useState<CardDestination>('cards-assignment-target', () => 'playlist');
const busy = ref(false);
const error = ref('');
const message = ref('');
const items = computed(() => getAllItemsFlat());
const groups = computed(() => items.value.filter((item): item is GroupItem => item.type === 'group'));
const cues = computed(() => items.value.filter((item): item is AudioItem => item.type === 'audio'));
const selectedAudio = computed(() => selectedItem.value?.type === 'audio' ? selectedItem.value as AudioItem : null);
const audioSearch = ref('');
const visibleCues = computed(() => {
  const query = audioSearch.value.trim().toLocaleLowerCase();
  return cues.value.filter(cue => cue.uuid !== selectedAudio.value?.uuid && (!query ||
    `${formatItemIndex(cue.index)} ${cue.displayName} ${cue.mediaFileName}`.toLocaleLowerCase().includes(query)));
});
function chooseFirstAudio() {
  const cue = visibleCues.value[0];
  if (!cue) return;
  target.value = `cue:${cue.uuid}`;
  audioSearch.value = '';
}
const automatic = computed(() => currentProject.value?.settings.videoCardWhenNoVideo !== false);
const assigned = computed(() => {
  if (target.value === 'playlist-all') {
    const withCards = cues.value.filter(cue => cue.card);
    if (!withCards.length) return null;
    return { name: withCards.length < cues.value.length
      ? `${withCards.length} of ${cues.value.length} cues have cards`
      : new Set(withCards.map(cue => cue.card!.id)).size === 1
        ? `${withCards[0]!.card!.name} · all ${cues.value.length} cues`
        : `Different cards on all ${cues.value.length} cues` };
  }
  try { return assignments.picture(target.value).card; } catch { return null; }
});
const disabled = computed(() => busy.value || assignments.unavailable.value);
watch(projectEpoch, () => { target.value = 'playlist'; editing.value = null; error.value = ''; message.value = ''; audioSearch.value = ''; emit('destinationChange'); }, { flush: 'sync' });
watch(() => editing.value?.destination, destination => { if (destination) target.value = destination; }, { immediate: true });
watch(target, destination => { if (editing.value?.destination !== destination) editing.value = null; error.value = ''; message.value = ''; emit('destinationChange'); }, { flush: 'sync' });
function editAssigned() {
  if (target.value === 'playlist-all') return;
  try { open(target.value, false); } catch (cause) { error.value = String(cause); }
}
async function setAutomatic(enabled: boolean) {
  if (disabled.value) return;
  busy.value = true; error.value = ''; message.value = '';
  try {
    const context = assignments.capture('playlist');
    await server.patchSettings({ videoCardWhenNoVideo: enabled }, context.session);
    if (!assignments.isCurrent(context, false)) return;
    currentProject.value!.settings = { ...currentProject.value!.settings, videoCardWhenNoVideo: enabled };
    if (!await saveProject()) throw new Error('Automatic-card setting changed, but the show could not be saved.');
    if (assignments.isCurrent(context, false)) message.value = `${enabled ? 'Automatic cards on' : 'Automatic cards off'}${autoSaveEnabled.value ? '' : ' · Save the show to keep this change'}`;
  } catch (cause) { error.value = String(cause); }
  finally { busy.value = false; }
}
async function assign(clear: boolean) {
  if (disabled.value || (!clear && unavailable)) return;
  busy.value = true; error.value = ''; message.value = '';
  try {
    if (target.value === 'playlist-all') {
      const context = assignments.capture('playlist-all');
      message.value = await assignments.assignAll(context, clear ? null : card, fontDocument ?? root.value?.ownerDocument,
        (completed, total) => { message.value = `${clear ? 'Removing' : 'Assigning'} ${completed} of ${total}…`; });
      return;
    }
    // Editing an assigned copy retains the original expected picture. Replacing
    // it elsewhere must not silently make this old draft its new baseline.
    const origin = editing.value;
    const context = origin?.destination === target.value ? { ...origin } : assignments.capture(target.value);
    try {
      message.value = await assignments.assign(context, clear ? null : card, fontDocument ?? root.value?.ownerDocument);
    } finally {
      // The picture may be committed even if saving the show subsequently fails.
      // Advance only our own still-current origin; keep the save error visible.
      if (origin && editing.value === origin && context.baseline !== origin.baseline && assignments.isCurrent(context)) {
        editing.value = clear ? null : context;
      }
    }
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { busy.value = false; }
}
</script>

<style scoped>
.card-assignment { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 6px 10px; border-bottom: 1px solid var(--color-border); background: var(--color-surface); min-width: 0; }
.card-assignment label { display: flex; align-items: center; gap: 6px; color: var(--color-text-primary); font-size: 12px; }
.card-assignment__toggle { white-space: nowrap; }
.card-assignment__target select { min-width: 110px; max-width: 220px; height: var(--panel-control-height, 30px); color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: 4px; padding: 3px 6px; }
.card-assignment__find { width: 130px; height: var(--panel-control-height, 30px); padding: 3px 7px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-assignment__current { min-width: 0; flex: 1 1 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.card-assignment :deep(.btn) { min-height: var(--panel-control-height, 30px); padding: 4px 8px; }
.card-assignment p { flex-basis: 100%; margin: 0; font-size: 12px; }
.card-assignment p[role="alert"] { border-inline-start: 3px solid var(--color-danger); padding-inline-start: 6px; }
</style>
