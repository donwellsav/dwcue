<template>
  <div ref="host" class="card-scene" :tabindex="editable && !live ? 0 : undefined" :aria-label="editable && !live ? 'Card canvas. Select a part, then use arrow keys to move it; Shift moves ten pixels.' : undefined" @pointermove="movePointer" @pointerup="finishDrag" @pointercancel="cancelPointer" @lostpointercapture="cancelPointer" @keydown="canvasKey" @pointerdown.self="editable && !live && emit('select', '')">
    <div v-if="ready && !renderProblems.length" class="card-scene-design" :style="designStyle" @pointerdown.self="editable && !live && emit('select', '')">
      <CardModuleView v-for="module in previewModules" :key="module.id" :module="module" :document="document" :snapshot="snapshot" :epoch-ms="epochMs" :live="live" :font-document="fontDocument" :project-bands="projectBands"
        :selected-id="selectedId" :editable="editable && !live" @part-pointer-down="partPointerDown" @select="editable && !live && emit('select', $event)" @error="emit('diagnostics', [...fontErrors, ...renderProblems, ...mediaMessages, $event])" @media-status="mediaStatus" />
      <svg v-if="selectionCorners.length || guides.length" class="selection-overlay" :viewBox="`0 0 ${document.width} ${document.height}`">
        <polygon v-if="selectionCorners.length" :points="selectionCorners.map(point => `${point.x},${point.y}`).join(' ')" fill="none" :stroke-width="1.5 / (scale || 1)" />
        <line v-for="(guide, index) in guides" :key="index" :x1="guide.from.x" :y1="guide.from.y" :x2="guide.to.x" :y2="guide.to.y" :stroke-width="1 / (scale || 1)" />
      </svg>
      <button v-for="handle in resizeHandles" :key="handle.name" type="button" class="resize-handle" :style="{ left: `${handle.x}px`, top: `${handle.y}px`, cursor: handle.cursor, transform: `translate(-50%, -50%) scale(${1 / (scale || 1)})` }"
        :aria-label="`Resize ${handle.name} edge or corner. Hold Shift for proportions; Escape cancels.`" title="Drag to resize · Shift keeps proportions · Escape cancels" @pointerdown.stop.prevent="startResize($event, handle.name)" @click.stop />
    </div>
    <div v-else-if="!live" class="card-scene-message" :role="loading ? 'status' : 'alert'">
      <strong>{{ loading ? 'Loading card fonts…' : 'Card preview unavailable' }}</strong>
      <template v-if="!loading"><p v-for="problem in [...fontErrors, ...renderProblems]" :key="problem">{{ problem }}</p><button v-if="fontErrors.length" type="button" @click="loadFonts">Retry fonts</button></template>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CardAsset, CardDocument, CardModule, CardSnapshot } from '~/types/card';
import { cardRenderingProblems, cardSlideshowModules } from '~/utils/cardRendering';
import { cardResizeFrame, cardResizeDirections, resizeCardBoxAtHandle, type CardResizeDirection } from '~/utils/cardResize';
import { cardFontStyles, prepareCardFonts } from '~/utils/cardFonts';
import { currentCardMediaFailures, type CardMediaFailure } from '~/utils/cardMediaDiagnostics';
import CardModuleView from './CardModuleView.vue';
const props = withDefaults(defineProps<{ document: CardDocument; snapshot?: CardSnapshot | null; live?: boolean;
  selectedId?: string; editable?: boolean; fontDocument?: Document; projectBands?: { startSeconds: number; color: string }[] }>(), { snapshot: null, live: false, selectedId: '', editable: false });
