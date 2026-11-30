<template>
  <div class="playlist-view" :class="{ 'show-mode': showMode }" :style="playlistRowStyle">
    <div class="playlist-header workspace-panel-header">
      <div class="workspace-panel-header__leading">
        <slot name="header-leading" />
        <h2 class="workspace-panel-header__title">{{ t('playlist.title') }}</h2>
        <!-- Two locators, in the colours and shapes of the rows they jump to:
             red with a play arrow for what is live, green with the double
             arrow for Up Next. Each is lit only while there is such a row. -->
        <Btn type="button" class="locate-btn locate-live" icon="my_location" text=""
          :title="t('actions.locateLive')" :aria-label="t('actions.locateLive')"
          :disabled="readOnly || !locatableLiveUuid" @click="locateLive" />
        <Btn type="button" class="locate-btn locate-next" icon="my_location" text=""
          :title="t('actions.locateUpNext')" :aria-label="t('actions.locateUpNext')"
          :disabled="readOnly || !locatableNextUuid" @click="locateUpNext" />
        <!-- The buttons keep together; the search field, which grows, comes last. -->
        <Btn v-if="backupMusicGroup?.type === 'group' || currentProject?.settings?.keepMusicGoing"
          type="button" class="music-toggle" icon="music_note" text=""
          :title="musicContinuityTitle" :aria-label="t('musicContinuity.toggle')"
          :aria-pressed="currentProject?.settings?.keepMusicGoing === true"
          :disabled="projectHydrationStatus !== 'ready' || server.cueStartsBlocked || musicContinuityPending.has('')"
          @click="toggleMusicContinuity" />
        <!-- Shown in Edit Mode and Show Mode alike. It jumps to a row; it never
             filters or reorders the list. -->
        <PlaylistSearch :disabled="readOnly || projectHydrationStatus !== 'ready'" @jump="jumpToSearchHit" />
      </div>
      <!-- Import / add-group are edit actions — hidden in Show Mode. -->
      <div v-if="!showMode" class="playlist-actions" :class="{ 'playlist-actions--results': importReviewAvailable }"
        :inert="readOnly">
        <!-- One Import button. With online sources available it opens the
             choices in the lower panel, like every other picker; otherwise
             there is only one source and it goes straight to it. -->
        <Btn icon="add" :text="t('playlist.importMenu')" :title="t('playlist.importMenu') + ' · Shift-click to insert after Up Next'"
          :aria-label="t('playlist.importMenu')" :disabled="!currentProject"
          :aria-expanded="canOnlineImport ? workspaceImportPanel === 'import-choice' : undefined"
          :aria-controls="canOnlineImport ? 'workspace-import-host' : undefined"
          @click="handleImportButton" />
        <Btn v-if="importReviewAvailable" icon="list_alt" :text="t('importAudio.resultsTitle')"
          :title="t('importAudio.resultsTitle')" :aria-label="t('importAudio.resultsTitle')" @click="handleImport" />
        <Btn icon="add" text="Add Card" title="Choose a premade or saved card · Shift-click to insert after Up Next" aria-label="Add Card"
          :disabled="!currentProject" :aria-expanded="workspaceImportPanel === 'add-card'" aria-controls="workspace-import-host" @click="openCardGallery" />
        <Btn icon="folder" :text="t('playlist.addGroup')" :title="t('playlist.addGroup') + ' · Shift-click to insert after Up Next'"
          :aria-label="t('playlist.addGroup')" :disabled="!currentProject" @click="handleAddGroup" />
        <Btn icon="shuffle" :text="t('shuffle.label')" :title="t('shuffle.playlist')"
          :aria-label="t('shuffle.playlist')"
          :disabled="shufflePending || projectHydrationStatus !== 'ready' || server.cueStartsBlocked || (currentProject?.items.length ?? 0) < 2"
          @click="shuffleItems(undefined, warnShuffle)" />
      </div>
    </div>
    
    <div ref="scrollContainer" class="playlist-content"
      @drop="readOnly ? $event.preventDefault() : handleDrop($event)"
      @dragover="readOnly ? $event.preventDefault() : handleDragOver($event)">
      <div v-if="currentProject?.items.length === 0" class="empty-state">
        <img
          :src="isDark ? './assets/icons/SVG/app_icon_darkmode@web.svg' : './assets/icons/SVG/app_icon_lightmode@web.svg'"
          alt=""
          class="empty-state-logo"
          draggable="false"
        />
        <p>{{ t('playlist.noItems') }}</p>
        <p class="hint">{{ t('playlist.importHint') }}</p>
      </div>
      
      <div v-else class="item-list" :inert="readOnly">
        <PlaylistItem
          v-for="item in visibleItems"
          :key="item.uuid"
          :item="item"
          :depth="0"
        />
        <!-- Placeholder row so the user sees mounting is in progress while
             the remaining items hydrate across the next few frames. -->
        <div v-if="visibleItems.length < currentProject.items.length"
             class="item-list-progress">
          {{ t('common.loading') }} ({{ visibleItems.length }} / {{ currentProject.items.length }})
        </div>
      </div>
    </div>

    <Teleport defer to="#workspace-import-host">
      <CardGallery v-if="workspaceImportPanel === 'add-card'" @select="addStandaloneCard" @import="importIndependentCard" @close="workspaceImportPanel = null" />
      <section v-if="workspaceImportPanel === 'import-choice'" class="import-choice"
        :aria-label="t('playlist.importMenu')">
        <Btn type="button" icon="audio_file" :text="t('playlist.importFiles')" @click="openImport('media')" />
        <Btn v-if="canOnlineImport" type="button" icon="youtube_activity" :text="t('playlist.importYouTube')" @click="openImport('youtube')" />
        <Btn v-if="canOnlineImport" type="button" icon="library_music" :text="t('spotifyImport.button')" @click="openImport('spotify')" />
      </section>
      <YouTubeImportModal
        :key="`youtube-${projectEpoch}`"
        :visible="workspaceImportPanel === 'youtube'"
        :is-open="importOpen.youtube"
        :project-folder-path="currentProject?.folderPath ?? ''"
        :project-epoch="projectEpoch"
        :import-files="importFromServerPaths"
      />
      <SpotifyImportModal
        :key="`spotify-${projectEpoch}`"
        :visible="workspaceImportPanel === 'spotify'"
        :open="importOpen.spotify"
        :project-folder-path="currentProject?.folderPath ?? ''"
        :project-epoch="projectEpoch"
        :import-files="importFromServerPaths"
        @close="closeImport('spotify')"
      />
      <AudioImportModal :key="projectEpoch" :open="importOpen.media" docked :visible="workspaceImportPanel === 'media'"
                        :busy="audioImportBusy"
                        :result="audioImportResult"
                        :progress="audioImportProgress"
                        @pick="onImportPick"
                        @cancel="cancelAudioImport"
                        @close="closeAudioImport" />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import YouTubeImportModal from './YouTubeImportModal.vue';
import AudioImportModal from './AudioImportModal.vue';
import SpotifyImportModal from './SpotifyImportModal.vue';
import Btn from './Btn.vue';
import CardGallery from './cards/CardGallery.vue';
import PlaylistSearch from './PlaylistSearch.vue';
import type { AudioItem, GroupItem, Project, ProjectSettings } from '~/types/project';
import type { CardDocument } from '~/types/card';
import {
  DEFAULT_AUDIO_ITEM,
  DEFAULT_QUICK_PLAY_SLOT_KEYS,
  DEFAULT_GROUP_ITEM,
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_THEME,
  anchorStartNextMarker,
  colorForNewAudioItem,
  transitionDefaultsForImport,
} from '~/types/project';
import { useLiveplayServer } from '~/composables/useLiveplayServer';
import { buildWaveformFromChannels } from '~/utils/audio';
import { canonicalSpotifyMediaReference } from '~/utils/spotifyImport';
import { cloneAsPlaylistItem } from '~/utils/quickPlays';
import { convertLegacyQuickPlayNames } from '~/utils/legacyQuickPlayNames';
import { projectPathInFolder } from '~/utils/projectFileFormats';

