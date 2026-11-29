<template>
  <section class="card-quick-edit" aria-label="Quick card editing" @click.stop>
    <label>Card name<input maxlength="200" :value="item.displayName" :disabled="busy" @change="change(item => { item.displayName = value($event); item.card.name = item.displayName; })"></label>
    <label v-if="background">Background<input type="color" :value="background.fill" :disabled="busy" @change="change(() => { background!.fill = value($event); })"></label>
    <div v-if="background" class="card-quick-edit__colors" role="group" aria-label="Quick background colors">
      <button v-for="preset in backgroundColorPresets" :key="preset.name" type="button" class="card-quick-edit__swatch"
        :class="{ chosen: background.fill.toUpperCase() === preset.color }" :style="{ backgroundColor: preset.color }"
        :title="preset.name" :aria-label="`Use ${preset.name} background`" :aria-pressed="background.fill.toUpperCase() === preset.color"
        :disabled="busy" @click="change(() => { background!.fill = preset.color; })" />
    </div>
    <fieldset v-if="timer?.mode === 'countdown'" class="card-quick-edit__timer" :disabled="busy">
      <legend>Timer · {{ timer.name }}</legend>
      <label>H<input type="number" min="0" max="9999" :value="Math.floor(timer.durationSeconds / 3600)" @change="setDuration('hours', $event)"></label>
      <label>Min<input type="number" min="0" max="59" :value="Math.floor(timer.durationSeconds / 60) % 60" @change="setDuration('minutes', $event)"></label>
      <label>Sec<input type="number" min="0" max="59" :value="Math.floor(timer.durationSeconds) % 60" @change="setDuration('seconds', $event)"></label>
    </fieldset>
    <label v-if="timer?.mode === 'target'" class="card-quick-edit__target">Target date & time
      <input type="datetime-local" :value="targetValue(timer.targetEpochMs)" :disabled="busy" @change="setTarget">
    </label>
    <label v-if="timer && timer.mode !== 'countup'" class="card-quick-edit__advance"><input type="checkbox" :checked="item.advanceOnTimerEnd === true" :disabled="busy"
      @change="change(item => { item.advanceOnTimerEnd = ($event.target as HTMLInputElement).checked; })"> Play next playlist item when the timer expires</label>
    <label v-for="part in textParts" :key="part.id" class="card-quick-edit__text">{{ part.name }}
      <textarea rows="2" maxlength="1000" :value="part.text" :disabled="busy" @change="change(() => { part.text = value($event); })" />
    </label>
    <small>Updates this playlist card · ON/GO applies it to output</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import type { CardItem } from '~/types/project';
import type { CardModule } from '~/types/card';
const props = defineProps<{ item: CardItem }>();
const { saveProject } = useProject();
const busy = ref(false);
const error = ref('');
const value = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value;
function walk(modules: CardModule[], visit: (module: CardModule) => void) {
  for (const module of modules) { visit(module); walk(module.children, visit); }
}
const textParts = computed(() => {
  const parts: CardModule[] = [];
  walk(props.item.card.modules, module => { if (module.kind === 'text' && !module.runs.length) parts.push(module); });
  return parts.slice(0, 4);
});
const background = computed(() => {
  let found: CardModule | undefined;
  walk(props.item.card.modules, module => { if (!found && module.kind === 'shape') found = module; });
  return found;
});
const timer = computed(() => props.item.card.timers[0]);
const backgroundColorPresets = [
  { name: 'Midnight', color: '#101827' },
  { name: 'Black', color: '#000000' },
  { name: 'White', color: '#FFFFFF' },
  { name: 'Slate', color: '#475569' },
  { name: 'Chroma green', color: '#00FF00' },
  { name: 'Chroma blue', color: '#0000FF' },
] as const;
async function change(update: (item: CardItem) => void) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  update(props.item);
  if (!await saveProject()) error.value = 'The change is in the open show, but saving failed. Save the show to keep it.';
  busy.value = false;
}
function setDuration(part: 'hours' | 'minutes' | 'seconds', event: Event) {
  const source = timer.value;
  if (!source) return;
  const amount = Math.max(0, Math.floor(Number(value(event)) || 0));
  void change(() => {
    const hours = Math.floor(source.durationSeconds / 3600);
    const minutes = Math.floor(source.durationSeconds / 60) % 60;
    const seconds = Math.floor(source.durationSeconds) % 60;
    source.durationSeconds = part === 'hours' ? amount * 3600 + minutes * 60 + seconds
      : part === 'minutes' ? hours * 3600 + Math.min(59, amount) * 60 + seconds
        : hours * 3600 + minutes * 60 + Math.min(59, amount);
  });
}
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
.card-quick-edit { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 7px; padding: 8px 10px 10px; background: var(--color-background); border-top: 1px solid var(--color-border); cursor: default; }
.card-quick-edit label, .card-quick-edit__timer { display: flex; min-width: 0; flex-direction: column; gap: 3px; color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit input, .card-quick-edit textarea { min-width: 0; padding: 4px 6px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: inherit; }
.card-quick-edit input[type="color"] { width: 70px; height: 30px; padding: 2px; }
.card-quick-edit__colors { grid-column: 1 / -1; display: flex; align-items: center; gap: 5px; }
.card-quick-edit__swatch { width: 26px; height: 26px; padding: 0; border: 1px solid var(--color-border-strong); border-radius: var(--control-radius); }
.card-quick-edit__swatch.chosen { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.card-quick-edit__timer { grid-column: span 2; display: grid; grid-template-columns: repeat(3, minmax(45px, 1fr)); padding: 5px; border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__timer legend { padding: 0 4px; }
.card-quick-edit__text, .card-quick-edit__target { grid-column: span 2; }
.card-quick-edit__advance { grid-column: 1 / -1; flex-direction: row !important; align-items: center; }
.card-quick-edit small { grid-column: 1 / -1; color: var(--color-text-secondary); }
.card-quick-edit p { grid-column: 1 / -1; margin: 0; color: var(--color-danger); }
</style>
