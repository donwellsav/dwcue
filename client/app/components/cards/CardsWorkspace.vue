<template>
  <section v-if="detachedHost" class="cards-detached-placeholder" aria-label="Detached Cards">
    <h2>Cards is open in its own window</h2><div><Btn type="button" text="Show Cards window" @click="focusDetached" /><Btn type="button" text="Dock Cards" @click="dock" /></div>
  </section>
  <Teleport :to="detachedHost || 'body'" :disabled="!detachedHost">
  <section class="cards-workspace" :class="{ 'cards-workspace--detached': detachedHost }" :inert="blocked" aria-label="Video Cards">
    <CardEditor :active="!blocked && (active || !!detachedHost)" :font-document="detachedHost?.ownerDocument" :project-bands="countdownColorBands" :built-in-selected="voStatus?.testCard === true">
      <template #window-controls>
        <div class="cards-window-controls" role="group" aria-label="Cards panel">
          <Btn type="button" icon="settings" text="" aria-label="Video output settings" title="Video output settings" @click="openOutputSettings" />
          <Btn type="button" :icon="detachedHost ? 'open_in_browser' : 'open_in_new'" :text="detachedHost ? 'Dock' : 'Detach'" :aria-label="detachedHost ? 'Dock Cards' : 'Detach Cards'" @click="detachedHost ? dock() : detach()" />
          <Btn v-if="!detachedHost" type="button" icon="close" text="" aria-label="Hide Cards" title="Hide Cards" @click="emit('hide')" />
        </div>
      </template>
      <template #built-in-cards="{ edit }">
        <section class="builtin-cards" aria-label="Built-in cards">
          <header class="builtin-cards__header">
            <label><input type="checkbox" :checked="voStatus?.testCard === true" :disabled="!voStatus?.open" @change="onVideoOutputTestCardChange">Show built-in card</label>
          </header>
          <p class="cards-workspace__help">{{ voStatus?.testCard ? 'Live on output · edits update its picture.' : 'Output stays unchanged until Show is enabled.' }}</p>
          <p v-if="settingsError || voStatus?.testCardError" class="cards-workspace__error" role="alert">{{ settingsError || voStatus?.testCardError }}</p>
          <Btn v-if="canRetryTestCardConfig" type="button" text="Retry saving card settings" @click="retryVideoOutputTestCardConfig" />
          <Btn v-if="voTestCardConfig.cardType !== 'audioSync'" type="button" text="Edit a copy in designer" :disabled="!voStatus" title="Open these visual settings as an editable draft; output remains unchanged" @click="edit(voTestCardConfig)" />
          <TestCardControls :config="voTestCardConfig" :disabled="!voStatus" @change="onVideoOutputTestCardConfigChange" />
        </section>
      </template>
    </CardEditor>
  </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue';
import CardEditor from './CardEditor.vue';
import TestCardControls from '../TestCardControls.vue';
import Btn from '../Btn.vue';
import { operatorDocumentKey } from '~/utils/operatorDocument';
import { normalizeCountdownColorBands } from '~/types/project';
import { createTestCardConfig, type TestCardConfig } from '../../../electron/test-card-config.mjs';