const { readOnly } = defineProps<{ readOnly: boolean }>();
const {
  currentProject,
  selectedItem,
  addItem,
  removeItem,
  saveProject,
  getAllItemsFlat,
  findItemByUuid,
  toggleItemSelection,
  projectEpoch,
  workspaceImportPanel,
  projectHydrationStatus,
  shuffleItems,
  shufflePending,
  setMusicContinuity,
  musicContinuityPending,
} = useProject();
const { t } = useLocalization();
const { showHeaderWarning } = useHeaderWarnings();
const warnShuffle = (status: string) => showHeaderWarning(t(`shuffle.${status}`));
const backupMusicGroup = computed(() => findItemByUuid(currentProject.value?.settings?.backupMusicGroup ?? ''));
const musicContinuityTitle = computed(() => backupMusicGroup.value?.type === 'group'
  ? t('musicContinuity.target', { name: backupMusicGroup.value.displayName })
  : t('musicContinuity.chooseBackup'));
const toggleMusicContinuity = () => {
  const enabled = currentProject.value?.settings?.keepMusicGoing === true;
  if (!enabled && backupMusicGroup.value?.type !== 'group') {
    showHeaderWarning(t('musicContinuity.chooseBackup'));
    return;
  }
  return setMusicContinuity(undefined, { keepMusicGoing: !enabled },
    status => showHeaderWarning(t(`musicContinuity.${status}`)));
};
const theme = useState('theme', () => 'dark');
const isDark = computed(() => theme.value === 'dark');
const { activeCues, nextItemOverrideUuid, effectiveNextUuid, setNextItemPending } = useAudioEngine();
// The playlist cue that is on air, newest first when a crossfade has two. A
// QuickPlay is not in the list, so it is never the one to locate.
const locatableLiveUuid = computed(() => {
  if (projectHydrationStatus.value !== 'ready') return null;
  for (const uuid of [...activeCues.value.keys()].reverse()) {
    const item = findItemByUuid(uuid);
    if (item && (item.index?.[0] ?? -1) >= 0) return item.uuid;
  }
  return null;
});
const locatableNextUuid = computed(() => {
  if (projectHydrationStatus.value !== 'ready' || setNextItemPending.value || !effectiveNextUuid.value) return null;
  const item = findItemByUuid(effectiveNextUuid.value);
  return item && (item.index?.[0] ?? -1) >= 0 ? item.uuid : null;
});
const {
  uiMode,
  regularPlaylistRowHeight,
  folderPlaylistRowHeight,
  waveformOpacity,
} = useUiMode();
const { revealItems, commitReveal, clearReveals } = usePlaylistReveal();
const server = useLiveplayServer();
// Same useState key useProject/useShowControl bind to — watching the uuid (not
// the `selectedItem` computed) means we react to the selection MOVING, not to
// the item object being rebuilt by a server-pushed document.
const selectedItemUuid = useState<string | null>('selectedItemUuid', () => null);
// The row the playlist search is pointing at (see PlaylistSearch). Its groups
// are held open with the selection's for as long as it is outlined.
const searchHitUuid = useState<string | null>('playlistSearchHit', () => null);
const showMode = computed(() => uiMode.value === 'playback');
// The time lane is as wide as this show's longest cue needs: 96px fits an
// hour-long countdown, but a show of short cues gives the difference to titles.
const longestCueSeconds = computed(() => {
  let longest = 0;
  for (const item of getAllItemsFlat()) {
    const seconds = item.type === 'audio' ? (item as AudioItem).duration : 0;
    if (Number.isFinite(seconds)) longest = Math.max(longest, seconds);
  }
  return longest;
});
const cueTimeLaneWidth = computed(() => longestCueSeconds.value < 600 ? 76 : longestCueSeconds.value < 3600 ? 88 : 96);
const playlistRowStyle = computed(() => ({
  '--cue-time-width': `${cueTimeLaneWidth.value}px`,
  '--playlist-row-height': `${regularPlaylistRowHeight.value}px`,
  '--folder-playlist-row-height': `${folderPlaylistRowHeight.value}px`,
  '--playlist-waveform-opacity': String(waveformOpacity.value / 100),
}));
const scrollContainer = ref<HTMLElement | null>(null);
const canOnlineImport = computed(() => !!currentProject.value && server.isLocalServer);
// Online-only importers close when unavailable; audio/card choices remain.
watch(canOnlineImport, (allowed) => {
  if (!allowed && (workspaceImportPanel.value === 'youtube' || workspaceImportPanel.value === 'spotify')) workspaceImportPanel.value = null;
});

const showProjectSettings = useState('showProjectSettings', () => false);
// The dock can hide a form while its import still owns an active job.
const importOpen = reactive({ media: false, youtube: false, spotify: false });
const audioImportBusy = ref(false);
const audioImportResult = ref<ImportBatchResult | null>(null);
const importReviewAvailable = computed(() => audioImportResult.value?.results.some(
  result => result.status === 'warning' || result.status === 'failed'));
const audioImportProgress = ref<{ current: number; total: number; name: string } | null>(null);
let audioImportAbortController: AbortController | null = null;
watch([projectEpoch, () => server.serverUrl, () => server.projectSessionId], () => {
  audioImportAbortController?.abort();
  audioImportResult.value = null;
});
watch(projectEpoch, () => {
  workspaceImportPanel.value = null;
  importOpen.media = importOpen.youtube = importOpen.spotify = false;
});

// ---------------------------------------------------------------------------
// Progressive mount.
// ---------------------------------------------------------------------------
// <PlaylistItem> is a heavy component (~1000 LOC, observers, refs). Mounting
// hundreds of them in a single tick freezes the renderer for hundreds of ms
// after the project header arrives. We mount in chunks across animation
// frames so the workspace stays interactive while the rest hydrate.
//
// First batch is sized to fill a typical viewport (~25 rows). Subsequent
// batches are larger (50/RAF) since by then the user is already looking at
// rendered content — they tolerate background work better than initial blank.
const INITIAL_RENDER  = 25;
const RENDER_INCREMENT = 50;
const renderLimit = ref(INITIAL_RENDER);

const visibleItems = computed(() => {
  const all = currentProject.value?.items ?? [];
  return renderLimit.value >= all.length ? all : all.slice(0, renderLimit.value);
});

// Whenever the project changes (open/new/close), reset the mount window and
// kick off the progressive expansion.
let raf: number | null = null;
function scheduleMoreItems() {
  if (raf !== null) return;
  raf = requestAnimationFrame(() => {
    raf = null;
    const total = currentProject.value?.items.length ?? 0;
    if (renderLimit.value >= total) return;
    renderLimit.value = Math.min(total, renderLimit.value + RENDER_INCREMENT);
    if (renderLimit.value < total) scheduleMoreItems();
  });
}

// React to (a) new project loaded, (b) streamed pages appended, (c) user adds.
watch(
  () => currentProject.value?.items.length ?? 0,
  (total) => {
    if (total === 0) { renderLimit.value = INITIAL_RENDER; return; }
    if (renderLimit.value < total) scheduleMoreItems();
  },
  { immediate: true },
);

// ---------------------------------------------------------------------------
// "UI scrolls to currently playing" (project setting, default off).
// Keep the currently-playing row centred so long lists follow playback. The
// server owns playback; this only mirrors it — we watch which item is playing
// and, when enabled, scroll its row into the middle of the list container.
// ---------------------------------------------------------------------------
const scrollToPlayingEnabled = computed(
  () => !!(currentProject.value as any)?.settings?.uiScrollToPlaying,
);
// Follow the most-recently-started active cue (during a seamless advance the
// incoming cue is the newer entry, which is the one worth centring on).
const primaryPlayingUuid = computed<string | null>(() => {
  const keys = [...activeCues.value.keys()];
  return keys.length ? keys[keys.length - 1]! : null;
});

