<template>
  <details class="inline-color-picker" name="settings-color" @toggle="resetClosedDraft">
    <summary :aria-label="`${label} ${value}`" :title="value">
      <span v-if="!hideLabel" class="inline-color-label">{{ label }}</span>
      <span class="inline-color-chip" :style="{ backgroundColor: value }" aria-hidden="true"></span>
      <span v-if="hideLabel" class="inline-color-value">{{ value }}</span>
    </summary>
    <div class="inline-color-presets" role="group" :aria-label="t('colors.presets')">
      <button v-for="color in swatches" :key="color" type="button" :aria-label="chromaName(color) ?? color"
        :aria-pressed="color === currentColor" :title="chromaName(color) ?? color" :style="{ backgroundColor: color }"
        @click="applyColor(color)" />
    </div>
    <div v-if="fineTune" class="inline-color-tune">
      <div class="inline-color-tune__pad" :style="{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }" role="slider"
        :aria-label="`${label} saturation and brightness`" :aria-valuetext="tuneHex" tabindex="0"
        @pointerdown="startPad" @pointermove="movePad" @pointerup="endTune" @pointercancel="endTune" @keydown="keyPad">
        <span class="inline-color-tune__knob" :style="{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: tuneHex }" />
      </div>
      <input class="inline-color-tune__hue" type="range" min="0" max="360" step="1" :value="hsv.h" :aria-label="`${label} hue`"
        @input="hsv.h = Number(($event.target as HTMLInputElement).value)" @change="commitTune">
      <div class="inline-color-tune__readout"><span class="inline-color-chip" :style="{ backgroundColor: tuneHex }" />{{ tuneHex }}</div>
    </div>
    <form class="inline-color-form" @submit.prevent="applyColor(draft)">
      <input v-model="draft" type="text" maxlength="9" autocomplete="off" spellcheck="false"
        :aria-label="t('colors.hexFor', { label })" :aria-invalid="invalid" :aria-describedby="invalid ? errorId : undefined"
        @input="invalid = false" @keydown.enter.stop>
      <button type="submit" :aria-label="t('colors.applyHex')" :title="t('colors.applyHex')">
        <span class="material-symbols-rounded" aria-hidden="true">check</span>
      </button>
    </form>
    <p v-if="invalid" :id="errorId" class="inline-color-error" role="alert">
      {{ t(opaque ? 'colors.invalidOpaqueHex' : 'colors.invalidHex') }}
    </p>
  </details>
</template>

<script setup lang="ts">
import { DEFAULT_COUNTDOWN_COLOR_BANDS } from '~/types/project';

const props = defineProps<{
  label: string;
  value: string;
  hideLabel?: boolean;
  opaque?: boolean;
  /** Show a saturation/brightness square and hue slider for fine tuning. */
  fineTune?: boolean;
  /** Extra swatches shown first (e.g. card background presets); duplicates are dropped. */
  extraPresets?: readonly string[];
}>();
const emit = defineEmits<{ change: [color: string] }>();
const { t } = useLocalization();
const errorId = useId();
const draft = ref(props.value);
const invalid = ref(false);
const chromaPresets = [
  { color: '#00FF00', label: 'colors.chromaGreen' },
  { color: '#0000FF', label: 'colors.chromaBlue' },
];
const chromaName = (color: string) => { const preset = chromaPresets.find(entry => entry.color === color); return preset ? t(preset.label) : undefined; };
const presets = ['#000000', '#FFFFFF', ...DEFAULT_COUNTDOWN_COLOR_BANDS.map(band => band.color),
  '#00CCFF', '#315FCF', '#9900FF',
  // Chroma green and blue sit in the grid with the others (named by tooltip).
  ...chromaPresets.map(preset => preset.color)];
const swatches = computed(() => [...new Set([...(props.extraPresets ?? []), ...presets].map(color => color.toUpperCase()))]);
const currentColor = computed(() => readHexColor(props.value, !!props.opaque));

