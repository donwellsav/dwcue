<template>
  <div ref="root" class="picture-choice" :aria-label="label" :aria-busy="busy">
    <InlineChoicePicker :label="label" :value="mode" :options="modes" :disabled="disabled || busy || assignments.unavailable.value" @change="chooseMode" />
    <template v-if="mode === 'image'">
      <span class="picture-choice__name" :title="image || ''">{{ image || 'Choose an image' }}</span>
      <Btn type="button" icon="folder_open" text="" aria-label="Choose image" title="Choose image" :disabled="disabled || busy" @click="emit('image')" />
    </template>
    <template v-else-if="mode === 'card'">
      <InlineChoicePicker class="picture-choice__presets" label="Card" :value="''" :options="cardOptions" :disabled="disabled || busy || !presets.length" @change="chooseCard" />
      <Btn type="button" text="Current" title="Assign the current Cards draft; saving a preset is optional" :disabled="disabled || busy || !canUseCurrent" @click="chooseCurrentCard" />
      <Btn v-if="card" type="button" text="Edit" title="Edit this destination's assigned copy" :disabled="disabled || busy" @click="editCard(false)" />
      <Btn type="button" text="New" title="Create a card for this destination; saving a preset is optional" :disabled="disabled || busy" @click="editCard(true)" />
    </template>
    <p v-if="error" class="picture-choice__error" role="alert">{{ error }}</p>
    <p v-else-if="message" class="picture-choice__help" role="status">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import type { CardDocument, CardPresetEntry } from '~/types/card';
import type { CardDraft } from '~/utils/cardDraft';
import type { CardDestination } from '~/composables/useCardAssignments';
import Btn from './Btn.vue';
import InlineChoicePicker from './InlineChoicePicker.vue';

const props = defineProps<{ label: string; destination: CardDestination; image?: string | null; card?: CardDocument | null; disabled?: boolean }>();
const emit = defineEmits<{ image: []; assigned: []; editing: [] }>();
const assignments = useCardAssignments();
const editor = useCardEditRequest();
const { currentProject } = useProject();
const retainedDraft = useState<CardDraft | null>('video-card-editor-draft', () => null);
const draftProject = useState<unknown>('video-card-editor-project', () => null);
const canUseCurrent = computed(() => !!currentProject.value && !!retainedDraft.value && draftProject.value === currentProject.value);
const root = ref<HTMLElement | null>(null);
const mode = ref(props.card ? 'card' : props.image ? 'image' : 'none');
const modes = [{ value: 'none', label: 'None' }, { value: 'image', label: 'Image' }, { value: 'card', label: 'Card' }];
const presets = useState<CardPresetEntry[]>('video-card-editor-presets', () => []);
const libraryRevision = useState('cards-library-preview-revision', () => Date.now());
const busy = ref(false);
const error = ref('');
const message = ref('');
let disposed = false;
let revision = 0;
const cardOptions = computed(() => [
  { value: '', label: props.card?.name || 'Choose saved card…', disabled: true },
  ...presets.value.map(preset => ({ value: preset.key, label: preset.error ? `${preset.name} — unavailable` : preset.name, disabled: !!preset.error })),
]);
watch([() => props.card, () => props.image, () => props.destination], ([card, image]) => {
  revision++;
  mode.value = card ? 'card' : image ? 'image' : 'none';
});
async function refreshPresets() {
  if (!window.cardStudio) return;
  const attempt = ++revision;
  try { const result = await window.cardStudio.listPresets(); if (!disposed && attempt === revision) presets.value = result; }
  catch (cause) { if (!disposed && attempt === revision) error.value = String(cause); }
}
function editCard(fresh: boolean) {
  if (props.disabled || busy.value) return;
  error.value = '';
  try { editor.open(props.destination, fresh); emit('editing'); }
  catch (cause) { error.value = String(cause); }
}
async function chooseMode(value: string) {
  if (busy.value || props.disabled || !modes.some(option => option.value === value)) return;
  revision++; error.value = ''; message.value = '';
  if (value === 'none') {
    busy.value = true;
    try { message.value = await assignments.assign(assignments.capture(props.destination), null, root.value?.ownerDocument, true); if (!disposed) { mode.value = value; emit('assigned'); } }
    catch (cause) { if (!disposed) error.value = String(cause); }
    finally { busy.value = false; }
  } else { mode.value = value; if (value === 'image') emit('image'); else void refreshPresets(); }
}
async function chooseCard(key: string) {
  if (busy.value || props.disabled || !presets.value.some(preset => preset.key === key && !preset.error)) return;
  const api = window.cardStudio;
  if (!api) { error.value = 'Open the desktop app to assign a saved card.'; return; }
  const attempt = ++revision;
  busy.value = true; error.value = ''; message.value = '';
  try {
    const destination = assignments.capture(props.destination);
    const card = await api.recallPreset(key);
    if (disposed || attempt !== revision || props.disabled) return;
    const result = await assignments.assign(destination, card, root.value?.ownerDocument);
    if (!disposed) { message.value = result; emit('assigned'); }
  } catch (cause) { if (!disposed) error.value = String(cause); }
  finally { if (!disposed) busy.value = false; }
}
async function chooseCurrentCard() {
  if (busy.value || props.disabled || !canUseCurrent.value || !retainedDraft.value) return;
  const attempt = ++revision;
  busy.value = true; error.value = ''; message.value = '';
  try {
    const destination = assignments.capture(props.destination);
    const result = await assignments.assign(destination, retainedDraft.value.document, root.value?.ownerDocument);
    if (!disposed && attempt === revision) { message.value = result; emit('assigned'); }
  } catch (cause) { if (!disposed) error.value = String(cause); }
  finally { if (!disposed) busy.value = false; }
}
onMounted(() => {
  void refreshPresets();
  root.value?.ownerDocument.defaultView?.addEventListener('focus', refreshPresets);
});
watch(libraryRevision, () => { void refreshPresets(); });
onBeforeUnmount(() => {
  disposed = true; revision++;
  root.value?.ownerDocument.defaultView?.removeEventListener('focus', refreshPresets);
});
</script>

<style scoped>
.picture-choice { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto auto; align-items: center; gap: var(--spacing-xs); min-width: 0; container-type: inline-size; }
.picture-choice > :first-child { min-width: 0; }
.picture-choice__name, .picture-choice__presets { min-width: 0; }
.picture-choice__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--color-text-secondary); }
.picture-choice :deep(.btn) { min-height: var(--panel-control-height); padding: 4px 7px; }
.picture-choice__error, .picture-choice__help { grid-column: 1 / -1; margin: 0; font-size: 12px; }
.picture-choice__error { border-inline-start: 3px solid var(--color-danger); padding-inline-start: 6px; }
.picture-choice__help { color: var(--color-text-secondary); }
@container (max-width: 420px) {
  .picture-choice { grid-template-columns: minmax(0, 1fr) auto auto; }
  .picture-choice > :first-child { grid-column: 1 / -1; }
}
</style>
