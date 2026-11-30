<template>
  <div v-if="module.visible" class="card-module" :class="{ selected: editable && !live && selectedId === module.id, editable: editable && !live }" :style="boxStyle"
    @pointerdown.stop="editable && !live && emit('partPointerDown', module.id, $event)" @click.stop="editable && !live && emit('select', module.id)">
    <div class="card-projection" :style="projection.style">
    <template v-if="module.kind === 'group'">
      <CardModuleView v-for="child in module.children" :key="child.id" :module="child" :document="document" :snapshot="snapshot"
        :epoch-ms="epochMs" :live="live" :thumbnail="thumbnail" :font-document="fontDocument" :editable="editable" :selected-id="selectedId" :project-bands="projectBands" @part-pointer-down="(id, event) => emit('partPointerDown', id, event)" @select="emit('select', $event)" @error="emit('error', $event)" @media-status="(id, asset, message) => emit('mediaStatus', id, asset, message)" />
    </template>
    <CardPatternView v-else-if="module.kind === 'pattern' && module.pattern" :pattern="module.pattern" :width="module.width" :height="module.height" :epoch-ms="epochMs" :live="live" :font-document="fontDocument" />
    <img v-else-if="module.kind === 'image'" :src="mediaSource" :style="mediaStyle" alt="" draggable="false" @load="emit('mediaStatus', module.id, asset, '')" @error="emit('mediaStatus', module.id, asset, `Cannot decode ${module.name}`)">
    <svg v-else-if="module.kind === 'video' && thumbnail" class="graphic" viewBox="0 0 100 100" aria-label="Video (static preview)">
      <rect width="100" height="100" rx="6" fill="#202020" /><path d="M38 26 L72 50 L38 74 Z" fill="white" />
    </svg>
    <video v-else-if="module.kind === 'video'" :src="mediaSource" :style="mediaStyle" :autoplay="live" muted loop playsinline preload="metadata"
      disablepictureinpicture @loadeddata="emit('mediaStatus', module.id, asset, '')" @error="emit('mediaStatus', module.id, asset, `Cannot decode ${module.name}`)" />
    <div v-else-if="module.kind === 'shape'" class="shape" :style="{ background: module.fill, border: `${module.borderWidth}px solid ${module.borderColor}`, borderRadius: `${module.radius}px` }" />
    <svg v-else-if="module.kind === 'clock' && module.clockFormat === 'analog'" viewBox="0 0 200 200" class="graphic" :style="{ color: color }">
      <circle cx="100" cy="100" r="94" fill="none" stroke="currentColor" stroke-width="4" />
      <line v-for="hour in 12" :key="hour" x1="100" y1="10" x2="100" y2="20" stroke="currentColor" stroke-width="3" :transform="`rotate(${hour * 30} 100 100)`" />
      <line x1="100" y1="100" x2="100" y2="48" stroke="currentColor" stroke-width="6" :transform="`rotate(${clockParts.hour * 30 + clockParts.minute / 2} 100 100)`" />
      <line x1="100" y1="100" x2="100" y2="25" stroke="currentColor" stroke-width="4" :transform="`rotate(${clockParts.minute * 6} 100 100)`" />
      <line x1="100" y1="110" x2="100" y2="22" stroke="currentColor" stroke-width="1.5" :transform="`rotate(${clockParts.second * 6} 100 100)`" />
    </svg>
    <div v-else-if="module.kind === 'timer' && module.timerFormat === 'bar'" class="progress-track" :style="{ borderColor: color }">
      <div :style="{ width: `${progress * 100}%`, background: color, height: '100%' }" />
    </div>
    <svg v-else-if="module.kind === 'timer' && module.timerFormat === 'ring'" viewBox="0 0 200 200" class="graphic" :style="{ color }">
      <circle cx="100" cy="100" r="85" fill="none" stroke="currentColor" stroke-width="12" opacity=".2" />
      <circle cx="100" cy="100" r="85" fill="none" stroke="currentColor" stroke-width="12" pathLength="100"
        :stroke-dasharray="`${progress * 100} 100`" transform="rotate(-90 100 100)" />
      <text x="100" y="100" text-anchor="middle" dominant-baseline="central" fill="currentColor" :font-family="cardFontFamily(module.typography.font)" font-size="28">{{ text }}</text>
    </svg>
    <svg v-else-if="module.warp.mode === 'arc'" class="arc-text" :viewBox="`0 0 ${module.width} ${module.height}`" :style="{ overflow: 'visible' }">
      <defs><path v-for="(line, index) in arcLines" :id="`${arcId}-${index}`" :key="index" :d="arcPath(index)" /></defs>
      <text v-for="(line, index) in arcLines" :key="index" :style="{ ...textStyle, fill: color }" :text-anchor="arcAnchor" xml:space="preserve">
        <textPath :href="`#${arcId}-${index}`" :startOffset="arcOffset"><tspan v-for="(run, runIndex) in line" :key="runIndex" :style="{ ...typographyStyle(run.typography), fill: module.kind === 'timer' ? color : run.typography.color }">{{ run.text }}</tspan></textPath>
      </text>
    </svg>
    <div v-else class="text-layout" :style="{ justifyContent: verticalAlignment }">
      <div ref="textElement" class="text-content" :style="textStyle"><template v-if="module.kind === 'text' && module.runs.length"><span v-for="(run, index) in module.runs" :key="index" :style="{ ...typographyStyle(run.typography), fontSize: `${run.typography.size * fittedSize / module.typography.size}px` }">{{ run.text }}</span></template><template v-else>{{ text }}</template></div>
    </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import CardPatternView from './CardPatternView.vue';
