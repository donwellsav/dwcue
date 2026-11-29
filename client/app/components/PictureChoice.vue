<template>
  <div ref="root" class="picture-choice" :aria-label="label" :aria-busy="busy">
    <InlineChoicePicker :label="label" :value="mode" :options="modes" :disabled="disabled || busy || assignments.unavailable.value" @change="chooseMode" />
    <template v-if="mode === 'image'">
      <span class="picture-choice__name" :title="image || ''">{{ image || 'Choose an image' }}</span>
      <Btn type="button" icon="folder_open" text="" aria-label="Choose image" title="Choose image" :disabled="disabled || busy" @click="emit('image')" />
    </template>
    <template v-else-if="mode === 'card'">
      <Btn type="button" class="picture-choice__presets" icon="style" :text="card ? 'Change card…' : 'Choose card…'" :disabled="disabled || busy" @click="galleryOpen = !galleryOpen" />
      <Btn type="button" text="Current" title="Assign the current Cards draft; saving a preset is optional" :disabled="disabled || busy || !canUseCurrent" @click="chooseCurrentCard" />
      <Btn v-if="card" type="button" text="Edit" title="Edit this destination's assigned copy" :disabled="disabled || busy" @click="editCard(false)" />
      <Btn type="button" text="New" title="Create a card for this destination; saving a preset is optional" :disabled="disabled || busy" @click="editCard(true)" />
    </template>
    <Teleport to="body">
      <div v-if="mode === 'card' && galleryOpen" class="picture-picker-backdrop" @click.self="galleryOpen = false" @keydown.stop="pickerKeydown">
        <section ref="pickerDialog" class="picture-picker-dialog" role="dialog" aria-modal="true" :aria-label="`Choose card for ${label}`" tabindex="-1">
          <CardGallery :allow-blank="false" :allow-import="false" @select="chooseGalleryCard" @close="galleryOpen = false" />
        </section>
      </div>
    </Teleport>
    <p v-if="error" class="picture-choice__error" role="alert">{{ error }}</p>
    <p v-else-if="message" class="picture-choice__help" role="status">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import type { CardDocument } from '~/types/card';
import type { CardDraft } from '~/utils/cardDraft';
import type { CardDestination } from '~/composables/useCardAssignments';
import Btn from './Btn.vue';
import InlineChoicePicker from './InlineChoicePicker.vue';
import CardGallery from './cards/CardGallery.vue';

const props = defineProps<{ label: string; destination: CardDestination; image?: string | null; card?: CardDocument | null; disabled?: boolean }>();
const emit = defineEmits<{ image: []; assigned: []; editing: [] }>();
const assignments = useCardAssignments();
const editor = useCardEditRequest();
const { currentProject } = useProject();
const retainedDraft = useState<CardDraft | null>('video-card-editor-draft', () => null);
const draftProject = useState<unknown>('video-card-editor-project', () => null);
const canUseCurrent = computed(() => !!currentProject.value && !!retainedDraft.value && draftProject.value === currentProject.value);
const root = ref<HTMLElement | null>(null);
const pickerDialog = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;
const mode = ref(props.card ? 'card' : props.image ? 'image' : 'none');
const modes = [{ value: 'none', label: 'None' }, { value: 'image', label: 'Image' }, { value: 'card', label: 'Card' }];
const galleryOpen = ref(false);
const busy = ref(false);
const error = ref('');
const message = ref('');
let disposed = false;
let revision = 0;
watch(galleryOpen, (open, wasOpen) => {
  if (open) {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void nextTick(() => pickerDialog.value?.focus());
  } else if (wasOpen && returnFocus?.isConnected) returnFocus.focus();
});
function pickerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault(); galleryOpen.value = false;
}
watch([() => props.card, () => props.image, () => props.destination], ([card, image]) => {
  revision++; galleryOpen.value = false;
  mode.value = card ? 'card' : image ? 'image' : 'none';
});
function editCard(fresh: boolean) {
  if (props.disabled || busy.value) return;
  error.value = ''; galleryOpen.value = false;
  try { editor.open(props.destination, fresh); emit('editing'); }
  catch (cause) { error.value = String(cause); }
}
async function chooseMode(value: string) {
  if (busy.value || props.disabled || !modes.some(option => option.value === value)) return;
  revision++; error.value = ''; message.value = ''; galleryOpen.value = false;
  if (value === 'none') {
    busy.value = true;
    try { message.value = await assignments.assign(assignments.capture(props.destination), null, root.value?.ownerDocument, true); if (!disposed) { mode.value = value; emit('assigned'); } }
    catch (cause) { if (!disposed) error.value = String(cause); }
    finally { busy.value = false; }
  } else { mode.value = value; if (value === 'image') emit('image'); else galleryOpen.value = true; }
}
async function chooseGalleryCard(card: CardDocument) {
  if (busy.value || props.disabled) return;
  const attempt = ++revision;
  busy.value = true; error.value = ''; message.value = '';
  try {
    const destination = assignments.capture(props.destination);
    const result = await assignments.assign(destination, card, root.value?.ownerDocument);
    if (!disposed && attempt === revision) { message.value = result; galleryOpen.value = false; emit('assigned'); }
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
onBeforeUnmount(() => { disposed = true; revision++; });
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
.picture-picker-backdrop { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center; padding: 24px; background: rgb(0 0 0 / .68); }
.picture-picker-dialog { width: min(920px, calc(100vw - 48px)); max-height: min(760px, calc(100vh - 48px)); overflow: auto; padding: 14px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border-strong); border-radius: var(--radius-lg); box-shadow: 0 24px 80px rgb(0 0 0 / .45); outline: none; }
.picture-picker-dialog :deep(.card-gallery__scroll) { max-height: min(540px, calc(100vh - 180px)); }
@container (max-width: 420px) {
  .picture-choice { grid-template-columns: minmax(0, 1fr) auto auto; }
  .picture-choice > :first-child { grid-column: 1 / -1; }
}
</style>
