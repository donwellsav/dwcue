<template>
  <span ref="host" class="card-thumbnail" aria-hidden="true" @error.capture="mediaFailed">
    <svg v-if="visible && design && ready" :viewBox="`0 0 ${design.width} ${design.height}`" preserveAspectRatio="xMidYMid meet">
      <foreignObject x="0" y="0" :width="design.width" :height="design.height">
        <div xmlns="http://www.w3.org/1999/xhtml" class="card-thumbnail__art" :style="{ width: `${design.width}px`, height: `${design.height}px` }">
          <CardModuleView v-for="module in cardSlideshowModules(design, 0)" :key="module.id" :module="module" :document="design" :epoch-ms="previewTime" :thumbnail="true" :font-document="fontDocument" :project-bands="projectBands" />
        </div>
      </foreignObject>
    </svg>
    <span v-else class="card-thumbnail__placeholder">{{ problem ? 'Preview unavailable' : 'Card' }}</span>
  </span>
</template>

<script lang="ts">
import type { CardDocument } from '~/types/card';
// Reading a preset is passive. Bound decoded source data by bytes as well as
// count; a library of large background videos must not become a hidden player.
const previews = new Map<string, { read: Promise<CardDocument>; bytes: number }>();
let cachedBytes = 0;
let reads: Promise<unknown> = Promise.resolve();
function readPreview(key: string, revision: number, needed: () => boolean) {
  const identity = `${revision}:${key}`;
  const cached = previews.get(identity);
  if (cached) { previews.delete(identity); previews.set(identity, cached); return cached.read; }
  const entry = { read: Promise.resolve(null as unknown as CardDocument), bytes: 0 };
  entry.read = reads.then(async () => {
    if (!needed()) throw new Error('Preview no longer visible.');
    const api = window.cardStudio;
    if (!api) throw new Error('Desktop card library unavailable.');
    const card = await api.recallPreset(key);
    if (previews.get(identity) === entry) {
      entry.bytes = card.assets.reduce((total, asset) => total + asset.data.length * 2, 0);
      function count(modules: CardDocument['modules']) {
        for (const part of modules) {
          entry.bytes += 2048 + (part.pattern ? (part.pattern.mask.image.length + part.pattern.alteka.logo.length) * 2 : 0);
          count(part.children);
        }
      }
      count(card.modules);
      cachedBytes += entry.bytes;
      while (previews.size > 24 || cachedBytes > 40 * 1024 * 1024) {
        const oldest = previews.keys().next().value;
        if (oldest === undefined) break;
        cachedBytes -= previews.get(oldest)!.bytes; previews.delete(oldest);
      }
    }
    return card;
  }).catch(cause => { if (previews.get(identity) === entry) { cachedBytes -= entry.bytes; previews.delete(identity); } throw cause; });
  reads = entry.read.then(() => {}, () => {});
  previews.set(identity, entry);
  while (previews.size > 24) { const key = previews.keys().next().value!; cachedBytes -= previews.get(key)!.bytes; previews.delete(key); }
  return entry.read;
}
</script>

<script setup lang="ts">
import { cardSlideshowModules } from '~/utils/cardRendering';
import CardModuleView from './CardModuleView.vue';
import { prepareCardFonts } from '~/utils/cardFonts';
const props = defineProps<{ card?: CardDocument; presetKey?: string; revision?: number; fontDocument?: Document; projectBands?: { startSeconds: number; color: string }[] }>();
const host = ref<HTMLElement | null>(null);
const visible = ref(false);
const design = shallowRef<CardDocument>();
const ready = ref(false);
const problem = ref('');
const previewTime = Date.now();
let observer: IntersectionObserver | undefined;
let generation = 0;
let disposed = false;
async function load() {
  const current = ++generation;
  ready.value = false; problem.value = ''; design.value = undefined;
  if (!visible.value || disposed) return;
  try {
    const card = props.card ?? (props.presetKey ? await readPreview(props.presetKey, props.revision ?? 0, () => !disposed && current === generation && visible.value) : undefined);
    if (!card || disposed || current !== generation || !visible.value) return;
    const report = await prepareCardFonts(card, host.value?.ownerDocument);
    if (disposed || current !== generation || !visible.value) return;
    if (report.errors.length) throw new Error(report.errors.join(' '));
    design.value = card; ready.value = true;
  } catch (cause) { if (!disposed && current === generation) problem.value = String(cause); }
}
function mediaFailed(event: Event) {
  const element = event.target as Element | null;
  if (!element || !host.value?.contains(element) || element.localName !== 'img') return;
  problem.value = 'Card image could not be loaded.';
  ready.value = false;
}
function observe() {
  observer?.disconnect();
  if (!host.value) return;
  const view = host.value.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  const Observer = view?.IntersectionObserver ?? IntersectionObserver;
  observer = new Observer(entries => {
    const next = entries.some(entry => entry.isIntersecting);
    if (visible.value !== next) { visible.value = next; void load(); }
  }, { rootMargin: '80px' });
  observer.observe(host.value);
}
onMounted(observe);
watch(() => [props.card, props.presetKey, props.revision], () => { void load(); });
watch(() => props.fontDocument, () => { observe(); void load(); }, { flush: 'post' });
onBeforeUnmount(() => { disposed = true; generation++; observer?.disconnect(); });
</script>

<style scoped>
.card-thumbnail { display: flex; align-items: center; justify-content: center; position: relative; width: 100%; aspect-ratio: 16 / 9; min-width: 0; overflow: hidden; background: #080808; border-radius: 3px; pointer-events: none; }
.card-thumbnail svg { width: 100%; height: 100%; }
.card-thumbnail__art { position: relative; overflow: hidden; background: #000; }
.card-thumbnail__placeholder { padding: 6px; color: #ddd; font-size: 10px; text-align: center; }
</style>
