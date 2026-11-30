<template>
  <section class="card-quick-edit" :class="`card-quick-edit--${section}`" @click.stop @mousedown="keepPlayNextKeys">
    <template v-if="section === 'playback'">
      <button type="button" class="card-quick-edit__switch" role="switch" :aria-checked="item.autoStart !== false" :disabled="busy"
        @click="change(item => { item.autoStart = item.autoStart === false; })">
        <span><strong>Auto-start</strong><small>Takes Video Output when the cue before it ends</small></span>
        <span class="card-quick-edit__track" :class="{ on: item.autoStart !== false }"><span /></span>
      </button>
      <div v-if="timer && timer.mode !== 'countup'" class="card-quick-edit__after" role="radiogroup" aria-label="When the timer ends">
        <span>Timer ends</span>
        <div class="card-quick-edit__segmented">
          <button type="button" role="radio" :aria-checked="item.advanceOnTimerEnd !== true" :class="{ chosen: item.advanceOnTimerEnd !== true }" :disabled="busy"
            @click="change(item => { item.advanceOnTimerEnd = false; })">Wait for Play Next</button>
          <button type="button" role="radio" :aria-checked="item.advanceOnTimerEnd === true" :class="{ chosen: item.advanceOnTimerEnd === true }" :disabled="busy"
            @click="change(item => { item.advanceOnTimerEnd = true; })">Next item</button>
        </div>
      </div>
      <small v-else-if="timer" class="card-quick-edit__hint">Stopwatch never ends · use Play Next to move on</small>
      <small v-else class="card-quick-edit__hint">No timer · use Play Next to move on</small>
      <div class="card-quick-edit__after" role="radiogroup" aria-label="Fade in and out on Video Output">
        <span>Fade in / out</span>
        <div class="card-quick-edit__segmented card-quick-edit__segmented--fill card-quick-edit__segmented--four">
          <button v-for="seconds in [0, 0.5, 1, 2]" :key="seconds" type="button" role="radio" :aria-checked="(item.card.fadeSeconds ?? 0) === seconds"
            :class="{ chosen: (item.card.fadeSeconds ?? 0) === seconds }" :disabled="busy"
            @click="change(item => { if (seconds) item.card.fadeSeconds = seconds; else delete item.card.fadeSeconds; })">{{ seconds ? `${seconds}s` : 'Cut' }}</button>
        </div>
      </div>
    </template>

    <template v-else-if="section === 'timer' && timer">
      <button v-if="timerDisplays.length" type="button" class="card-quick-edit__switch" role="switch" :aria-checked="warningColours" :disabled="busy" @click="setWarningColours(!warningColours)">
        <span><strong>Warning colours</strong><small>Countdown turns to your show's warning colours as time runs out</small></span>
        <span class="card-quick-edit__track" :class="{ on: warningColours }"><span /></span>
      </button>
      <div class="card-quick-edit__mode"><span>Mode</span>
        <InlineChoicePicker label="Timer mode" :value="timer.mode" :disabled="busy" :options="modeOptions" @change="setTimerMode" />
      </div>
      <template v-if="timer.mode !== 'target'">
        <label class="card-quick-edit__duration">Duration
          <input :key="timer.durationSeconds" type="text" inputmode="numeric" :value="formatDuration(timer.durationSeconds)" :disabled="busy"
            title="Seconds, minutes:seconds, or hours:minutes:seconds" @change="setDurationText" @keydown.enter="($event.target as HTMLInputElement).blur()">
        </label>
        <div class="card-quick-edit__presets" role="group" aria-label="Quick timer durations">
          <button v-for="seconds in [30, 60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600, 5400]" :key="seconds" type="button" :class="{ chosen: timer.durationSeconds === seconds }"
            :disabled="busy" :aria-label="`Set timer to ${presetLabel(seconds)}`" @click="setSeconds(seconds)">{{ presetLabel(seconds) }}</button>
        </div>
      </template>
      <label v-else class="card-quick-edit__target">Target date & time
        <input type="datetime-local" :value="targetValue(timer.targetEpochMs)" :disabled="busy" @change="setTarget">
      </label>
      <div v-if="timer.mode !== 'countup'" class="card-quick-edit__stacked"><span>At zero</span>
        <span class="card-quick-edit__segmented card-quick-edit__segmented--fill" role="radiogroup" aria-label="What the timer does at zero">
          <button v-for="choice in zeroChoices" :key="choice.value" type="button" role="radio" :aria-checked="atZero === choice.value"
            :class="{ chosen: atZero === choice.value }" :disabled="busy" :title="choice.title" @click="setAtZero(choice.value)">{{ choice.label }}</button>
        </span>
      </div>
    </template>

    <template v-else-if="section === 'look'">
      <div class="card-quick-edit__name"><span>Card font</span>
        <div class="card-font-picker" :class="{ open: fontMenuOpen }">
          <button type="button" class="card-font-picker__trigger" :disabled="busy || !textModules.length" aria-haspopup="listbox" :aria-expanded="fontMenuOpen"
            :style="cardFont ? { fontFamily: previewFamily(cardFont) } : undefined" @click="toggleFontMenu">
            <span>{{ cardFont ? fontLabel(cardFont) : 'Mixed' }}</span>
            <span class="material-symbols-rounded" aria-hidden="true">expand_more</span>
          </button>
          <ul v-if="fontMenuOpen" class="card-font-picker__menu" role="listbox" aria-label="Card font" @keydown.escape.stop="fontMenuOpen = false">
            <li v-for="font in cardFontFamilies" :key="font.id">
              <button type="button" role="option" :aria-selected="cardFont === font.id" :class="{ chosen: cardFont === font.id }"
                :style="{ fontFamily: previewFamily(font.id) }" @click="pickFont(font.id)">{{ font.family }}</button>
            </li>
          </ul>
        </div>
      </div>
      <div class="card-quick-edit__name"><span>Text color</span>
        <InlineColorPicker label="Text color" hide-label opaque fine-tune :value="cardTextColor" @change="setCardTextColor" />
      </div>
      <div class="card-quick-edit__name"><span>Text size</span>
        <span class="card-quick-edit__stepper">
          <button type="button" :disabled="busy || !textModules.length" aria-label="Smaller text" title="Smaller text" @click="scaleText(1 / 1.1)">A−</button>
          <output>{{ textSizeLabel }}</output>
          <button type="button" :disabled="busy || !textModules.length" aria-label="Larger text" title="Larger text" @click="scaleText(1.1)">A+</button>
        </span>
      </div>
      <label class="card-quick-edit__text">Message line
        <input maxlength="300" :value="messagePart?.text ?? ''" :disabled="busy" placeholder="e.g. Back at 8:45 · Merch at the back" @change="setMessage(value($event))">
      </label>
      <label class="card-quick-edit__name">Card name<input maxlength="200" :value="item.displayName" :disabled="busy" @change="change(item => { item.displayName = value($event); item.card.name = item.displayName; })"></label>
      <div class="card-quick-edit__name"><span>Background image</span>
        <span class="card-quick-edit__images">
          <Btn type="button" icon="insert_photo" :text="backgroundImages.length ? 'Add' : 'Choose…'" :disabled="busy" :title="backgroundImages.length ? 'Add another image (slideshow)' : 'Choose a background image'" @click="addBackgroundImage" />
          <Btn v-if="backgroundImages.length" type="button" icon="close" text="" :aria-label="'Remove background images'" title="Remove background images" :disabled="busy" @click="clearBackgroundImages" />
          <small v-if="backgroundImages.length">{{ backgroundImages.length }} image{{ backgroundImages.length === 1 ? '' : 's' }}</small>
        </span>
      </div>
      <div v-if="backgroundImages.length > 1" class="card-quick-edit__stacked"><span>Slideshow</span>
        <span class="card-quick-edit__segmented card-quick-edit__segmented--fill card-quick-edit__segmented--four" role="radiogroup" aria-label="Slideshow interval">
          <button v-for="seconds in [5, 10, 20, 30]" :key="seconds" type="button" role="radio" :aria-checked="slideshowSeconds === seconds"
            :class="{ chosen: slideshowSeconds === seconds }" :disabled="busy" @click="change(item => { item.card.slideshowSeconds = seconds; })">{{ seconds }}s</button>
        </span>
      </div>
      <div v-if="background" class="card-quick-edit__name"><span>Background</span>
        <InlineColorPicker label="Background" hide-label opaque fine-tune :extra-presets="backgroundColorPresets.map(preset => preset.color)"
          :value="background.fill" @change="color => change(() => { background!.fill = color; })" />
      </div>
      <label v-for="part in textParts" :key="part.id" class="card-quick-edit__text">{{ part.name }}
        <textarea rows="2" maxlength="1000" :value="part.text" :disabled="busy" @change="change(() => { part.text = value($event); })" />
      </label>
      <template v-if="clock">
        <div><span>Clock</span>
          <span class="card-quick-edit__segmented" role="radiogroup" aria-label="Clock format">
            <button v-for="format in clockFormats" :key="format.value" type="button" role="radio" :aria-checked="clock.clockFormat === format.value"
              :class="{ chosen: clock.clockFormat === format.value }" :disabled="busy" @click="change(() => { clock!.clockFormat = format.value; })">{{ format.label }}</button>
          </span>
        </div>
        <div><span>Time zone</span>
          <InlineChoicePicker label="Time zone" :value="clock.timeZone || ''" :disabled="busy" :options="zoneOptions" @change="zone => change(() => { clock!.timeZone = zone; })" />
        </div>
      </template>
    </template>

    <template v-else-if="section === 'audio'">
      <div class="card-quick-edit__name"><span>Audio file</span>
        <InlineChoicePicker label="Assigned audio" :value="item.linkedMediaUuid || ''" :disabled="busy" :options="audioChoices" @change="setLinkedMedia" />
      </div>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import type { CardItem } from '~/types/project';