function readHexColor(value: string, opaque: boolean): string | null {
  const digits = value.trim().replace(/^#/, '').toUpperCase();
  const lengths = opaque ? [3, 6] : [3, 4, 6, 8];
  if (!lengths.includes(digits.length) || !/^[0-9A-F]+$/.test(digits)) return null;
  return '#' + (digits.length < 5 ? digits.replace(/./g, '$&$&') : digits);
}

function applyColor(value: string) {
  const color = readHexColor(value, !!props.opaque);
  invalid.value = color === null;
  if (color === null) return;
  draft.value = color;
  emit('change', color);
}

function resetDraft() {
  draft.value = props.value;
  invalid.value = false;
}

function resetClosedDraft(event: Event) {
  if (!(event.currentTarget as HTMLDetailsElement).open) resetDraft();
}

watch(() => props.value, resetDraft);

// ---- Fine tuning (HSV). Drags preview locally; the colour is saved on release.
const hsv = reactive({ h: 0, s: 0, v: 1 });
let dragging = false;
function hexToHsv(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16); const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: Math.round((h * 60 + 360) % 360), s: max ? d / max : 0, v: max };
}
function hsvToHex({ h, s, v }: { h: number; s: number; v: number }) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return '#' + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
const tuneHex = computed(() => hsvToHex(hsv));
function syncTune() { if (!dragging && currentColor.value) Object.assign(hsv, hexToHsv(currentColor.value)); }
watch(currentColor, syncTune, { immediate: true });
function padAt(event: PointerEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  hsv.s = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
  hsv.v = Math.min(1, Math.max(0, 1 - (event.clientY - box.top) / box.height));
}
function startPad(event: PointerEvent) { dragging = true; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); padAt(event); }
function movePad(event: PointerEvent) { if (dragging) padAt(event); }
function endTune() { if (!dragging) return; dragging = false; commitTune(); }
function commitTune() { if (tuneHex.value !== currentColor.value) applyColor(tuneHex.value); }
function keyPad(event: KeyboardEvent) {
  const step = event.shiftKey ? 0.1 : 0.02;
  const moves: Record<string, () => void> = {
    ArrowLeft: () => { hsv.s = Math.max(0, hsv.s - step); }, ArrowRight: () => { hsv.s = Math.min(1, hsv.s + step); },
    ArrowUp: () => { hsv.v = Math.min(1, hsv.v + step); }, ArrowDown: () => { hsv.v = Math.max(0, hsv.v - step); },
  };
  const move = moves[event.key]; if (!move) return;
  event.preventDefault(); event.stopPropagation(); move(); commitTune();
}
</script>

<style scoped>
.inline-color-picker { min-width: 0; color: var(--color-text-primary); }
.inline-color-picker summary {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: var(--settings-control-height);
  padding-inline: 5px;
  border: 1px solid var(--color-border);
  border-radius: var(--control-radius);
  background: var(--color-control);
  font-size: 12px;
  cursor: pointer;
  list-style: none;
}
.inline-color-picker summary::-webkit-details-marker { display: none; }
.inline-color-picker summary:hover,
.inline-color-picker[open] summary { border-color: var(--color-border-strong); }
.inline-color-label { flex: 1; min-width: 0; }
.inline-color-value { font: 11px var(--font-mono); }
.inline-color-chip,
.inline-color-presets button {
  flex: none;
  width: 16px;
  height: 16px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--control-radius);
}
.inline-color-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 5px 2px;
}
.inline-color-presets button { padding: 0; }
.inline-color-presets button[aria-pressed="true"] {
  outline: 1px solid var(--color-text-primary);
  outline-offset: 1px;
}
.inline-color-tune { display: grid; gap: 6px; padding: 2px 0 6px; }
.inline-color-tune__pad { position: relative; height: 120px; border: 1px solid var(--color-border-strong); border-radius: var(--control-radius);
  background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent); cursor: crosshair; touch-action: none; }
.inline-color-tune__pad:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.inline-color-tune__knob { position: absolute; width: 12px; height: 12px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px rgba(0,0,0,.6); transform: translate(-50%, -50%); pointer-events: none; }
.inline-color-tune__hue { width: 100%; height: 12px; margin: 0; appearance: none; border-radius: 6px; cursor: pointer;
  background: linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%); }
.inline-color-tune__hue::-webkit-slider-thumb { appearance: none; width: 14px; height: 14px; border: 2px solid #fff; border-radius: 50%; background: transparent; box-shadow: 0 0 0 1px rgba(0,0,0,.6); }
.inline-color-tune__readout { display: flex; align-items: center; gap: 6px; font: 11px var(--font-mono); }
.inline-color-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px;
}
.inline-color-form input,
.inline-color-form button {
  min-width: 0;
  height: var(--settings-control-height);
  padding-inline: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--control-radius);
  background: var(--color-control);
  color: var(--color-text-primary);
}
.inline-color-form input { width: 100%; font: 11px var(--font-mono); }
.inline-color-form button { display: grid; place-items: center; }
.inline-color-form button span { font-size: 14px; }
.inline-color-form button:hover { background: var(--color-surface-hover); }
.inline-color-form input[aria-invalid="true"] { border-color: var(--color-danger); }
.inline-color-error {
  margin: 4px 0 0;
  color: var(--color-danger);
  font-size: 11px;
  line-height: 1.3;
}
</style>
