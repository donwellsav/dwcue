<template>
  <section class="card-quick-edit" :class="`card-quick-edit--${section}`" @click.stop>
    <template v-if="section === 'playback'">
      <label class="card-quick-edit__switch">
        <input type="checkbox" role="switch" :checked="item.autoStart !== false" :disabled="busy"
          @change="change(item => { item.autoStart = ($event.target as HTMLInputElement).checked; })">
        <span><strong>Auto-start</strong><small>Starts when the cue before it ends and switches Video Output to this card</small></span>
      </label>
      <div v-if="timer && timer.mode !== 'countup'" class="card-quick-edit__after" role="radiogroup" aria-label="When the timer ends">
        <span>When the timer ends</span>
        <div class="card-quick-edit__segmented">
          <button type="button" role="radio" :aria-checked="item.advanceOnTimerEnd !== true" :class="{ chosen: item.advanceOnTimerEnd !== true }" :disabled="busy"
            @click="change(item => { item.advanceOnTimerEnd = false; })">Wait for Play Next</button>
          <button type="button" role="radio" :aria-checked="item.advanceOnTimerEnd === true" :class="{ chosen: item.advanceOnTimerEnd === true }" :disabled="busy"
            @click="change(item => { item.advanceOnTimerEnd = true; })">Play next item</button>
        </div>
      </div>
      <small v-else-if="timer" class="card-quick-edit__hint">Stopwatch never ends · use Play Next to move on</small>
      <small v-else class="card-quick-edit__hint">No timer · use Play Next to move on</small>
    </template>

    <template v-else-if="section === 'timer' && timer">
      <label class="card-quick-edit__mode">Mode<select :value="timer.mode" :disabled="busy" @change="setTimerMode">
        <option value="countdown">Countdown timer</option><option value="countup">Stopwatch</option><option value="target">Countdown to time</option>
      </select></label>
      <template v-if="timer.mode !== 'target'">
        <div class="card-quick-edit__duration">
          <label>H<input type="number" min="0" max="9999" :disabled="busy" :value="Math.floor(timer.durationSeconds / 3600)" @change="setDuration('hours', $event)"></label>
          <label>Min<input type="number" min="0" max="59" :disabled="busy" :value="Math.floor(timer.durationSeconds / 60) % 60" @change="setDuration('minutes', $event)"></label>
          <label>Sec<input type="number" min="0" max="59" :disabled="busy" :value="Math.floor(timer.durationSeconds) % 60" @change="setDuration('seconds', $event)"></label>
        </div>
        <div class="card-quick-edit__presets" role="group" aria-label="Quick timer durations">
          <button v-for="minutes in [5, 10, 15, 30, 60]" :key="minutes" type="button" :class="{ chosen: timer.durationSeconds === minutes * 60 }"
            :disabled="busy" :aria-label="`Set timer to ${minutes} minutes`" @click="setMinutes(minutes)">{{ minutes }}m</button>
        </div>
      </template>
      <label v-else class="card-quick-edit__target">Target date & time
        <input type="datetime-local" :value="targetValue(timer.targetEpochMs)" :disabled="busy" @change="setTarget">
      </label>
    </template>

    <template v-else-if="section === 'look'">
      <label class="card-quick-edit__name">Card name<input maxlength="200" :value="item.displayName" :disabled="busy" @change="change(item => { item.displayName = value($event); item.card.name = item.displayName; })"></label>
      <div v-if="background" class="card-quick-edit__colors" role="group" aria-label="Background color">
        <button v-for="preset in backgroundColorPresets" :key="preset.name" type="button" class="card-quick-edit__swatch"
          :class="{ chosen: background.fill.toUpperCase() === preset.color }" :style="{ backgroundColor: preset.color }"
          :title="preset.name" :aria-label="`Use ${preset.name} background`" :aria-pressed="background.fill.toUpperCase() === preset.color"
          :disabled="busy" @click="change(() => { background!.fill = preset.color; })" />
        <input type="color" :value="background.fill" :disabled="busy" title="Custom background color" aria-label="Custom background color" @change="change(() => { background!.fill = value($event); })">
      </div>
      <label v-for="part in textParts" :key="part.id" class="card-quick-edit__text">{{ part.name }}
        <textarea rows="2" maxlength="1000" :value="part.text" :disabled="busy" @change="change(() => { part.text = value($event); })" />
      </label>
      <template v-if="clock">
        <label>Clock format<select :value="clock.clockFormat" :disabled="busy" @change="change(() => { clock!.clockFormat = value($event) as CardModule['clockFormat']; })">
          <option value="24h">24 hour</option><option value="12h">12 hour</option><option value="analog">Analog</option>
        </select></label>
        <label>Time zone<select :value="clock.timeZone" :disabled="busy" @change="change(() => { clock!.timeZone = value($event); })">
          <option value="">Local (this computer)</option>
          <option v-if="clock.timeZone && !clockTimeZones.includes(clock.timeZone)" :value="clock.timeZone">{{ clock.timeZone }}</option>
          <option v-for="zone in clockTimeZones" :key="zone" :value="zone">{{ zone }}</option>
        </select></label>
      </template>
    </template>

    <template v-else-if="section === 'audio'">
      <label class="card-quick-edit__name">Audio file<select :value="item.linkedMediaUuid || ''" :disabled="busy" @change="setLinkedMedia(($event.target as HTMLSelectElement).value)">
        <option value="">None — card only</option>
        <option v-if="item.linkedMediaUuid && !linkedItem" :value="item.linkedMediaUuid" disabled>Missing assigned audio</option>
        <option v-for="audio in audioOptions" :key="audio.uuid" :value="audio.uuid">{{ audio.displayName }}</option>
      </select></label>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import type { CardItem } from '~/types/project';