const emit = defineEmits<{ select: [id: string]; diagnostics: [errors: string[]]; warnings: [warnings: string[]]; move: [id: string, x: number, y: number]; resize: [id: string, box: Pick<CardModule, 'x' | 'y' | 'width' | 'height'>] }>();
const host = ref<HTMLElement | null>(null);
const size = ref({ width: 0, height: 0 });
const epochMs = ref(Date.now());
const ready = ref(false); const loading = ref(false);
const fontErrors = ref<string[]>([]);
const renderProblems = computed(() => cardRenderingProblems(props.document));
const mediaFailures = ref(new Map<string, CardMediaFailure>());
const mediaMessages = computed(() => [...currentCardMediaFailures(props.document, mediaFailures.value).values()].map(failure => failure.message));
function mediaStatus(id: string, asset: CardAsset | undefined, message: string) {
  const next = new Map(mediaFailures.value);
  if (message) next.set(id, { asset, message }); else next.delete(id);
  mediaFailures.value = currentCardMediaFailures(props.document, next);
}
watch(() => props.document, document => { mediaFailures.value = currentCardMediaFailures(document, mediaFailures.value); });
watch([fontErrors, renderProblems, mediaMessages], () => emit('diagnostics', [...fontErrors.value, ...renderProblems.value, ...mediaMessages.value]), { immediate: true });
let observer: ResizeObserver | undefined; let clock: ReturnType<typeof setInterval> | undefined; let generation = 0;
let ownerWindow: Window | null = null;
const scale = computed(() => props.live && props.document.outputFit !== 'contain'
  ? size.value.height / props.document.height
  : Math.min(size.value.width / props.document.width, size.value.height / props.document.height));
