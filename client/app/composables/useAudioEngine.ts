// =====================================================================
// useAudioEngine.ts
// ---------------------------------------------------------------------
// Thin projection of the server's playback state. Nothing in here owns
// transport, ducking, fades, end-behaviour, group sequencing or
// custom-action scheduling — that all lives in the C++ ProjectState +
// AudioEngine + sequencer. The composable's only job is:
//
//   1. Translate component-level intents (playCue / stopCue / seekCue /
//      pauseCue / setMasterGain / setNextItem / ...) into WS or REST
//      calls.
//   2. Maintain a *reactive view* of what the server is doing:
//        - `activeCues`    : Map<itemUuid, ActiveCueView>
//        - `activeGroups`  : Map<groupUuid, ActiveGroupView>     (derived)
//        - `masterOutputLevel`, `masterPeakLevel`  (read from server meters)
//        - `masterGainDb`              (server-authoritative)
//        - `nextItemOverrideUuid`      (server-authoritative)
//        - `autoNextItemUuid`          (derived from project doc)
//
// Every field is updated from one of:
//   * `cue_state` WS edges (Stopped/Playing/FadingIn/FadingOut/Paused)
//   * `playback_snapshot` WS message on (re)connect
//   * `meters` WS broadcast (playhead per active cue, master levels)
//   * `doc_patch` ops broadcast from REST mutators (next_item_set,
//     master_gain_changed, preview_started/stopped)
//
// Component compatibility: the public surface (function names + the
// shape of activeCues / activeGroups entries) matches the legacy
// composable so existing components don't need changes.
// =====================================================================
import { computeActiveGroups } from '../utils/groupProgress';
import type { AudioItem, GroupItem, PlaylistItem, CardItem } from '~/types/project';
import { runExclusivePendingAction, runPendingAction } from '~/utils/acknowledgedAction';
import { quickPlayFollowsUpNext, type CueFollowOverride } from '~/utils/quickPlays';
import { useStandaloneCard } from './useStandaloneCard';
import { useManualPlaylistPlayback } from './useManualPlaylistPlayback';
import { followingPlaylistMedia } from '~/utils/playlistMedia';

// ---------------------------------------------------------------------
// Shapes consumed by Vue components.
// ---------------------------------------------------------------------
export interface ActiveCueView {
  uuid: string;
  displayName: string;
  duration: number;       // trimmed (outPoint - inPoint)
  currentTime: number;    // playhead relative to inPoint
  playheadSeconds?: number; // absolute playhead in the file (independent of inPoint)
  isPaused: boolean;
  sampleOver?: boolean;
  color?: string;
  inPoint?: number;
  outPoint?: number;
  serverCueId?: string | null;
  triggerSeq?: number;    // the engine's start order; a restart raises it
}

export interface ActiveGroupView {
  uuid: string;
  displayName: string;
  totalDuration: number;
  currentTime: number;
}

// Server's TransportState enum (mirrors C++).
const TRANSPORT_STOPPED   = 0;
const TRANSPORT_PAUSED    = 4;

// Renderer-scoped guard for the WebSocket subscriptions below. Module scope,
// not per-call: the whole point is that repeated useAudioEngine() calls reuse
// one set of subscribers instead of stacking new ones. See the block it guards.
let _wsWired = false;

// jump-cue resolves authored targets client-side because it stops immediately.
// cue-to-continue is different: the server owns its single-use runtime target and
// disables only the active playback instance's loop, never the project document.
// Authored target precedence remains goto-item, then goto-index, then the
// structural next sibling.
export const resolveLoopContinuationTarget = (
  item: AudioItem
): { action: 'next' | 'goto-item' | 'goto-index'; targetUuid?: string; targetIndex?: number[] } => {
  const { targetUuid, targetIndex } = item.endBehavior;
  if (targetUuid) return { action: 'goto-item', targetUuid };
  if (targetIndex) return { action: 'goto-index', targetIndex };
  return { action: 'next' };
};

