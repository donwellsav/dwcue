<template>
  <KardsTestCard :config="config" :passive="!live" :epoch-ms="epochMs" :canvas-width="width" :canvas-height="height" :owner-document="fontDocument" />
</template>
<script setup lang="ts">
import { computed } from 'vue';
import type { CardPattern } from '../../../electron/card-pattern.mjs';
import { createTestCardConfig } from '../../../electron/test-card-config.mjs';
import KardsTestCard from '../testcards/KardsTestCard.vue';
const props = defineProps<{ pattern: CardPattern; width: number; height: number; epochMs: number; live: boolean; fontDocument?: Document }>();
const config = computed(() => {
  const result = createTestCardConfig(props.pattern);
  // Bundled artwork uses logical asset paths in portable files, not machine URLs.
  const base = props.fontDocument?.baseURI ?? (typeof document === 'undefined' ? undefined : document.baseURI);
  const asset = (value: string) => base && value.startsWith('/assets/testcards/') ? new URL(`.${value}`, base).href : value;
  result.mask.image = asset(result.mask.image); result.alteka.logo = asset(result.alteka.logo);
  return result;
});
</script>
