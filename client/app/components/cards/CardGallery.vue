<template>
  <section class="card-gallery" aria-label="Add Card">
    <div class="card-gallery__tools">
      <input v-model="search" type="search" placeholder="Search cards…" aria-label="Search cards">
      <Btn v-if="allowBlank" type="button" icon="add" text="New blank card" :disabled="busy" @click="blankCard" />
      <Btn v-if="allowImport" type="button" icon="upload" text="Import .dwcard…" :disabled="busy" @click="emit('import', { afterNext: $event.shiftKey })" />
      <Btn type="button" icon="close" text="" aria-label="Close card gallery" @click="emit('close')" />
    </div>
    <p v-if="error" class="card-gallery__error" role="alert">{{ error }}</p>
    <div class="card-gallery__scroll">
      <template v-for="section in sections" :key="section.label">
        <h3 v-if="section.entries.length">{{ section.label }}</h3>
        <div v-if="section.entries.length" class="card-gallery__grid">
          <button v-for="entry in section.entries" :key="`${section.label}:${entry.key}`" type="button" class="card-gallery__card"
            :disabled="busy || !!entry.error" :title="entry.error || `Add ${entry.name} to playlist · Shift-click to insert after Up Next`" @click="choose(entry, $event)">
            <CardThumbnail :card="entry.card" :preset-key="entry.presetKey" :revision="libraryRevision" />
            <span>{{ entry.name }}</span>
          </button>
        </div>
      </template>
      <p v-if="!hasResults" class="card-gallery__empty">No cards match your search. Try a different name or create a blank card.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { CardDocument, CardPresetEntry } from '~/types/card';
import { createCardDocument } from '../../../electron/card-document.mjs';
import { cardCatalog } from '~/utils/cardCatalog';
import CardThumbnail from './CardThumbnail.vue';
import Btn from '../Btn.vue';

type Entry = { key: string; name: string; card?: CardDocument; presetKey?: string; error?: string };
withDefaults(defineProps<{ allowBlank?: boolean; allowImport?: boolean }>(), { allowBlank: true, allowImport: true });
const emit = defineEmits<{ select: [card: CardDocument, options?: { afterNext?: boolean }]; import: [options?: { afterNext?: boolean }]; close: [] }>();
const presets = useState<CardPresetEntry[]>('video-card-editor-presets', () => []);
const libraryRevision = useState('cards-library-preview-revision', () => Date.now());
const search = ref('');
const busy = ref(false);
const error = ref('');
const recentKeys = ref<string[]>([]);
let loadRevision = 0;
const entries = computed<Entry[]>(() => [
  ...presets.value.map(preset => ({ key: `user:${preset.key}`, name: preset.name, presetKey: preset.key, error: preset.error })),
  ...cardCatalog.map(entry => ({ key: `preset:${entry.id}`, name: entry.label, card: entry.card })),
]);
const matches = (entry: Entry) => entry.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase());
const recentEntries = computed(() => search.value.trim() ? [] : recentKeys.value.map(key => entries.value.find(entry => entry.key === key)).filter((entry): entry is Entry => !!entry).slice(0, 5));
const userEntries = computed(() => entries.value.filter(entry => entry.presetKey && matches(entry)));
const premadeEntries = computed(() => entries.value.filter(entry => entry.card && matches(entry)));
const sections = computed(() => [
  { label: 'Recent', entries: recentEntries.value },
  { label: 'My cards', entries: userEntries.value },
  { label: 'Premade cards', entries: premadeEntries.value },
]);
const hasResults = computed(() => sections.value.some(section => section.entries.length));
async function loadPresets() {
  const revision = ++loadRevision;
  if (!window.cardStudio) return;
  try {
    const result = await window.cardStudio.listPresets();
    if (revision === loadRevision) presets.value = result;
  } catch (cause) { if (revision === loadRevision) error.value = String(cause); }
}
function remember(key: string) {
  recentKeys.value = [key, ...recentKeys.value.filter(item => item !== key)].slice(0, 5);
  try { localStorage.setItem('dwcue.cardGallery.recent', JSON.stringify(recentKeys.value)); } catch {}
}
async function choose(entry: Entry, event: MouseEvent) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const card = entry.presetKey ? await window.cardStudio!.recallPreset(entry.presetKey) : JSON.parse(JSON.stringify(entry.card)) as CardDocument;
    remember(entry.key);
    emit('select', card, { afterNext: event.shiftKey });
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { busy.value = false; }
}
function blankCard(event: MouseEvent) {
  const card = createCardDocument();
  remember('blank');
  emit('select', card, { afterNext: event.shiftKey });
}
onMounted(() => {
  try { const value = JSON.parse(localStorage.getItem('dwcue.cardGallery.recent') || '[]'); if (Array.isArray(value)) recentKeys.value = value.filter(item => typeof item === 'string').slice(0, 5); } catch {}
  void loadPresets();
});
watch(libraryRevision, () => { void loadPresets(); });
</script>

<style scoped>
.card-gallery { display: flex; flex-direction: column; gap: 8px; min-height: 0; color: var(--color-text-primary); }
.card-gallery__tools { display: flex; align-items: center; gap: 6px; }
.card-gallery__tools input { flex: 1; min-width: 120px; height: var(--panel-control-height); padding: 4px 8px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-gallery__scroll { max-height: 330px; overflow: auto; padding-right: 4px; }
.card-gallery h3 { margin: 8px 0 5px; color: var(--color-text-secondary); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; }
.card-gallery__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 7px; }
.card-gallery__card { display: flex; min-width: 0; flex-direction: column; gap: 5px; padding: 5px; color: var(--color-text-primary); text-align: start; background: var(--color-surface-raised); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
.card-gallery__card:hover:not(:disabled), .card-gallery__card:focus-visible { border-color: var(--color-accent); background: var(--color-surface-hover); }
.card-gallery__card :deep(.card-thumbnail) { width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: var(--radius-sm); }
.card-gallery__card > span:last-child { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.card-gallery__error { margin: 0; color: var(--color-danger); font-size: 12px; }
.card-gallery__empty { padding: 20px; color: var(--color-text-secondary); text-align: center; }
</style>