import type { CSSProperties } from 'vue';
import type { CardAsset, CardDocument, CardModule, CardSnapshot, CardTypography } from '~/types/card';
import { countdownColorForSeconds } from '~/types/project';
import { cardFontFamily } from '~/utils/cardFonts';
import { cardArcPath, cardPerspectiveMatrix } from '~/utils/cardGeometry';
const props = withDefaults(defineProps<{ module: CardModule; document: CardDocument; snapshot?: CardSnapshot | null;
  epochMs: number; live?: boolean; thumbnail?: boolean; fontDocument?: Document; editable?: boolean; selectedId?: string; projectBands?: { startSeconds: number; color: string }[] }>(), { snapshot: null, live: false, thumbnail: false, selectedId: '', editable: false });
const emit = defineEmits<{ partPointerDown: [id: string, event: PointerEvent]; select: [id: string]; error: [message: string]; mediaStatus: [id: string, asset: CardAsset | undefined, message: string] }>();
const textElement = ref<HTMLElement | null>(null); const fittedSize = ref(props.module.typography.size);
const definition = computed(() => props.document.timers.find(timer => timer.id === props.module.timerId));
const timer = computed(() => props.snapshot?.cardId === props.document.id ? props.snapshot.timers.find(timer => timer.id === props.module.timerId) : undefined);
const valueMs = computed(() => timer.value?.valueMs ?? (definition.value?.mode === 'countup' ? 0 : definition.value?.mode === 'target'
  ? definition.value.targetEpochMs - props.epochMs : (definition.value?.durationSeconds ?? 0) * 1000));
const flashing = computed(() => props.module.kind === 'timer' && !!definition.value?.endFlash && !!timer.value && valueMs.value <= 0);
const progress = computed(() => Math.max(0, Math.min(1, valueMs.value / (timer.value?.durationMs || (definition.value?.durationSeconds ?? 0) * 1000 || 1))));
const color = computed(() => props.module.kind === 'timer' && props.module.colorMode !== 'fixed'
  ? countdownColorForSeconds(valueMs.value / 1000, props.module.colorMode === 'custom' ? props.module.bands : props.projectBands) ?? props.module.typography.color
  : props.module.typography.color);
const clockParts = computed(() => {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    ...(props.module.timeZone ? { timeZone: props.module.timeZone } : {}) }).formatToParts(new Date(props.epochMs));
  const number = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0);
  return { hour: number('hour'), minute: number('minute'), second: number('second') };
});
const text = computed(() => {
  const module = props.module;
  if (module.kind === 'text') return module.text;
  if (module.kind === 'clock') return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: module.clockFormat === '12h',
    ...(module.timeZone ? { timeZone: module.timeZone } : {}) }).format(new Date(props.epochMs));
  const seconds = Math.ceil(Math.abs(valueMs.value) / 1000); const sign = valueMs.value < 0 ? '−' : '';
  if (module.timerFormat === 'seconds') return `${sign}${seconds}`;
  const hours = Math.floor(seconds / 3600); const minutes = Math.floor(seconds / 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  const parts = module.timerFormat === 'hms' || (module.timerFormat !== 'ms' && hours > 0)
    ? [pad(hours), pad(minutes % 60), pad(seconds % 60)] : [pad(minutes), pad(seconds % 60)];
  return sign + parts.join(module.timerFormat === 'stacked' ? '\n' : ':');
});
const arcId = `card-arc-${useId().replace(/:/g, '')}`;
const arcLines = computed(() => {
  const runs = props.module.kind === 'text' && props.module.runs.length ? props.module.runs : [{ text: text.value, typography: props.module.typography }];
  const lines: { text: string; typography: CardTypography }[][] = [[]];
  for (const run of runs) run.text.split('\n').forEach((part, index) => { if (index) lines.push([]); lines[lines.length - 1]!.push({ text: part, typography: run.typography }); });
  return lines;
});
const arcAnchor = computed(() => props.module.typography.align === 'right' ? 'end' : props.module.typography.align === 'center' ? 'middle' : 'start');
const arcOffset = computed(() => arcAnchor.value === 'end' ? '100%' : arcAnchor.value === 'middle' ? '50%' : '0%');
function arcPath(index: number) {
  const m = props.module; const size = Math.max(m.typography.size, ...m.runs.map(run => run.typography.size));
  const sag = m.width / 2 * Math.tan(Math.abs(m.warp.amount) * Math.PI / 720);
  const height = arcLines.value.length * size * m.typography.lineHeight + sag;
  const offset = m.typography.verticalAlign === 'center' ? (m.height - height) / 2 : m.typography.verticalAlign === 'bottom' ? m.height - height : 0;
  return cardArcPath(m.width, offset + size + index * size * m.typography.lineHeight + (m.warp.amount > 0 ? sag : 0), m.warp.amount);
}
const projection = computed<{ style: CSSProperties; error: string }>(() => {
  if (props.module.warp.mode !== 'perspective') return { style: {}, error: '' };
  try { return { style: { transform: `matrix3d(${cardPerspectiveMatrix(props.module.width, props.module.height, props.module.warp.corners).join(',')})` }, error: '' }; }
  catch (error) { return { style: { visibility: 'hidden' }, error: `${props.module.name}: ${error instanceof Error ? error.message : String(error)}` }; }
});
watch(() => projection.value.error, error => { if (error) emit('error', error); }, { immediate: true });
const asset = computed(() => props.document.assets.find(asset => asset.id === props.module.assetId));
const mediaSource = computed(() => asset.value ? `data:${asset.value.mime};base64,${asset.value.data}` : undefined);
const mediaStyle = computed<CSSProperties>(() => ({ width: '100%', height: '100%', objectFit: props.module.fit }));
const boxStyle = computed<CSSProperties>(() => ({ left: `${props.module.x}px`, top: `${props.module.y}px`, width: `${props.module.width}px`, height: `${props.module.height}px`,
  opacity: props.module.opacity, transform: `rotate(${props.module.rotation}deg) skew(${props.module.skewX}deg, ${props.module.skewY}deg) scale(${props.module.scaleX}, ${props.module.scaleY})`,
  animation: props.live && flashing.value ? 'card-flash 1s steps(1, end) infinite'
    : props.live && props.module.animation.kind !== 'none' ? `card-${props.module.animation.kind} ${props.module.animation.duration}s linear infinite` : undefined }));