type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };
type Point = { x: number; y: number };
const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
function point(frame: Matrix, x: number, y: number): Point { return { x: frame.a * x + frame.c * y + frame.e, y: frame.b * x + frame.d * y + frame.f }; }
function localDelta(frame: Matrix, dx: number, dy: number): Point {
  const determinant = frame.a * frame.d - frame.b * frame.c;
  return { x: (frame.d * dx - frame.c * dy) / determinant, y: (frame.a * dy - frame.b * dx) / determinant };
}
function pathTo(modules: CardModule[], id: string): CardModule[] {
  for (const module of modules) {
    if (module.id === id) return [module];
    const child = pathTo(module.children, id); if (child.length) return [module, ...child];
  }
  return [];
}
const path = computed(() => pathTo(props.document.modules, props.selectedId));
const parentFrame = computed<Matrix | null>(() => {
  let parent = identity;
  for (const module of path.value.slice(0, -1)) {
    const m = cardResizeFrame(module); if (!m) return null;
    const e = module.x + module.width / 2 - m.a * module.width / 2 - m.c * module.height / 2;
    const f = module.y + module.height / 2 - m.b * module.width / 2 - m.d * module.height / 2;
    parent = { a: parent.a * m.a + parent.c * m.b, b: parent.b * m.a + parent.d * m.b,
      c: parent.a * m.c + parent.c * m.d, d: parent.b * m.c + parent.d * m.d,
      e: parent.a * e + parent.c * f + parent.e, f: parent.b * e + parent.d * f + parent.f };
  }
  return Object.values(parent).every(Number.isFinite) && Math.abs(parent.a * parent.d - parent.b * parent.c) >= 1e-8 ? parent : null;
});
const movable = computed(() => props.editable && !props.live && path.value.length && path.value.every(module => module.visible && !module.locked) && parentFrame.value ? path.value[path.value.length - 1] : undefined);
const drag = ref<{ module: CardModule; frame: Matrix; pointerId: number; startX: number; startY: number; x: number; y: number; scale: number; threshold: number } | null>(null);
const resizeDrag = ref<{ module: CardModule; frame: Matrix; direction: CardResizeDirection; pointerId: number; startX: number; startY: number; scale: number; box: Pick<CardModule, 'x' | 'y' | 'width' | 'height'> } | null>(null);
const guides = ref<{ from: Point; to: Point }[]>([]);
const previewSelection = computed(() => movable.value ? { ...movable.value, ...(resizeDrag.value?.box ?? (drag.value ? { x: drag.value.x, y: drag.value.y } : {})) } : undefined);
function corner(module: CardModule, x: number, y: number): Point | null {
  const frame = cardResizeFrame(module); if (!frame || !parentFrame.value) return null;
  return point(parentFrame.value, module.x + module.width / 2 + frame.a * module.width * x / 2 + frame.c * module.height * y / 2,
    module.y + module.height / 2 + frame.b * module.width * x / 2 + frame.d * module.height * y / 2);
}
const selectionCorners = computed(() => {
  const module = previewSelection.value; if (!module) return [];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => corner(module, x!, y!)).filter((point): point is Point => !!point);
});
const resizeHandles = computed(() => {
  const module = previewSelection.value;
  if (!module || !cardResizeFrame(module)) return [];
  const center = corner(module, 0, 0)!;
  return cardResizeDirections.map(direction => {
    const location = corner(module, direction.x, direction.y)!;
    const angle = Math.atan2(location.y - center.y, location.x - center.x);
    const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
    return { ...direction, ...location, cursor: cursors[((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4] };
  });
});
const previewModules = computed(() => {
  function preview(modules: CardModule[]): CardModule[] {
    return modules.map(module => {
      if (resizeDrag.value?.module.id === module.id) return { ...module, ...resizeDrag.value.box };
      if (drag.value?.module.id === module.id) return { ...module, x: drag.value.x, y: drag.value.y };
      return module.children.length ? { ...module, children: preview(module.children) } : module;
    });
  }
  return preview(props.editable && !props.live ? props.document.modules : cardSlideshowModules(props.document, epochMs.value));
});
function capture(event: PointerEvent) { host.value?.focus({ preventScroll: true }); host.value?.setPointerCapture(event.pointerId); }
function startResize(event: PointerEvent, direction: CardResizeDirection) {
  if (event.button !== 0 || !movable.value || !parentFrame.value || !cardResizeFrame(movable.value) || scale.value <= 0 || drag.value || resizeDrag.value) return;
  const module = movable.value;
  resizeDrag.value = { module, frame: parentFrame.value, direction, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, scale: scale.value,
    box: { x: module.x, y: module.y, width: module.width, height: module.height } };
  capture(event);
}
function partPointerDown(id: string, event: PointerEvent) {
  if (!props.editable || props.live || event.button !== 0 || drag.value || resizeDrag.value || scale.value <= 0) return;
  // Commit the previous inspector field before changing selection.
  host.value?.focus({ preventScroll: true }); emit('select', id);
  const selectedPath = pathTo(props.document.modules, id);
  if (!selectedPath.length || selectedPath.some(module => module.locked || !module.visible)) return;
  event.preventDefault();
  // Wait for the synchronous parent selection to reach this component. Starting
  // capture in the microtask still belongs to the same native pointer gesture.
  queueMicrotask(() => {
    if (props.selectedId !== id || !movable.value || !parentFrame.value || !host.value?.isConnected) return;
    const module = movable.value;
    drag.value = { module, frame: parentFrame.value, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      x: module.x, y: module.y, scale: scale.value, threshold: 3 };
    capture(event);
  });
}
function bounds(module: CardModule) {
  const frame = cardResizeFrame(module); if (!frame) return null;
  const halfX = Math.abs(frame.a * module.width / 2) + Math.abs(frame.c * module.height / 2);
  const halfY = Math.abs(frame.b * module.width / 2) + Math.abs(frame.d * module.height / 2);
  return { xs: [module.x + module.width / 2 - halfX, module.x + module.width / 2, module.x + module.width / 2 + halfX],
    ys: [module.y + module.height / 2 - halfY, module.y + module.height / 2, module.y + module.height / 2 + halfY] };
}
function snapMove(current: NonNullable<typeof drag.value>, x: number, y: number, bypass: boolean) {
  guides.value = [];
  const box = bounds({ ...current.module, x, y }); if (bypass || !box) return { x: Math.max(-65536, Math.min(65536, x)), y: Math.max(-65536, Math.min(65536, y)) };
  const parent = path.value[path.value.length - 2];
  const width = parent?.width ?? props.document.width, height = parent?.height ?? props.document.height;
  const peers = parent?.children ?? props.document.modules;
  const xs = [0, width / 2, width], ys = [0, height / 2, height];
  for (const peer of peers) if (peer.id !== current.module.id && peer.visible) { const other = bounds(peer); if (other) { xs.push(...other.xs); ys.push(...other.ys); } }
  function nearest(values: number[], candidates: number[], tolerance: number) {
    let best: { delta: number; at: number } | null = null;
    for (const at of candidates) for (const value of values) { const delta = at - value; if (Math.abs(delta) <= tolerance && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, at }; }
    return best;
  }
  const snapX = nearest(box.xs, xs, 5 / current.scale / Math.hypot(current.frame.a, current.frame.b));
  const snapY = nearest(box.ys, ys, 5 / current.scale / Math.hypot(current.frame.c, current.frame.d));
  if (snapX) { x += snapX.delta; guides.value.push({ from: point(current.frame, snapX.at, 0), to: point(current.frame, snapX.at, height) }); }
  if (snapY) { y += snapY.delta; guides.value.push({ from: point(current.frame, 0, snapY.at), to: point(current.frame, width, snapY.at) }); }
  return { x: Math.max(-65536, Math.min(65536, x)), y: Math.max(-65536, Math.min(65536, y)) };
}
function movePointer(event: PointerEvent) {
  const resizing = resizeDrag.value;
  if (resizing && resizing.pointerId === event.pointerId) {
    const delta = localDelta(resizing.frame, event.clientX - resizing.startX, event.clientY - resizing.startY);
    const box = resizeCardBoxAtHandle(resizing.module, delta.x, delta.y, resizing.scale, resizing.direction, event.shiftKey);
    if (box) resizing.box = box;
    return;
  }
  const current = drag.value; if (!current || current.pointerId !== event.pointerId) return;
  if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < current.threshold) return;
  current.threshold = 0;
  const delta = localDelta(current.frame, (event.clientX - current.startX) / current.scale, (event.clientY - current.startY) / current.scale);
  const next = snapMove(current, current.module.x + delta.x, current.module.y + delta.y, event.altKey);
  current.x = next.x; current.y = next.y;
}
function cancelPointer(event: PointerEvent) { if (event.pointerId === (drag.value?.pointerId ?? resizeDrag.value?.pointerId)) cancelDrag(); }
function cancelDrag() {
  const pointerId = drag.value?.pointerId ?? resizeDrag.value?.pointerId; drag.value = null; resizeDrag.value = null; guides.value = [];
  if (pointerId !== undefined && host.value?.hasPointerCapture(pointerId)) host.value.releasePointerCapture(pointerId);
}
function finishDrag(event: PointerEvent) {
  if (resizeDrag.value?.pointerId === event.pointerId) {
    movePointer(event); const current = resizeDrag.value; cancelDrag();
    if (['x', 'y', 'width', 'height'].some(key => current.box[key as keyof typeof current.box] !== current.module[key as keyof typeof current.box])) emit('resize', current.module.id, current.box);
  } else if (drag.value?.pointerId === event.pointerId) {
    movePointer(event); const current = drag.value; cancelDrag();
    if (current.x !== current.module.x || current.y !== current.module.y) emit('move', current.module.id, current.x, current.y);
  }
}
function canvasKey(event: KeyboardEvent) {
  if (!props.editable || props.live || (event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelDrag(); return; }
  if (event.ctrlKey || event.metaKey || !movable.value || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault(); event.stopPropagation(); cancelDrag();
  const step = event.shiftKey ? 10 : 1;
  const delta = localDelta(parentFrame.value!, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
    event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
  const x = movable.value.x + delta.x;
  const y = movable.value.y + delta.y;
  emit('move', movable.value.id, Math.max(-65536, Math.min(65536, x)), Math.max(-65536, Math.min(65536, y)));
}
watch(() => [props.document, props.live, props.editable, size.value], cancelDrag);
watch(() => props.selectedId, id => { if ((drag.value && drag.value.module.id !== id) || (resizeDrag.value && resizeDrag.value.module.id !== id)) cancelDrag(); });
// The card's background (matte) fills the whole screen area, so the edges of
// the screen are always visible while editing and the colour shows on output.
const designStyle = computed(() => ({ width: `${props.document.width}px`, height: `${props.document.height}px`,
  backgroundColor: props.document.background || '#000000',
  left: `${(size.value.width - props.document.width * scale.value) / 2}px`, top: `${(size.value.height - props.document.height * scale.value) / 2}px`, transform: `scale(${scale.value})` }));
const fontKey = computed(() => {
  const fonts: unknown[] = [];
  function visit(modules: CardModule[]) { for (const module of modules) if (module.visible) { for (const style of cardFontStyles(module)) fonts.push([style.font, style.weight, style.italic]); visit(module.children); } }
  visit(props.document.modules); return JSON.stringify(fonts);
});
async function loadFonts() {
  const current = ++generation; loading.value = true; ready.value = false;
  try {
    const diagnostics = await prepareCardFonts(props.document, props.fontDocument ?? host.value?.ownerDocument);
    if (current !== generation) return;
    ready.value = diagnostics.errors.length === 0; fontErrors.value = diagnostics.errors; emit('warnings', diagnostics.warnings);
  } catch (error) { if (current === generation) fontErrors.value = [String(error)]; }
  finally { if (current === generation) loading.value = false; }
}
function observeSize() {
  cancelDrag(); observer?.disconnect(); ownerWindow?.removeEventListener('blur', cancelDrag);
  const element = host.value; if (!element) return;
  ownerWindow = element.ownerDocument.defaultView;
  ownerWindow?.addEventListener('blur', cancelDrag);
  const view = ownerWindow as (Window & typeof globalThis) | null;
  const Observer = view?.ResizeObserver ?? ResizeObserver;
  const { width, height } = element.getBoundingClientRect(); size.value = { width, height };
  observer = new Observer(entries => { const rect = entries[0]?.contentRect; if (rect) size.value = { width: rect.width, height: rect.height }; }); observer.observe(element);
}
onMounted(() => { observeSize(); clock = setInterval(() => { epochMs.value = Date.now(); }, 100); void loadFonts(); });
watch(() => props.fontDocument, observeSize, { flush: 'post' });
watch([fontKey, () => props.fontDocument], () => { if (host.value) void loadFonts(); });
onBeforeUnmount(() => { generation++; cancelDrag(); observer?.disconnect(); ownerWindow?.removeEventListener('blur', cancelDrag); clearInterval(clock); });
</script>
<style scoped>
.card-scene { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
.card-scene:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: -2px; }
.card-scene-design { position: absolute; transform-origin: 0 0; overflow: hidden; }
.selection-overlay { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; stroke: var(--color-focus-ring, #fff); }
.selection-overlay line { stroke: #e4b7ff; }
.resize-handle { position: absolute; z-index: 2; transform-origin: center; width: 10px; height: 10px; padding: 0; touch-action: none; background: #fff; border: 1px solid var(--color-accent, #6750c7); border-radius: 2px; }
.resize-handle::after { content: ''; position: absolute; inset: -5px; }
.resize-handle:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.card-scene-message { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100%; padding: 20px; overflow: auto; color: #fff; font: 14px/1.45 system-ui, sans-serif; text-align: center; }
.card-scene-message p { margin: 0; max-width: 46ch; }
.card-scene-message button { min-height: 32px; padding: 4px 12px; border: 1px solid #888; border-radius: 5px; background: #222; color: #fff; font: inherit; cursor: pointer; }
</style>
