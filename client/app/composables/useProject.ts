import { createProjectHydration, createProjectHydrationRetry } from '~/utils/projectHydration';
import { cardPictureKey } from '~/utils/cardPicture';
// =====================================================================
// useProject.ts
// ---------------------------------------------------------------------
// Project state hook. The server owns the canonical project document: it
// reads/writes .dwcue shows and feeds audio items into the engine. The client
// maintains a reactive mirror; components mutate it and a debounced watcher
// pushes changes back to the server.
//
// Migration intent (Milestone 1): all file I/O goes through
// `useLiveplayServer`. The Electron `window.electronAPI` file methods
// are no longer used here — the server may be running on a different
// machine and Electron file paths only make sense on the same host.
//
// The public API of this composable is preserved so the existing
// components (PlaylistView, QuickPlayTile, PropertiesPanel, etc.) can keep
// mutating `currentProject.value` and have those changes propagate.
// =====================================================================
import { markRaw, nextTick, toRaw, triggerRef } from 'vue';
import type {
  Project,
  AudioItem,
  GroupItem,
  PlaylistItem,
  BaseItem,
  Theme,
  QuickPlaySlot
} from '~/types/project';
import {
  DEFAULT_THEME,
  DEFAULT_QUICK_PLAY_SLOT_KEYS,
  DEFAULT_PROJECT_SETTINGS,
} from '~/types/project';
import type { ServerAudioReadiness } from '~/types/server';
import { buildWaveformFromChannels } from '~/utils/audio';
import { convertLegacyQuickPlayNames } from '~/utils/legacyQuickPlayNames';
import {
  formatDisplayIndexPath,
  normalizeIndexDisplayStart,
  parseDisplayIndexPath,
} from '~/utils/indexDisplay';
import {
  isCurrentSaveIdentity,
  projectPathFromHeader,
} from '~/utils/projectIdentity';
import {
  isNativeProjectPath,
  projectPathInFolder,
} from '~/utils/projectFileFormats';
import { createLatestWriteQueue } from '~/utils/latestWriteQueue';
import type { QuickPlayMutationIdentity } from '~/types/quickPlayMutation';

// ---------------------------------------------------------------------------
// MODULE-SCOPED state for cross-call coordination.
//
// `useProject()` is invoked once per component (35+ components do so), so any
// variables declared inside the function body live in a per-call closure.
// That used to mean every component installed its OWN set of debounced
// watchers (theme, settings, QuickPlay, items, fallback) — N watchers all firing
// on every reactive change, producing N parallel PATCH/POST/PUT calls. That
// in turn produced N broadcast echoes which fed back into the watchers, and
// the system melted down.
//
// The reactive *state* is already shared (via Nuxt's useState), so we only
// need to install the sync watchers exactly once for the whole app. The
// guard below is that single-use latch; the install hooks are kept here so
// streamItemPages / closeProject (which live inside the per-call closure)
// can still poke into the single global watcher block.
// ---------------------------------------------------------------------------
let _syncWatchersInstalled = false;
let _refreshItemsBaselineAfterHydrate: () => void = () => {};
// Bridges endItemBatch (outer composable scope) to the serialized item diff
// queue defined inside the one-time sync-watcher block.
let _syncItemsDiffFn: () => Promise<void> = async () => {};
let _applyProjectDocPatch = (_patch: unknown): void => {};
let _installItemsWatcherFn:   null | (() => void) = null;
let _uninstallItemsWatcherFn: null | (() => void) = null;
interface ProjectSaveRequest {
  revision: number;
  project: Project;
  path: string;
  epoch: number;
  signal?: AbortSignal;
  write: () => Promise<boolean>;
}
const _projectSaveQueue = createLatestWriteQueue<ProjectSaveRequest>();
const _hydrationStatus = ref<'loading' | 'ready' | 'failed'>('failed');
const _hydrationError = ref<string | null>(null);
const _projectHydration = createProjectHydration<Project>((snapshot) => {
  _hydrationStatus.value = snapshot?.status ?? 'failed';
  _hydrationError.value = snapshot?.error ?? null;
});
type ProjectHydrationLoad = ReturnType<typeof _projectHydration.begin>;
const _ownerSessionId = globalThis.crypto?.randomUUID?.()
  ?? 'dwcue-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
let _hydrationRequestRevision = 0;
let _openLoadRevision = 0;
const _hydrationRetry = createProjectHydrationRetry();

const createItemPatchMutationIdentity = (clientId: string) => {
  const prefix = `${clientId}:`;
  let revision = 0;
  return {
    next(): string {
      revision += 1;
      return `${prefix}${revision}`;
    },
    owns(value: unknown): boolean {
      return typeof value === 'string' && value.startsWith(prefix);
    },
  };
};
const picturePatchIdentity = createItemPatchMutationIdentity(crypto.randomUUID());
const picturePatchGuards = new Map<string, () => boolean>();

// ---------------------------------------------------------------------------
// Client-side waveform cache (uuid -> WaveformData).
// ---------------------------------------------------------------------------
// Waveform peaks are CLIENT/worker-owned: they're generated locally and
// deliberately stripped from every sync payload to the server (the server has
// no peaks). That means any time the server re-broadcasts project state for
// multi-client sync — an item_updated echo, a remove+re-add reorder, or a
// full project_changed restream — the item objects come back WITHOUT a
// waveform. Re-rendering from those would blank every waveform on, e.g., an
// "auto-adjust volume" press.
//
// The fix is to treat the client as the source of truth for waveforms: cache
// each waveform by uuid as it arrives, and re-attach it to any item that
// reappears from the server missing one. The peaks never change unless the
// underlying media changes; media reload events invalidate that uuid's entry.
// Cleared on project close.
const _waveformCache = new Map<string, any>();

const cacheWaveform = (uuid: string, wf: any): void => {
  if (uuid && wf && Array.isArray(wf.peaks) && wf.peaks.length > 0) {
    _waveformCache.set(uuid, markRaw(wf));
  }
};

// Ensure an audio item carries its waveform: if it already has peaks, make
// sure they're cached; if it's missing them but we've seen them this session,
// re-attach from the cache. No-op for non-audio items.
const restoreWaveform = (item: any): void => {
  if (!item || item.type !== 'audio') return;
  if (item.waveform && Array.isArray(item.waveform.peaks) && item.waveform.peaks.length > 0) {
    cacheWaveform(item.uuid, item.waveform);
    return;
  }
  const cached = _waveformCache.get(item.uuid);
  if (cached) item.waveform = cached;
};

// The "anchor" of the current selection — the item a shift-click range
// extends FROM, and the item whose properties the panel shows. Module-scoped
// because the selection state itself is shared across all useProject() calls
// via useState. Not reactive: it's only ever read inside selection handlers.
let selectionAnchorUuid: string | null = null;

const repairNotice = ref<{ serverUrl: string; session: string; issues: string[]; saving: boolean; failed: boolean } | null>(null);
const EMPTY_AUDIO_READINESS: ServerAudioReadiness = {
  ready: true, loading: false, loaded: 0, total: 0, failedCount: 0, failures: [],
};

// ---- Unsaved-changes dialog state (module-scoped, shared across calls) ----
// Shown when the user tries to leave the current project (New / Open / Close)
// while autosave is off and edits are pending. Resolves the in-flight guard
// promise with the user's choice.
const unsavedDialogVisible = ref(false);
const unsavedDialogReason = ref<'project' | 'quit'>('project');
const unsavedDialogBlocked = ref(false);
let _unsavedPromiseResolve: ((choice: 'save' | 'discard' | 'cancel') => Promise<void>) | null = null;

const deleteRequest = shallowRef<{
  uuids: string[];
  onlyUuid?: string;
  name: string;
  context: 'playlist' | 'quickplay';
  epoch: number;
} | null>(null);