function scrollItemIntoView(uuid: string, block: ScrollLogicalPosition = 'center') {
  const container = scrollContainer.value;
  if (!container) return;
  const el = container.querySelector<HTMLElement>(`[data-item-uuid="${CSS.escape(uuid)}"] > .item-content`);
  if (el) {
    el.scrollIntoView({ block, behavior: 'smooth' });
    return;
  }
  // Row not mounted yet (progressive mount window / nested group): bump the
  // render window to include the item's top-level ancestor, then retry.
  const item = findItemByUuid(uuid);
  const topIndex = item?.index?.[0];
  if (typeof topIndex === 'number' && topIndex >= renderLimit.value) {
    renderLimit.value = topIndex + 1;
    nextTick(() => scrollItemIntoView(uuid, block));
  }
}

defineExpose({ locateLive, locateUpNext });

function locateUpNext() {
  const uuid = locatableNextUuid.value;
  if (readOnly || !uuid) return;
  revealItems(selectedItemUuid.value, searchHitUuid.value, uuid);
  nextTick(() => {
    if (locatableNextUuid.value === uuid) scrollItemIntoView(uuid, 'end');
  });
}

function locateLive() {
  const uuid = locatableLiveUuid.value;
  if (readOnly || !uuid) return;
  revealItems(selectedItemUuid.value, searchHitUuid.value, uuid);
  nextTick(() => {
    if (locatableLiveUuid.value === uuid) scrollItemIntoView(uuid, 'center');
  });
}

// The search field found a row. It is reached the way Up Next is located: hold
// open the groups that hide it, then scroll. Nothing is filtered or reordered.
function jumpToSearchHit(uuid: string) {
  // Edit Mode selects the row as a click would. Show Mode rows cannot be
  // selected, so there the row is only scrolled to and outlined.
  if (!showMode.value) toggleItemSelection(uuid, false, false);
  revealItems(selectedItemUuid.value, uuid);
  nextTick(() => {
    // Centred, so the cues around the hit can be read as well.
    if (searchHitUuid.value === uuid) scrollItemIntoView(uuid, 'center');
  });
}

watch(
  [primaryPlayingUuid, scrollToPlayingEnabled],
  ([uuid, enabled]) => {
    if (!enabled || !uuid) return;
    nextTick(() => scrollItemIntoView(uuid));
  },
);

// ---------------------------------------------------------------------------
// Keep the selection reachable.
// ---------------------------------------------------------------------------
// The selection can be moved from off-screen — the select-up/select-down key
// bindings, MIDI, or a Companion surface via the server — and those walk the
// flattened tree, so the target may be scrolled away or buried in a collapsed
// group. Hold the group open (see usePlaylistReveal), then scroll.
//
// `block: 'nearest'` rather than 'center': it is a no-op when the row is
// already fully visible, so ordinary mouse clicks never jerk the list around,
// and an off-screen selection is brought in with the smallest move that works.
watch(selectedItemUuid, (uuid) => {
  revealItems(uuid, searchHitUuid.value);
  if (!uuid) return;
  // A revealed group renders its children on the next flush, so the row we
  // want to scroll to does not exist yet at this point.
  nextTick(() => scrollItemIntoView(uuid, 'nearest'));
});

// Playing a cue or arming one as Up Next is a commitment: the group it lives
// in stops being a temporary peek and becomes normally expanded, staying open
// until the operator collapses it by hand. nextItemOverrideUuid covers both an
// operator arming and the server's own arming after a cue ends.
// Keyed on the joined uuids, not the array: activeCues is rewritten on every
// playhead tick, and an array getter would re-fire the tree walk ~20x/sec.
watch(
  () => [...activeCues.value.keys()].join('|'),
  (keys) => { for (const uuid of keys.split('|')) if (uuid) commitReveal(uuid); },
);
watch(nextItemOverrideUuid, (uuid) => {
  if (uuid) commitReveal(uuid);
});

onUnmounted(() => {
  if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
});

// Queue waveform generation for every audio item that lacks current decoded
// analysis. Legacy peak-only waveforms are redrawn immediately, then replaced
// once with the server's versioned LUFS/true-peak result.
// We can't gate on isLoading flipping false — it flips before
// streamItemPages() has pushed any pages, so the items array is still
// empty at that moment. Instead we react to items actually appearing
// (length change), debounced so each streamed page doesn't fire its
// own request storm, and track which item/path pairs we've already requested
// so we don't re-queue on every change. A path is part of the key so replacing
// media under an existing item UUID makes that item eligible again.
const requestedWaveformKeys = new Set<string>();
const failedWaveformKeys = new Set<string>();
const waveformRequestKeyByUuid = new Map<string, string>();
let waveformScanTimer: ReturnType<typeof setTimeout> | null = null;

const waveformRequestKey = (itemUuid: string, path: string) => `${itemUuid}\u0000${path}`;

const resolveWaveformPath = (item: AudioItem, folder: string): string => {
  if (item.mediaServerPath) return item.mediaServerPath;
  if (!item.mediaPath || !folder) return '';
  const rel = item.mediaPath.replace(/^[\\/]+/, '');
  return `${folder.replace(/[\\/]+$/, '')}/${rel}`;
};

const prepareWaveformRequestKey = (itemUuid: string, path: string): string => {
  const key = waveformRequestKey(itemUuid, path);
  const previousKey = waveformRequestKeyByUuid.get(itemUuid);
  if (previousKey && previousKey !== key) {
    requestedWaveformKeys.delete(previousKey);
    failedWaveformKeys.delete(previousKey);
  }
  waveformRequestKeyByUuid.set(itemUuid, key);
  return key;
};

// Waveform requests go out two at a time: a show's first open asks for
// every file, and hundreds at once filled the browser's six connections to
// the engine, so a Stop All or a save sent over HTTP waited behind them.
const WAVEFORM_REQUESTS_IN_FLIGHT = 2;
const waveformRequestQueue: Array<() => Promise<void>> = [];
let waveformRequestsInFlight = 0;
const pumpWaveformRequests = () => {
  while (waveformRequestsInFlight < WAVEFORM_REQUESTS_IN_FLIGHT && waveformRequestQueue.length) {
    const send = waveformRequestQueue.shift()!;
    waveformRequestsInFlight += 1;
    void send().finally(() => {
      waveformRequestsInFlight -= 1;
      pumpWaveformRequests();
    });
  }
};

const queueWaveformGeneration = (
  path: string,
  itemUuid: string,
  onRejected?: (error: unknown) => void,
) => {
  const key = prepareWaveformRequestKey(itemUuid, path);
  if (requestedWaveformKeys.has(key) || failedWaveformKeys.has(key)) return;
  requestedWaveformKeys.add(key);
  waveformRequestQueue.push(() => server.requestWaveformGeneration(path, itemUuid).catch((error) => {
    if (waveformRequestKeyByUuid.get(itemUuid) === key) {
      requestedWaveformKeys.delete(key);
    }
    onRejected?.(error);
  }));
  pumpWaveformRequests();
};