export const useAudioEngine = () => {
  const { currentProject, findItemByUuid, findItemByIndex, getAllItemsFlat } = useProject();
  const { quickPlayItems } = useQuickPlayItems();
  const server = useLiveplayServer();
  const { showHeaderWarning } = useHeaderWarnings();
  const { t } = useLocalization();

  // ---- Reactive state ------------------------------------------------
  const cardStopRequests = new Set<string>();
  const activeCues   = useState<Map<string, ActiveCueView>>('activeCues',  () => new Map());
  const activeGroups = useState<Map<string, ActiveGroupView>>('activeGroups', () => new Map());
  // Server-owned Cue to Continue state per playing item, mirrored from
  // cue_follow_set patches so every window shows the same toggle.
  const cueFollowOverrides = useState<Map<string, CueFollowOverride>>('cueFollowOverrides', () => new Map());

  // Master meter values read straight off the server's master_channels
  // broadcast (the engine's real master meter). Combines L+R so the
  // existing master-level UI doesn't need a stereo split.
  const masterOutputLevel = useState<number>('masterOutputLevel', () => -60);
  const masterPeakLevel   = useState<number>('masterPeakLevel',   () => -60);

  // Server-authoritative master gain. setMasterGain pushes via REST;
  // the master_gain_changed doc_patch reflects it back to every client.
  const masterGainDb = useState<number>('masterGainDb', () => 0);

  // Server-authoritative "Up Next" override. setNextItem writes via WS,
  // server fans out as next_item_set doc_patch. All auto-cue arming decisions
  // (#28: advance-on-stop, first-item-on-open, end-of-list wrap) now live on
  // the authoritative server (ProjectState::arm_next_after_stop /
  // arm_first_item_on_open) so every connected client mirrors one decision
  // instead of each computing its own. The client only reflects this value.
  const nextItemOverrideUuid = useState<string | null>('nextItemOverrideUuid', () => null);
  const setNextItemPending = useState<boolean>('setNextItemPending', () => false);

  // ---- Helpers -------------------------------------------------------
  const findItemByServerCueId = (cueId: string): AudioItem | null => {
    if (!currentProject.value || !cueId) return null;
    const walk = (arr: PlaylistItem[]): AudioItem | null => {
      for (const it of arr) {
        if (it.type === 'audio' && (it as any).cueId === cueId) return it as AudioItem;
        if (it.type === 'group') {
          const hit = walk((it as GroupItem).children);
          if (hit) return hit;
        }
      }
      return null;
    };
    const fromPlaylist = walk(currentProject.value.items);
    if (fromPlaylist) return fromPlaylist;
    // QuickPlay-only items live outside the main playlist tree but are still
    // valid playback targets — the server annotates them with cueId in
    // header_document() too. Without this branch their cue_state events
    // had nowhere to land and the UI never showed them as playing.
    for (const it of quickPlayItems.value.values()) {
      if (it && (it as any).cueId === cueId) return it as AudioItem;
    }
    return null;
  };

  function containsPlaylistUuid(item: PlaylistItem, uuid: string): boolean {
    return item.uuid === uuid || (item.type === 'group' && item.children.some(child => containsPlaylistUuid(child, uuid)));
  }

  // Build the trimmed (in→out) duration for an audio item.
  const trimmedDuration = (item: AudioItem): number => {
    const inP  = item.inPoint  || 0;
    const outP = item.outPoint || item.duration || 0;
    return Math.max(0, outP - inP);
  };

  // Insert / update an activeCue from a server signal. Idempotent.
  const upsertActiveCue = (item: AudioItem | CardItem, transport: number,
                           playheadSeconds: number, cueId: string | null, triggerSeq?: number) => {
    const inPoint = item.type === 'audio' ? item.inPoint || 0 : 0;
    const duration = item.type === 'card' ? (item.card.timers[0]?.durationSeconds ?? 0) : trimmedDuration(item);
    const existing = activeCues.value.get(item.uuid);
    // A restarted cue is the newest start: move it to the end of the order
    // the header and playlist follow ("the cue that started last").
    const restarted = !!existing && typeof triggerSeq === 'number' &&
      typeof existing.triggerSeq === 'number' && triggerSeq > existing.triggerSeq;
    const view: ActiveCueView = existing ? { ...existing } : {
      uuid: item.uuid,
      displayName: item.displayName,
      duration,
      currentTime: 0,
      isPaused: false,
      color: item.color,
      inPoint,
      outPoint: item.type === 'audio' ? item.outPoint : duration,
      serverCueId: cueId,
    };
    view.displayName = item.displayName;
    view.duration    = duration;
    view.color       = item.color;
    view.inPoint     = inPoint;
    view.outPoint    = item.type === 'audio' ? item.outPoint : duration;
    if (restarted || (cueId && existing?.serverCueId !== cueId)) view.sampleOver = false;
    if (cueId) view.serverCueId = cueId;
    view.currentTime = Math.max(0, Math.min(view.duration, playheadSeconds - inPoint));
    view.playheadSeconds = playheadSeconds;
    view.isPaused    = (transport === TRANSPORT_PAUSED);
    if (typeof triggerSeq === 'number') view.triggerSeq = triggerSeq;
    if (restarted) activeCues.value.delete(item.uuid);
    // Map mutation: explicit set keeps reactivity in a Map<>.
    activeCues.value.set(item.uuid, view);
  };

  const removeActiveCue = (uuid: string) => {
    activeCues.value.delete(uuid);
    // The override belongs to the pass that just ended.
    cueFollowOverrides.value.delete(uuid);
  };

  // Server-owned cue-to-continue affects only the currently playing instance.
  // The authored endBehavior remains untouched in the client and on disk.
  // A looping playlist cue arms once. A QuickPlay toggles: the same control
  // cancels the follow again for the pass that is playing.
  const queueLoopContinuation = (item: AudioItem): Promise<boolean> => {
    if (!item?.uuid) return Promise.resolve(false);
    return runPendingAction(
      'transport:continue:' + item.uuid,
      async () => {
        if (!item.quickPlay) return server.cueToContinue(item.uuid);
        if (setNextItemPending.value) return false;
        const follow = !quickPlayFollowsUpNext(item, cueFollowOverrides.value.get(item.uuid));
        const accepted = await server.cueToContinue(item.uuid, follow);
        if (accepted) {
          showHeaderWarning(t(follow ? 'quickPlays.followPlayNextArmed' : 'quickPlays.followPlayNextCancelled'));
        }
        return accepted;
      },
    );
  };

  // jump-cue stops immediately and starts the authored continuation target.
  const jumpCue = (item: AudioItem): Promise<boolean> => runPendingAction(
    'transport:jump:' + item.uuid,
    async () => {
      const advanceTarget = resolveLoopContinuationTarget(item);
      let nextItem: PlaylistItem | null = null;
      if (advanceTarget.action === 'goto-item' && advanceTarget.targetUuid) {
        nextItem = findItemByUuid(advanceTarget.targetUuid);
      } else if (advanceTarget.action === 'goto-index' && advanceTarget.targetIndex) {
        nextItem = findItemByIndex(advanceTarget.targetIndex);
      } else {
        const nextIndex = [...item.index];
        nextIndex[nextIndex.length - 1]++;
        nextItem = findItemByIndex(nextIndex);
      }
      if (!(await stopCue(item.uuid)) || !nextItem) return false;
      return nextItem.type === 'audio'
        ? playCue(nextItem as AudioItem)
        : nextItem.type === 'card'
          ? useManualPlaylistPlayback().showPlaylistCard(nextItem)
          : triggerGroup(nextItem);
    },
  );

  // Note: the auto-cue "Up Next" arming that used to live here (advance on
  // stop, first-item on open, end-of-list wrap) is now owned entirely by the
  // server so multiple clients share one authoritative decision. The client
  // only reflects `nextItemOverrideUuid` (pushed via next_item_set / snapshot)
  // and the deterministic `autoNextItemUuid` display below.

  // ---- activeGroups projection --------------------------------------
  // A group is "playing" if any of its descendant audio items is in
  // activeCues. totalDuration / currentTime are computed from the
  // group's children list and the playhead of the currently-playing
  // child (server is the timing authority).
  const recomputeActiveGroups = () => {
    if (!currentProject.value) {
      activeGroups.value.clear();
      return;
    }
    const playing = new Map<string, number>();
    for (const [uuid, cue] of activeCues.value) playing.set(uuid, cue.currentTime);
    activeGroups.value = computeActiveGroups(currentProject.value.items, playing, trimmedDuration);
  };

  // ---- autoNextItemUuid (derived) -----------------------------------
  const autoNextItemUuid = computed((): string | null => {
    if (!currentProject.value) return null;
    // The engine's GO continues from the cue fired last (highest triggerSeq);
    // document order breaks ties, as it does there.
    const firedLast = getAllItemsFlat(currentProject.value.items)
      .filter((item) => activeCues.value.has(item.uuid) && (item.type === 'audio' || item.type === 'card'))
      .map((item, order) => ({ item, order, seq: activeCues.value.get(item.uuid)?.triggerSeq ?? 0 }))
      .sort((a, b) => b.seq - a.seq || a.order - b.order);
    const nextInOrder = (audioItem: AudioItem | CardItem): string | null =>
      followingPlaylistMedia(audioItem, findItemByIndex)?.uuid ?? null;
    for (const { item } of firedLast) {
      const audioItem = item as AudioItem;
      // QuickPlay-only cues live outside the playlist tree (sentinel index
      // [-1, 0]): there is no "next playlist item" after one, so they never
      // contribute an Up Next target — and must not walk the tree at all.
      if (audioItem.index.some((i) => i < 0)) continue;
      switch (audioItem.endBehavior?.action ?? 'nothing') {
        case 'nothing':
          if (currentProject.value.settings?.autoCueNextWithoutEndBehavior === false) break;
          // Prepare a manual GO target without starting the next cue.
        case 'next': {
          const next = nextInOrder(audioItem);
          if (next) return next;
          break;
        }
        case 'loop': {
          // GO while a loop plays moves on, where Cue to Continue would go:
          // a target kept on its ending, otherwise the next cue.
          const end = audioItem.endBehavior as { targetUuid?: string; targetIndex?: number[] };
          if (end.targetUuid) return end.targetUuid;
          const next = Array.isArray(end.targetIndex)
            ? findItemByIndex(end.targetIndex)?.uuid ?? null
            : nextInOrder(audioItem);
          if (next) return next;
          break;
        }
        case 'goto-item':
          if (audioItem.endBehavior.targetUuid) return audioItem.endBehavior.targetUuid;
          break;
        case 'goto-index':
          if (audioItem.endBehavior.targetIndex) {
            const target = findItemByIndex(audioItem.endBehavior.targetIndex);
            if (target) return target.uuid;
          }
          break;
      }

    }
    if (activeCues.value.size === 0) {
      const first = getAllItemsFlat(currentProject.value.items)
        .find(item => item.type === 'audio' || item.type === 'card');
      return first?.uuid ?? null;
    }
    return null;
  });
  const effectiveNextUuid = computed(() => nextItemOverrideUuid.value ?? autoNextItemUuid.value);

  // ---- WS / REST plumbing -------------------------------------------
  // Installed exactly once per renderer. Everything below writes only to
  // useState-backed shared state, so a single set of subscribers serves every
  // caller — and a single set is the only safe number. useAudioEngine() is
  // called per playlist row, per QuickPlay slot, per active cue, and from inside
  // event handlers (MainWorkspace's F1 path), and none of these ever
  // unsubscribed. The meters broadcast arrives at frame rate, so each leaked
  // subscriber became permanent per-frame work: re-mounting the playlist —
  // exactly what session recovery does — multiplied the fan-out by the row
  // count and left the UI lagging for the rest of the session.
  if (import.meta.client && !_wsWired) {
    _wsWired = true;
    // Detached effect scope. The first caller is nearly always a component,
    // and a bare watch() here would be owned by that component and stopped the
    // moment it unmounts — silently taking the now-shared subscription with it.
    effectScope(true).run(() => {

  // cue_state edges: Playing/FadingIn/Paused create or update; Stopped
  // removes. FadingOut keeps the entry so the bar continues to render
  // its trailing seconds.
  server.onCueState(({ cue_id, transport, playhead_seconds, item_uuid, trigger_seq }: any) => {
    if (transport === TRANSPORT_STOPPED) {
      // Remove by item_uuid first (activeCues is keyed by item uuid and the
      // server now includes it) — mirroring the upsert path below. Matching
      // only on serverCueId is fragile: when a cue's serverCueId doesn't line
      // up with the event's cue_id (e.g. QuickPlay items, or a cue re-keyed across
      // a crossfade) the scan finds nothing and the entry lingers — which left
      // the outgoing item highlighted after a crossfade completed. Fall back to
      // the serverCueId scan for events that carry no item_uuid.
      if (item_uuid && activeCues.value.has(item_uuid)) {
        removeActiveCue(item_uuid);
      } else {
        for (const [uuid, cue] of activeCues.value) {
          if (cue.serverCueId === cue_id) {
            removeActiveCue(uuid);
            break;
          }
        }
      }
      recomputeActiveGroups();
      // "Up Next" arming after a stop is decided by the server (it distinguishes
      // manual stops from natural ends and owns the end-of-list wrap), then
      // mirrored back to us via a next_item_set doc_patch.
      return;
    }
    // Prefer item_uuid (server now includes it) so QuickPlay items without a
    // cueId annotation are still resolved. Fall back to cueId lookup.
    const item = (item_uuid ? findItemByUuid(item_uuid) : null) ?? findItemByServerCueId(cue_id);
    if (!item || item.type !== 'audio') return;
    upsertActiveCue(item as AudioItem, transport, playhead_seconds, cue_id,
      Number.isSafeInteger(trigger_seq) ? trigger_seq : undefined);
    if (item.hasVideo) {
      const videoTriggerSeq = Number.isSafeInteger(trigger_seq) ? Number(trigger_seq) : null;
      for (const uuid of activeCues.value.keys()) {
        const active = findItemByUuid(uuid);
        const linked = active?.type === 'card' && active.linkedMediaUuid ? findItemByUuid(active.linkedMediaUuid) : null;
        const linkedContains = linked?.type === 'group' && containsPlaylistUuid(linked, item.uuid);
        if (active?.type !== 'card' || active.linkedMediaUuid === item.uuid || linkedContains || cardStopRequests.has(uuid)) continue;
        // A stale status event from the outgoing video must not stop the card
        // that just replaced it. Only a newer video start owns this handoff.
        const cardTriggerSeq = activeCues.value.get(uuid)?.triggerSeq;
        if (videoTriggerSeq !== null && cardTriggerSeq !== undefined && videoTriggerSeq <= cardTriggerSeq) continue;
        cardStopRequests.add(uuid);
        void server.stopItem(uuid).finally(() => cardStopRequests.delete(uuid));
      }
    }
    recomputeActiveGroups();
    // Up Next consumption is atomic in the server's accepted playback path.
    // Its next_item_set patch is the only authority that clears the display.
  });

  // On (re)connect the server pushes a snapshot of what's already
  // playing. useLiveplayServer fires this BEFORE synthesising per-cue
  // events; we use it to refresh master gain + next-item state too.
  let latestSnapshotTriggerSeq = -1;
  server.onPlaybackSnapshot((snap: any) => {
    const snapshotTriggerSeq = Math.max(
      ...(Array.isArray(snap?.cues) ? snap.cues.map((cue: any) => Number(cue?.trigger_seq) || 0) : [0]),
      Number(snap?.active_card_trigger_seq) || 0,
    );
    if (snapshotTriggerSeq < latestSnapshotTriggerSeq) return;
    latestSnapshotTriggerSeq = snapshotTriggerSeq;
    if (snap && typeof snap.master_gain_db === 'number') {
      masterGainDb.value = snap.master_gain_db;
    }
    nextItemOverrideUuid.value = snap?.next_item_uuid || null;
    // The snapshot is authoritative for Cue to Continue too: a window opened
    // or reconnected mid-pass must show the toggle the operator already set.
    const overrides = new Map<string, CueFollowOverride>();
    for (const cue of Array.isArray(snap?.cues) ? snap.cues : []) {
      if (typeof cue?.item_uuid === 'string' && (cue.follow === 'armed' || cue.follow === 'suppressed')) {
        overrides.set(cue.item_uuid, cue.follow);
      }
    }
    cueFollowOverrides.value = overrides;
    // The snapshot lists every cue that is not stopped. A cue it leaves out
    // (one retired while this window was away) is not playing.
    const listedCues = new Set<string>();
    const listedItems = new Set<string>();
    for (const cue of Array.isArray(snap?.cues) ? snap.cues : []) {
      if (typeof cue?.cue_id === 'string') listedCues.add(cue.cue_id);
      if (typeof cue?.item_uuid === 'string') listedItems.add(cue.item_uuid);
    }
    const activeCardUuid = typeof snap?.active_card === 'string' ? snap.active_card : '';
    if (activeCardUuid) {
      const item = findItemByUuid(activeCardUuid);
      if (item?.type === 'card') {
        upsertActiveCue(item, 2, 0, null, Number.isSafeInteger(snap.active_card_trigger_seq) ? snap.active_card_trigger_seq : undefined);
        listedItems.add(item.uuid);
        void useStandaloneCard().showCard(item, false, snap.active_card_origin === 'quickplay' ? 'quickplay' : 'playlist').catch(() => {});
      }
    }
    for (const [uuid, cue] of [...activeCues.value]) {
      if (listedItems.has(uuid) || (cue.serverCueId && listedCues.has(cue.serverCueId))) continue;
      removeActiveCue(uuid);
    }
    recomputeActiveGroups();
  });

  // Doc_patch: server-driven state changes other clients might trigger.
  server.onDocPatch((patch: any) => {
    if (!patch || typeof patch !== 'object') return;
    switch (patch.op) {
      case 'card_play': {
        const item = findItemByUuid(patch.itemUuid);
        if (item?.type !== 'card') break;
        upsertActiveCue(item, 2, 0, null, Number.isSafeInteger(patch.triggerSeq) ? patch.triggerSeq : undefined);
        recomputeActiveGroups();
        void useStandaloneCard().showCard(item, true, patch.origin === 'quickplay' ? 'quickplay' : 'playlist').catch(cause => {
          if (window.cardStudio) void useLiveplayServer().stopItem(item.uuid);
          useHeaderWarnings().showHeaderWarning(cause instanceof Error ? cause.message : String(cause));
        });
        break;
      }
      case 'card_stop': {
        removeActiveCue(patch.itemUuid);
        recomputeActiveGroups();
        const item = findItemByUuid(patch.itemUuid);
        if (item?.type === 'card' && window.cardStudio) {
          void window.cardStudio.status().then(status => {
            if (status.document?.id === item.card.id) return window.cardStudio!.stopPlayback();
          }).catch(() => {});
        }
        break;
      }
      case 'next_item_set':
        nextItemOverrideUuid.value = patch.itemUuid || null;
        break;
      case 'master_gain_changed':
        if (typeof patch.db === 'number') masterGainDb.value = patch.db;
        break;
      case 'cue_follow_set':
        if (typeof patch.itemUuid !== 'string' || !patch.itemUuid) break;
        if (patch.follow === 'armed' || patch.follow === 'suppressed') {
          cueFollowOverrides.value.set(patch.itemUuid, patch.follow);
        } else {
          cueFollowOverrides.value.delete(patch.itemUuid);
        }
        break;
      case 'custom_action_result':
        if (patch.ok === false) console.warn('[useAudioEngine] HTTP cue action failed:', patch.message);
        break;
    }
  });

  // Meter broadcast: master levels + per-cue playhead. Master level is
  // a derived L+R sum so the existing single-bar UI keeps working;
  // accurate per-channel meters use StereoMeter directly.
  server.onMeters(m => {
    if (!m) return;
    if (Array.isArray(m.items)) {
      let moved = false;
      for (const meter of m.items) {
        for (const cue of activeCues.value.values()) {
          if (cue.serverCueId !== meter.cue_id) continue;
          // Latch actual post-cue-gain samples for this pass. The true-peak
          // limiter and the audience output are downstream of this meter.
          if (!cue.sampleOver && meter.sources?.some(channel => channel.peak_max_db > 0)) {
            cue.sampleOver = true;
          }
          // The engine applies a trim edited while the cue plays at once:
          // keep its length, In and Out points with the item, or the
          // countdown and end warning run to the old Out point.
          const item = (findItemByUuid(cue.uuid) as AudioItem | null) ?? quickPlayItems.value.get(cue.uuid) ?? null;
          if (item && item.type === 'audio') {
            const duration = trimmedDuration(item);
            if (cue.duration !== duration || cue.inPoint !== item.inPoint || cue.outPoint !== item.outPoint) {
              cue.duration = duration;
              cue.inPoint = item.inPoint;
              cue.outPoint = item.outPoint;
              cue.currentTime = Math.max(0, Math.min(cue.duration, (cue.playheadSeconds ?? 0) - (cue.inPoint || 0)));
              moved = true;
            }
          }
          if (cue.playheadSeconds === meter.playhead_seconds) break;
          const inP = cue.inPoint || 0;
          cue.currentTime = Math.max(0,
            Math.min(meter.playhead_seconds - inP, cue.duration));
          cue.playheadSeconds = meter.playhead_seconds;
          moved = true;
          break;
        }
      }
      // Rebuild group progress only when a playing cue moved: rebuilding it
      // on every meter frame walked the show and refreshed every group row
      // 30 times a second, even with nothing playing.
      if (moved) recomputeActiveGroups();
    }
    if (Array.isArray(m.master_channels) && m.master_channels.length > 0) {
      // Sum L and R (channels 0 and 1) for a single mono master level.
      let peakDb = -60;
      let combinedRms = 0;
      for (const mc of m.master_channels) {
        if (mc.index !== 0 && mc.index !== 1) continue;
        if (typeof mc.peak_db === 'number' && mc.peak_db > peakDb) peakDb = mc.peak_db;
        if (typeof mc.rms_db === 'number') {
          // Convert dB → linear and sum so 2× the level reads ~+6 dB.
          combinedRms += Math.pow(10, mc.rms_db / 20);
        }
      }
      const rmsDb = combinedRms > 0
        ? Math.max(-60, 20 * Math.log10(combinedRms))
        : -60;
      masterOutputLevel.value = Math.max(-60, Math.min(0, rmsDb));
      if (peakDb > masterPeakLevel.value) {
        masterPeakLevel.value = Math.max(-60, Math.min(0, peakDb));
      } else {
        masterPeakLevel.value = Math.max(masterPeakLevel.value - 0.5, masterOutputLevel.value);
      }
    }
  });

  // When the project items finish streaming (or items are added/removed
  // by another client), re-resolve any pending activeCues that we
  // received cue_state for before the items existed locally.
  watch([
    () => currentProject.value?.items?.length,
    () => server.cues,
  ], () => {
    // Sweep server.cues for anything Playing-like and ensure an entry.
    for (const sc of server.cues ?? []) {
      const t = (sc as any).transport;
      if (t == null || t === TRANSPORT_STOPPED) continue;
      // Already tracked by serverCueId?
      let tracked = false;
      for (const cue of activeCues.value.values()) {
        if (cue.serverCueId === sc.id) { tracked = true; break; }
      }
      if (tracked) continue;
      const item = findItemByServerCueId(sc.id);
      if (!item) continue;
      upsertActiveCue(item, t, (sc as any).playhead_seconds ?? 0, sc.id);
    }
    recomputeActiveGroups();
  });

    });
  }   // end one-time WS wiring

  // ---- Transport intents (forward to server) -------------------------
  // Note: the server's WS `play` handler routes to trigger_item, which
  // dispatches audio→play_item and group→walk-startBehavior. So a single
  // playItem(uuid) is enough for both kinds of items.
  const playItem = async (uuid: string): Promise<boolean> => {
    const played = await runPendingAction(
      'transport:play:' + uuid,
      () => server.playItem(uuid),
    );
    return played;
  };
  const playCue = (item: AudioItem): Promise<boolean> => {
    if (!item?.uuid) return Promise.resolve(false);
    return playItem(item.uuid);
  };
  const triggerByUuid = (uuid: string): Promise<boolean> => {
    if (!uuid) return Promise.resolve(false);
    return playItem(uuid);
  };
  const triggerByIndex = (index: number[]): Promise<boolean> => {
    const item = findItemByIndex(index);
    return item ? playItem(item.uuid) : Promise.resolve(false);
  };
  const triggerGroup = (group: GroupItem): Promise<boolean> => {
    if (!group?.uuid) return Promise.resolve(false);
    return playItem(group.uuid);
  };
  // The server resolves and consumes Up Next atomically only after playback
  // starts, so a rejected GO never loses the operator's armed override.
  const playNext = (): Promise<boolean> => runPendingAction(
    'transport:go',
    async () => {
      // A Set Up Next write can be in flight when the operator presses GO.
      // Wait for its acknowledgement instead of silently dropping the action.
      const deadline = Date.now() + 10000;
      while (setNextItemPending.value && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return setNextItemPending.value ? false : server.go();
    },
  );

  const stopCue = (uuid: string): Promise<boolean> => {
    if (!uuid) return Promise.resolve(false);
    // The server treats a single-cue stop as a manual stop for Up-Next arming.
    return server.stopItem(uuid);
  };
  // Global Stop All — omit the fade so the server applies the project-wide
  // Stop All fade (settings.stopAllFadeMs, default 1 s). Set that to 0 in
  // Project Settings for an instant panic.
  const stopAllCues = (): Promise<boolean> => server.stopAll();
  const panicStop = (): Promise<boolean> => server.stopAll();

  const pauseCue = (uuid: string): Promise<boolean> => {
    if (!uuid) return Promise.resolve(false);
    return server.pauseItem(uuid);
  };
  const resumeCue = (uuid: string): Promise<boolean> => {
    if (!uuid) return Promise.resolve(false);
    return server.resumeItem(uuid);
  };

  // Seek is always in *absolute* file-time (matches the legacy contract).
  const seekCue = (uuid: string, absoluteTime: number): void => {
    if (!uuid) return;
    server.seekItem(uuid, Math.max(0, absoluteTime));
  };

  let pendingMasterGainRequests = 0;
  let requestedMasterGainDb: number | null = null;

  const setMasterGain = async (db: number): Promise<boolean> => {
    const clamped = Math.max(-120, Math.min(12, db));
    requestedMasterGainDb = clamped;
    pendingMasterGainRequests++;
    try {
      await server.setMasterGainDb(clamped);
      return true;
    } catch {
      return false;
    } finally {
      pendingMasterGainRequests--;
      if (pendingMasterGainRequests === 0) requestedMasterGainDb = null;
    }
  };

  // Relative controls must accumulate rapid steps without making the displayed
  // master gain optimistic. The private request base is never rendered; only a
  // server patch/snapshot updates masterGainDb.
  const adjustMasterGain = (deltaDb: number): Promise<boolean> =>
    setMasterGain((requestedMasterGainDb ?? masterGainDb.value) + deltaDb);

  const setNextItem = (uuid: string | null): Promise<boolean> =>
    runExclusivePendingAction('set-next-item', uuid ?? '', async () => {
      setNextItemPending.value = true;
      try {
        return await server.setNextItem(uuid);
      } finally {
        setNextItemPending.value = false;
      }
    });

  return {
    activeCues,
    activeGroups,
    cueFollowOverrides,
    masterOutputLevel,
    masterPeakLevel,
    masterGainDb,
    nextItemOverrideUuid,
    setNextItemPending,
    autoNextItemUuid,
    effectiveNextUuid,
    setMasterGain,
    adjustMasterGain,
    setNextItem,
    playCue,
    playNext,
    stopCue,
    stopAllCues,
    panicStop,
    pauseCue,
    resumeCue,
    seekCue,
    triggerByUuid,
    triggerByIndex,
    triggerGroup,
    queueLoopContinuation,
    jumpCue,
  };
};