export const useProject = () => {
  const currentProject = useState<Project | null>('currentProject', () => null);
  // The active/anchor selection is stored as a UUID, not as an object
  // reference. `selectedItem` is then a computed that re-resolves that UUID
  // against the LIVE items tree on every read. This is critical for
  // multi-client correctness: when the server echoes a change back, the items
  // array (or individual item objects) can be rebuilt/replaced, which would
  // leave a cached object reference "orphaned" — detached from the rendered
  // tree. Editing an orphan silently does nothing (the playlist keeps showing
  // the old object, the diff-watcher never sees the change), which is the
  // "I can't change properties again until I reopen the panel" bug. Resolving
  // by UUID means the panel always edits the object that is actually rendered
  // and synced.
  const selectedItemUuid = useState<string | null>('selectedItemUuid', () => null);
  const selectedItem = computed<BaseItem | null>({
    get: () => (selectedItemUuid.value ? findItemByUuid(selectedItemUuid.value) : null),
    set: (item) => { selectedItemUuid.value = item ? (item as BaseItem).uuid : null; },
  });
  const selectedItems = useState<Set<string>>('selectedItems', () => new Set()); // Track multiple selections by UUID
  // Which panel the current selection belongs to. The playlist and the QuickPlays share
  // `selectedItems` but delete differently (QuickPlays unassign slots / drop
  // QuickPlay-only items rather than removing playlist items), and an item can live
  // in both with the same UUID. The selection handlers stamp this so a global
  // keyboard DEL knows which delete path to take.
  const selectionContext = useState<'playlist' | 'quickplay'>('selectionContext', () => 'playlist');
  // Whether the properties panel is actually shown. Kept SEPARATE from
  // selectedItem so that plain row/slot clicks can update the active
  // selection (and the panel's contents, when it's open) WITHOUT forcing
  // the panel open on every click. The panel is only opened explicitly via
  // openItemProperties() (the gear button).
  const propertiesPanelOpen = useState<boolean>('propertiesPanelOpen', () => false);
  const showProjectSettings = useState('showProjectSettings', () => false);
  const workspaceImportPanel = useState<'import-choice' | 'add-card' | 'media' | 'youtube' | 'spotify' | 'archive-import' | 'archive-export' | 'quickplay' | 'delete-selection' | 'repair' | 'show-check' | 'video-capture' | 'media-cleanup' | null>(
    'workspaceImportPanel', () => null,
  );
  const quickPlayEditor = useState<{ uuid: string; remove: boolean } | null>('quickPlayEditor', () => null);
  // NB: activeCues is owned by useAudioEngine (it's the server projection).
  // useProject only clears it on closeProject; we re-use the same useState key.
  const activeCues = useState<Map<string, any>>('activeCues', () => new Map());
  const waveformUpdateKey = useState<number>('waveformUpdateKey', () => 0);

  // ---- Server sync plumbing --------------------------------------------
  // We keep a flag so the watcher can ignore reactivity bursts triggered by
  // hydration from the server (otherwise we'd ping-pong updates).
  const isHydrating = useState<boolean>('useProject.isHydrating', () => false);
  // Counter incremented during continuous drag operations (WaveformTrimmer handle
  // moves, volume slider input). While > 0 the diff-watcher is suppressed so
  // intermediate values are never PATCHed to the server and echoed back as stale
  // item_updated events. Reset to 0 and baselines synced on the first handleSave
  // call after the drag ends.
  const _suppressItemSyncCount = useState<number>('useProject._suppressItemSyncCount', () => 0);
  // Path the server should write to on save. Populated by openProject /
  // createNewProject. Persisted in the document under `server.projectFilePath`
  // by the server itself, so we can read it back on subsequent fetches.
  const projectFilePathRef = useState<string>('useProject.projectFilePath', () => '');
  const projectHydrationStatus = _hydrationStatus;
  const projectHydrationError = _hydrationError;
  const projectRepair = computed(() => {
    const notice = repairNotice.value;
    const server = useLiveplayServer();
    return notice && projectHydrationStatus.value === 'ready' &&
      notice.serverUrl === server.serverUrl && notice.session === server.projectSessionId ? notice : null;
  });

  // Bumped every time the client re-hydrates its project from the server.
  // Tell the main process which project file is live so it can authorize the
  // folder for local file IPC (imports, copy-file, …). The renderer can
  // already read/write this project through the server REST API, so this adds
  // no new trust — it keeps the path-capability registry in sync for projects
  // no dialog ever picked (server auto-restore, recents after restart).
  const reportOpenProjectPath = (path: string) => {
    if (import.meta.client) {
      void (window as any).electronAPI?.setCurrentProject?.(path);
    }
  };
  // Components that memoise per-project work keyed on name/folderPath can't
  // see a reload of the *same* project (both are unchanged), which is exactly
  // what session recovery does — this counter gives them the edge they need.
  const projectEpoch = useState<number>('useProject.projectEpoch', () => 0);
  const serverProjectSessionId = useState<string>('useProject.serverSessionId', () => '');
  const projectSyncIdentity = computed<QuickPlayMutationIdentity | null>(() =>
    projectHydrationStatus.value === 'ready'
      && currentProject.value
      && isNativeProjectPath(projectFilePathRef.value)
      ? {
          projectPath: projectFilePathRef.value,
          projectEpoch: projectEpoch.value,
          ownerSessionId: _ownerSessionId,
        }
      : null,
  );
  const retryProjectHydration = (): Promise<boolean> => _hydrationRetry.run();
  // Every post-mutation save intent advances this renderer-global revision,
  // including intents that only mark dirty while autosave is disabled.
  const saveRevision = useState<number>('useProject.saveRevision', () => 0);
  const shufflePending = useState<boolean>('useProject.shufflePending', () => false);
  const musicContinuityPending = useState<Set<string>>('useProject.musicContinuityPending', () => new Set());

  // Tracks project loading for the progress display and cue-start guards.
  const projectLoad = useState<'create' | 'open' | null>('useProject.projectLoad', () => null);
  // Keep the final report so files that failed to load remain visible.
  const audioLoadingProgress = useState<ServerAudioReadiness>(
    'useProject.audioLoadingProgress',
    () => EMPTY_AUDIO_READINESS,
  );
  // Server-owned preview state: at most one item is "being previewed" at a
  // time (DJ pre-listen on settings.previewDevice). Empty string = no
  // preview active. The server updates this; the client mirrors it for UI.
  const previewItemUuid = useState<string>('useProject.previewItemUuid', () => '');
  // Engine cue ID for the active preview — needed to subscribe to its meter
  // stream and drive the seek bar / playhead time in the preview card.
  const previewCueId = useState<string>('useProject.previewCueId', () => '');
  const previewStateRevision = useState<number>('useProject.previewStateRevision', () => -1);
  const previewStateSession = useState<string>('useProject.previewStateSession', () => '');

  // ---- Autosave -----------------------------------------------------------
  // By default the project auto-saves to disk on every edit (saveProject() is
  // called all over the app after mutations). The user can turn that off via
  // the header toggle; the preference lives in the project's settings so it
  // persists across reopens. When autosave is off, edit-triggered saves only
  // flag `hasUnsavedChanges` instead of writing the file — the server's
  // in-memory document is still kept current by the granular sync watchers, so
  // only the canonical .dwcue file on disk lags until an explicit save flushes it.
  const hasUnsavedChanges = useState<boolean>('useProject.hasUnsavedChanges', () => false);
  const saveFailed = useState<boolean>('useProject.saveFailed', () => false);
  // Autosave is on unless the project explicitly opted out (older projects
  // without the key default to on).
  const autoSaveEnabled = computed<boolean>(
    () => (currentProject.value as any)?.settings?.autoSave !== false,
  );
  const indexDisplayStart = computed<number>(() =>
    normalizeIndexDisplayStart((currentProject.value as any)?.settings?.indexDisplayStart),
  );
  const formatItemIndex = (index?: number[] | null): string =>
    formatDisplayIndexPath(index, indexDisplayStart.value);
  const parseItemIndexInput = (raw: string): number[] =>
    parseDisplayIndexPath(raw, indexDisplayStart.value);

  // Shared with the reconnect guard/modal. Project pushes must never replace a
  // dirty local mirror until the operator chooses which project wins.
  const sessionLost = useState<boolean>('connectionGuard.sessionLost', () => false);
  const projectChanged = useState<boolean>('connectionGuard.projectChanged', () => false);
  const serverProjectName = useState<string>('connectionGuard.serverProjectName', () => '');
  const recoveringProject = useState<boolean>('connectionGuard.recovering', () => false);

  // True for Windows drive paths (C:\…), POSIX roots (/…) and UNC (\\…).
  const isAbsolutePath = (p: string): boolean =>
    /^[a-zA-Z]:[\\/]/.test(p) || /^[\\/]/.test(p);

  // Resolve a path that we WANT stored relative to the project folder (media/…,
  // waveforms/…) into the absolute path Electron's fs helpers require. Paths
  // are stored relative so the project folder stays fully portable; legacy
  // projects that still hold an absolute path are passed through untouched.
  const resolveProjectPath = (p: string | undefined | null): string => {
    if (!p) return p ?? '';
    if (isAbsolutePath(p)) return p;
    const folder = currentProject.value?.folderPath ?? '';
    return folder ? `${folder}/${p}` : p;
  };

  // ---- Preview controls (delegate to server) ----------------------------
  // Teardown replies and broadcasts may arrive after a newer audition.
  function applyPreviewState(state: any, fromSnapshot = false) {
    const session = typeof state?.project_session_id === 'string' ? state.project_session_id : '';
    const revision = Number.isSafeInteger(state?.revision) && state.revision >= 0 ? state.revision : 0;
    // A reply from the show that is open now always counts. The connect
    // snapshot can carry the session from before the show was opened; holding
    // on to that one rejected every later reply, so the UI never saw a preview
    // as playing and its button started it again instead of stopping it.
    const current = serverProjectSessionId.value;
    if (!fromSnapshot && session && current && session !== current) return;
    if (!fromSnapshot && session && !current && previewStateSession.value && session !== previewStateSession.value) return;
    if ((!session || session === previewStateSession.value) && revision < previewStateRevision.value) return;
    previewStateSession.value = session;
    previewStateRevision.value = revision;
    previewItemUuid.value = state?.itemUuid || '';
    previewCueId.value = state?.cueId || '';
  }

  // The preview being started, before the engine confirms it. A Stop pressed
  // in that moment is held and sent once the start lands, so the press stops
  // the preview instead of starting it again.
  const previewStartingUuid = useState<string>('useProject.previewStartingUuid', () => '');
  let stopAfterStart = false;
  async function startPreview(itemUuid: string) {
    if (!itemUuid) return;
    if (previewStartingUuid.value === itemUuid) { stopAfterStart = true; return; }
    const server = useLiveplayServer();
    const session = serverProjectSessionId.value;
    previewStartingUuid.value = itemUuid;
    stopAfterStart = false;
    try {
      const res = await server.startPreview(itemUuid);
      if (session === serverProjectSessionId.value) applyPreviewState(res);
      if (stopAfterStart) {
        stopAfterStart = false;
        previewStartingUuid.value = '';
        await stopPreview();
      }
    } catch (e) {
      console.warn('[useProject] startPreview failed:', e);
      // Refresh authoritative state from the server.
      try {
        const s = await server.fetchPreviewState();
        if (session === serverProjectSessionId.value) applyPreviewState(s);
      }
      catch { /* ignore */ }
    } finally {
      if (previewStartingUuid.value === itemUuid) previewStartingUuid.value = '';
    }
  }
  async function stopPreview() {
    if (previewStartingUuid.value) { stopAfterStart = true; return; }
    const server = useLiveplayServer();
    const session = serverProjectSessionId.value;
    try {
      const state = await server.stopPreview();
      if (session === serverProjectSessionId.value) applyPreviewState(state);
    } catch { /* ignore */ }
  }

  // Force UI update for waveforms
  const triggerWaveformUpdate = () => {
    waveformUpdateKey.value++;
  };

  // Multi-select helpers
  const toggleItemSelection = (uuid: string, isCtrlKey: boolean, isShiftKey: boolean) => {
    if (!currentProject.value) return;
    selectionContext.value = 'playlist';

    if (isShiftKey && selectedItems.value.size > 0) {
      // Shift-click: select range
      const allItems = getAllItemsFlat(currentProject.value.items);
      const lastSelectedUuid = selectionAnchorUuid ?? Array.from(selectedItems.value).pop();
      const lastIndex = allItems.findIndex(item => item.uuid === lastSelectedUuid);
      const currentIndex = allItems.findIndex(item => item.uuid === uuid);

      if (lastIndex !== -1 && currentIndex !== -1) {
        const start = Math.min(lastIndex, currentIndex);
        const end = Math.max(lastIndex, currentIndex);

        for (let i = start; i <= end; i++) {
          selectedItems.value.add(allItems[i].uuid);
        }
      }
    } else if (isCtrlKey) {
      // Ctrl-click: toggle individual item
      if (selectedItems.value.has(uuid)) {
        selectedItems.value.delete(uuid);
      } else {
        selectedItems.value.add(uuid);
      }
    } else {
      // Normal click: select only this item
      selectedItems.value.clear();
      selectedItems.value.add(uuid);
    }

    // Keep `selectedItem` (the panel anchor) in sync with the click so that
    // an OPEN properties panel follows the current selection. The panel's
    // visibility is governed by propertiesPanelOpen, not by selectedItem, so
    // updating this here does NOT pop the panel open on a plain click.
    if (selectedItems.value.size === 0) {
      selectedItem.value = null;
      selectionAnchorUuid = null;
    } else if (selectedItems.value.has(uuid)) {
      // The clicked item is now selected — make it the anchor.
      selectedItem.value = findItemByUuid(uuid);
      selectionAnchorUuid = uuid;
    } else {
      // Ctrl-click that DESELECTED the clicked item — fall back to any
      // remaining selected item as the anchor.
      const remaining = Array.from(selectedItems.value).pop()!;
      selectedItem.value = findItemByUuid(remaining);
      selectionAnchorUuid = remaining;
    }
  };

  // Explicitly open the properties panel for an item (called by Edit buttons)
  const openItemProperties = (uuid: string) => {
    const item = findItemByUuid(uuid);
    if (item) {
      selectedItem.value = item;
      selectionAnchorUuid = uuid;
      // Ensure the item is in selectedItems so batch operations (normalize,
      // trim silence, etc.) in PropertiesPanel target the correct item.
      // QuickPlay Edit buttons don't go through row/header selection, so the set
      // may contain stale playlist UUIDs — clear and select only this item.
      if (!selectedItems.value.has(uuid)) {
        selectedItems.value.clear();
        selectedItems.value.add(uuid);
      }
      showProjectSettings.value = false;
      workspaceImportPanel.value = null;
      quickPlayEditor.value = null;
      propertiesPanelOpen.value = true;
    }
  };

  // Select every item in the playlist (Ctrl+A). The last item becomes the
  // anchor so a subsequent shift-click extends sensibly.
  const selectAllItems = () => {
    if (!currentProject.value) return;
    selectionContext.value = 'playlist';
    const all = getAllItemsFlat(currentProject.value.items);
    selectedItems.value.clear();
    for (const it of all) selectedItems.value.add(it.uuid);
    if (all.length > 0) {
      const last = all[all.length - 1];
      selectedItem.value = last;
      selectionAnchorUuid = last.uuid;
    }
  };

  // Get all items as a flat array (for shift-select)
  const getAllItemsFlat = (items?: PlaylistItem[]): BaseItem[] => {
    const src = items ?? currentProject.value?.items ?? [];
    const result: BaseItem[] = [];
    for (const item of src) {
      result.push(item);
      if (item.type === 'group') {
        result.push(...getAllItemsFlat(item.children));
      }
    }
    return result;
  };

  // Get all selected items
  const getSelectedItems = (): BaseItem[] => {
    return Array.from(selectedItems.value)
      .map(uuid => findItemByUuid(uuid))
      .filter(item => item !== null) as BaseItem[];
  };

  // ----------------------------------------------------------------------
  // Clipboard / duplicate operations.
  // ----------------------------------------------------------------------
  // Deep-clone an item (and, for groups, its whole subtree) assigning fresh
  // UUIDs throughout. The `waveform` blob is dropped — it's large read-only
  // server data and will be regenerated from mediaServerPath after the clone
  // is inserted (the playlist's missing-waveform scanner picks it up).
  const cloneItemWithNewIds = (item: any): AudioItem | GroupItem => {
    const clone = JSON.parse(JSON.stringify(_deepToRaw(item)));
    const reassign = (it: any) => {
      it.uuid = crypto.randomUUID();
      if (it.type === 'card' && it.card && typeof it.card.id === 'string') it.card.id = crypto.randomUUID();
      delete it.waveform;
      if (it.type === 'group' && Array.isArray(it.children)) it.children.forEach(reassign);
    };
    reassign(clone);
    return clone as AudioItem | GroupItem;
  };

  // Locate the array (root items or a group's children) that directly
  // contains the given uuid, plus its position within that array.
  const findContainer = (
    uuid: string,
    arr?: PlaylistItem[],
  ): { arr: PlaylistItem[]; i: number } | null => {
    const list = arr ?? currentProject.value?.items ?? [];
    const i = list.findIndex(x => x.uuid === uuid);
    if (i !== -1) return { arr: list, i };
    for (const it of list) {
      if (it.type === 'group') {
        const r = findContainer(uuid, it.children);
        if (r) return r;
      }
    }
    return null;
  };

  // Duplicate the given items in place (each clone inserted right after its
  // original, in the same parent). New selection becomes the clones. Ctrl+D.
  const duplicateItems = (uuids: string[]) => {
    if (!currentProject.value || uuids.length === 0) return;
    const newUuids: string[] = [];
    // Insert after each original independently. Re-resolving the container for
    // every uuid keeps positions correct even as earlier inserts shift things.
    for (const uuid of uuids) {
      const c = findContainer(uuid);
      if (!c) continue;
      const clone = cloneItemWithNewIds(c.arr[c.i]);
      c.arr.splice(c.i + 1, 0, clone);
      newUuids.push(clone.uuid);
    }
    if (newUuids.length === 0) return;
    updateIndices(currentProject.value.items);
    selectionContext.value = 'playlist';
    selectedItems.value.clear();
    for (const u of newUuids) selectedItems.value.add(u);
    const last = findItemByUuid(newUuids[newUuids.length - 1]);
    if (last) { selectedItem.value = last; selectionAnchorUuid = last.uuid; }
    saveProject();
  };

  // Copy the given items to the system clipboard as JSON. The payload is
  // wrapped with a type/version marker so paste can recognise it, but it's
  // also just a readable items array so it can be hand-edited / shared.
  const copyItemsToClipboard = async (uuids: string[]): Promise<boolean> => {
    if (!import.meta.client || uuids.length === 0) return false;
    const items = uuids
      .map(uuid => findItemByUuid(uuid))
      .filter((it): it is AudioItem | GroupItem => it !== null)
      .map(it => {
        const raw = _deepToRaw(it);    // strips reactivity + waveform
        return raw;
      });
    if (items.length === 0) return false;
    const payload = { type: 'liveplay/items', version: '2.0.0', items };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      return true;
    } catch (e) {
      console.warn('[useProject] copy to clipboard failed:', e);
      return false;
    }
  };

  // Parse clipboard text into an array of item-like objects. Accepts our
  // wrapped { type:'liveplay/items', items } payload, a bare array of items,
  // or a single item object. Returns [] when the text isn't valid items JSON.
  const parseItemsFromText = (text: string): any[] => {
    let data: any;
    try { data = JSON.parse(text); } catch { return []; }
    let candidates: any[];
    if (data && data.type === 'liveplay/items' && Array.isArray(data.items)) candidates = data.items;
    else if (Array.isArray(data)) candidates = data;
    else if (data && typeof data === 'object') candidates = [data];
    else return [];
    // Cues copied from a version before QuickPlay was renamed.
    convertLegacyQuickPlayNames({ items: candidates });
    // Keep only things that look like project items.
    return candidates.filter(it =>
      it && typeof it === 'object'
      && (it.type === 'audio' || it.type === 'group')
      && typeof it.displayName === 'string'
    );
  };

  // Paste items from the clipboard into the playlist root (appended). Each
  // pasted item gets fresh UUIDs so it can coexist with the source — even
  // when pasting back into the same project / a different DonWells Cue instance.
  const pasteItemsFromClipboard = async (): Promise<number> => {
    if (!import.meta.client || !currentProject.value) return 0;
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch (e) {
      console.warn('[useProject] read clipboard failed:', e);
      return 0;
    }
    const parsed = parseItemsFromText(text);
    if (parsed.length === 0) return 0;
    const newUuids: string[] = [];
    for (const it of parsed) {
      const clone = cloneItemWithNewIds(it);
      currentProject.value.items.push(clone);
      newUuids.push(clone.uuid);
    }
    updateIndices(currentProject.value.items);
    selectionContext.value = 'playlist';
    selectedItems.value.clear();
    for (const u of newUuids) selectedItems.value.add(u);
    const last = findItemByUuid(newUuids[newUuids.length - 1]);
    if (last) { selectedItem.value = last; selectionAnchorUuid = last.uuid; }
    saveProject();
    return newUuids.length;
  };

  // Record a project in the per-client recent-projects history (Electron
  // userData), which backs the File > Open Recent menu. Best-effort and
  // client-only: no-op in the browser / QuickPlay window or if the bridge is
  // missing. `projectPath` is the server-filesystem path openProject loads.
  const recordRecentProject = (projectPath: string) => {
    if (!import.meta.client || !isNativeProjectPath(projectPath)) return;
    try {
      (window as any).electronAPI?.liveplayProjects?.recentAdd?.({
        path:       projectPath,
        name:       currentProject.value?.name ?? '',
        folderPath: currentProject.value?.folderPath ?? '',
      });
    } catch { /* non-fatal */ }
  };

  // ----------------------------------------------------------------------
  // Server-backed project I/O.
  // ----------------------------------------------------------------------
  // Create and save the canonical show before the server switches to it.
  const createNewProject = async (name: string, folderPath: string): Promise<boolean> => {
    projectLoad.value = 'create';
    try {
      const server = useLiveplayServer();
      // Ensure server is reachable; without it we can't actually own state.
      if (!server.connected) {
        try { server.connect(); } catch { /* noop */ }
      }

      const newProject: Project = {
        name,
        version: '2.0.0',
        folderPath,
        items: [],
        quickPlaySlots: [],
        quickPlaySlotKeys: { ...DEFAULT_QUICK_PLAY_SLOT_KEYS },
        quickPlayItems: [],
        theme: { ...DEFAULT_THEME },
        settings: { ...DEFAULT_PROJECT_SETTINGS },
        createdAt: new Date().toISOString(),
        lastModified: new Date().toISOString()
      };

      const projectFilePath = projectPathInFolder(folderPath, name);
      const header = await server.loadProjectDocument(newProject, projectFilePath);
      isHydrating.value = true;
      try {
        const hydration = applyServerHeader(header);
        if (!hydration) throw new Error('Server did not open the new project');
        hydration.finish(true);
      } finally {
        // Wait for Vue to flush watchers (which see isHydrating=true and
        // bail) BEFORE clearing the flag. Setting it false synchronously
        // would lose the race: watchers run in a microtask after this
        // function returns, see isHydrating=false, and echo every change
        // back to the server.
        await nextTick();
        isHydrating.value = false;
      }

      // Install the items diff-watcher (and seed its baseline) so subsequent
      // edits — crucially, audio imports — get pushed to the server live via
      // addProjectItem. The open-project path does this inside streamItemPages,
      // but a freshly created project never streams pages, so without this the
      // watcher was never installed: imported items stayed client-only, the
      // engine never got a cue, and playback logged `PLAY: ?` until a manual
      // save shipped the whole document. See refreshItemsBaselineAfterHydrate.
      refreshItemsBaselineAfterHydrate();
      installItemsWatcherFn();

      recordRecentProject(projectFilePathRef.value);
      return true;
    } catch (error) {
      console.error('Error creating project:', error);
      return false;
    } finally {
      projectLoad.value = null;
    }
  };

  // Probe the server for a project already in memory and, if there is one,
  // hydrate the client directly into it (no file load, no spinner). Used by
  // the welcome screen on connect: if another client already opened a
  // project, we drop straight into MainWorkspace instead of showing
  // New/Open. Returns true if a project was rejoined.
  const tryRejoinExistingProject = async (existingHeader?: any, signal?: AbortSignal): Promise<boolean> => {
    // A welcome probe must yield to an explicit Open or New. Reconnect
    // verification supplies its own server header and can still proceed.
    if (signal?.aborted || (projectLoad.value && !existingHeader)) return false;
    const requestRevision = ++_hydrationRequestRevision;
    const isCurrent = () => !signal?.aborted && requestRevision === _hydrationRequestRevision;
    _hydrationRetry.set(() => tryRejoinExistingProject());
    try {
      const server = useLiveplayServer();
      if (!server.connected) {
        try { server.connect(); } catch { /* noop */ }
      }
      const header = existingHeader ?? await server.fetchProjectHeader(signal);
      if (!isCurrent()) return false;
      if (!header || !header.hasOpenProject) return false;

      // Keep the last verified show readable until the replacement can be installed whole.
      const retainPlaylist = !isQuickPlayWindowMode && !isVideoOutputWindowMode && currentProject.value &&
        projectHydrationStatus.value === 'ready' && (server.showVerification === 'checking' || recoveringProject.value);
      const items: Project['items'] | undefined = retainPlaylist ? [] : undefined;
      if (items) {
        const session = header.server?.projectSessionId;
        if (typeof session !== 'string' || !session) throw new Error('The server did not identify the show');
        if (!await readProjectItemPages(server, header.itemCount, isCurrent, page => { items.push(...page); }, signal, session)) return false;
        if (!isCurrent()) return false;
        if (items.length !== header.itemCount) throw new Error('The cue list changed while verifying the show');
      }

      isHydrating.value = true;
      let hydration: ProjectHydrationLoad | false = false;
      try {
        hydration = applyServerHeader(header, items);
      } finally {
        await nextTick();
        isHydrating.value = false;
      }

      if (!hydration) return false;
      if (signal?.aborted) {
        hydration.finish(false);
        return false;
      }
      const { clearQuickPlayItems, addQuickPlayItem } = useQuickPlayItems();
      clearQuickPlayItems();
      const quickPlayOnly = currentProject.value?.quickPlayItems ?? [];
      for (const item of quickPlayOnly) addQuickPlayItem(item);

      if (!await streamItemPages(server, header.itemCount ?? 0, hydration, signal, items !== undefined) || !isCurrent()) return false;
      return true;
    } catch (error) {
      if (requestRevision === _hydrationRequestRevision) _projectHydration.current()?.finish(false, error);
      console.warn('[useProject] tryRejoinExistingProject failed:', error);
      return false;
    }
  };

  const hydrateProjectFrom = async (
    loadHeader: (server: any) => Promise<any>,
  ): Promise<boolean> => {
    const requestRevision = ++_hydrationRequestRevision;
    const loadRevision = ++_openLoadRevision;
    if (projectHydrationStatus.value !== 'failed') {
      _hydrationRetry.set(() => hydrateProjectFrom(loadHeader));
    }
    projectLoad.value = 'open';
    try {
      const server = useLiveplayServer();
      if (!server.connected) {
        try { server.connect(); } catch { /* noop */ }
      }

      const header = await loadHeader(server);
      if (requestRevision !== _hydrationRequestRevision) return false;
      // Once the server accepts an open/import, it owns the active document.
      // A page-stream retry must rejoin that live document rather than reload
      // the originally requested file over newer server-side state.
      _hydrationRetry.set(() => tryRejoinExistingProject());
      isHydrating.value = true;
      let hydration: ProjectHydrationLoad | false = false;
      try {
        hydration = applyServerHeader(header);
        if (!hydration) throw new Error('Server did not open the requested project');
      } finally {
        await nextTick();
        isHydrating.value = false;
      }

      const { clearQuickPlayItems, addQuickPlayItem } = useQuickPlayItems();
      clearQuickPlayItems();
      const quickPlayOnly = currentProject.value?.quickPlayItems ?? [];
      for (const item of quickPlayOnly) addQuickPlayItem(item);

      if (!hydration || !await streamItemPages(server, header?.itemCount ?? 0, hydration)) return false;
      recordRecentProject(projectFilePathRef.value);
      return true;
    } catch (error) {
      if (requestRevision === _hydrationRequestRevision) _projectHydration.current()?.finish(false, error);
      console.error('Error opening project:', error);
      return false;
    } finally {
      if (loadRevision === _openLoadRevision) projectLoad.value = null;
    }
  };

  const openProject = async (projectFilePath: string): Promise<boolean> => {
    if (!isNativeProjectPath(projectFilePath)) {
      console.warn('[useProject] native open rejected non-.dwcue path:', projectFilePath);
      return false;
    }
    return hydrateProjectFrom(server => server.loadProjectFromPath(projectFilePath));
  };

  // Ordinary opens paint each page as it arrives. Recovery collects the same
  // pages against the new show identity before replacing the visible list.
  async function readProjectItemPages(
    server: ReturnType<typeof useLiveplayServer>, totalHint: number, isCurrent: () => boolean,
    receive: (items: Project['items']) => void | Promise<void>, signal?: AbortSignal, session?: string,
  ): Promise<boolean> {
    let offset = 0;
    while (isCurrent() && !signal?.aborted) {
      const page = await server.fetchProjectItemsPage(offset, 100, signal, session);
      if (!isCurrent() || signal?.aborted) return false;
      if (!Array.isArray(page.items)) throw new Error('Server returned an invalid project page');
      if (page.items.length === 0) {
        if (offset < Math.max(totalHint, page.total)) throw new Error('Project item stream ended before all items arrived');
        return true;
      }

      // Waveforms are read-only and expensive to track deeply. Reuse cached
      // peaks on a reconnect or a reload of the same show.
      for (const item of page.items) {
        if (item?.waveform) item.waveform = markRaw(item.waveform);
        restoreWaveform(item);
      }
      await receive(page.items);
      offset += page.items.length;
      if (offset >= page.total) return isCurrent() && !signal?.aborted;
      await new Promise<void>(resolve => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 0);
      });
    }
    return false;
  }

  async function streamItemPages(
    server: ReturnType<typeof useLiveplayServer>, totalHint: number, hydration: ProjectHydrationLoad,
    signal?: AbortSignal, pagesAlreadyLoaded = false,
  ): Promise<boolean> {
    const project = hydration.project;
    const isCurrent = () => _projectHydration.current() === hydration && currentProject.value === project;
    let complete = false;
    let failure: unknown = null;
    try {
      if (!pagesAlreadyLoaded && !await readProjectItemPages(server, totalHint, isCurrent, async page => {
        // Push under the hydrating flag so the diff-watcher doesn't echo
        // these items right back to the server as "client adds".
        isHydrating.value = true;
        try {
          project.items.push(...page);
          updateIndices(project.items);
        } finally {
          // Defer clearing the flag until after Vue flushes its watcher
          // queue — otherwise the items/quickPlayOnly deep watchers run with
          // isHydrating=false and echo the just-pushed page back as a
          // diff (PUT /api/project/document storm).
          await nextTick();
          if (isCurrent()) isHydrating.value = false;
        }

      }, signal)) return false;
      if (signal?.aborted || !isCurrent()) return false;
      // One-time repair for projects corrupted by an earlier bug where a
      // QuickPlay-only item leaked into the playlist tree (the same uuid ended up
      // in BOTH `quickPlayItems` and the root `items`, so it rendered twice —
      // once as a QuickPlay slot, once as a playlist row). Drop any top-level
      // playlist row whose uuid is a known QuickPlay-only item. Done locally and
      // under isHydrating (no granular remove call) so the QuickPlay copy is
      // untouched and no item_removed broadcast wipes the QuickPlay slot; the next
      // save snapshot persists the cleaned playlist. New projects are
      // unaffected — a QuickPlay-only uuid never appears in `items` anymore.
      try {
        const { quickPlayItems } = useQuickPlayItems();
        if (quickPlayItems.value.size) {
          const cleaned = project.items.filter(
            (it: any) => !quickPlayItems.value.has(it.uuid),
          );
          if (cleaned.length !== project.items.length) {
            isHydrating.value = true;
            project.items = cleaned;
            updateIndices(project.items);
            await nextTick();
            if (!isCurrent()) return false;
            isHydrating.value = false;
          }
        }
      } catch (e) {
        console.warn('[useProject] QuickPlay/playlist dedupe cleanup failed:', e);
      }

      // After streaming completes, refresh the items-diff baseline so the
      // next user edit doesn't get diffed against the empty array we
      // started with (which would push the entire playlist back to the
      // server as "adds"). Then install the items deep-watcher — this is
      // deferred until *now* on purpose. Installing it before pages were
      // streamed would force Vue to walk the growing items array on every
      // push (O(n²)) and is what made large projects feel like they
      // hung for several seconds after opening.
      refreshItemsBaselineAfterHydrate();
      if (signal?.aborted || !isCurrent()) return false;
      installItemsWatcherFn();
      complete = true;
      void pollLoadingProgress(server, isCurrent);
      return true;
    } catch (error) {
      failure = error;
      console.warn('[useProject] streamItemPages crashed:', error);
      return false;
    } finally {
      hydration.finish(complete && isCurrent(), failure ?? new Error('Project hydration did not complete'));
    }
  }

  // Apply a header-only response to currentProject. Items array is left
  // empty for streamItemPages() to populate.
  const clearLocalProjectMirror = () => {
    ++_hydrationRequestRevision;
    ++_openLoadRevision;
    projectLoad.value = null;
    _projectHydration.invalidate();
    const hadIdentity = currentProject.value !== null || projectFilePathRef.value !== '';
    _uninstallItemsWatcherFn?.();
    currentProject.value = null;
    repairNotice.value = null;
    selectedItem.value = null;
    selectedItems.value.clear();
    selectionAnchorUuid = null;
    propertiesPanelOpen.value = false;
    showProjectSettings.value = false;
    workspaceImportPanel.value = null;
    activeCues.value.clear();
    projectFilePathRef.value = '';
    serverProjectSessionId.value = '';
    reportOpenProjectPath('');
    previewItemUuid.value = '';
    previewCueId.value = '';
    previewStateRevision.value = -1;
    previewStateSession.value = '';
    audioLoadingProgress.value = EMPTY_AUDIO_READINESS;
    _waveformCache.clear();
    useQuickPlayItems().clearQuickPlayItems();
    hasUnsavedChanges.value = false;
    saveFailed.value = false;
    if (hadIdentity) projectEpoch.value++;
    try {
      if (import.meta.client && window.electronAPI?.syncProjectData) {
        window.electronAPI.syncProjectData(null, null);
      }
    } catch { /* noop */ }
  };

  const applyServerHeader = (header: any, items: Project['items'] = []): ProjectHydrationLoad | false => {
    if (!header || typeof header !== 'object') return false;
    if (header.hasOpenProject !== true) {
      clearLocalProjectMirror();
      serverProjectSessionId.value = typeof header.server?.projectSessionId === 'string' ? header.server.projectSessionId : '';
      return false;
    }

    // This is identity, not optional metadata. Assign even an empty path so a
    // pathless remote project can never inherit the previous save destination.
    const nextProjectPath = projectPathFromHeader(header);
    if (nextProjectPath && !isNativeProjectPath(nextProjectPath)) {
      console.warn('[useProject] server reported a non-canonical active project:', nextProjectPath);
      return false;
    }
    projectFilePathRef.value = nextProjectPath;
    serverProjectSessionId.value = typeof header.server?.projectSessionId === 'string' ? header.server.projectSessionId : '';
    audioLoadingProgress.value = EMPTY_AUDIO_READINESS;
    const serverUrl = useLiveplayServer().serverUrl;
    if (header.needsRepair === true) {
      repairNotice.value = {
        serverUrl, session: serverProjectSessionId.value,
        issues: Array.isArray(header.repairIssues) ? header.repairIssues.filter((issue: unknown) => typeof issue === 'string') : [],
        saving: false, failed: false,
      };
    } else if (header.needsRepair === false || repairNotice.value?.serverUrl !== serverUrl ||
      repairNotice.value?.session !== serverProjectSessionId.value) repairNotice.value = null;
    reportOpenProjectPath(nextProjectPath);

    const project: Project = {
      name:           header.name ?? 'Untitled',
      version:        header.version ?? '2.0.0',
      folderPath:     header.folderPath ?? '',
      items,
      quickPlaySlots:      header.quickPlaySlots ?? [],
      quickPlaySlotKeys:   header.quickPlaySlotKeys ?? { ...DEFAULT_QUICK_PLAY_SLOT_KEYS },
      playbackKeys:   header.playbackKeys,
      quickPlayItems:  header.quickPlayItems ?? [],
      theme:          header.theme ?? { ...DEFAULT_THEME },
      createdAt:      header.createdAt ?? new Date().toISOString(),
      lastModified:   header.lastModified ?? new Date().toISOString(),
    };
    if (header.settings) (project as any).settings = header.settings;
    _uninstallItemsWatcherFn?.();
    currentProject.value = project;
    updateIndices(project.items);
    projectEpoch.value++;
    // A window that rejoins after reloading (a renderer crash) learns from the
    // engine whether the show holds edits not yet written to disk; otherwise
    // quitting would not offer to save them.
    hasUnsavedChanges.value = header.unsavedChanges === true;
    saveFailed.value = false;
    return _projectHydration.begin(currentProject.value);
  };

  // Refer to the module-scoped install hooks so streamItemPages and
  // closeProject below can still call them via familiar names. The actual
  // assignment happens once inside the install-once block further down.
  const refreshItemsBaselineAfterHydrate = () => _refreshItemsBaselineAfterHydrate();
  const installItemsWatcherFn   = () => _installItemsWatcherFn?.();
  const uninstallItemsWatcherFn = () => _uninstallItemsWatcherFn?.();

  async function pollLoadingProgress(server: ReturnType<typeof useLiveplayServer>, isCurrent: () => boolean) {
    while (isCurrent()) {
      let report: ServerAudioReadiness;
      try { report = await server.fetchProjectProgress(); }
      catch { break; }
      if (!isCurrent()) break;
      audioLoadingProgress.value = report;
      if (!report.loading) break;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }


  // Serialise the in-memory project into the wire shape the server expects.
  // Shared by saveProject (which sends it alongside the target path) and
  // resumeProjectOnServer (which replaces the server's document wholesale).
  const buildDocumentSnapshot = () => {
    if (!currentProject.value) return null;
    return {
      name:          currentProject.value.name,
      version:       currentProject.value.version,
      folderPath:    currentProject.value.folderPath,
      items:         itemsToJSON(currentProject.value.items) ?? [],
      quickPlaySlots:     toJSON(currentProject.value.quickPlaySlots) ?? [],
      quickPlaySlotKeys:  toJSON((currentProject.value as any).quickPlaySlotKeys),
      playbackKeys:  toJSON((currentProject.value as any).playbackKeys),
      quickPlayItems: itemsToJSON(currentProject.value.quickPlayItems) ?? [],
      theme:         toJSON(currentProject.value.theme),
      settings:      toJSON((currentProject.value as any).settings),
      createdAt:     currentProject.value.createdAt,
      lastModified:  currentProject.value.lastModified,
    };
  };

  // Put the project back onto a server that has forgotten it — the recovery
  // path after the server process restarts mid-session.
  //
  // Order matters, and it's the whole point of this function. Loading the
  // project FILE first is what gives the server its directory context: the
  // project file path, the media root and the waveforms/ sidecar directory are
  // all derived from it, and the waveform pipeline resolves to nothing without
  // them (POST /api/waveform_generate computes its cache dir from
  // project_file_path()). Pushing the in-memory document alone leaves that path
  // empty, which is why a resumed session came back with no waveforms.
  //
  // Unsaved edits live only in the client's copy, so they're captured up front
  // and re-applied afterwards as a document replace — which the server performs
  // without disturbing the project path established by the load.
  const resumeProjectOnServer = async (): Promise<boolean> => {
    const project = currentProject.value;
    if (!project || !await _projectHydration.wait(project) || currentProject.value !== project) return false;
    const server = useLiveplayServer();
    const path = projectFilePathRef.value;
    if (path && !isNativeProjectPath(path)) return false;
    try {
      // Mirror the QuickPlay-only store into the document first; it's the same
      // pre-serialisation step saveProject does, and skipping it would drop
      // QuickPlay slots on the way through.
      const { quickPlayItems } = useQuickPlayItems();
      currentProject.value.quickPlayItems = Array.from(quickPlayItems.value.values());
      // Capture before anything reloads — re-hydration overwrites the
      // in-memory project, and unsaved edits exist nowhere else.
      const unsaved = hasUnsavedChanges.value ? buildDocumentSnapshot() : null;
      const failure = saveFailed.value;

      const currentHeader = await server.fetchProjectHeader();
      let expectedSessionId = currentHeader?.server?.projectSessionId;
      if (path) {
        const loaded = await server.loadProjectFromPath(path, expectedSessionId);
        expectedSessionId = loaded?.server?.projectSessionId;
      }
      // Overlay the client's document when the file is stale (unsaved edits) or
      // when there's no file at all — a project that has never been written to
      // disk has only this copy.
      if (unsaved || !path) {
        const doc = unsaved ?? buildDocumentSnapshot();
        if (!doc) return false;
        await server.replaceProjectDocument(doc, expectedSessionId);
      }

      // Tear the items deep-watcher down before re-hydrating, the same way
      // closeProject does. It would otherwise stay live across the swap and
      // diff every streamed page against the pre-disconnect baseline — a flood
      // of spurious add/remove PATCHes on top of an already busy reconnect.
      // streamItemPages reinstalls it once the pages have landed.
      uninstallItemsWatcherFn();

      // Re-hydrate the client from whatever the server now holds, rather than
      // trusting the pre-disconnect in-memory copy: cue ids are regenerated by
      // the reload, and stale ones would break waveform and meter lookups.
      const ok = await tryRejoinExistingProject();
      if (ok && unsaved) {
        // The overlay went to the server's memory, not to disk — the file is
        // still behind, so the unsaved marker has to survive the rejoin.
        hasUnsavedChanges.value = true;
        saveFailed.value = failure;
      }
      return ok;
    } catch (e) {
      console.error('Error resuming project on server:', e);
      return false;
    }
  };

  // Save the current project — the server already has the document, it just
  // needs to write to disk.
  const saveProject = async (
    opts?: { force?: boolean; signal?: AbortSignal },
  ): Promise<boolean> => {
    const project = currentProject.value;
    if (!project) return false;

    const revision = ++saveRevision.value;
    hasUnsavedChanges.value = true;
    const { quickPlayItems } = useQuickPlayItems();
    project.quickPlayItems = Array.from(quickPlayItems.value.values());
    if (!opts?.force && !autoSaveEnabled.value) return true;

    const server = useLiveplayServer();
    const path = projectFilePathRef.value;
    const epoch = projectEpoch.value;
    const session = serverProjectSessionId.value;
    const serverUrl = server.serverUrl;
    const isCurrent = () => isCurrentSaveIdentity(
      project, path, epoch, currentProject.value, projectFilePathRef.value, projectEpoch.value,
    );
    if (!isNativeProjectPath(path) || !server.connected ||
        sessionLost.value || recoveringProject.value || !await _projectHydration.wait(project)) {
      if (!opts?.signal?.aborted && isCurrent() && hasUnsavedChanges.value) saveFailed.value = true;
      return false;
    }

    // The full-document POST is authoritative. Drain every queued item PATCH
    // first so no older granular write can land after this snapshot.
    try {
      await _syncItemsDiffFn();
    } catch (error) {
      console.warn('[useProject] item diff before save failed:', error);
    }
    if (opts?.signal?.aborted || !isCurrent()) return false;

    project.lastModified = new Date().toISOString();
    const docSnapshot = buildDocumentSnapshot();
    const request: ProjectSaveRequest = {
      revision,
      project,
      path,
      epoch,
      signal: opts?.signal,
      write: async () => {
        if (!await _projectHydration.wait(project)) return false;
        if (opts?.signal?.aborted || !isCurrent()) return false;
        if (server.serverUrl !== serverUrl || server.projectSessionId !== session) return false;
        const response = await server.saveProjectTo(path, docSnapshot, opts?.signal, session);
        if (response?.ok && server.serverUrl === serverUrl && server.projectSessionId === session &&
          repairNotice.value?.session === session) repairNotice.value = null;
        return !!response?.ok;
      },
    };
    const result = await _projectSaveQueue.enqueue(request, queued => queued.write());
    const resultIsCurrent = isCurrentSaveIdentity(
      result.request.project,
      result.request.path,
      result.request.epoch,
      currentProject.value,
      projectFilePathRef.value,
      projectEpoch.value,
    );
    const savedLatestRevision = result.request.revision === saveRevision.value;
    if (!result.request.signal?.aborted && resultIsCurrent) {
      if (savedLatestRevision) {
        hasUnsavedChanges.value = !result.ok;
        saveFailed.value = !result.ok;
      } else if (!result.ok && hasUnsavedChanges.value) {
        saveFailed.value = true;
      }
    }
    if (result.error) console.error('Error saving project:', result.error);
    return !opts?.signal?.aborted && resultIsCurrent && savedLatestRevision && result.ok;
  };

  const toggleCueLoop = (item: AudioItem) => {
    item.endBehavior = { action: item.endBehavior?.action === 'loop' ? 'nothing' : 'loop' };
    void saveProject();
  };

  // Toggle autosave on/off. The preference lives in project settings (so it
  // persists across reopens) and is force-saved to disk immediately: turning
  // it OFF would otherwise never write `autoSave: false` to the file, and
  // turning it ON should flush whatever edits accumulated while it was off.
  const setAutoSave = (enabled: boolean) => {
    if (!currentProject.value) return;
    const settings = ((currentProject.value as any).settings ?? {});
    (currentProject.value as any).settings = { ...settings, autoSave: enabled };
    void saveProject({ force: true });
  };

  // Close the current project — clears local state AND tells the server to
  // unload its in-memory document so we land back on the welcome screen
  // (where the user can pick New or Open).
  const closeProject = async () => {
    const closingSession = serverProjectSessionId.value;
    clearLocalProjectMirror();
    // Ask the server to drop its in-memory project too. If we don't do this,
    // tryRejoinExistingProject() on the welcome screen would immediately
    // pull the user right back into the project we just dismissed.
    try {
      const server = useLiveplayServer();
      if (server.connected) {
        await server.closeProjectOnServer(closingSession);
      }
    } catch (e) {
      console.warn('[useProject] closeProjectOnServer failed:', e);
    }
  };

  // Update item indices recursively
  const updateIndices = (items: PlaylistItem[], parentIndex: number[] = []): void => {
    items.forEach((item, i) => {
      item.index = [...parentIndex, i];
      if (item.type === 'group') {
        updateIndices(item.children, item.index);
      }
    });
  };

  // Add an item to the project (local mutation; sync watcher will push).
  const addItem = (item: PlaylistItem, parentIndex?: number[], afterNextUuid?: string) => {
    if (!currentProject.value) return;

    if (afterNextUuid) {
      const next = findItemByUuid(afterNextUuid);
      const nextIndex = next?.index;
      if (nextIndex?.length && nextIndex.every(part => part >= 0)) {
        const parentPath = nextIndex.slice(0, -1);
        const parent = parentPath.length ? findItemByIndex(parentPath) : null;
        const siblings = parentPath.length
          ? parent?.type === 'group' ? parent.children : null
          : currentProject.value.items;
        if (siblings) {
          siblings.splice(Math.min(siblings.length, nextIndex[nextIndex.length - 1]! + 1), 0, item);
          updateIndices(siblings, parentPath);
          return;
        }
      }
    }

    if (parentIndex && parentIndex.length > 0) {
      const parent = findItemByIndex(parentIndex);
      if (parent && parent.type === 'group') {
        parent.children.push(item);
        updateIndices(parent.children, parentIndex);
      }
    } else {
      currentProject.value.items.push(item);
      updateIndices(currentProject.value.items);
    }
  };

  // Remove an item
  const removeItem = (uuid: string) => {
    if (!currentProject.value) return;

    const removeFromArray = (items: PlaylistItem[]): boolean => {
      const index = items.findIndex(item => item.uuid === uuid);
      if (index !== -1) {
        items.splice(index, 1);
        updateIndices(items);
        return true;
      }

      for (const item of items) {
        if (item.type === 'group') {
          if (removeFromArray(item.children)) {
            updateIndices(item.children, item.index);
            return true;
          }
        }
      }
      return false;
    };

    removeFromArray(currentProject.value.items);
    selectedItems.value.delete(uuid);
    if (selectedItem.value?.uuid === uuid) {
      selectedItem.value = null;
    }
  };

  // Remove the given items from the QuickPlays: drop any QuickPlay-only entry and unassign
  // every slot that references them. This does NOT touch the playlist (an item
  // can be in both); it mirrors QuickPlayTile's single-slot delete for a batch.
  const deleteQuickPlays = (uuids: string[]) => {
    if (!currentProject.value || uuids.length === 0) return;
    const { removeQuickPlayItem } = useQuickPlayItems();
    const targets = new Set(uuids);
    for (const u of uuids) {
      removeQuickPlayItem(u);
      selectedItems.value.delete(u);
    }
    currentProject.value.quickPlaySlots = currentProject.value.quickPlaySlots
      .filter((ci: any) => !targets.has(ci.itemUuid));
    if (selectedItem.value && targets.has(selectedItem.value.uuid)) selectedItem.value = null;
    saveProject();
  };

  const pendingDelete = computed(() => deleteRequest.value?.epoch === projectEpoch.value ? deleteRequest.value : null);

  const showDeleteConfirmation = (uuids: string[], context: 'playlist' | 'quickplay', clickedUuid?: string) => {
    // Cue selection stays live while the confirmation is open.
    deleteRequest.value = {
      uuids, context, epoch: projectEpoch.value,
      onlyUuid: uuids.length > 1 ? clickedUuid : undefined,
      name: clickedUuid ? findItemByUuid(clickedUuid)?.displayName ?? '' : '',
    };
    showProjectSettings.value = false;
    workspaceImportPanel.value = 'delete-selection';
  };

  const requestDeleteFromButton = (uuid: string, context: 'playlist' | 'quickplay' = 'playlist'): boolean => {
    const uuids = selectionContext.value === context && selectedItems.value.has(uuid)
      ? [...selectedItems.value] : [uuid];
    if (context === 'quickplay' && uuids.length === 1) return false;
    showDeleteConfirmation(uuids, context, uuid);
    return true;
  };

  const requestDeleteFromKeyboard = (): boolean => {
    const uuids = [...selectedItems.value];
    if (uuids.length === 0) return false;
    const context = selectionContext.value;
    if (uuids.length > 1) showDeleteConfirmation(uuids, context);
    else if (context === 'quickplay') deleteQuickPlays(uuids);
    else removeItem(uuids[0]!);
    return true;
  };

  const cancelDelete = () => {
    deleteRequest.value = null;
    if (workspaceImportPanel.value === 'delete-selection') workspaceImportPanel.value = null;
  };
  const confirmDelete = (only: boolean) => {
    const request = pendingDelete.value;
    cancelDelete();
    if (!request || (only && !request.onlyUuid)) return;
    const uuids = only ? [request.onlyUuid!] : request.uuids;
    if (request.context === 'quickplay') deleteQuickPlays(uuids);
    else for (const uuid of uuids) removeItem(uuid);
  };

  // Find item by UUID
  const findItemByUuid = (uuid: string): PlaylistItem | null => {
    if (!currentProject.value) return null;

    const search = (items: PlaylistItem[]): PlaylistItem | null => {
      for (const item of items) {
        if (item.uuid === uuid) return item;
        if (item.type === 'group') {
          const found = search(item.children);
          if (found) return found;
        }
      }
      return null;
    };

    const found = search(currentProject.value.items);
    if (found) return found;

    const { getQuickPlayItem } = useQuickPlayItems();
    return getQuickPlayItem(uuid);
  };

  // Find item by index
  const findItemByIndex = (index: number[]): PlaylistItem | null => {
    if (!currentProject.value) return null;

    let items: PlaylistItem[] = currentProject.value.items;
    let currentItem: PlaylistItem | null = null;

    for (const idx of index) {
      // QuickPlay-only cues carry sentinel indices ([-1, 0]) — they are not in
      // the playlist tree, so negative (or otherwise unresolvable) indices
      // must miss cleanly instead of reading undefined.
      if (idx < 0 || idx >= items.length) return null;
      currentItem = items[idx];
      if (!currentItem) return null;
      if (currentItem.type === 'group') {
        items = currentItem.children;
      }
    }

    return currentItem;
  };

  // Move item
  const moveItem = (fromIndex: number[], toIndex: number[]) => {
    if (!currentProject.value) return;

    const item = findItemByIndex(fromIndex);
    if (!item) return;

    removeItem(item.uuid);

    if (toIndex.length === 1) {
      currentProject.value.items.splice(toIndex[0], 0, item);
      updateIndices(currentProject.value.items);
    } else {
      const parentIndex = toIndex.slice(0, -1);
      const parent = findItemByIndex(parentIndex);
      if (parent && parent.type === 'group') {
        parent.children.splice(toIndex[toIndex.length - 1], 0, item);
        updateIndices(parent.children, parentIndex);
      }
    }
  };

  // ----------------------------------------------------------------------
  // Local→server sync. Targeted watchers per top-level section, so settings
  // / theme changes don't pay the cost of walking the entire items tree.
  // ----------------------------------------------------------------------
  const toJSON = (v: any): any => v == null ? null : JSON.parse(JSON.stringify(v));
  const stableJson = (v: any): string => JSON.stringify(v ?? null);

  // Serialise items while stripping the `waveform` field (large read-only
  // server blobs that must never be diff'd or pushed back).
  //
  // Uses toRaw() to bypass Vue's reactive proxy before traversing — this
  // avoids triggering Vue's track() getter on every property access, which
  // was the main cause of the multi-second UI freeze when serialising a large
  // project (JSON.stringify on a reactive object calls track() for every
  // property, adding ~1ms per item × 87 items = ~900ms of overhead alone).
  const _deepToRaw = (v: any): any => {
    const r = toRaw(v);
    if (r === null || typeof r !== 'object') return r;
    if (Array.isArray(r)) return r.map(_deepToRaw);
    const out: Record<string, any> = {};
    for (const k of Object.keys(r)) {
      if (k === 'waveform') {
        cacheWaveform(r.uuid, r.waveform);
        continue;
      }
      out[k] = _deepToRaw(r[k]);
    }
    return out;
  };
  const itemsToJSON = _deepToRaw;

  const isQuickPlayWindowMode = import.meta.client
    ? new URLSearchParams(window.location.search).get('quickPlayWindow') === '1'
    : false;
  // The video output window (?videoOutput=1) is a passive render surface: it
  // must never push project mutations, exactly like the detached QuickPlay window.
  const isVideoOutputWindowMode = import.meta.client
    ? new URLSearchParams(window.location.search).get('videoOutput') === '1'
    : false;

  if (import.meta.client && !_syncWatchersInstalled && !isQuickPlayWindowMode && !isVideoOutputWindowMode) {
    _syncWatchersInstalled = true;
    // Per-section debounced sync timers.
    let itemsTimer:    ReturnType<typeof setTimeout> | null = null;
    let quickPlayTimer:     ReturnType<typeof setTimeout> | null = null;
    let themeTimer:    ReturnType<typeof setTimeout> | null = null;
    let settingsTimer: ReturnType<typeof setTimeout> | null = null;
    // Diff baselines per section. Each is a plain (proxy-stripped) snapshot
    // of the section as it last left this client. Reset on hydrate.
    let lastItems:    any = null;
    let lastQuickPlaySlots:     any = null;
    let lastQuickPlayItems: any = null;
    let lastTheme:    any = null;
    let lastSettings: any = null;

    // After hydrate, capture per-section baselines so the per-section
    // watchers don't fire spuriously on the assignment.
    const captureBaselines = () => {
      const p = currentProject.value;
      // Strip waveform peaks from the items baseline — they are large
      // read-only server blobs that must never be included in the diff.
      lastItems    = itemsToJSON(p?.items);
      lastQuickPlaySlots     = toJSON(p?.quickPlaySlots);
      lastQuickPlayItems = itemsToJSON(p?.quickPlayItems);
      lastTheme    = toJSON(p?.theme);
      lastSettings = toJSON((p as any)?.settings);
    };
    watch(isHydrating, (h) => { if (!h) captureBaselines(); });
    // Expose a refresh hook for streamItemPages — after it finishes
    // pushing all pages, the items baseline needs to reflect the
    // *streamed* items, otherwise the next user edit will be diffed
    // against the empty array we started with and re-push the whole
    // playlist as "client adds".
    _refreshItemsBaselineAfterHydrate = captureBaselines;

    const server = () => useLiveplayServer();
    const itemPatchIdentity = createItemPatchMutationIdentity(crypto.randomUUID());

    // ---- Inbound doc_patch handler (multi-client mirror) ----
    // Helper that finds an item anywhere in the items tree.
    const findItemAndParent = (
      uuid: string,
      roots: any[][] = [currentProject.value?.items ?? [], currentProject.value?.quickPlayItems ?? []],
    ): { item: any; parent: any[] | null } | null => {
      const search = (arr: any[], parent: any[] | null): any => {
        for (const it of arr) {
          if (it.uuid === uuid) return { item: it, parent: parent ?? arr };
          if (it.type === 'group' && Array.isArray(it.children)) {
            const r = search(it.children, it.children);
            if (r) return r;
          }
        }
        return null;
      };
      for (const root of roots) {
        const hit = search(root, root);
        if (hit) return hit;
      }
      return null;
    };

    // Full snapshots can repeat old values for fields the operator has since edited locally.
    const mergeServerFields = (local: any, baseline: any, incoming: any) => {
      const merged = { ...local };
      for (const [key, value] of Object.entries(incoming)) {
        const pending = baseline != null && Object.hasOwn(baseline, key)
          && stableJson(local?.[key]) !== stableJson(baseline[key]);
        if (!pending || stableJson(value) !== stableJson(baseline[key])) merged[key] = value;
      }
      return merged;
    };

    // A granular acknowledgement advances only its fields, leaving other local edits pending.
    const acknowledgeDocPatchBaseline = (patch: any) => {
      const roots = [lastItems ?? [], lastQuickPlayItems ?? []];
      switch (patch?.op) {
        case 'item_added': {
          if (!patch.item || findItemAndParent(patch.uuid, roots)) return;
          const target = patch.quickPlayOnly ? (lastQuickPlayItems ??= []) : patch.parentUuid
            ? findItemAndParent(patch.parentUuid, roots)?.item?.children : (lastItems ??= []);
          if (Array.isArray(target)) target.push(itemsToJSON(patch.item));
          if (!patch.quickPlayOnly) updateIndices(lastItems ?? []);
          break;
        }
        case 'item_updated': {
          const hit = findItemAndParent(patch.uuid, roots);
          if (hit) Object.assign(hit.item, itemsToJSON(patch.patch ?? {}));
          break;
        }
        case 'item_removed': {
          const hit = findItemAndParent(patch.uuid, roots);
          if (hit?.parent) hit.parent.splice(hit.parent.indexOf(hit.item), 1);
          lastQuickPlayItems = (lastQuickPlayItems ?? []).filter((item: any) => item.uuid !== patch.uuid);
          updateIndices(lastItems ?? []);
          break;
        }
        case 'items_reordered': {
          const target = patch.parentUuid
            ? findItemAndParent(patch.parentUuid, roots)?.item?.children : lastItems;
          if (!Array.isArray(target)) return;
          const uuids: string[] = Array.isArray(patch.uuids) ? patch.uuids : [];
          const rank = new Map(uuids.map((uuid, i) => [uuid, i]));
          target.sort((a: any, b: any) => (rank.get(a.uuid) ?? uuids.length) - (rank.get(b.uuid) ?? uuids.length));
          updateIndices(lastItems ?? []);
          break;
        }
        case 'quickplay_slot_set':
        case 'quickplay_slot_cleared': {
          if (typeof patch.slot !== 'number' || (patch.op === 'quickplay_slot_set' && !patch.itemUuid)) return;
          lastQuickPlaySlots = (lastQuickPlaySlots ?? []).filter((entry: any) => entry.slot !== patch.slot);
          if (patch.op === 'quickplay_slot_set' && patch.itemUuid)
            lastQuickPlaySlots.push({ slot: patch.slot, itemUuid: patch.itemUuid, index: [-1, patch.slot] });
          break;
        }
        case 'theme_patched':
          if (patch.theme && typeof patch.theme === 'object') lastTheme = { ...lastTheme, ...patch.theme };
          break;
        case 'settings_patched':
          if (patch.settings && typeof patch.settings === 'object') lastSettings = { ...lastSettings, ...patch.settings };
          break;
      }
    };

    const applyDocPatch = (patch: any) => {
      const p = currentProject.value;
      if (!p) return;
      const op = patch?.op;
      if (op === 'items_reordered' && patch.project_session_id &&
          patch.project_session_id !== serverProjectSessionId.value) return;
      // Own acknowledgements already have their sent snapshot in the baseline;
      // applying a delayed echo would overwrite a newer local edit.
      if (op === 'item_updated' && itemPatchIdentity.owns(patch.clientMutationId)) return;
      // Picture writes are not optimistic: accept an early acknowledgement only
      // while its exact original destination/picture is still current.
      if ((op === 'item_updated' || op === 'settings_patched') && picturePatchIdentity.owns(patch.clientMutationId) &&
          !picturePatchGuards.get(patch.clientMutationId)?.()) return;
      try {
        switch (op) {
          case 'media_changed': {
            const session = serverProjectSessionId.value;
            if (patch.project_session_id !== session) break;
            void server().fetchProjectProgress().then((progress: ServerAudioReadiness) => {
              if (currentProject.value === p && serverProjectSessionId.value === session)
                audioLoadingProgress.value = progress;
            }).catch((e: unknown) => console.warn('[useProject] media readiness refresh failed:', e));
            if (!patch.reloaded) break;
            const target = findItemByUuid(patch.item_uuid);
            if (!target || target.type !== 'audio') break;
            delete (target as any).waveform;
            _waveformCache.delete(patch.item_uuid);
            server().invalidateWaveformCache();
            triggerWaveformUpdate();
            void server().requestWaveformGeneration(patch.path, patch.item_uuid, true, patch.file_revision)
              .catch((e: unknown) => console.warn('[useProject] changed-media analysis failed:', e));
            break;
          }
          case 'item_added': {
            if (patch.item?.waveform) patch.item.waveform = markRaw(patch.item.waveform);
            // The item may have arrived without peaks (server strips them, and
            // a reorder is a remove+re-add). Re-attach the cached waveform so a
            // moved/re-synced item doesn't render blank.
            restoreWaveform(patch.item);
            // QuickPlay-only items belong to the QuickPlay store, never the playlist —
            // routing them here keeps the two lists separate (a QuickPlay-only add
            // must not surface as a duplicate playlist row on any client,
            // including the originating one).
            if (patch.quickPlayOnly) {
              const { getQuickPlayItem, addQuickPlayItem } = useQuickPlayItems();
              if (getQuickPlayItem(patch.uuid)) return; // already have it (originating client / dup)
              addQuickPlayItem(patch.item);
              if (!Array.isArray(p.quickPlayItems)) p.quickPlayItems = [];
              if (!p.quickPlayItems.some((i: any) => i.uuid === patch.uuid)) {
                p.quickPlayItems.push(patch.item);
              }
              return;
            }
            // Skip if we already have this uuid (originating client).
            const existing = findItemAndParent(patch.uuid);
            if (existing) return;
            const parentUuid = patch.parentUuid || '';
            if (!parentUuid) {
              p.items.push(patch.item);
              updateIndices(p.items);
            } else {
              const parentHit = findItemAndParent(parentUuid);
              if (parentHit?.item?.type === 'group') {
                parentHit.item.children.push(patch.item);
                updateIndices(parentHit.item.children, parentHit.item.index);
              }
            }
            break;
          }
          case 'item_updated': {
            const hit = findItemAndParent(patch.uuid);
            if (!hit) return;
            // The waveform is client/worker-owned: its peaks are generated
            // locally and deliberately stripped from every sync payload, so
            // the server's echo of an item carries `waveform: null`. Applying
            // that here would wipe the locally-loaded waveform on EVERY
            // property edit (the diff-watcher PATCHes the item → the server
            // broadcasts item_updated right back). Never let a server patch
            // touch the local waveform — keep whatever we already have.
            const incoming = { ...(patch.patch ?? {}) };
            if ('waveform' in incoming) delete incoming.waveform;
            const baseline = findItemAndParent(patch.uuid, [lastItems ?? [], lastQuickPlayItems ?? []])?.item;
            Object.assign(hit.item, mergeServerFields(hit.item, baseline, incoming));
            // Defensive: if this item somehow has no peaks anymore, restore
            // them from the session cache.
            restoreWaveform(hit.item);
            break;
          }
          case 'item_removed': {
            server().invalidateWaveformCache(patch.uuid);
            // Drop any QuickPlay-only copy too (an item removed on another client
            // must also vanish from this client's QuickPlay store / array).
            const { getQuickPlayItem, removeQuickPlayItem } = useQuickPlayItems();
            if (getQuickPlayItem(patch.uuid)) {
              removeQuickPlayItem(patch.uuid);
              if (Array.isArray(p.quickPlayItems)) {
                const ci = p.quickPlayItems.findIndex((x: any) => x.uuid === patch.uuid);
                if (ci >= 0) p.quickPlayItems.splice(ci, 1);
              }
            }
            const hit = findItemAndParent(patch.uuid);
            if (!hit || !hit.parent) return;
            const idx = hit.parent.findIndex((x: any) => x.uuid === patch.uuid);
            if (idx >= 0) hit.parent.splice(idx, 1);
            updateIndices(p.items);
            break;
          }
          case 'items_reordered': {
            const parentUuid = patch.parentUuid || '';
            const uuids: string[] = Array.isArray(patch.uuids) ? patch.uuids : [];
            const target = parentUuid
              ? findItemAndParent(parentUuid)?.item?.children
              : p.items;
            if (!Array.isArray(target)) return;
            const rank = new Map(uuids.map((uuid, i) => [uuid, i]));
            target.sort((a, b) => (rank.get(a.uuid) ?? uuids.length) - (rank.get(b.uuid) ?? uuids.length));
            updateIndices(p.items);
            break;
          }
          case 'quickplay_slot_set': {
            const slot = patch.slot;
            const uuid = patch.itemUuid;
            if (typeof slot !== 'number' || !uuid) return;
            const existing = (p.quickPlaySlots ?? []).findIndex((c: any) => c.slot === slot);
            const next: QuickPlaySlot = { slot, itemUuid: uuid, index: [-1, slot] };
            if (existing >= 0) p.quickPlaySlots[existing] = next;
            else p.quickPlaySlots.push(next);
            break;
          }
          case 'quickplay_slot_cleared': {
            const slot = patch.slot;
            if (typeof slot !== 'number') return;
            p.quickPlaySlots = (p.quickPlaySlots ?? []).filter((c: any) => c.slot !== slot);
            break;
          }
          case 'theme_patched': {
            if (patch.theme && typeof patch.theme === 'object') {
              p.theme = mergeServerFields(p.theme, lastTheme, patch.theme);
            }
            break;
          }
          case 'settings_patched': {
            if (patch.settings && typeof patch.settings === 'object') {
              (p as any).settings = mergeServerFields((p as any).settings, lastSettings, patch.settings);
            }
            break;
          }
          case 'waveform_ready': {
            if (patch.project_session_id && patch.project_session_id !== serverProjectSessionId.value) break;
            const target = findItemByUuid(patch.item_uuid);
            if (target && target.type === 'audio') {
              const duration: number = (patch.duration_ms ?? 0) / 1000;
              // Every source channel, not just the left one (#47).
              const built = buildWaveformFromChannels(patch.channels, duration, patch);
              const peaks: number[] = built?.peaks ?? [];
              if (peaks.length > 0) {
                // Analysis refreshes the display; authored gain and trim stay unchanged.
                const hadWaveform = _waveformCache.has(patch.item_uuid);

                (target as any).waveform = markRaw(built!);
                // Seed the session cache so this waveform survives later
                // server re-syncs that strip it.
                cacheWaveform(patch.item_uuid, (target as any).waveform);

                if (!hadWaveform && duration > 0) {
                  // First waveform for this item this session: initialise duration.
                  (target as any).duration = duration;
                  const baseline = findItemAndParent(patch.item_uuid, [lastItems ?? [], lastQuickPlayItems ?? []])?.item;
                  if (baseline) baseline.duration = duration;
                }

                triggerWaveformUpdate();
              }
            }
            break;
          }
          case 'waveform_failed':
            // Server couldn't decode the file — nothing to do on the client.
            break;
          case 'next_item_set':
            // Handled in useAudioEngine.onDocPatch — server-authoritative.
            break;
          case 'master_gain_changed':
          case 'custom_action_result':
            // Handled in useAudioEngine.onDocPatch.
            break;
          case 'preview_started': {
            applyPreviewState(patch);
            break;
          }
          case 'preview_stopped': {
            applyPreviewState({ ...patch, itemUuid: '', cueId: '' });
            break;
          }
          case 'project_changed': {
            _hydrationRetry.set(() => tryRejoinExistingProject());
            // Local open/create and recovery own their returned header; ignore
            // their echo so one transition cannot hydrate twice.
            if (projectLoad.value || recoveringProject.value) break;
            if (server().showVerification) {
              // A late page from the old session cannot finish this check.
              ++_hydrationRequestRevision;
              break;
            }
            void (async () => {
              try {
                const header = await server().fetchProjectHeader();
                if (!header) return;
                if (currentProject.value && hasUnsavedChanges.value) {
                  // A matching path is not a document revision. Any external
                  // project replacement while dirty requires an explicit choice.
                  projectChanged.value = header.hasOpenProject === true;
                  serverProjectName.value = header.hasOpenProject === true
                    ? (header.name || 'Untitled')
                    : '';
                  sessionLost.value = true;
                  return;
                }

                server().invalidateWaveformCache();
                isHydrating.value = true;
                let opened: ProjectHydrationLoad | false = false;
                try {
                  opened = applyServerHeader(header);
                } finally {
                  await nextTick();
                  isHydrating.value = false;
                }
                if (opened) await streamItemPages(server(), header.itemCount ?? 0, opened);
              } catch (e) {
                console.warn('[useProject] project_changed refetch failed:', e);
              }
            })();
            break;
          }
        }
      } finally {
        acknowledgeDocPatchBaseline(patch);
      }
    };

    server().onDocPatch(applyDocPatch);
    _applyProjectDocPatch = applyDocPatch;

    // Apply the server's connect/reconnect snapshot. Covers preview state;
    // transport + master gain + next-item are handled in useAudioEngine.
    server().onPlaybackSnapshot((snap: any) => {
      const prev = snap?.preview ?? {};
      applyPreviewState({ ...prev, itemUuid: prev.item_uuid, cueId: prev.cue_id }, true);
    });

    // ---- Theme ----
    watch(() => currentProject.value?.theme, () => {
      if (isHydrating.value || !currentProject.value) return;
      if (themeTimer) clearTimeout(themeTimer);
      themeTimer = setTimeout(async () => {
        const next = toJSON(currentProject.value?.theme);
        if (stableJson(next) === stableJson(lastTheme)) return;
        lastTheme = next;
        try { await server().patchTheme(next ?? {}); }
        catch (e) { console.warn('[useProject] patchTheme failed:', e); }
      }, 250);
    }, { deep: true });

    // ---- Settings ----
    watch(() => (currentProject.value as any)?.settings, () => {
      if (isHydrating.value || !currentProject.value) return;
      if (settingsTimer) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(async () => {
        const next = toJSON((currentProject.value as any)?.settings);
        if (stableJson(next) === stableJson(lastSettings)) return;
        const patch = { ...next };
        // An unrelated setting must not resend an older assigned picture.
        if (['videoStandbyCard', 'videoStandbyImage'].every(key => stableJson(next?.[key]) === stableJson(lastSettings?.[key]))) {
          delete patch.videoStandbyCard;
          delete patch.videoStandbyImage;
        }
        lastSettings = next;
        try { await server().patchSettings(patch); }
        catch (e) { console.warn('[useProject] patchSettings failed:', e); }
      }, 250);
    }, { deep: true });

    // ---- QuickPlay slot bindings ----
    watch(() => currentProject.value?.quickPlaySlots, () => {
      if (isHydrating.value || !currentProject.value) return;
      if (quickPlayTimer) clearTimeout(quickPlayTimer);
      quickPlayTimer = setTimeout(async () => {
        const next = toJSON(currentProject.value?.quickPlaySlots) ?? [];
        if (stableJson(next) === stableJson(lastQuickPlaySlots)) return;
        const prev = lastQuickPlaySlots ?? [];
        lastQuickPlaySlots = next;
        const quickPlaySlotsByPrev = new Map<number, string>();
        const quickPlaySlotsByCurr = new Map<number, string>();
        for (const c of prev)  if (typeof c?.slot === 'number') quickPlaySlotsByPrev.set(c.slot, c.itemUuid ?? '');
        for (const c of next)  if (typeof c?.slot === 'number') quickPlaySlotsByCurr.set(c.slot, c.itemUuid ?? '');
        for (const [slot] of quickPlaySlotsByPrev) {
          if (!quickPlaySlotsByCurr.has(slot)) { try { await server().clearQuickPlaySlot(slot); } catch {} }
        }
        for (const [slot, uuid] of quickPlaySlotsByCurr) {
          if (quickPlaySlotsByPrev.get(slot) !== uuid) { try { await server().setQuickPlaySlot(slot, uuid); } catch {} }
        }
      }, 250);
    }, { deep: true });

    // ---- Items + QuickPlay-only items (structural / per-item property changes) ----
    // The watcher only fires when the items array or QuickPlay-only items array
    // actually changes. We diff against `lastItems`/`lastQuickPlayItems` to push
    // a minimal set of add/update/remove calls.
    //
    // CRUCIAL PERF NOTE: `{ deep: true }` makes Vue traverse the entire
    // items tree to maintain reactivity tracking. During streamItemPages
    // we push pages of 100 items each — re-running deep-tracking on each
    // push is O(n²) on the cumulative item count and is what makes the
    // UI hang for a few seconds on large projects. We solve that by NOT
    // installing the watcher up front: `installItemsWatcher` is called
    // from `refreshItemsBaselineAfterHydrate` (the hook fired after
    // streamItemPages finishes), and torn down in closeProject.
    // Keep item PATCHes strictly ordered. A save waits on this same chain so
    // an older PATCH can never land after a newer full-document save.
    let itemsSyncTail: Promise<void> = Promise.resolve();
    const queueItemsDiff = (): Promise<void> => {
      const run = itemsSyncTail.then(() => syncItemsDiff());
      itemsSyncTail = run.catch(() => {});
      return run;
    };
    const scheduleItemsDiff = () => {
      if (isHydrating.value || _suppressItemSyncCount.value > 0 || !currentProject.value) return;
      if (itemsTimer) clearTimeout(itemsTimer);
      itemsTimer = setTimeout(() => {
        itemsTimer = null;
        queueItemsDiff().catch(e =>
          console.warn('[useProject] items diff failed:', e)
        );
      }, 300);
    };

    let stopItemsWatcher:    null | (() => void) = null;
    let stopQuickPlayItemsWatcher: null | (() => void) = null;
    const installItemsWatcher = () => {
      if (stopItemsWatcher && stopQuickPlayItemsWatcher) return;
      stopItemsWatcher    = watch(() => currentProject.value?.items,
                                  scheduleItemsDiff, { deep: true });
      stopQuickPlayItemsWatcher = watch(() => currentProject.value?.quickPlayItems,
                                  scheduleItemsDiff, { deep: true });
    };
    const uninstallItemsWatcher = () => {
      if (stopItemsWatcher)    { try { stopItemsWatcher(); }    catch {} stopItemsWatcher    = null; }
      if (stopQuickPlayItemsWatcher) { try { stopQuickPlayItemsWatcher(); } catch {} stopQuickPlayItemsWatcher = null; }
    };
    _installItemsWatcherFn   = installItemsWatcher;
    _uninstallItemsWatcherFn = uninstallItemsWatcher;

    const flatten = (items: any[] | null | undefined,
                     quickPlayOnly: any[] | null | undefined) => {
      const m = new Map<string, { item: any; parentUuid: string; quickPlayOnly: boolean }>();
      const walk = (arr: any[] | null | undefined, parentUuid: string, isQuickPlayOnly: boolean) => {
        if (!Array.isArray(arr)) return;
        for (const it of arr) {
          if (!it || typeof it !== 'object') continue;
          const u = it.uuid;
          if (!u) continue;
          m.set(u, { item: it, parentUuid, quickPlayOnly: isQuickPlayOnly });
          if (it.type === 'group' && Array.isArray(it.children)) walk(it.children, u, isQuickPlayOnly);
        }
      };
      walk(items, '', false);
      walk(quickPlayOnly, '', true);
      return m;
    };

    async function syncItemsDiff() {
      const srv = server();
      if (!srv.connected) return;
      const p = currentProject.value;
      if (!p) return;
      const path = projectFilePathRef.value;
      const epoch = projectEpoch.value;
      const endpoint = srv.serverUrl;
      const token = srv.effectiveAccessToken;
      const isCurrent = () => srv.connected && srv.serverUrl === endpoint && srv.effectiveAccessToken === token
        && !sessionLost.value && !recoveringProject.value && projectHydrationStatus.value === 'ready'
        && isCurrentSaveIdentity(p, path, epoch, currentProject.value, projectFilePathRef.value, projectEpoch.value);
      if (!isCurrent()) return;
      const nextItems    = itemsToJSON(p.items)         ?? [];
      const nextQuickPlayItems = itemsToJSON(p.quickPlayItems) ?? [];

      const items_changed    = stableJson(nextItems)    !== stableJson(lastItems);
      const quickplay_items_changed = stableJson(nextQuickPlayItems) !== stableJson(lastQuickPlayItems);
      if (!items_changed && !quickplay_items_changed) return;

      const prev = flatten(lastItems, lastQuickPlayItems);
      const curr = flatten(nextItems, nextQuickPlayItems);

      // Rotate baselines BEFORE awaiting any API calls so a subsequent
      // watcher fire while we're mid-sync sees the new baseline.
      lastItems    = nextItems;
      lastQuickPlayItems = nextQuickPlayItems;

      // 1. Cross-parent moves: same uuid but its location changed — either a
      //    new parent group, or a transition between the playlist and the
      //    QuickPlay-only list. Must remove-then-add so the server re-files it in
      //    the right array/parent. (updateProjectItem only patches content.)
      for (const [uuid, { item, parentUuid, quickPlayOnly }] of curr) {
        const before = prev.get(uuid);
        if (!before) continue;
        if (before.parentUuid === parentUuid && before.quickPlayOnly === quickPlayOnly) continue;
        if (!isCurrent()) return;
        try { await srv.removeProjectItem(uuid); } catch {}
        if (!isCurrent()) return;
        try { await srv.addProjectItem(item, parentUuid, quickPlayOnly); } catch {}
      }

      // 2. Removes: items present in prev but gone from curr.
      for (const [uuid] of prev) {
        if (!curr.has(uuid)) {
          if (!isCurrent()) return;
          try { await srv.removeProjectItem(uuid); } catch {}
        }
      }

      // 3. Adds: items in curr that weren't in prev (and aren't cross-parent moves).
      for (const [uuid, { item, parentUuid, quickPlayOnly }] of curr) {
        if (prev.has(uuid)) continue;
        if (!isCurrent()) return;
        try { await srv.addProjectItem(item, parentUuid, quickPlayOnly); } catch {}
      }

      // 4. Updates: items whose content changed (not cross-parent, not new).
      //
      // A group's own JSON embeds its full `children` array, so ANY child
      // property edit (e.g. a trim point) also changes the group's serialized
      // JSON — which would otherwise queue a *second*, redundant PATCH for the
      // group here, carrying a full snapshot of every child. The server's
      // update_item does a blind per-key merge (`it[k] = v`), so if that
      // group-level patch is built from a snapshot older than the child's own
      // more specific patch, it can silently revert the child to the stale
      // value embedded in the group's snapshot under rapid edits or concurrent
      // client activity. Each child is already synced through its own UUID
      // entry, so a group patch must never carry embedded children.
      const withoutChildren = (it: any) =>
        it && it.type === 'group' ? { ...it, children: undefined } : it;
      for (const [uuid, { item, parentUuid, quickPlayOnly }] of curr) {
        const before = prev.get(uuid);
        if (!before) continue;
        if (before.parentUuid !== parentUuid || before.quickPlayOnly !== quickPlayOnly) continue; // handled in step 1
        const beforeCompare = withoutChildren(before.item);
        const nowCompare    = withoutChildren(item);
        if (stableJson(beforeCompare) === stableJson(nowCompare)) continue;
        if (!isCurrent()) return;
        const clientMutationId = itemPatchIdentity.next();
        try {
          const patch = { ...nowCompare };
          // Keep an unrelated cue edit from resending an older assigned picture.
          if (['card', 'imagePath'].every(key => stableJson(nowCompare[key]) === stableJson(beforeCompare[key]))) {
            delete patch.card;
            delete patch.imagePath;
          }
          await srv.updateProjectItem(uuid, patch, clientMutationId);
        } catch {}
      }

      // 5. Reorder: for each parent level, if the item order changed call
      //    reorderProjectItems so other clients see the correct list order.
      //    The JavaScript Map preserves insertion order (= walk/array order),
      //    so [...map.entries()] gives items in their array position order.
      //    QuickPlay-only items are addressed by slot, not list order, and the
      //    server reorder endpoint only touches the playlist — so exclude them
      //    here (they share parentUuid '' with playlist roots but must not be
      //    folded into the playlist's order).
      const parentUuidsInCurr = new Set<string>();
      for (const [, { parentUuid, quickPlayOnly }] of curr) {
        if (!quickPlayOnly) parentUuidsInCurr.add(parentUuid);
      }

      for (const parentUuid of parentUuidsInCurr) {
        const prevOrder = [...prev.entries()]
          .filter(([, v]) => !v.quickPlayOnly && v.parentUuid === parentUuid)
          .map(([u]) => u);
        const currOrder = [...curr.entries()]
          .filter(([, v]) => !v.quickPlayOnly && v.parentUuid === parentUuid)
          .map(([u]) => u);

        // Restrict comparison to items that exist in both snapshots so that
        // add/remove operations (already handled above) don't falsely look
        // like a reorder.
        const prevCommon = prevOrder.filter(u => curr.has(u));
        const currCommon = currOrder.filter(u => prev.has(u));

        if (stableJson(prevCommon) !== stableJson(currCommon)) {
          // Send the full current order for this parent (server ignores unknown uuids).
          if (!isCurrent()) return;
          try { await srv.reorderProjectItems(currOrder, parentUuid); } catch {}
        }
      }
    }
    _syncItemsDiffFn = queueItemsDiff;

    // ---- Fallback for keys without granular endpoints ----
    // Only fires when one of the specific "no-endpoint-yet" fields changes
    // (hotkey bindings, project name). Critically does NOT fire on items
    // / settings / theme — those have targeted watchers above.
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    watch([
      () => (currentProject.value as any)?.quickPlaySlotKeys,
      () => (currentProject.value as any)?.playbackKeys,
      () => currentProject.value?.name,
    ], () => {
      if (isHydrating.value || !currentProject.value) return;
      const project = currentProject.value;
      const path = projectFilePathRef.value;
      const epoch = projectEpoch.value;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(async () => {
        if (!await _projectHydration.wait(project) || !isCurrentSaveIdentity(
          project, path, epoch, currentProject.value, projectFilePathRef.value, projectEpoch.value,
        )) return;
        try { await server().replaceProjectDocument(toJSON(project)); }
        catch (e) { console.warn('[useProject] fallback PUT failed:', e); }
      }, 800);
    }, { deep: true });
  }

  const saveRepairedProject = async () => {
    const notice = projectRepair.value;
    const server = useLiveplayServer();
    if (!notice || notice.saving || server.cueStartsBlocked) return;
    notice.saving = true;
    notice.failed = false;
    try {
      notice.failed = !await saveProject({ force: true });
    } catch (error) {
      console.error('Error saving repaired show:', error);
      notice.failed = true;
    } finally {
      notice.saving = false;
    }
  };

  // Guard an action that can discard current project state (New / Open /
  // Close / update install). Resolves true when there are no pending edits.
  // When edits are pending it opens the unsaved-changes panel and acts on the
  // choice: "save" force-saves first, "discard" proceeds without saving,
  // "cancel" aborts. This also catches an autosave failure, which marks the
  // project dirty even when autosave is on.
  const confirmUnsavedChanges = (reason: 'project' | 'quit' = 'project'): Promise<boolean> => {
    if (_unsavedPromiseResolve) {
      unsavedDialogBlocked.value = true;
      return Promise.resolve(false);
    }
    if (!hasUnsavedChanges.value) return Promise.resolve(true);
    const project = currentProject.value;
    return new Promise<boolean>((resolve) => {
      _unsavedPromiseResolve = async (choice) => {
        if (!unsavedDialogVisible.value) return;
        unsavedDialogVisible.value = false;
        try {
          if (choice === 'cancel' || currentProject.value !== project) return resolve(false);
          if (choice === 'save') {
            const saved = await saveProject({ force: true });
            if (!saved) return resolve(false);
          }
          resolve(currentProject.value === project);
        } catch (error) {
          console.error('[useProject] save before leaving failed:', error);
          resolve(false);
        } finally {
          _unsavedPromiseResolve = null;
          unsavedDialogBlocked.value = false;
        }
      };
      unsavedDialogReason.value = reason;
      unsavedDialogVisible.value = true;
    });
  };
  const unsavedSave    = () => _unsavedPromiseResolve?.('save');
  const unsavedDiscard = () => _unsavedPromiseResolve?.('discard');
  const unsavedCancel  = () => _unsavedPromiseResolve?.('cancel');

  // Drag-batch helpers — defined at composable scope so they're always
  // accessible from the return object regardless of the init-block latch.
  const beginItemBatch = () => { _suppressItemSyncCount.value++; };
  // The queued diff snapshots and advances only the state it actually sends.
  // Do not recapture after awaiting it: another edit can happen while a PATCH
  // is in flight, and resnapshotting then would mark that newer value as synced
  // without sending its granular update.
  const endItemBatch = async (): Promise<void> => {
    _suppressItemSyncCount.value = 0;
    try {
      await _syncItemsDiffFn();
    } catch (error) {
      console.warn('[useProject] endItemBatch sync failed:', error);
    }
  };

  const shuffleItems = async (group: GroupItem | undefined, warn: (status: string) => void) => {
    const project = currentProject.value;
    const srv = useLiveplayServer();
    const session = serverProjectSessionId.value;
    const epoch = projectEpoch.value;
    const url = srv.serverUrl;
    const items = group ? group.children : project?.items;
    if (!items || !session || items.length < 2 || shufflePending.value ||
        projectHydrationStatus.value !== 'ready' || srv.cueStartsBlocked || !srv.connected) return;
    const before = items.map(item => item.uuid);
    const current = () => project === currentProject.value && session === serverProjectSessionId.value &&
      epoch === projectEpoch.value && url === srv.serverUrl && !srv.cueStartsBlocked && srv.connected;
    shufflePending.value = true;
    try {
      await _syncItemsDiffFn();
      if (!current()) return;
      const parentUuid = group?.uuid ?? '';
      const result = await srv.shuffleProjectItems(before, parentUuid, session);
      if (!current()) return;
      if (result.status !== 'ok') {
        warn(result.status);
        return;
      }
      // The REST acknowledgement also covers a delayed or lost broadcast.
      // Avoid replaying a stale acknowledgement over a newer edit.
      const local = group ? (findItemByUuid(parentUuid) as GroupItem | null)?.children : project?.items;
      if (local?.length === before.length && local.every((item, i) => item.uuid === before[i])) {
        _applyProjectDocPatch({ op: 'items_reordered', parentUuid, uuids: result.uuids, project_session_id: session });
      }
      if (!await saveProject() && current() && hasUnsavedChanges.value) warn('saveFailed');
    } catch (error) {
      console.warn('Shuffle confirmation failed:', error);
      if (current()) warn('failed');
    } finally {
      shufflePending.value = false;
    }
  };

  const setMusicContinuity = async (
    group: GroupItem | undefined, patch: { keepMusicGoing?: boolean; backupMusicGroup?: string | null },
    warn: (status: string) => void,
  ) => {
    const project = currentProject.value;
    const scope = group?.uuid ?? '';
    const srv = useLiveplayServer();
    const session = serverProjectSessionId.value;
    if (!project || !session || projectHydrationStatus.value !== 'ready' ||
        !srv.connected || srv.cueStartsBlocked || musicContinuityPending.value.has(scope)) return;
    const epoch = projectEpoch.value;
    const url = srv.serverUrl;
    const current = () => project === currentProject.value && session === srv.projectSessionId &&
      epoch === projectEpoch.value && url === srv.serverUrl;
    musicContinuityPending.value.add(scope);
    try {
      // Flush authored edits before sending the live toggle.
      await _syncItemsDiffFn();
      if (!current() || srv.cueStartsBlocked) return;
      if (group) {
        const previous = findItemByUuid(scope) as GroupItem | null;
        if (!previous || previous.type !== 'group') return;
        const fields = ['keepMusicGoing', 'backupMusicGroup'] as const;
        const before = fields.map(key => previous[key]);
        await srv.updateProjectItem(scope, patch, '', session);
        if (!current()) return;
        const local = findItemByUuid(scope) as GroupItem | null;
        if (local?.type === 'group' && fields.every((key, i) => local[key] === before[i]))
          _applyProjectDocPatch({ op: 'item_updated', uuid: scope, patch });
      } else {
        const before = project.settings;
        await srv.patchSettings(patch, session);
        if (!current()) return;
        if (project.settings === before)
          _applyProjectDocPatch({ op: 'settings_patched', settings: patch });
      }
      const save = saveProject();
      const revision = saveRevision.value;
      void save.then(saved => {
        if (!saved && current() && revision === saveRevision.value && hasUnsavedChanges.value) warn('saveFailed');
      }).catch(() => { if (current()) warn('saveFailed'); });
    } catch (error) {
      console.warn('Keep Music Going confirmation failed:', error);
      if (current()) warn('failed');
    } finally {
      musicContinuityPending.value.delete(scope);
    }
  };

    // Confirm the server write through the existing document-patch reducer. This
    // updates synchronization baselines too, rather than sending a second PATCH
    // from a direct local assignment after the acknowledgement.
    const commitCardPicture = async (
      context: import('./useCardAssignments').CardAssignmentContext,
      card: import('~/types/card').CardDocument | null,
      clearImage: boolean,
      syncItems = true,
    ) => {
      const project = currentProject.value;
      const srv = useLiveplayServer();
      const current = () => !!project && project === currentProject.value &&
        projectEpoch.value === context.epoch && srv.projectSessionId === context.session &&
        srv.serverUrl === context.url && projectHydrationStatus.value === 'ready' && srv.connected && !srv.cueStartsBlocked;
      const item = () => {
        if (context.destination === 'playlist') return null;
        const group = context.destination.startsWith('group:');
        const standalone = context.destination.startsWith('card-item:');
        if (!group && !standalone && !context.destination.startsWith('cue:')) throw new Error('Unknown card destination.');
        const uuid = context.destination.slice(context.destination.indexOf(':') + 1);
        const target = findItemByUuid(uuid);
        const expectedType = group ? 'group' : standalone ? 'card' : 'audio';
        if (!target || target.type !== expectedType) throw new Error('This card destination is no longer in the show.');
        return target as AudioItem | GroupItem | import('~/types/project').CardItem;
      };
      const picture = () => {
        const target = item();
        return target ? { card: target.card ?? null, image: 'imagePath' in target ? target.imagePath || '' : '' }
          : { card: project!.settings.videoStandbyCard ?? null, image: project!.settings.videoStandbyImage || '' };
      };
      if (!current()) throw new Error('The show connection changed. Reopen this destination.');
      if (syncItems) await _syncItemsDiffFn();
      if (!current() || cardPictureKey(picture()) !== context.baseline) throw new Error('The assigned picture changed. Reopen this destination before replacing it.');
      const before = picture();
      const replacingImage = !!card || clearImage;
      const next = { card, image: replacingImage ? '' : before.image };
      const expected = cardPictureKey(next);
      const target = item();
      const patch = target ? { card, ...(replacingImage && target.type !== 'card' ? { imagePath: '' } : {}) }
        : { videoStandbyCard: card, ...(replacingImage ? { videoStandbyImage: null } : {}) };
      if (target?.type === 'card') {
        if (!card) throw new Error('Delete the playlist card item instead of clearing its card.');
        target.card = JSON.parse(JSON.stringify(card));
        target.displayName = card.name;
        if (cardPictureKey(picture()) !== expected) throw new Error('The playlist card could not be updated. Reopen it and try again.');
        return;
      }
      const mutationId = picturePatchIdentity.next();
      picturePatchGuards.set(mutationId, () => {
        try { return current() && cardPictureKey(picture()) === context.baseline; }
        catch { return false; }
      });
      try {
        await srv.replaceProjectPicture(context.destination, before, next, context.session, mutationId);
      } finally {
        picturePatchGuards.delete(mutationId);
      }
      if (!current()) throw new Error('The show changed while assigning the card.');
      const after = cardPictureKey(picture());
      if (after !== context.baseline && after !== expected) throw new Error('The assigned picture changed during the write. The newer picture was left alone.');
      if (after !== expected) _applyProjectDocPatch(target
        ? { op: 'item_updated', uuid: target.uuid, patch, project_session_id: context.session }
        : { op: 'settings_patched', settings: patch, project_session_id: context.session });
      if (cardPictureKey(picture()) !== expected) throw new Error('The card assignment could not be confirmed. Reopen this destination.');
    };

  return {
    currentProject,
    selectedItem,
    selectedItems,
    propertiesPanelOpen,
    workspaceImportPanel,
    quickPlayEditor,
    activeCues,
    waveformUpdateKey,
    triggerWaveformUpdate,
    toggleItemSelection,
    openItemProperties,
    selectAllItems,
    duplicateItems,
    copyItemsToClipboard,
    pasteItemsFromClipboard,
    getSelectedItems,
    getAllItemsFlat,
    resolveProjectPath,
    createNewProject,
    openProject,
    tryRejoinExistingProject,
    resumeProjectOnServer,
    saveProject,
    toggleCueLoop,
    projectHydrationStatus,
    projectHydrationError,
    retryProjectHydration,
    projectSyncIdentity,
    hasUnsavedChanges,
    saveRevision,
    saveFailed,
    autoSaveEnabled,
    indexDisplayStart,
    formatItemIndex,
    parseItemIndexInput,
    setAutoSave,
    closeProject,
    addItem,
    removeItem,
    findItemByUuid,
    findItemByIndex,
    moveItem,
    updateIndices,
    projectFilePath: projectFilePathRef,
    projectEpoch,
    projectLoad,
    audioLoadingProgress,
    previewItemUuid,
    previewStartingUuid,
    previewCueId,
    startPreview,
    stopPreview,
    projectRepair,
    saveRepairedProject,
    unsavedDialogVisible,
    unsavedDialogReason,
    unsavedDialogBlocked,
    confirmUnsavedChanges,
    unsavedSave,
    unsavedDiscard,
    unsavedCancel,
    selectionContext,
    deleteQuickPlays,
    requestDeleteFromButton,
    requestDeleteFromKeyboard,
    pendingDelete,
    confirmDelete,
    cancelDelete,
    beginItemBatch,
    endItemBatch,
    shuffleItems,
    shufflePending,
    setMusicContinuity,
    commitCardPicture,
    musicContinuityPending,
  };
};