const scanForMissingWaveforms = async () => {
  if (!currentProject.value || !server.connected) return;
  try {
    const folder = currentProject.value.folderPath || '';
    // Include QuickPlay-only items too — they live in a separate array and the
    // playlist flatten wouldn't otherwise reach them, so QuickPlay slots backed
    // by QuickPlay-only audio would never get their waveforms generated.
    const quickPlayOnly = (currentProject.value.quickPlayItems ?? []) as AudioItem[];
    const all = [...getAllItemsFlat(), ...quickPlayOnly];
    for (const item of all) {
      if (item.type !== 'audio') continue;
      const ai = item as AudioItem;
      if (ai.waveform?.analysis_version === 2) continue;

      // Prefer the explicit server-absolute path written by the new import
      // flow. Fall back to project-folder + relative mediaPath for items
      // saved before mediaServerPath was introduced, so legacy projects
      // still get waveforms after a reopen.
      const path = resolveWaveformPath(ai, folder);
      if (!path) continue;
      queueWaveformGeneration(path, ai.uuid);
    }
  } catch (e) {
    console.warn('[waveform] project-load waveform generation failed:', e);
  }
};

const scheduleWaveformScan = () => {
  if (waveformScanTimer) clearTimeout(waveformScanTimer);
  waveformScanTimer = setTimeout(() => {
    waveformScanTimer = null;
    void scanForMissingWaveforms();
  }, 150);
};
watch(
  () => [
    currentProject.value?.folderPath ?? '',
    currentProject.value?.name ?? '',
    currentProject.value?.items?.length ?? 0,
    projectEpoch.value,
  ] as const,
  ([folder, name, , epoch], [prevFolder, prevName, , prevEpoch]) => {
    // Reset the request state when the project changes. The epoch check covers
    // reloads of the same project after session recovery.
    if (folder !== prevFolder || name !== prevName || epoch !== prevEpoch) {
      requestedWaveformKeys.clear();
      failedWaveformKeys.clear();
      waveformRequestKeyByUuid.clear();
      clearReveals();
    }
    scheduleWaveformScan();
  },
);
// Also watch quickPlayItems separately — the scanner needs to re-run when
// new QuickPlay items appear (QuickPlay hydration happens after the playlist).
watch(
  () => currentProject.value?.quickPlayItems?.length ?? 0,
  scheduleWaveformScan,
  { immediate: true },
);

// The generation POST acknowledges queueing, not completion. If the socket
// bounces before waveform_ready arrives, retry after the next connection; the
// server's disk cache makes the replay cheap. Keep observed decode failures
// terminal for this item/path so reconnects cannot create an endless retry loop.
const stopWaveformPatchSubscription = server.onDocPatch((patch) => {
  if (patch.op !== 'waveform_ready' && patch.op !== 'waveform_failed') return;
  const itemUuid = typeof patch.item_uuid === 'string' ? patch.item_uuid : '';
  const key = waveformRequestKeyByUuid.get(itemUuid);
  if (!key) return;

  requestedWaveformKeys.delete(key);
  if (patch.op === 'waveform_failed') {
    failedWaveformKeys.add(key);
  } else {
    failedWaveformKeys.delete(key);
    waveformRequestKeyByUuid.delete(itemUuid);
  }
});

let waveformSocketWasDisconnected = !server.connected;
const stopWaveformConnectionWatch = watch(
  () => server.connected,
  (connected) => {
    if (!connected) {
      waveformSocketWasDisconnected = true;
      return;
    }
    if (!waveformSocketWasDisconnected) return;
    waveformSocketWasDisconnected = false;
    requestedWaveformKeys.clear();
    scheduleWaveformScan();
  },
);

onUnmounted(() => {
  stopWaveformPatchSubscription();
  stopWaveformConnectionWatch();
  if (waveformScanTimer) {
    clearTimeout(waveformScanTimer);
    waveformScanTimer = null;
  }
});

const handleImport = () => {
  if (!currentProject.value) return;
  openImport('media');
};

// The Import button: a second press puts the choices away again.
const handleImportButton = (event: MouseEvent) => {
  if (!currentProject.value) return;
  shiftImportNext.value = workspaceImportPanel.value === 'import-choice' ? false : event.shiftKey;
  showProjectSettings.value = false;
  workspaceImportPanel.value = workspaceImportPanel.value === 'import-choice' ? null : 'import-choice';
};
const shiftCardNext = ref(false);
const shiftImportNext = ref(false);
function openCardGallery(event: MouseEvent) {
  if (!currentProject.value) return;
  shiftCardNext.value = event.shiftKey;
  showProjectSettings.value = false;
  workspaceImportPanel.value = workspaceImportPanel.value === 'add-card' ? null : 'add-card';
}
async function addStandaloneCard(source: CardDocument, options?: { afterNext?: boolean }) {
  if (!currentProject.value) return;
  const card = JSON.parse(JSON.stringify(source)) as CardDocument;
  card.id = crypto.randomUUID();
  const uuid = crypto.randomUUID();
  useState<string>('playlist-card-accordion', () => '').value = uuid;
  addItem({
    uuid,
    index: [currentProject.value.items.length],
    displayName: card.name,
    color: '#687386',
    type: 'card',
    card,
  }, undefined, options?.afterNext || shiftCardNext.value ? effectiveNextUuid.value || undefined : undefined);
  shiftCardNext.value = false;
  workspaceImportPanel.value = null;
  toggleItemSelection(uuid, false, false);
  if (!await saveProject()) showHeaderWarning('Card added, but the show could not be saved. Save the show to keep it.');
}
async function importIndependentCard(options?: { afterNext?: boolean }) {
  const project = currentProject.value;
  if (!project) return;
  if (!window.cardStudio) {
    showHeaderWarning('Card import requires the desktop app.');
    return;
  }
  try {
    const card = await window.cardStudio.importCard('playlist');
    if (!card) return;
    if (currentProject.value !== project) {
      showHeaderWarning('The show changed while choosing a card. Open Add Card again in the current show.');
      return;
    }
    await addStandaloneCard(card, options);
  } catch (cause) {
    showHeaderWarning(cause instanceof Error ? cause.message : String(cause));
  }
}

function openImport(panel: keyof typeof importOpen, event?: MouseEvent) {
  shiftImportNext.value = shiftImportNext.value || (event?.shiftKey ?? false);
  showProjectSettings.value = false;
  importOpen[panel] = true;
  workspaceImportPanel.value = panel;
}

function closeImport(panel: keyof typeof importOpen) {
  shiftImportNext.value = false;
  importOpen[panel] = false;
  if (workspaceImportPanel.value === panel) workspaceImportPanel.value = null;
}

// Called with the files selected in the panel (server browse or upload).
// The path is always a server-side absolute path at this point.
const onImportPick = async (
  serverPaths: string | string[],
  options?: ImportBatchOptions,
) => {
  // The modal now batches selections; accept either a single path (legacy) or
  // an array. Import sequentially so each item gets a stable, ordered index.
  const paths = Array.isArray(serverPaths) ? serverPaths : [serverPaths];
  if (audioImportBusy.value) return;
  const controller = new AbortController();
  audioImportAbortController = controller;
  audioImportProgress.value = null;
  audioImportBusy.value = true;
  try {
    const result = await importFromServerPaths(paths, controller.signal, {
      afterNext: shiftImportNext.value,
      ...options,
      onProgress: (current, total, name) => {
        audioImportProgress.value = { current, total, name };
      },
    });
    if (!controller.signal.aborted) audioImportResult.value = result;
  } finally {
    audioImportBusy.value = false;
    audioImportProgress.value = null;
    audioImportAbortController = null;
  }
};

const cancelAudioImport = () => audioImportAbortController?.abort();

const closeAudioImport = () => {
  if (audioImportBusy.value) return;
  closeImport('media');
};

interface PreparedImport {
  audioItem: AudioItem;
  mediaServerPath: string;
  resultIndex: number;
}

type ImportFileStatus = 'ready' | 'warning' | 'failed' | 'skipped';

interface ImportFileResult {
  sourcePath: string;
  displayName: string;
  status: ImportFileStatus;
  reason?: string;
  itemUuid?: string;
  details?: {
    fileType: string;
    duration: number;
    sampleRate: number;
    channels: number;
    bitrateKbps: number;
    truePeakDbtp: number | null;
  };
}

