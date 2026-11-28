<template>
  <section class="settings-field signal-settings">
    <div class="signal-settings__choice" :title="t('settings.videoSignal.autoHelp', { formats: ntscFormats.join(', ') })">
      <InlineChoicePicker :label="t('settings.videoSignal.title')" :value="draft" :options="options" @change="draft = $event" />
      <Btn type="button" :text="t('settings.videoSignal.apply')" :disabled="signal.phase === 'checking' ||
        (draft === signal.requested && !retryable)" @click="emit('apply', draft)" />
    </div>
    <span class="signal-settings__current">{{ label(signal.requested) }}<template v-if="actual"> · {{ t('settings.videoSignal.macReports', { mode: actual }) }}</template></span>
    <div v-if="nativeOptions.length" class="signal-settings__timing" :title="t('settings.videoSignal.otherHelp')">
      <span class="settings-label">{{ t('settings.videoSignal.otherModes') }}</span>
      <InlineChoicePicker :label="t('settings.videoSignal.otherModes')" :value="nativeDraft"
        :options="[{ value: '', label: t('settings.videoSignal.chooseTiming'), disabled: true }, ...nativeOptions]"
        @change="draft = $event" />
    </div>
    <span v-if="signal.restoreFailed" role="status">{{ t('settings.videoSignal.phase.restoreFailed') }}</span>
    <Btn v-if="legacyAlternative" type="button" :text="t('settings.videoSignal.useFormat', { mode: legacyAlternative })"
      :disabled="signal.phase === 'checking'" @click="emit('apply', legacyAlternative)" />
    <p>{{ t('settings.videoSignal.applyHelp') }}</p>
    <p>{{ t('settings.videoSignal.measurement') }}</p>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{ signal: MacVideoSignalStatus }>();
const emit = defineEmits<{ apply: [format: string] }>();
const { t } = useLocalization();
const draft = ref(props.signal.requested);
const ntscFormats = ['1080p59.94', '1080i59.94', '720p59.94', '480i59.94', '480p59.94'];
const legacyAlternative = computed(() => {
  const s = props.signal;
  return s.requested === ntscFormats[0] && !s.formats.includes(s.requested)
    ? ntscFormats.find(format => s.formats.includes(format)) : undefined;
});
watch(() => props.signal.requested, saved => { draft.value = saved; });
const label = (format: string) => {
  if (format.startsWith('native:')) return props.signal.nativeModes[format] ?? t('settings.videoSignal.savedTiming');
  return format === 'auto' || format === 'current' ? t(`settings.videoSignal.${format}`) : format;
};
const nativeOptions = computed(() => Object.entries(props.signal.nativeModes)
  .map(([value, mode]) => ({ value, label: mode })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })));
const nativeDraft = computed(() => draft.value.startsWith('native:') ? draft.value : '');
const retryable = computed(() => ['failed', 'unavailable', 'mismatch', 'error'].includes(props.signal.phase));
const options = computed(() => {
  const s = props.signal;
  const known = !!s.actual.width;
  const choices = known ? s.formats : s.presets;
  return [...new Set(['auto', ...choices, s.requested, draft.value, 'current'])].map(value => {
    const unavailable = known && value !== 'auto' && value !== 'current' && !s.formats.includes(value) && !s.nativeModes[value];
    return { value, label: unavailable ? t('settings.videoSignal.unavailableMode', { mode: label(value) }) : label(value),
      disabled: unavailable };
  });
});
const actual = computed(() => {
  const a = props.signal.actual;
  if (!a.width || !a.height) return '';
  const raster = `${a.width}×${a.height}${a.interlaced ? 'i' : 'p'}`;
  return a.hz ? `${raster} · ${Number(a.hz.toFixed(5))} Hz` : t('settings.videoSignal.unknownRate', { raster });
});
</script>

<style scoped>
.signal-settings { display: grid; gap: var(--spacing-xs); min-width: 0; }
.signal-settings h3 { margin: 0; font-size: 13px; }
.signal-settings__choice { display: flex; align-items: center; flex-wrap: wrap; gap: var(--spacing-xs); }
.signal-settings__choice > :first-child { flex: 1 1 150px; min-width: 0; }
.signal-settings__timing { display: grid; gap: var(--spacing-xs); min-width: 0; }
.signal-settings__current, .signal-settings p { margin: 0; font-size: 12px; color: var(--color-text-secondary); overflow-wrap: anywhere; }
</style>