const { active = true, blocked = false } = defineProps<{ active?: boolean; blocked?: boolean }>();
const emit = defineEmits<{ detached: [value: boolean]; hide: [] }>();
const detachedHost = shallowRef<HTMLElement | null>(null);
provide(operatorDocumentKey, computed(() => detachedHost.value?.ownerDocument ?? document));
let detachedWindow: Window | null = null;
let themeObserver: MutationObserver | undefined;
let closeWatch: ReturnType<typeof setInterval> | undefined;
function focusDetached() { detachedWindow?.focus(); }
function returnedToDock() {
  detachedHost.value = null; detachedWindow = null;
  clearInterval(closeWatch); closeWatch = undefined;
  themeObserver?.disconnect(); themeObserver = undefined;
  emit('detached', false);
}
async function dock() {
  const child = detachedWindow;
  if (!child) return;
  child.removeEventListener('beforeunload', returnedToDock);
  child.removeEventListener('pagehide', returnedToDock);
  returnedToDock();
  // Adopt the existing nodes back before destroying their native window.
  await nextTick();
  if (!child.closed) child.close();
}
function detach() {
  if (detachedWindow && !detachedWindow.closed) { focusDetached(); return; }
  try {
    const child = window.open('', 'dwcue-cards', 'width=1200,height=800');
    if (!child) throw new Error('Unable to open Cards window.');
    detachedWindow = child;
    const page = child.document;
    page.title = `${document.title} — Cards`;
    const base = page.createElement('base'); base.href = document.baseURI; page.head.append(base);
    for (const original of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
      const copy = original.cloneNode(true) as HTMLElement;
      if (original instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = original.href;
      page.head.append(copy);
    }
    const shell = page.createElement('div'); shell.id = 'app';
    page.body.append(shell);
    const appRoot = document.getElementById('app');
    function syncAppearance() {
      // Show accents live on the owner's <html>, not on #app. Preserve that
      // inherited context when the existing editor moves to another document.
      page.documentElement.style.cssText = document.documentElement.style.cssText;
      page.documentElement.dir = document.documentElement.dir;
      page.documentElement.lang = document.documentElement.lang;
      shell.setAttribute('data-theme', appRoot?.getAttribute('data-theme') || 'dark');
      shell.className = 'operator-window';
      shell.style.cssText = appRoot?.getAttribute('style') || '';
      shell.style.height = '100vh'; shell.style.display = 'flex'; shell.style.flexDirection = 'column';
    }
    syncAppearance();
    themeObserver = new MutationObserver(syncAppearance);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'dir', 'lang'] });
    if (appRoot) themeObserver.observe(appRoot, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    child.addEventListener('beforeunload', returnedToDock);
    child.addEventListener('pagehide', returnedToDock);
    // Some native window closures skip DOM unload events. Keep the draft
    // recoverable in the main window in that case too.
    closeWatch = setInterval(() => { if (child.closed && detachedWindow === child) returnedToDock(); }, 250);
    detachedHost.value = shell;
    emit('detached', true);
    child.focus();
  } catch (cause) { settingsError.value = String(cause); void dock(); }
}
const { currentProject } = useProject();
const countdownColorBands = computed(() => normalizeCountdownColorBands(currentProject.value?.settings?.countdownColorBands));
const showProjectSettings = useState('showProjectSettings', () => false);
const settingsTab = useState('projectSettingsTab', () => 'audio');
function openOutputSettings() { settingsTab.value = 'video'; showProjectSettings.value = true; }
const voStatus = ref<VideoOutputStatus | null>(null);
const voTestCardConfig = ref<TestCardConfig>(createTestCardConfig());
const settingsError = ref('');
const canRetryTestCardConfig = ref(false);
let voTestCardConfigWriting = false;
let voHasLocalTestCardConfigIntent = false;
let voPendingTestCardConfig: TestCardConfig | null = null;
let disposed = false;
let statusRevision = 0;
let offStatus: (() => void) | undefined;
function receiveVideoOutputStatus(status: VideoOutputStatus) {
  statusRevision++;
  voStatus.value = status;
  if (!voTestCardConfigWriting && !voHasLocalTestCardConfigIntent)
    voTestCardConfig.value = createTestCardConfig(status.testCardConfig);
}
async function refreshStatus() {
  const api = window.electronAPI?.videoOutput;
  if (!api) return;
  const revision = statusRevision;
  try {
    const status = await api.status();
    if (!disposed && revision === statusRevision) receiveVideoOutputStatus(status);
  } catch (error) { if (!disposed) settingsError.value = String(error); }
}
async function onVideoOutputTestCardChange(event: Event) {
  const api = window.electronAPI?.videoOutput;
  if (!api) return;
  settingsError.value = '';
  try { await api.setTestCard((event.target as HTMLInputElement).checked); }
  catch (error) { settingsError.value = String(error); }
  finally { (event.target as HTMLInputElement).checked = voStatus.value?.testCard === true; }
}
// Keep the existing coalesced single-writer contract when moving out of Settings.
function onVideoOutputTestCardConfigChange(config: TestCardConfig): void {
  const normalized = createTestCardConfig(config);
  canRetryTestCardConfig.value = false;
  voTestCardConfig.value = normalized;
  voHasLocalTestCardConfigIntent = true;
  voPendingTestCardConfig = normalized;
  void drainVideoOutputTestCardConfig();
}
function retryVideoOutputTestCardConfig() {
  if (canRetryTestCardConfig.value && !voTestCardConfigWriting && !disposed)
    onVideoOutputTestCardConfigChange(voTestCardConfig.value);
}
async function drainVideoOutputTestCardConfig(): Promise<void> {
  const api = window.electronAPI?.videoOutput;
  if (!api || voTestCardConfigWriting || disposed) return;
  voTestCardConfigWriting = true;
  try {
    while (voPendingTestCardConfig && !disposed) {
      const config = voPendingTestCardConfig;
      voPendingTestCardConfig = null;
      canRetryTestCardConfig.value = false;
      settingsError.value = '';
      try {
        const status = await api.setTestCardConfig(config);
        if (!disposed) {
          receiveVideoOutputStatus(status);
          if (!voPendingTestCardConfig) {
            voTestCardConfig.value = createTestCardConfig(status.testCardConfig);
            voHasLocalTestCardConfigIntent = false;
          }
        }
      } catch (error) {
        if (!disposed) {
          settingsError.value = String(error);
          canRetryTestCardConfig.value = voPendingTestCardConfig === null;
        }
      }
    }
  } finally { voTestCardConfigWriting = false; }
}
onMounted(() => {
  const api = window.electronAPI?.videoOutput;
  if (api) offStatus = api.onStatus(receiveVideoOutputStatus);
  if (active) void refreshStatus();
});
watch(() => active, value => { if (value) void refreshStatus(); });
onBeforeUnmount(() => { disposed = true; offStatus?.(); voPendingTestCardConfig = null; clearInterval(closeWatch); themeObserver?.disconnect(); if (detachedWindow) { detachedWindow.removeEventListener('beforeunload', returnedToDock); detachedWindow.removeEventListener('pagehide', returnedToDock); detachedWindow.close(); } });
</script>