interface ImportBatchResult {
  success: boolean;
  imported: number;
  error?: string;
  retainFiles?: boolean;
  groupUuid?: string;
  results: ImportFileResult[];
}

interface ImportBatchOptions {
  afterNext?: boolean;
  groupName?: string;
  templateFolderPath?: string;
  displayNames?: string[];
  fileMode?: 'copy' | 'link';
  duplicatePolicy?: 'reuse' | 'skip' | 'keep';
  existingGroupUuid?: string;
  onProgress?: (current: number, total: number, name: string) => void;
}

const buildVerifiedAudioCue = async (
  serverPath: string,
  settings: ProjectSettings | undefined,
  colorIndex: number,
  displayName = '',
  signal?: AbortSignal,
): Promise<{ cue: AudioItem; details: NonNullable<ImportFileResult['details']>; warning?: string }> => {
  const serverUrl = server.serverUrl;
  const session = server.projectSessionId;
  const [metadata, analysis] = await Promise.all([
    server.fetchMetadata(serverPath, signal),
    server.fetchWaveformByPath(serverPath, 1000, undefined, signal).catch(() => null),
  ]);
  const checkShow = () => {
    if (signal?.aborted || server.serverUrl !== serverUrl || server.projectSessionId !== session)
      throw new Error(t('spotifyImport.cancelled'));
  };
  checkShow();
  if (metadata?.valid !== true) throw new Error(t('importAudio.decodeFailed'));
  const revision = metadata.file_revision;
  if (revision && analysis?.file_revision && revision !== analysis.file_revision)
    throw new Error(t('importAudio.mediaChanged'));

  const fileName = serverPath.split(/[\\/]/).pop() || 'audio';
  const metadataDuration = Number((metadata as any)?.duration_ms);
  const durationMs = Number.isFinite(metadataDuration) && metadataDuration > 0
    ? metadataDuration
    : Number(analysis?.duration_ms);
  let duration = durationMs / 1000;
  const waveform = analysis && buildWaveformFromChannels(
    analysis.channels,
    duration,
    analysis,
  );
  let sampleRate = Number(metadata.sample_rate) || analysis?.sample_rate || 0;
  let channels = Number(metadata.channels) || analysis?.source_channels || 0;
  if (!waveform) {
    if (typeof revision !== 'string' || !revision) throw new Error(t('importAudio.decodeFailed'));
    const verified = await server.verifyAudioFile(serverPath, revision, signal);
    checkShow();
    if (!verified.verified || verified.file_revision !== revision) throw new Error(t('importAudio.decodeFailed'));
    duration = verified.duration_ms / 1000;
    sampleRate = verified.sample_rate;
    channels = verified.source_channels;
  }
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(t('importAudio.decodeFailed'));

  const artist = typeof (metadata as any)?.artist === 'string'
    ? (metadata as any).artist.trim()
    : '';
  const title = typeof (metadata as any)?.title === 'string'
    ? (metadata as any).title.trim()
    : '';
  const uuid = crypto.randomUUID();
  const cue = {
    ...DEFAULT_AUDIO_ITEM,
    ...transitionDefaultsForImport(settings?.defaultTransitionMode, duration),
    color: colorForNewAudioItem(settings, colorIndex),
    uuid,
    index: [0, colorIndex],
    displayName: displayName.trim() || (artist && title
      ? `${artist} — ${title}`
      : title || fileName.replace(/\.[^/.]+$/, '')),
    type: 'audio',
    mediaFileName: fileName,
    mediaPath: `media/${fileName}`,
    mediaServerPath: serverPath,
    waveformPath: `waveforms/${uuid}.json`,
    ...(waveform ? { waveform } : {}),
    outPoint: duration,
    duration,
    // Server-probed video stream → this cue also drives the Video Output.
    ...(metadata as any)?.has_video === true ? { hasVideo: true as const } : {},
  } as AudioItem;

  anchorStartNextMarker(cue);

  const sourceTruePeak = waveform ? analysis?.true_peak_dbtp : null;
  return {
    cue,
    details: {
      fileType: fileName.includes('.') ? fileName.split('.').pop()!.toUpperCase() : t('importAudio.audioFile'),
      duration,
      sampleRate,
      channels,
      bitrateKbps: Number((metadata as any)?.bitrate_kbps) || 0,
      truePeakDbtp: Number.isFinite(sourceTruePeak) ? sourceTruePeak : null,
    },
    warning: !waveform ? t('importAudio.analysisUnavailable') : Number.isFinite(sourceTruePeak) && sourceTruePeak! > 0
      ? t('importAudio.truePeakWarning', { peak: sourceTruePeak!.toFixed(1) })
      : undefined,
  };
};

const buildSpotifyCueSpecs = async (
  serverPaths: string[],
  settings: ProjectSettings | undefined,
  signal?: AbortSignal,
  baseColorIndex = 0,
): Promise<Array<{ sourcePath: string; cue?: AudioItem; result: ImportFileResult }>> => {
  const entries: Array<{ sourcePath: string; cue?: AudioItem; result: ImportFileResult }> = [];
  for (const [position, serverPath] of serverPaths.entries()) {
    if (signal?.aborted) throw new Error(t('spotifyImport.cancelled'));
    try {
      const verified = await buildVerifiedAudioCue(
        serverPath,
        settings,
        baseColorIndex + position,
        '',
        signal,
      );
      verified.cue.index = [0, entries.filter(entry => entry.cue).length];
      entries.push({
        sourcePath: serverPath,
        cue: verified.cue,
        result: {
          sourcePath: serverPath,
          displayName: verified.cue.displayName,
          status: verified.warning ? 'warning' : 'ready',
          reason: verified.warning,
          details: verified.details,
        },
      });
    } catch (error: any) {
      if (signal?.aborted) throw error;
      entries.push({
        sourcePath: serverPath,
        result: {
          sourcePath: serverPath,
          displayName: serverPath.split(/[\\/]/).pop() || serverPath,
          status: 'failed',
          reason: error?.message || t('spotifyImport.cueImportFailed'),
        },
      });
    }
  }
  return entries;
};