import type { CardModule, CardTimerDefinition } from '~/types/card';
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
.card-quick-edit { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; min-width: 0; cursor: default; }
.card-quick-edit label { display: flex; min-width: 0; flex-direction: column; gap: 3px; color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit input, .card-quick-edit textarea, .card-quick-edit select { min-width: 0; height: var(--panel-control-height, 30px); padding: 4px 6px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); font: inherit; }
.card-quick-edit textarea { height: auto; resize: vertical; }
.card-quick-edit--playback { grid-template-columns: 1fr; gap: 10px; }
.card-quick-edit__switch { flex-direction: row !important; align-items: flex-start; gap: 8px !important; cursor: pointer; }
.card-quick-edit__switch input { flex: none; width: 34px !important; height: 18px !important; margin: 2px 0 0; padding: 0 !important; appearance: none; background: var(--color-border-strong) !important; border: 0 !important; border-radius: 9px !important; position: relative; cursor: pointer; transition: background .15s; }
.card-quick-edit__switch input::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .15s; }
.card-quick-edit__switch input:checked { background: var(--color-accent) !important; }
.card-quick-edit__switch input:checked::after { transform: translateX(16px); }
.card-quick-edit__switch span { display: grid; gap: 2px; }
.card-quick-edit__switch strong { color: var(--color-text-primary); font-size: 13px; font-weight: 600; }
.card-quick-edit__after { display: grid; gap: 4px; color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit__segmented { display: grid; grid-template-columns: 1fr 1fr; padding: 2px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__segmented button { min-height: 28px; padding: 3px 8px; color: var(--color-text-secondary); background: transparent; border: 0; border-radius: calc(var(--control-radius) - 2px); font-size: 12px; white-space: nowrap; }
.card-quick-edit__segmented button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); }
.card-quick-edit__hint { color: var(--color-text-secondary); font-size: 11px; }
.card-quick-edit__mode, .card-quick-edit__target, .card-quick-edit__name, .card-quick-edit__colors, .card-quick-edit__presets { grid-column: 1 / -1; }
.card-quick-edit__duration { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.card-quick-edit__presets { display: flex; flex-wrap: wrap; gap: 4px; }
.card-quick-edit__presets button { min-width: 42px; min-height: 28px; padding: 3px 8px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.card-quick-edit__presets button.chosen { color: var(--color-accent-contrast, #fff); background: var(--color-accent); border-color: var(--color-accent); }
.card-quick-edit__colors { display: flex; align-items: center; gap: 5px; }
.card-quick-edit__swatch { width: 26px; height: 26px; padding: 0; border: 1px solid var(--color-border-strong); border-radius: var(--control-radius); }
.card-quick-edit__swatch.chosen { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.card-quick-edit__colors input[type="color"] { width: 34px; height: 26px; padding: 2px; }
.card-quick-edit__text { grid-column: 1 / -1; }
.card-quick-edit p { grid-column: 1 / -1; margin: 0; color: var(--color-danger); font-size: 12px; }
</style>