import type { CardModule, CardTimerDefinition, CardTypography } from '~/types/card';
import InlineChoicePicker from './InlineChoicePicker.vue';
import { cardFontFamilies, cardFontFamily, loadCardFontPreview } from '~/utils/cardFonts';
import { createCardModule } from '../../electron/card-document.mjs';
import { CARD_BACKGROUND_IMAGE } from '~/utils/cardRendering';
import InlineColorPicker from './InlineColorPicker.vue';
const props = defineProps<{ item: CardItem; section: 'playback' | 'timer' | 'look' | 'audio' }>();
const { saveProject, currentProject, getAllItemsFlat, findItemByUuid } = useProject();
const busy = ref(false);
const error = ref('');
const value = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value;
function walk(modules: CardModule[], visit: (module: CardModule) => void) {
  for (const module of modules) { visit(module); walk(module.children, visit); }
}
const textParts = computed(() => {
  const parts: CardModule[] = [];
  walk(props.item.card.modules, module => { if (module.kind === 'text' && !module.runs.length && module.name !== 'Message') parts.push(module); });
  return parts.slice(0, 4);
});
const background = computed(() => {
  let found: CardModule | undefined;
  walk(props.item.card.modules, module => { if (!found && module.kind === 'shape') found = module; });
  return found;
});
const timer = computed(() => props.item.card.timers[0]);
const clock = computed(() => {
  let found: CardModule | undefined;
  walk(props.item.card.modules, module => { if (!found && module.kind === 'clock') found = module; });
  return found;
});
const clockTimeZones = ['UTC', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney'];
const linkedItem = computed(() => props.item.linkedMediaUuid ? findItemByUuid(props.item.linkedMediaUuid) : null);
const audioOptions = computed(() => getAllItemsFlat(currentProject.value?.items ?? []).filter(item => item.type === 'audio'));
function setLinkedMedia(uuid: string) {
  void change(item => {
    item.linkedMediaUuid = uuid || undefined;
    if (!uuid) item.advanceOnLinkedMediaEnd = false;
  });
}
// Card-wide typography: one font and one text colour for every text, timer and clock part.
const textModules = computed(() => {
  const out: CardModule[] = [];
  walk(props.item.card.modules, module => { if (module.kind === 'text' || module.kind === 'timer' || module.kind === 'clock') out.push(module); });
  return out;
});
const fontMenuOpen = ref(false);
const previewFamily = (id: string) => `${cardFontFamily({ source: 'builtin', family: id, version: '' })}, system-ui, sans-serif`;
const fontLabel = (id: string) => cardFontFamilies.find(font => font.id === id)?.family ?? id;
function toggleFontMenu() {
  fontMenuOpen.value = !fontMenuOpen.value;
  // Load each bundled face once, so every name shows in its own typeface.
  if (fontMenuOpen.value) for (const font of cardFontFamilies) void loadCardFontPreview(font.id);
}
function pickFont(id: string) { fontMenuOpen.value = false; setCardFont(id); }
const cardFont = computed(() => {
  const families = new Set(textModules.value.map(m => m.typography.font.family));
  return families.size === 1 ? [...families][0]! : '';
});
onMounted(() => { if (cardFont.value) void loadCardFontPreview(cardFont.value); });
watch(cardFont, id => { if (id) void loadCardFontPreview(id); });
const cardTextColor = computed(() => textModules.value[0]?.typography.color ?? '#FFFFFF');
function setCardFont(id: string) {
  // Saved cards identify bundled fonts by id (e.g. "inter"), not display name.
  const font = cardFontFamilies.find(entry => entry.id === id);
  if (!font) return;
  void change(() => {
    for (const module of textModules.value) {
      module.typography.font = { source: 'builtin', family: font.id, version: font.version };
      for (const run of module.runs) run.typography.font = { source: 'builtin', family: font.id, version: font.version };
    }
  });
}
function setCardTextColor(color: string) {
  void change(() => {
    for (const module of textModules.value) {
      module.typography.color = color;
      for (const run of module.runs) run.typography.color = color;
    }
  });
}
// Warning colours: timer parts follow the show's countdown colour bands, or stay one colour.
const timerDisplays = computed(() => textModules.value.filter(module => module.kind === 'timer'));
const warningColours = computed(() => timerDisplays.value.some(module => module.colorMode !== 'fixed'));
function setWarningColours(on: boolean) {
  void change(() => { for (const module of timerDisplays.value) module.colorMode = on ? 'project' : 'fixed'; });
}
// Text size: scale every text, timer and clock part (and its styled runs) together.
const textSizeLabel = computed(() => {
  const sizes = textModules.value.map(module => module.typography.size);
  return sizes.length ? `${Math.round(Math.max(...sizes))} px` : '—';
});
function scaleText(factor: number) {
  void change(() => {
    for (const module of textModules.value) {
      const scale = (t: CardTypography) => {
        t.size = Math.max(4, Math.min(2000, Math.round(t.size * factor)));
        t.minSize = Math.max(1, Math.min(t.size, Math.round(t.minSize * factor)));
      };
      scale(module.typography);
      for (const run of module.runs) scale(run.typography);
    }
  });
}
// Message line: a text part named "Message" near the bottom, created on first use.
const messagePart = computed(() => {
  let found: CardModule | undefined;
  walk(props.item.card.modules, module => { if (!found && module.kind === 'text' && module.name === 'Message') found = module; });
  return found;
});
function setMessage(textValue: string) {
  void change(item => {
    const existing = messagePart.value;
    if (existing) { existing.text = textValue; existing.runs = []; existing.visible = textValue.trim() !== ''; return; }
    if (!textValue.trim()) return;
    const card = item.card;
    const part = createCardModule('text') as CardModule;
    // Centre it in the largest empty horizontal band so it never covers existing parts.
    const spans = card.modules.filter(m => m.visible && !(m.width >= card.width * 0.95 && m.height >= card.height * 0.95)).map(m => [m.y, m.y + m.height] as const).sort((a, b) => a[0] - b[0]);
    let gapTop = 0, gapSize = 0, cursor = 0;
    for (const [top, bottom] of [...spans, [card.height, card.height] as const]) {
      if (top - cursor > gapSize) { gapSize = top - cursor; gapTop = cursor; }
      cursor = Math.max(cursor, bottom);
    }
    const height = Math.round(Math.min(card.height * 0.12, Math.max(card.height * 0.05, gapSize * 0.8)));
    const y = gapSize >= card.height * 0.05 ? Math.round(gapTop + (gapSize - height) / 2) : Math.round(card.height * 0.86);
    Object.assign(part, { name: 'Message', text: textValue, x: Math.round(card.width * 0.1), y, width: Math.round(card.width * 0.8), height });
    const base = textModules.value[0]?.typography;
    part.typography = { ...part.typography, ...(base ? { font: { ...base.font }, color: base.color } : {}), size: Math.round(height * 0.6), minSize: 12, fit: 'shrink' };
    card.modules.push(part);
  });
}
// At zero: stop at 0:00, keep counting into overtime (−0:12), or flash at 0:00.
type AtZero = 'stop' | 'overtime' | 'flash';
const zeroChoices: { value: AtZero; label: string; title: string }[] = [
  { value: 'stop', label: 'Stop', title: 'Stop and hold at 0:00' },
  { value: 'overtime', label: 'Overtime', title: 'Keep counting past zero (−0:12), in your warning colour' },
  { value: 'flash', label: 'Flash', title: 'Hold at 0:00 and flash' },
];
const atZero = computed<AtZero>(() => !timer.value ? 'stop' : timer.value.endBehavior === 'overtime' ? 'overtime' : timer.value.endFlash ? 'flash' : 'stop');
function setAtZero(choice: AtZero) {
  void change(() => {
    const t = timer.value; if (!t) return;
    t.endBehavior = choice === 'overtime' ? 'overtime' : 'hold';
    if (choice === 'flash') t.endFlash = true; else delete t.endFlash;
  });
}
// Background image / slideshow: full-card "Background image" parts drawn above the background colour.
const backgroundImages = computed(() => props.item.card.modules.filter(module => module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE));
const slideshowSeconds = computed(() => props.item.card.slideshowSeconds ?? 10);
async function addBackgroundImage() {
  const asset = await window.cardStudio?.importMedia().catch(cause => { error.value = cause instanceof Error ? cause.message : String(cause); return null; });
  if (!asset) return;
  if (!asset.mime.startsWith('image/')) { error.value = 'Choose an image file for the background.'; return; }
  void change(item => {
    const card = item.card;
    card.assets.push(asset);
    const part = createCardModule('image') as CardModule;
    Object.assign(part, { name: CARD_BACKGROUND_IMAGE, assetId: asset.id, x: 0, y: 0, width: card.width, height: card.height, fit: 'cover' });
    const fill = card.modules.findIndex(module => module.kind === 'shape' && module.x <= 0 && module.y <= 0 && module.width >= card.width && module.height >= card.height);
    const lastImage = card.modules.map(module => module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE).lastIndexOf(true);
    card.modules.splice(Math.max(fill, lastImage) + 1, 0, part);
    if (card.modules.filter(module => module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE).length > 1 && !card.slideshowSeconds) card.slideshowSeconds = 10;
  });
}
function clearBackgroundImages() {
  void change(item => {
    const card = item.card;
    const removed = new Set(card.modules.filter(module => module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE).map(module => module.assetId));
    card.modules = card.modules.filter(module => !(module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE));
    const stillUsed = new Set<string>();
    walk(card.modules, module => { if (module.assetId) stillUsed.add(module.assetId); });
    card.assets = card.assets.filter(asset => !removed.has(asset.id) || stillUsed.has(asset.id));
    delete card.slideshowSeconds;
  });
}
const backgroundColorPresets = [
  { name: 'Midnight', color: '#101827' },
  { name: 'Black', color: '#000000' },
  { name: 'White', color: '#FFFFFF' },
  { name: 'Slate', color: '#475569' },
  { name: 'Chroma green', color: '#00FF00' },
  { name: 'Chroma blue', color: '#0000FF' },
] as const;
function keepPlayNextKeys(event: MouseEvent) {
  // Space/Enter stay Play Next: switches and choice buttons never keep focus after a click.
  if ((event.target as HTMLElement).closest('button')) event.preventDefault();
}
async function change(update: (item: CardItem) => void) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  update(props.item);
  if (!await saveProject()) error.value = 'The change is in the open show, but saving failed. Save the show to keep it.';
  busy.value = false;
}
function setMinutes(minutes: number) {
  void change(() => { if (timer.value) timer.value.durationSeconds = minutes * 60; });
}
function setTimerMode(mode: CardTimerDefinition['mode']) {
  void change(() => {
    if (!timer.value) return;
    timer.value.mode = mode;
    if (timer.value.mode === 'target' && timer.value.targetEpochMs <= Date.now()) {
      timer.value.targetEpochMs = Date.now() + timer.value.durationSeconds * 1000;
    }
  });
}
const modeOptions = [
  { value: 'countdown', label: 'Countdown timer' }, { value: 'countup', label: 'Stopwatch' }, { value: 'target', label: 'Countdown to time' },
] as const;
const clockFormats = [{ value: '24h', label: '24h' }, { value: '12h', label: '12h' }, { value: 'analog', label: 'Analog' }] as const;
const zoneOptions = computed(() => [
  { value: '', label: 'Local (this computer)' },
  ...(clock.value?.timeZone && !clockTimeZones.includes(clock.value.timeZone) ? [{ value: clock.value.timeZone, label: clock.value.timeZone }] : []),
  ...clockTimeZones.map(zone => ({ value: zone, label: zone })),
]);
const audioChoices = computed(() => [
  { value: '', label: 'None — card only' },
  ...(props.item.linkedMediaUuid && !linkedItem.value ? [{ value: props.item.linkedMediaUuid, label: 'Missing assigned audio', disabled: true }] : []),
  ...audioOptions.value.map(audio => ({ value: audio.uuid, label: audio.displayName })),
]);
function formatDuration(total: number) {
  const seconds = Math.max(0, Math.round(total)); const pad = (n: number) => String(n).padStart(2, '0');
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}
function setDurationText(event: Event) {
  const parts = value(event).trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some(part => !/^\d+$/.test(part))) { error.value = 'Enter seconds, m:ss or h:mm:ss.'; return; }
  const numbers = parts.map(Number);
  if (numbers.slice(1).some(part => part > 59)) { error.value = 'Minutes and seconds must be 0–59.'; return; }
  const total = numbers.reduce((sum, part) => sum * 60 + part, 0);
  void change(() => { if (timer.value) timer.value.durationSeconds = total; });
}
const presetLabel = (seconds: number) => seconds < 60 ? `${seconds}s` : seconds % 3600 === 0 ? `${seconds / 3600}h` : `${seconds / 60}m`;
function setSeconds(seconds: number) { void change(() => { if (timer.value) timer.value.durationSeconds = seconds; }); }
function setTarget(event: Event) {
  const targetEpochMs = new Date(value(event)).getTime();
  if (!Number.isFinite(targetEpochMs)) return;
  void change(() => { if (timer.value?.mode === 'target') timer.value.targetEpochMs = targetEpochMs; });
}
function targetValue(epochMs: number) {
  const date = new Date(epochMs);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
</script>

<style scoped>
/* Same row pattern as the Properties panel: label | control, divided rows. */
.card-quick-edit { display: grid; min-width: 0; cursor: default; }
.card-quick-edit > label, .card-quick-edit > div, .card-quick-edit > small, .card-quick-edit > p, .card-quick-edit__duration > label {
  display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); align-items: center; gap: 0 var(--spacing-xs, 6px);
  min-height: var(--settings-row-height, 32px); padding: 1px var(--spacing-sm, 8px) 2px; color: var(--color-text-primary);
  font-size: var(--type-metadata-size, 11px); font-weight: 600; border-top: 1px solid var(--color-border); }