const importSpotifyTemplate = async (
  serverPaths: string[],
  signal: AbortSignal | undefined,
  options: { groupName: string; templateFolderPath: string; existingGroupUuid?: string; afterNext?: boolean },
): Promise<ImportBatchResult> => {
  const project = currentProject.value;
  const epoch = projectEpoch.value;
  if (!project || serverPaths.length === 0) {
    return { success: false, imported: 0, error: t('spotifyImport.cueImportFailed'), results: [] };
  }

  const templateName = options.templateFolderPath.split(/[\\/]/).filter(Boolean).pop()
    || options.groupName;
  const templatePath = projectPathInFolder(options.templateFolderPath, templateName);
  const settings: ProjectSettings = {
    ...DEFAULT_PROJECT_SETTINGS,
    ...(project.settings?.outputTarget
      ? { outputTarget: project.settings.outputTarget }
      : {}),
    ...(project.settings?.outputTargetLevels
      ? { outputTargetLevels: project.settings.outputTargetLevels }
      : {}),
    ...(project.settings?.meterMode
      ? { meterMode: project.settings.meterMode }
      : {}),
    defaultTransitionMode: project.settings?.defaultTransitionMode,
    cycleTrackColors:
      project.settings?.cycleTrackColors !== false,
  };
  const existingGroup = options.existingGroupUuid
    ? findItemByUuid(options.existingGroupUuid)
    : null;
  if (existingGroup && existingGroup.type !== 'group') {
    return { success: false, imported: 0, error: t('spotifyImport.cueImportFailed'), results: [] };
  }
  const targetGroup = existingGroup?.type === 'group' ? existingGroup : null;
  let templateCommitted = false;
  let activeGroupUuid = '';
  let createdGroup = false;
  let previousTemplateData = '';
  const activeCueUuids: string[] = [];
  let verificationResults: ImportFileResult[] = [];

  try {
    const verifiedEntries = await buildSpotifyCueSpecs(
      serverPaths,
      settings,
      signal,
      getAllItemsFlat(project.items).filter(item => item.type === 'audio').length,
    );
    const existingByPath = new Map(
      (targetGroup?.children ?? [])
        .filter((item): item is AudioItem => item.type === 'audio' && !!item.mediaServerPath)
        .map(item => [item.mediaServerPath!, item]),
    );
    verificationResults = verifiedEntries.map(entry => {
      const existing = existingByPath.get(entry.sourcePath);
      return existing
        ? { ...entry.result, status: 'skipped' as const, itemUuid: existing.uuid }
        : entry.result;
    });
    const cueEntries = verifiedEntries.filter(
      (entry): entry is typeof entry & { cue: AudioItem } =>
        !!entry.cue && !existingByPath.has(entry.sourcePath),
    );
    if (cueEntries.length === 0) {
      const failed = verificationResults.some(result => result.status === 'failed');
      return {
        success: !failed,
        imported: verificationResults.filter(result => result.status !== 'failed').length,
        retainFiles: true,
        groupUuid: targetGroup?.uuid || options.existingGroupUuid,
        error: failed ? t('importAudio.partialFailure') : undefined,
        results: verificationResults,
      };
    }
    const cueSpecs = cueEntries.map(entry => entry.cue);
    const templateRead = targetGroup
      ? await window.electronAPI.readFile(templatePath)
      : null;
    previousTemplateData = templateRead?.success ? templateRead.data || '' : '';
    const existingTemplate = templateRead?.success && templateRead.data
      ? convertLegacyQuickPlayNames(JSON.parse(templateRead.data)) as Project
      : null;
    const templateGroup = existingTemplate?.items?.[0];
    if (targetGroup && templateGroup?.type !== 'group') {
      throw new Error(templateRead?.error || `Could not update template at ${templatePath}`);
    }
    const templateChildOffset = templateGroup?.type === 'group' ? templateGroup.children.length : 0;
    const persistedCues = cueSpecs.map((cue, position) => {
      const persisted = { ...cue };
      delete persisted.mediaServerPath;
      delete persisted.waveform;
      persisted.index = [0, templateChildOffset + position];
      return persisted;
    });
    const now = new Date().toISOString();
    const templateProject: Project = existingTemplate || {
      name: templateName,
      version: '2.0.0',
      folderPath: options.templateFolderPath,
      items: [{
        ...DEFAULT_GROUP_ITEM,
        uuid: crypto.randomUUID(),
        index: [0],
        displayName: options.groupName,
        type: 'group',
        children: persistedCues,
      } as GroupItem],
      quickPlaySlots: [],
      quickPlaySlotKeys: { ...DEFAULT_QUICK_PLAY_SLOT_KEYS },
      quickPlayItems: [],
      theme: { ...DEFAULT_THEME },
      settings,
      createdAt: now,
      lastModified: now,
    };
    if (templateGroup?.type === 'group') {
      templateGroup.children.push(...persistedCues);
      templateProject.lastModified = now;
    }
    const writeResult = await window.electronAPI.writeFile(
      templatePath,
      JSON.stringify(templateProject, null, 2),
    );
    if (!writeResult.success) {
      throw new Error(writeResult.error || `Could not save template to ${templatePath}`);
    }
    templateCommitted = true;

    if (signal?.aborted ||
        currentProject.value !== project ||
        projectEpoch.value !== epoch) {
      throw new Error(t('spotifyImport.cancelled'));
    }

    const rootIndex = targetGroup?.index[0] ?? project.items.length;
    const childOffset = targetGroup?.children.length ?? 0;
    const activeCues: AudioItem[] = [];
    for (const [position, entry] of cueEntries.entries()) {
      const cue = entry.cue;
      const sourcePath = entry.sourcePath;
      if (signal?.aborted ||
          currentProject.value !== project ||
          projectEpoch.value !== epoch) {
        throw new Error(t('spotifyImport.cancelled'));
      }
      const media = canonicalSpotifyMediaReference(sourcePath);
      const uuid = crypto.randomUUID();
      activeCueUuids.push(uuid);
      entry.result.itemUuid = uuid;
      activeCues.push({
        ...cue,
        ...media,
        uuid,
        index: [rootIndex, childOffset + position],
        waveformPath: `waveforms/${uuid}.json`,
      });
    }

    if (targetGroup) {
      targetGroup.children.push(...activeCues);
      activeGroupUuid = targetGroup.uuid;
    } else {
      const activeGroup = {
        ...DEFAULT_GROUP_ITEM,
        uuid: options.existingGroupUuid || crypto.randomUUID(),
        index: [rootIndex],
        displayName: options.groupName,
        type: 'group',
        children: activeCues,
      } as GroupItem;
      activeGroupUuid = activeGroup.uuid;
      createdGroup = true;
      addItem(activeGroup, undefined, options.afterNext ? effectiveNextUuid.value || undefined : undefined);
    }
    if (signal?.aborted) throw new Error(t('spotifyImport.cancelled'));
    if (!await saveProject({ signal })) throw new Error(t('spotifyImport.cueImportFailed'));
    if (currentProject.value !== project || projectEpoch.value !== epoch) {
      throw new Error(t('spotifyImport.cancelled'));
    }
    for (const cue of activeCues) {
      if (!cue.waveform && cue.mediaServerPath) queueWaveformGeneration(cue.mediaServerPath, cue.uuid);
    }
    return {
      success: !verificationResults.some(result => result.status === 'failed'),
      imported: verificationResults.filter(result => result.status !== 'failed').length,
      retainFiles: true,
      groupUuid: activeGroupUuid,
      error: verificationResults.some(result => result.status === 'failed')
        ? t('importAudio.partialFailure')
        : undefined,
      results: verificationResults,
    };
  } catch (error: any) {
    if (activeGroupUuid &&
        currentProject.value === project &&
        projectEpoch.value === epoch) {
      if (createdGroup) removeItem(activeGroupUuid);
      else for (const uuid of activeCueUuids) removeItem(uuid);
    }
    if (targetGroup && templateCommitted && previousTemplateData) {
      const restored = await window.electronAPI.writeFile(templatePath, previousTemplateData);
      if (restored.success) templateCommitted = false;
    }
    const message = error?.message || t('spotifyImport.cueImportFailed');
    return {
      success: false,
      imported: 0,
      error: templateCommitted
        ? `Template saved to ${templatePath}. ${message}`
        : message,
      retainFiles: templateCommitted,
      results: verificationResults.length
        ? verificationResults.map(result => result.status === 'failed'
            ? result
            : { ...result, status: 'failed' as const, reason: message })
        : serverPaths.map(sourcePath => ({
            sourcePath,
            displayName: sourcePath.split(/[\\/]/).pop() || sourcePath,
            status: 'failed' as const,
            reason: message,
          })),
    };
  }
};