<style scoped>
.cards-workspace { min-width: 0; min-height: 0; height: 100%; display: flex; flex-direction: column; background: var(--color-background); color: var(--color-text-primary); }
.cards-window-controls { display: flex; flex: none; align-items: center; gap: var(--spacing-xs); padding-inline-start: var(--spacing-xs); border-inline-start: 1px solid var(--color-border); }
.cards-window-controls :deep(.btn) { min-height: var(--panel-control-height); padding: 4px 7px; }
.cards-workspace :deep(.card-editor) { flex: 1; min-height: 0; }
.cards-workspace--detached { flex: 1; }
.cards-detached-placeholder { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--spacing-md); color: var(--color-text-secondary); }
.cards-detached-placeholder h2 { margin: 0; font-size: var(--type-panel-title-size); }
.cards-detached-placeholder > div { display: flex; gap: var(--spacing-sm); }
.builtin-cards { padding: var(--spacing-xs); min-width: 0; }
.builtin-cards__header { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.builtin-cards__header h3 { margin: 0 auto 0 0; font-size: 12px; font-weight: 600; }
.builtin-cards__header label { display: flex; align-items: center; gap: 4px; font-size: 12px; }
.builtin-cards :deep(.test-card-controls) { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: start; }
.builtin-cards :deep(.test-card-fieldset) { min-width: 0; margin-block: 4px; padding: 4px; }
.builtin-cards :deep(.test-card-grid) { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.builtin-cards :deep(.test-card-preset-row) { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
.builtin-cards :deep(.test-card-checks) { gap: 4px; }
.builtin-cards :deep(.test-card-control) { min-width: 0; }
.builtin-cards :deep(.builtin-preset-choice) { min-width: 0; }
.builtin-cards :deep(input:not([type=checkbox]):not([type=radio])), .builtin-cards :deep(select) { width: 100%; min-width: 0; }
.builtin-cards :deep(.btn) { min-height: 26px; padding: 3px 5px; font-size: 12px; }
.cards-workspace__help { color: var(--color-text-secondary); font-size: var(--type-metadata-size); }
.cards-workspace__error { color: var(--color-danger); }

</style>