.card-quick-edit > :first-child { border-top: 0; }
.card-quick-edit input, .card-quick-edit textarea, .card-quick-edit select { width: 100%; min-width: 0; min-height: var(--settings-control-height, 28px); padding: 3px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: inherit; font-weight: 400; }
.card-quick-edit textarea { resize: vertical; }
.card-quick-edit__switch { display: grid !important; grid-template-columns: minmax(0, 1fr) auto !important; width: 100%; padding: 5px var(--spacing-sm, 8px) !important; text-align: left; color: var(--color-text-primary); background: none; border: 0; cursor: pointer; font: inherit; }
.card-quick-edit__track { position: relative; width: 30px; height: 16px; border-radius: 8px; background: var(--color-control); box-shadow: inset 0 0 0 1px var(--color-border-strong); transition: background-color var(--transition-base); }
.card-quick-edit__track > span { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; transition: transform var(--transition-base); }
.card-quick-edit__track.on { background: var(--color-accent); }
.card-quick-edit__track.on > span { transform: translateX(14px); }
.card-quick-edit__switch span { display: grid; gap: 1px; }
.card-quick-edit__switch strong { font-weight: 600; }
.card-quick-edit__switch small, .card-quick-edit__hint { color: var(--color-text-secondary); font-weight: 400; }
.card-quick-edit > small.card-quick-edit__hint { display: block; padding-block: 6px; }
.card-quick-edit__segmented { display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid var(--color-border); border-radius: var(--control-radius); overflow: hidden; }
.card-quick-edit__after > span { align-self: center; }
.card-quick-edit__segmented button { min-height: var(--settings-control-height, 28px); padding: 2px 6px; color: var(--color-text-secondary); background: var(--color-background); border: 0; font-size: var(--type-metadata-size, 11px); font-weight: 500; white-space: nowrap; }
.card-quick-edit__segmented button + button { border-left: 1px solid var(--color-border); }
.card-quick-edit__segmented button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); }
.card-quick-edit__hms { display: flex; align-items: center; gap: 3px; }
.card-quick-edit__hms input { flex: 1 1 0; width: auto !important; min-width: 2.4em !important; padding: 3px 4px !important; text-align: right; -moz-appearance: textfield; }
.card-quick-edit__hms input::-webkit-inner-spin-button, .card-quick-edit__hms input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.card-quick-edit__hms i { color: var(--color-text-secondary); font-style: normal; font-weight: 400; }
.card-quick-edit__presets, .card-quick-edit__colors { display: flex !important; flex-wrap: wrap; align-items: center; gap: 4px; padding-block: 5px !important; }
.card-quick-edit__presets button { min-width: 40px; min-height: var(--settings-control-height, 28px); padding: 2px 8px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font-weight: 500; }
.card-quick-edit__presets button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); border-color: var(--color-accent); }
.card-quick-edit__swatch { width: 24px; height: 24px; padding: 0; border: 1px solid var(--color-border-strong); border-radius: var(--control-radius); }
.card-quick-edit__swatch.chosen { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.card-quick-edit__duration input { font: 500 13px var(--font-mono); font-variant-numeric: tabular-nums; }
.card-quick-edit__text, .card-quick-edit__after { grid-template-columns: 1fr !important; gap: 3px !important; padding-block: 5px !important; }
.card-quick-edit > p { display: block; color: var(--color-danger); font-weight: 400; }
.card-font-picker { position: relative; min-width: 0; }
.card-font-picker__trigger { display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%; min-height: var(--settings-control-height, 28px); padding: 2px 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font-size: 14px; font-weight: 400; cursor: pointer; }
.card-font-picker__trigger span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card-font-picker__trigger .material-symbols-rounded { font-family: 'Material Symbols Rounded'; font-size: 16px; color: var(--color-text-secondary); }
.card-font-picker__menu { position: absolute; z-index: 30; top: calc(100% + 4px); right: 0; min-width: 100%; width: max-content; max-width: 320px; max-height: 280px; margin: 0; padding: 4px; overflow-y: auto; list-style: none; background: var(--color-surface); border: 1px solid var(--color-border-strong); border-radius: var(--control-radius); box-shadow: 0 8px 24px rgba(0, 0, 0, .35); }
.card-font-picker__menu button { display: block; width: 100%; padding: 5px 8px; color: var(--color-text-primary); text-align: left; background: none; border: 0; border-radius: calc(var(--control-radius) - 2px); font-size: 17px; font-weight: 400; white-space: nowrap; cursor: pointer; }
.card-font-picker__menu button:hover { background: var(--color-surface-hover); }
.card-font-picker__menu button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); }
.card-quick-edit__stepper { display: inline-flex; align-items: center; gap: 4px; }
.card-quick-edit__stepper button { min-width: 34px; min-height: var(--settings-control-height, 28px); padding: 0 6px; color: var(--color-text-primary); background: var(--color-background); border: 1px solid var(--color-border); border-radius: var(--control-radius); font-weight: 600; }
.card-quick-edit__stepper output { min-width: 52px; text-align: center; font: 11px var(--font-mono); color: var(--color-text-secondary); }
.card-quick-edit__stacked { display: grid !important; grid-template-columns: 1fr !important; gap: 4px; }
.card-quick-edit__segmented--fill { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; }
.card-quick-edit__segmented--fill button { min-width: 0; padding-inline: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card-quick-edit__segmented--four { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; }
.card-quick-edit__images { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.card-quick-edit__images small { color: var(--color-text-secondary); white-space: nowrap; }
</style>