const prepareImportFromServerPath = async (
  serverPath: string,
  signal?: AbortSignal,
  colorIndex = 0,
  displayName = '',
  fileMode: 'copy' | 'link' = 'copy',
  duplicatePolicy: 'reuse' | 'skip' | 'keep' = 'reuse',
  resultIndex = 0,
): Promise<{ prepared?: PreparedImport; result: ImportFileResult }> => {
  const fallbackName = displayName.trim() ||
    (serverPath.split(/[\\/]/).pop() || serverPath).replace(/\.[^/.]+$/, '');
  const project = currentProject.value;
  const epoch = projectEpoch.value;
  if (!project) {
    return {
      result: {
        sourcePath: serverPath,
        displayName: fallbackName,
        status: 'failed',
        reason: t('spotifyImport.cueImportFailed'),
      },
    };
  }
  try {
    if (signal?.aborted) throw new Error(t('spotifyImport.cancelled'));
    let destPath = serverPath;
    let duplicateReused = false;
    if (fileMode === 'copy') {
      const copied = await server.copyToMediaResult(serverPath, duplicatePolicy, signal);
      if (copied.skipped) {
        return {
          result: {
            sourcePath: serverPath,
            displayName: fallbackName,
            status: 'skipped',
            reason: t('importAudio.duplicateSkipped'),
          },
        };
      }
      destPath = copied.destPath;
      duplicateReused = copied.duplicate && copied.reused;
    }
    if (signal?.aborted || currentProject.value !== project || projectEpoch.value !== epoch) {
      throw new Error(t('spotifyImport.cancelled'));
    }
    const verified = await buildVerifiedAudioCue(destPath, project.settings, colorIndex, displayName, signal);
    if (signal?.aborted || currentProject.value !== project || projectEpoch.value !== epoch) {
      throw new Error(t('spotifyImport.cancelled'));
    }
    const fileName = destPath.split(/[\\/]/).pop() || verified.cue.mediaFileName;
    verified.cue.mediaFileName = fileName;
    verified.cue.mediaServerPath = destPath;
    verified.cue.mediaPath = fileMode === 'link' ? '' : `media/${fileName}`;
    const warnings = [
      fileMode === 'link' ? t('importAudio.linkWarning') : '',
      duplicateReused ? t('importAudio.duplicateReused') : '',
      verified.warning || '',
    ].filter(Boolean);
    const result: ImportFileResult = {
      sourcePath: serverPath,
      displayName: verified.cue.displayName,
      status: warnings.length ? 'warning' : 'ready',
      reason: warnings.join(' '),
      details: verified.details,
    };
    return {
      prepared: {
        mediaServerPath: destPath,
        audioItem: verified.cue,
        resultIndex,
      },
      result,
    };
  } catch (e: any) {
    console.error('Error preparing import from server path:', e);
    return {
      result: {
        sourcePath: serverPath,
        displayName: fallbackName,
        status: 'failed',
        reason: e?.message || t('spotifyImport.cueImportFailed'),
      },
    };
  }
};

const importFromServerPaths = async (
  serverPaths: string[],
  signal?: AbortSignal,
  options?: ImportBatchOptions,
): Promise<ImportBatchResult> => {
  const afterNext = options?.afterNext === true || shiftImportNext.value;
  shiftImportNext.value = false;
  if (options?.groupName && options.templateFolderPath) {
    return importSpotifyTemplate(serverPaths, signal, {
      groupName: options.groupName,
      templateFolderPath: options.templateFolderPath,
      existingGroupUuid: options.existingGroupUuid,
      afterNext,
    });
  }

  const project = currentProject.value;
  const epoch = projectEpoch.value;
  if (!project || serverPaths.length === 0) {
    return { success: false, imported: 0, error: t('spotifyImport.cueImportFailed'), results: [] };
  }

  const baseColorIndex = getAllItemsFlat(project.items)
    .filter(item => item.type === 'audio').length;
  const prepared: PreparedImport[] = [];
  const results: ImportFileResult[] = [];
  for (const [offset, serverPath] of serverPaths.entries()) {
    options?.onProgress?.(
      offset + 1,
      serverPaths.length,
      serverPath.split(/[\\/]/).pop() || serverPath,
    );
    if (signal?.aborted ||
        currentProject.value !== project ||
        projectEpoch.value !== epoch) {
      return {
        success: false,
        imported: 0,
        error: t('spotifyImport.cancelled'),
        results,
      };
    }
    const outcome = await prepareImportFromServerPath(
      serverPath,
      signal,
      baseColorIndex + offset,
      options?.displayNames?.[offset],
      options?.fileMode,
      options?.duplicatePolicy,
      results.length,
    );
    results.push(outcome.result);
    if (outcome.prepared) prepared.push(outcome.prepared);
  }
  if (signal?.aborted ||
      currentProject.value !== project ||
      projectEpoch.value !== epoch) {
    return {
      success: false,
      imported: 0,
      error: signal?.aborted
        ? t('spotifyImport.cancelled')
        : t('spotifyImport.cueImportFailed'),
      results,
    };
  }

  if (prepared.length === 0) {
    const failed = results.some(result => result.status === 'failed');
    return {
      success: !failed,
      imported: 0,
      error: failed ? t('spotifyImport.cueImportFailed') : undefined,
      results,
    };
  }

  const target = options?.groupName && options.existingGroupUuid
    ? findItemByUuid(options.existingGroupUuid)
    : undefined;
  const existingGroup = target?.type === 'group' ? target : undefined;
  const newGroup: GroupItem | undefined = options?.groupName && !existingGroup ? {
    ...DEFAULT_GROUP_ITEM,
    uuid: crypto.randomUUID(),
    index: [project.items.length],
    displayName: options.groupName,
    type: 'group',
    children: prepared.map(entry => entry.audioItem),
  } : undefined;
  if (newGroup) addItem(newGroup, undefined, afterNext ? effectiveNextUuid.value || undefined : undefined);
  else {
    let afterUuid = afterNext ? effectiveNextUuid.value || undefined : undefined;
    for (const entry of prepared) {
      addItem(entry.audioItem, existingGroup?.index, afterUuid);
      if (afterUuid) afterUuid = entry.audioItem.uuid;
    }
  }
  const addedUuids = newGroup ? [newGroup.uuid] : prepared.map(entry => entry.audioItem.uuid);

  if (signal?.aborted) {
    for (const uuid of addedUuids) removeItem(uuid);
    return { success: false, imported: 0, error: t('spotifyImport.cancelled'), results };
  }

  const saved = await saveProject({ signal });
  if (!saved) {
    if (currentProject.value === project && projectEpoch.value === epoch) {
      for (const uuid of addedUuids) removeItem(uuid);
    }
    return {
      success: false,
      imported: 0,
      error: signal?.aborted
        ? t('spotifyImport.cancelled')
        : t('spotifyImport.cueImportFailed'),
      // The server may have persisted the cues before its acknowledgement was
      // lost. An orphan is recoverable; a saved cue pointing at a deleted file is not.
      retainFiles: true,
      results: results.map(result =>
        result.status === 'ready' || result.status === 'warning'
          ? { ...result, status: 'failed', reason: t('importAudio.saveFailed') }
          : result),
    };
  }

  if (currentProject.value === project && projectEpoch.value === epoch) {
    for (const entry of prepared) {
      results[entry.resultIndex]!.itemUuid = entry.audioItem.uuid;
      if (!entry.audioItem.waveform) queueWaveformGeneration(entry.mediaServerPath, entry.audioItem.uuid);
    }
  }
  const failed = results.some(result => result.status === 'failed');
  return {
    success: !failed,
    imported: prepared.length,
    groupUuid: (newGroup ?? existingGroup)?.uuid,
    error: failed ? t('importAudio.partialFailure') : undefined,
    results,
  };
};

const handleAddGroup = (event: MouseEvent) => {
  if (!currentProject.value) return;

  const groupItem: GroupItem = {
    ...DEFAULT_GROUP_ITEM,
    uuid: crypto.randomUUID(),
    index: [currentProject.value.items.length],
    displayName: 'New Group',
    type: 'group',
    children: [] // Create a new array for each group to avoid shared references
  } as GroupItem;

  addItem(groupItem, undefined, event.shiftKey ? effectiveNextUuid.value || undefined : undefined);
  void saveProject();
};

const handleDragOver = (e: DragEvent) => {
  e.preventDefault();
  if (!e.dataTransfer) return;
  if (showMode.value) {
    e.dataTransfer.dropEffect = 'none';
    return;
  }

  // QuickPlays copy into the playlist; playlist rows reorder and OS files copy
  // into the project media root.
  e.dataTransfer.dropEffect = e.dataTransfer.types.includes('quickplay-uuid')
    || e.dataTransfer.types.includes('Files')
    ? 'copy'
    : 'move';
};

