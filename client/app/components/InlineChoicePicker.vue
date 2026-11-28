<template>
  <div ref="picker" class="inline-choice-picker" :class="$attrs.class" :style="$attrs.style">
    <select v-if="detached" v-bind="$attrs" class="inline-choice-trigger" :value="selectedChoice ?? ''"
      :disabled="disabled || !options.length" :aria-label="label"
      :title="typeof $attrs.title === 'string' ? $attrs.title : selectedLabel"
      @change="choose(($event.target as HTMLSelectElement).value)">
      <option v-if="!selected" value="" disabled>{{ label }}</option>
      <option v-for="choice in choices" :key="choice.id" :value="choice.id" :disabled="choice.option.disabled">{{ choice.option.label }}</option>
    </select>
    <SelectRoot v-else v-model:open="open" :model-value="selectedChoice" :disabled="disabled || !options.length" @update:model-value="choose">
      <SelectTrigger v-bind="$attrs" class="inline-choice-trigger" :aria-label="selectedLabel ? `${label} ${selectedLabel}` : label"
        :title="typeof $attrs.title === 'string' ? $attrs.title : selectedLabel">
        <SelectValue :placeholder="label">{{ selectedLabel || label }}</SelectValue>
        <SelectIcon class="material-symbols-rounded" aria-hidden="true">expand_more</SelectIcon>
      </SelectTrigger>
      <SelectPortal :to="menuTarget()">
        <!-- Consume picker navigation/typing, not unrelated operator shortcuts. -->
        <SelectContent class="inline-choice-content" position="popper" align="start" :side-offset="6" :collision-padding="8"
          @keydown="handleMenuKeydown">
          <SelectScrollUpButton class="inline-choice-scroll" aria-label="Scroll up"><span aria-hidden="true">⌃</span></SelectScrollUpButton>
          <SelectViewport class="inline-choice-viewport">
            <SelectItem v-for="choice in choices" :key="choice.id" :value="choice.id" :disabled="choice.option.disabled" class="inline-choice-option">
              <SelectItemText>{{ choice.option.label }}</SelectItemText>
              <SelectItemIndicator class="inline-choice-check" aria-hidden="true">✓</SelectItemIndicator>
            </SelectItem>
          </SelectViewport>
          <SelectScrollDownButton class="inline-choice-scroll" aria-label="Scroll down"><span aria-hidden="true">⌄</span></SelectScrollDownButton>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
import { SelectRoot, SelectTrigger, SelectValue, SelectIcon, SelectPortal, SelectContent,
  SelectViewport, SelectItem, SelectItemText, SelectItemIndicator, SelectScrollUpButton, SelectScrollDownButton } from 'reka-ui';
import { operatorDocumentKey } from '~/utils/operatorDocument';
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  label: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
}>();
const emit = defineEmits<{ change: [value: T] }>();
const open = ref(false);
const picker = ref<HTMLElement | null>(null);
const ownerDocument = inject(operatorDocumentKey, undefined);
// Reka's select pointer tracking uses its original global document. Native
// selects keep selection, focus and popup input in the adopted window instead.
const detached = computed(() => !!ownerDocument?.value && ownerDocument.value !== document);
watch(() => ownerDocument?.value, () => { open.value = false; }, { flush: 'sync' });
// Evaluate on each render: detaching adopts the existing control into another
// document without remounting it. A selector would still use the main renderer's
// document, placing this menu behind the detached window.
function menuTarget() {
  const page = picker.value?.ownerDocument;
  return page?.getElementById('app') ?? page?.body ?? '#app';
}
// Reka reserves the empty string. Internal IDs preserve the caller's actual
// values, including empty strings and numbers, without string coercion.
const choices = computed(() => props.options.map((option, index) => ({ id: `choice:${index}`, option })));
const selected = computed(() => choices.value.find(choice => Object.is(choice.option.value, props.value)));
const selectedChoice = computed(() => selected.value?.id);
const selectedLabel = computed(() => selected.value?.option.label);
function handleMenuKeydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    open.value = false;
    return;
  }
  if (event.key.length === 1 || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter'].includes(event.key)) event.stopPropagation();
}
function choose(id: unknown) {
  const choice = choices.value.find(choice => choice.id === id);
  if (!props.disabled && choice && !choice.option.disabled && !Object.is(choice.option.value, props.value)) emit('change', choice.option.value);
}
</script>

<style>
/* Reka portals do not retain the parent's scope attribute. Keep every rule
   namespaced to this picker so its trigger and portalled menu share one style. */
.inline-choice-picker { min-width: 0; }
.inline-choice-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: var(--settings-control-height);
  gap: var(--spacing-sm);
  padding: 3px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--control-radius);
  background: var(--color-control);
  color: var(--color-text-primary);
  box-shadow: var(--control-shadow);
  font-size: var(--type-metadata-size);
  line-height: 1.25;
  text-align: start;
}
.inline-choice-trigger > :first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.inline-choice-trigger .material-symbols-rounded { flex: none; font-size: 16px; color: var(--color-text-secondary); }
.inline-choice-trigger[data-state='open'] .material-symbols-rounded { transform: rotate(180deg); }
.inline-choice-trigger:is(:hover, [data-state='open']):not(:disabled) { border-color: var(--color-border-strong); background: var(--color-surface-raised); }
.inline-choice-trigger:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.inline-choice-trigger:disabled { cursor: not-allowed; opacity: .5; }
.inline-choice-content {
  z-index: var(--z-dropdown);
  min-width: max(160px, var(--reka-select-trigger-width, 0px));
  max-width: min(40rem, var(--reka-select-content-available-width));
  max-height: min(360px, var(--reka-select-content-available-height));
  padding: 4px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--border-radius-lg);
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
  box-shadow: var(--popover-shadow);
  font: 13px / 1.4 var(--font-sans);
  overflow: hidden;
}
.inline-choice-option { position: relative; padding: 7px 30px 7px 10px; border-radius: var(--control-radius); outline: none; cursor: pointer; overflow-wrap: anywhere; user-select: none; }
.inline-choice-option[data-highlighted] { background: var(--color-accent-soft); color: var(--color-text-primary); }
.inline-choice-option[data-state='checked'] { font-weight: 600; }
.inline-choice-option[data-disabled] { opacity: .45; pointer-events: none; }
.inline-choice-check { position: absolute; inset-inline-end: 10px; }
.inline-choice-scroll { display: flex; justify-content: center; align-items: center; height: 20px; color: var(--color-text-secondary); }
</style>
