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
    <fieldset v-if="timer" class="card-quick-edit__timer" :disabled="busy">
      <legend>Timer · {{ timer.name }}</legend>
      <label class="card-quick-edit__mode">Mode<select :value="timer.mode" @change="setTimerMode">
        <option value="countdown">Countdown timer</option><option value="countup">Stopwatch</option><option value="target">Countdown to time</option>
      </select></label>
      <template v-if="timer.mode !== 'target'">
        <label>H<input type="number" min="0" max="9999" :value="Math.floor(timer.durationSeconds / 3600)" @change="setDuration('hours', $event)"></label>
        <label>Min<input type="number" min="0" max="59" :value="Math.floor(timer.durationSeconds / 60) % 60" @change="setDuration('minutes', $event)"></label>
        <label>Sec<input type="number" min="0" max="59" :value="Math.floor(timer.durationSeconds) % 60" @change="setDuration('seconds', $event)"></label>
        <div class="card-quick-edit__presets" role="group" aria-label="Quick timer durations">
          <button v-for="minutes in [5, 10, 15, 30, 60]" :key="minutes" type="button" :class="{ chosen: timer.durationSeconds === minutes * 60 }"
            :aria-label="`Set timer to ${minutes} minutes`" @click="setMinutes(minutes)">{{ minutes }}m</button>
        </div>
      </template>
    </fieldset>
    <fieldset v-if="clock" class="card-quick-edit__clock" :disabled="busy">
      <legend>Clock · {{ clock.name }}</legend>
      <label>Format<select :value="clock.clockFormat" @change="change(() => { clock!.clockFormat = value($event) as CardModule['clockFormat']; })">
        <option value="24h">24 hour</option><option value="12h">12 hour</option><option value="analog">Analog</option>
      </select></label>
      <label>Time zone<select :value="clock.timeZone" @change="change(() => { clock!.timeZone = value($event); })">
        <option value="">Local (this computer)</option>
        <option v-if="clock.timeZone && !clockTimeZones.includes(clock.timeZone)" :value="clock.timeZone">{{ clock.timeZone }}</option>
        <option v-for="zone in clockTimeZones" :key="zone" :value="zone">{{ zone }}</option>
      </select></label>
    </fieldset>
    <label v-if="timer?.mode === 'target'" class="card-quick-edit__target">Target date & time
      <input type="datetime-local" :value="targetValue(timer.targetEpochMs)" :disabled="busy" @change="setTarget">
    </label>
    <label v-if="timer && timer.mode !== 'countup'" class="card-quick-edit__advance"><input type="checkbox" :checked="item.advanceOnTimerEnd === true" :disabled="busy"
      @change="change(item => { item.advanceOnTimerEnd = ($event.target as HTMLInputElement).checked; })"> Play next playlist item when the timer expires</label>
    <fieldset class="card-quick-edit__linked" :disabled="busy">
      <legend>Linked media</legend>
      <label>Play with card<select :value="item.linkedMediaUuid || ''" @change="setLinkedMedia(($event.target as HTMLSelectElement).value)">
        <option value="">None — card only</option>
        <option v-if="item.linkedMediaUuid && !linkedItem" :value="item.linkedMediaUuid" disabled>Missing linked media</option>
        <optgroup label="Groups"><option v-for="group in groupOptions" :key="group.uuid" :value="group.uuid">{{ group.displayName }}</option></optgroup>
        <optgroup label="Audio files"><option v-for="audio in audioOptions" :key="audio.uuid" :value="audio.uuid">{{ audio.displayName }}</option></optgroup>
      </select></label>
      <label v-if="item.linkedMediaUuid" class="card-quick-edit__advance"><input type="checkbox" :checked="item.advanceOnLinkedMediaEnd === true" :disabled="busy"
        @change="change(item => { item.advanceOnLinkedMediaEnd = ($event.target as HTMLInputElement).checked; })"> Play next playlist item when linked media ends</label>
      <small v-if="item.linkedMediaUuid">Starts with Play Next/GO. Next media or Stop All stops both.</small>
    </fieldset>
    <label v-for="part in textParts" :key="part.id" class="card-quick-edit__text">{{ part.name }}
      <textarea rows="2" maxlength="1000" :value="part.text" :disabled="busy" @change="change(() => { part.text = value($event); })" />
    </label>
    <small>Updates this playlist card · Play Next/GO applies it to output</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import type { CardItem, GroupItem, PlaylistItem } from '~/types/project';