function typographyStyle(style: CardTypography): CSSProperties {
  return { fontFamily: cardFontFamily(style.font), fontSize: `${style.size}px`, fontWeight: style.weight, fontStyle: style.italic ? 'italic' : 'normal',
    color: style.color, lineHeight: style.lineHeight, letterSpacing: `${style.letterSpacing}px`, textAlign: style.align,
    fontVariantNumeric: style.tabular ? 'tabular-nums' : 'normal', WebkitTextStroke: `${style.strokeWidth}px ${style.strokeColor}`,
    textShadow: `${style.shadowX}px ${style.shadowY}px ${style.shadowBlur}px ${style.shadowColor}` };
}
const textStyle = computed<CSSProperties>(() => ({ ...typographyStyle(props.module.typography), color: color.value, fontSize: `${fittedSize.value}px` }));
const verticalAlignment = computed(() => ({ top: 'flex-start', center: 'center', bottom: 'flex-end' }[props.module.typography.verticalAlign]));
let fitting = 0;
watch(() => [text.value, props.module.width, props.module.height, props.module.typography, props.module.runs], async () => {
  const current = ++fitting; fittedSize.value = props.module.typography.size;
  await nextTick(); if (current !== fitting || !textElement.value || props.module.typography.fit === 'fixed') return;
  const element = textElement.value;
  const fits = () => element.scrollWidth <= props.module.width + .5 && element.scrollHeight <= props.module.height + .5;
  if (fits()) return;
  // Reflow is nonlinear: scaling a single measurement can still leave another
  // wrapped line outside the box. Measure each candidate, including rich runs.
  let low = Math.min(props.module.typography.minSize, props.module.typography.size);
  let high = props.module.typography.size;
  fittedSize.value = low;
  await nextTick(); if (current !== fitting || !fits()) return;
  for (let step = 0; step < 12 && high - low > .1; step++) {
    const middle = (low + high) / 2;
    fittedSize.value = middle;
    await nextTick(); if (current !== fitting) return;
    if (fits()) low = middle; else high = middle;
  }
  fittedSize.value = low;
}, { immediate: true, deep: true, flush: 'post' });
</script>
<style scoped>
.card-module { position: absolute; transform-origin: center; box-sizing: border-box; }
.editable { user-select: none; touch-action: none; cursor: pointer; }
.card-projection { width: 100%; height: 100%; position: relative; transform-origin: 0 0; }
.arc-text { width: 100%; height: 100%; }
.selected { outline: 3px solid var(--color-accent, #6750c7); outline-offset: 3px; }
.shape, .graphic, .text-layout { width: 100%; height: 100%; box-sizing: border-box; }
.text-layout { display: flex; flex-direction: column; overflow: hidden; }
.text-content { white-space: pre-wrap; overflow-wrap: anywhere; flex-shrink: 0; width: 100%; }
.progress-track { height: 100%; width: 100%; border: 2px solid; box-sizing: border-box; }
@keyframes card-pulse { 50% { filter: brightness(.65); } }
@keyframes card-flash { 50% { opacity: .15; } }
@keyframes card-pan { 50% { translate: 2% 0; } }
@keyframes card-gradient { 50% { filter: hue-rotate(180deg); } }
</style>
