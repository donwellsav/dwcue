<template>
  <button
    class="btn"
    :disabled="disabled"
    v-bind="$attrs"
    :title="typeof $attrs.title === 'string' ? $attrs.title : text"
  >
    <CueSymbol v-if="symbol" :name="symbol" />
    <span v-else-if="icon" class="material-symbols-rounded" aria-hidden="true">{{ icon }}</span>
    <span class="btn__text">{{ text }}</span>
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  icon?: string;
  symbol?: 'preview' | 'quickplays' | 'ltc' | 'video-output';
  text: string;
  disabled?: boolean;
}>(), {
  disabled: false,
});
</script>

<style scoped>
.btn {
  min-width: 0;
  min-height: var(--panel-control-height);
  padding: 6px var(--spacing-md);
  background-color: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--control-radius);
  font-size: 12px;
  font-weight: 550;
  line-height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--color-text-primary);
  white-space: nowrap;
  box-shadow: var(--control-shadow);

  .material-symbols-rounded,
  :deep(.cue-symbol) {
    flex-shrink: 0;
    font-size: 18px;
    line-height: 1;
  }

  &:focus-visible {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 2px;
  }

  &:hover:not(:disabled) {
    background-color: var(--color-surface-hover);
    border-color: var(--color-border-strong);
  }
}

.btn__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.btn__text:empty { display: none; }
</style>