import type { CardModule, CardTimerDefinition } from '~/types/card';
const props = defineProps<{ item: CardItem }>();
const { saveProject, currentProject, getAllItemsFlat, findItemByUuid } = useProject();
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
const clock = computed(() => {
  let found: CardModule | undefined;
  walk(props.item.card.modules, module => { if (!found && module.kind === 'clock') found = module; });
  return found;
});
const clockTimeZones = ['UTC', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney'];
const linkedItem = computed(() => props.item.linkedMediaUuid ? findItemByUuid(props.item.linkedMediaUuid) : null);
const audioOptions = computed(() => getAllItemsFlat(currentProject.value?.items ?? []).filter(item => item.type === 'audio'));
const groupOptions = computed(() => getAllItemsFlat(currentProject.value?.items ?? []).filter(item => item.type === 'group' && !containsUuid(item as GroupItem, props.item.uuid)) as GroupItem[]);
function containsUuid(item: PlaylistItem, uuid: string): boolean {
  return item.uuid === uuid || (item.type === 'group' && item.children.some(child => containsUuid(child, uuid)));
}
function setLinkedMedia(uuid: string) {
  void change(item => {
    item.linkedMediaUuid = uuid || undefined;
    if (!uuid) item.advanceOnLinkedMediaEnd = false;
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
function setTimerMode(event: Event) {
  void change(() => {
    if (!timer.value) return;
    timer.value.mode = value(event) as CardTimerDefinition['mode'];
    if (timer.value.mode === 'target' && timer.value.targetEpochMs <= Date.now()) {
      timer.value.targetEpochMs = Date.now() + timer.value.durationSeconds * 1000;
    }
  });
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
.card-quick-edit input, .card-quick-edit textarea, .card-quick-edit select { min-width: 0; padding: 4px 6px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: inherit; }
.card-quick-edit input[type="color"] { width: 70px; height: 30px; padding: 2px; }
.card-quick-edit__colors { grid-column: 1 / -1; display: flex; align-items: center; gap: 5px; }
.card-quick-edit__swatch { width: 26px; height: 26px; padding: 0; border: 1px solid var(--color-border-strong); border-radius: var(--control-radius); }
.card-quick-edit__swatch.chosen { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.card-quick-edit__timer { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(45px, 1fr)); padding: 5px; border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__timer legend, .card-quick-edit__clock legend { padding: 0 4px; }
.card-quick-edit__mode { grid-column: 1 / -1; }
.card-quick-edit__presets { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px; }
.card-quick-edit__presets button { min-width: 38px; min-height: 28px; padding: 3px 7px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__presets button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); border-color: var(--color-accent); }
.card-quick-edit__clock { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(120px, 1fr)); gap: 7px; padding: 5px; border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__clock label { display: flex; min-width: 0; flex-direction: column; gap: 3px; color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit__linked { grid-column: 1 / -1; display: grid; gap: 7px; padding: 5px; border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__linked legend { padding: 0 4px; }
.card-quick-edit__linked > label:not(.card-quick-edit__advance) { display: flex; min-width: 0; flex-direction: column; gap: 3px; color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit__linked small { color: var(--color-text-secondary); }
.card-quick-edit__text, .card-quick-edit__target { grid-column: span 2; }
.card-quick-edit__advance { grid-column: 1 / -1; flex-direction: row !important; align-items: center; }
.card-quick-edit small { grid-column: 1 / -1; color: var(--color-text-secondary); }
.card-quick-edit p { grid-column: 1 / -1; margin: 0; color: var(--color-danger); }
</style>