const handleDrop = async (e: DragEvent) => {
  e.preventDefault();

  // Playlist is read-only in Show Mode — ignore drops (incl. OS file drops).
  if (showMode.value) return;
  if (!e.dataTransfer) return;

  // A QuickPlay dragged back into the playlist creates a normal cue and leaves
  // the source cell ready for the next quick-fire trigger.
  const quickPlayUuid = e.dataTransfer.getData('quickplay-uuid');
  if (quickPlayUuid && currentProject.value) {
    const source = findItemByUuid(quickPlayUuid);
    if (!source || source.type !== 'audio') return;
    addItem(cloneAsPlaylistItem(source as AudioItem, crypto.randomUUID()), undefined, e.shiftKey ? effectiveNextUuid.value || undefined : undefined);
    await saveProject();
    return;
  }

  // Dropping a playlist row into empty space appends it to the playlist. Row
  // targets handle before/after/group insertion; this closes the trailing
  // empty-space gap without changing the existing reorder semantics.
  const draggedUuid = e.dataTransfer.getData('item-uuid');
  if (draggedUuid && currentProject.value) {
    const selectedItemsData = e.dataTransfer.getData('selected-items');
    let itemsToMove: string[] = [draggedUuid];
    if (selectedItemsData) {
      try {
        const parsed = JSON.parse(selectedItemsData);
        if (Array.isArray(parsed) && parsed.length > 0) itemsToMove = parsed;
      } catch {
        // Keep the single-item fallback.
      }
    }

    const itemObjects = itemsToMove
      .map(uuid => findItemByUuid(uuid))
      .filter((item): item is AudioItem | GroupItem => item !== null);
    if (itemObjects.length > 0) {
      itemObjects.forEach(item => removeItem(item.uuid));
      currentProject.value.items.push(...itemObjects);
      const { updateIndices } = useProject();
      updateIndices(currentProject.value.items);
      await saveProject();
      return;
    }
  }

  const files = Array.from(e.dataTransfer.files);
  if (files.length === 0) return;
  const project = currentProject.value;
  const epoch = projectEpoch.value;
  const isCurrent = () => !!project && currentProject.value === project && projectEpoch.value === epoch && !showMode.value;

  // Files dropped from the OS must be uploaded to (or copied into) the
  // server's media root and registered with the project — the server owns
  // playback and addresses media by its own paths. The old local-copy path
  // (importAudioFile) left the item with no server-resolvable media, so the
  // engine could never create a cue for it ("PLAY: ?" in the server log).
  const serverPaths: string[] = [];
  for (const file of files) {
    if (!isCurrent()) return;
    try {
      const serverPath = await server.resolveDroppedFileToMedia(file);
      if (!isCurrent()) return;
      if (serverPath) serverPaths.push(serverPath);
    } catch (error) {
      if (!isCurrent()) return;
      const reason = error instanceof Error ? error.message : String(error);
      audioImportResult.value = {
        success: false, imported: 0, error: reason,
        results: [{ sourcePath: file.name, displayName: file.name, status: 'failed', reason }],
      };
      return;
    }
  }
  await importFromServerPaths(serverPaths, undefined, { afterNext: e.shiftKey });
};
</script>

<style scoped>
.playlist-view {
  /* Room for the cue number and the live / next shape beside it. */
  --cue-number-width: 46px;
  --cue-state-width: 108px;
  --cue-time-width: 96px;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  background-color: var(--color-background);
}

.playlist-actions {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: safe flex-end;
  min-width: 0;
  gap: var(--spacing-sm);
  overflow-x: auto;
  container: playlist-actions / inline-size;
}

.playlist-header .workspace-panel-header__leading {
  flex: 0 0 auto;
}

.import-choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
  border-top: 1px solid var(--color-border);
  padding: var(--spacing-sm) var(--workspace-gutter);
}

.import-choice :deep(.btn) {
  min-height: calc(var(--panel-control-height) + 8px);
  padding-inline: var(--spacing-lg, 16px);
  font-size: 13px;
}

.music-toggle,
.locate-btn {
  padding-inline: var(--spacing-xs);
}

.locate-btn {
  min-width: var(--panel-control-height);
  justify-content: center;
  gap: 0;
}

.locate-btn :deep(.btn__text) {
  display: none;
}

/* The shape of the row it jumps to, beside the locate target. */
.locate-btn::after {
  content: 'play_arrow' / '';
  font-family: 'Material Symbols Rounded';
  font-size: 16px;
  font-weight: normal;
  font-style: normal;
  line-height: 1;
  letter-spacing: normal;
  font-variation-settings: 'FILL' 1;
  font-feature-settings: 'liga';
}

.locate-next::after {
  content: 'fast_forward' / '';
}

.locate-live:not(:disabled) {
  border-color: var(--state-playing);
  color: var(--state-playing);
}

.locate-next:not(:disabled) {
  border-color: var(--state-up-next);
  color: var(--state-up-next);
}

.music-toggle[aria-pressed='true'] {
  border-color: var(--state-ready);
  color: var(--state-ready);
}

/* Import, Add Group and Shuffle need at most 481px with their labels (German,
   the longest of the 21 languages; English needs 349px), so at the default
   window they keep their labels beside the QuickPlay panel's 336px. Narrower
   than 490px they become icon buttons. While an import offers Results as a
   fourth button, they become icons below 500px as before. */
@container playlist-actions (max-width: 490px) {
  .playlist-actions :deep(.btn) {
    flex: 0 0 var(--panel-control-height);
    justify-content: center;
    padding: 0;
  }

  .playlist-actions :deep(.btn__text) { display: none; }
}

@container playlist-actions (max-width: 500px) {
  .playlist-actions--results :deep(.btn) {
    flex: 0 0 var(--panel-control-height);
    justify-content: center;
    padding: 0;
  }

  .playlist-actions--results :deep(.btn__text) { display: none; }
}

@container (max-width: 580px) {
  .playlist-header :deep(.quickplay-toggle__label) { display: none; }
}

.playlist-header,
.playlist-content {
  scrollbar-gutter: stable;
}

.playlist-header {
  overflow-y: auto;
}

.playlist-content {
  flex: 1;
  container: playlist-scroll / size;
  overflow-y: auto;
  padding: 0 var(--workspace-gutter) var(--workspace-gutter);
  scrollbar-color: var(--color-border-strong) transparent;
  scrollbar-width: auto;
}

.playlist-content::-webkit-scrollbar {
  width: 12px;
}

.playlist-content::-webkit-scrollbar-track {
  background: color-mix(in srgb, var(--color-border) 45%, transparent);
}

.playlist-content::-webkit-scrollbar-thumb {
  min-height: 44px;
  border: 2px solid transparent;
  border-radius: var(--pill-radius);
  background: var(--color-text-tertiary);
  background-clip: padding-box;
}

.playlist-content::-webkit-scrollbar-thumb:hover {
  background: var(--color-text-tertiary);
  background-clip: padding-box;
}

.empty-state-logo {
  width: 64px;
  height: 64px;
  object-fit: contain;
  opacity: 0.25;
  margin-bottom: 12px;
}

.empty-state {
  text-align: center;
  padding: 64px var(--spacing-xl);
  color: var(--color-text-secondary);
  
  p {
    margin-bottom: var(--spacing-sm);
  }
  
  .hint {
    font-size: 12px;
    color: var(--color-text-tertiary);
  }
}

.item-list {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-top: var(--workspace-gutter);
  border-block-end: 1px solid var(--color-border);
}

.item-list-progress {
  padding: var(--spacing-sm) var(--spacing-md);
  font-size: 12px;
  color: var(--color-text-secondary);
  text-align: center;
  opacity: 0.7;
}
</style>
