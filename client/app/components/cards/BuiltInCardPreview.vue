<template>
  <!-- The chosen built-in card drawn at output size and scaled to fit, so the
       operator sees the whole picture while changing its settings. -->
  <div ref="frame" class="builtin-preview" :style="{ aspectRatio: `${width} / ${height}` }">
    <div class="builtin-preview__stage" :style="{ width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` }">
      <KardsTestCard :config="config" passive :epoch-ms="now" :canvas-width="width" :canvas-height="height" class="builtin-preview__card" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import KardsTestCard from '../testcards/KardsTestCard.vue';
import type { TestCardConfig } from '../../../electron/test-card-config.mjs';

const { config, width = 1920, height = 1080 } = defineProps<{ config: TestCardConfig; width?: number; height?: number }>();
const frame = ref<HTMLElement | null>(null);
const scale = ref(0.25);
const now = ref(Date.now());
let observer: ResizeObserver | undefined;
let clock: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => { if (entry) scale.value = entry.contentRect.width / width; });
  if (frame.value) observer.observe(frame.value);
  clock = setInterval(() => { now.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => { observer?.disconnect(); clearInterval(clock); });
</script>

<style scoped>
.builtin-preview { position: relative; width: 100%; max-height: 100%; overflow: hidden; background: #000; border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.builtin-preview__stage { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
.builtin-preview__card { position: absolute; inset: 0; width: 100%; height: 100%; }
</style>
