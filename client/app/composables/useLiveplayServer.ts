// =====================================================================
// useLiveplayServer.ts
// ---------------------------------------------------------------------
// Central client for the DonWells Cue C++ server (post-Milestone 3).
//
// One instance per app. Owns:
//   * the WebSocket connection at /ws (with auto-reconnect)
//   * a thin typed REST wrapper for /api/*
//   * reactive state: connection status, cue list, mixer channels,
//     device list — kept in sync with the server.
//
// All audio playback in the refactored client flows through here. Howler
// and WaveSurfer have been removed from the dependency tree; transport
// commands are JSON WebSocket messages, waveforms are rendered from the
// server's downsampled buckets, meters come over the WS broadcast.
//
// Usage (anywhere in a component):
//   const server = useLiveplayServer();
//   server.connect();                    // safe to call repeatedly
//   server.play(cueId);                  // fire WS command
//   await server.fetchCues();            // populate state.cues
//   watch(server.connected, ...);        // react to connection state
// =====================================================================
import { reactive, ref, shallowRef, computed } from 'vue';
import { sameQuickPlayMutationIdentity, type QuickPlayMutationIdentity } from '../types/quickPlayMutation';
import type { HeaderWarning } from '../utils/headerWarnings';
import { convertLegacyQuickPlayNames } from '../utils/legacyQuickPlayNames';
import type {
  CueId,
  DeviceId,
  MasterChannelIndex,
  MetersBroadcast,
  MixerChannelId,
  ServerAudioReadiness,
  ServerCue,
  ServerCueState,
  ServerDeviceInfo,
  ServerFsListing,
  ServerMixerChannel,
  ServerPlaybackSnapshot,
  ServerWaveform,
  WaveformAnalysisRange,
} from '~/types/server';

// ---------------------------------------------------------------------
// Singleton — created lazily on first useLiveplayServer() call.
// ---------------------------------------------------------------------
let _instance: ReturnType<typeof createClient> | null = null;

export function useLiveplayServer() {
  if (!_instance) _instance = createClient();
  return _instance;
}

interface PlaybackInstance {
  trigger_seq: number;
  project_session_id: string;
}

function createClient() {
  const currentProjectForImport = useState<{ folderPath: string } | null>('currentProject', () => null);
  const projectPathForImport = useState<string>('useProject.projectFilePath', () => '');
  const projectSessionId = useState<string>('useProject.serverSessionId', () => '');
  const projectLoad = useState<'create' | 'open' | null>('useProject.projectLoad', () => null);
  const sessionLost = useState<boolean>('connectionGuard.sessionLost', () => false);
  const detachedProjectForImport = useState<QuickPlayMutationIdentity | null>('quickPlays.detachedProjectIdentity', () => null);
  // ---- Server URL config (persisted via localStorage) ---------------
  const defaultUrl = (typeof window !== 'undefined' &&
                      window.localStorage?.getItem('liveplay.serverUrl')) ||
                     'http://127.0.0.1:4480';
  const defaultAccessToken = (typeof window !== 'undefined' &&
                              window.localStorage?.getItem('liveplay.accessToken')) || '';
  const serverUrl = ref<string>(defaultUrl);
  // User-entered remote credential. The Electron-managed local credential is
  // session-only and must never overwrite this localStorage-backed value.
  const accessToken = ref<string>(defaultAccessToken);
  const managedAccessToken = ref<string | null>(null);
  const effectiveAccessToken = computed(() =>
    managedAccessToken.value === null
      ? accessToken.value
      : managedAccessToken.value,
  );

  const httpBase = computed(() => serverUrl.value.replace(/\/+$/, ''));
  const wsUrl = computed(() => {
    const base = httpBase.value.replace(/^http/i, 'ws') + '/ws';
    return effectiveAccessToken.value
      ? `${base}?access_token=${encodeURIComponent(effectiveAccessToken.value)}`
      : base;
  });

  function configureManagedConnection(url: string, token: string) {
    const next = token.trim();
    if (next && !/^[0-9a-f]{64}$/.test(next)) {
      throw new Error('Managed server returned an invalid access token');
    }
    if (serverUrl.value === url && managedAccessToken.value === next) {
      connect();
      return;
    }
    const sameEndpoint = httpBase.value === url.replace(/\/+$/, '');
    reconnectProbePending = sameEndpoint &&
      (hasEverConnected || reconnectProbePending);
    serverUrl.value = url;
    managedAccessToken.value = next;
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem('liveplay.serverUrl', url);
    }
    hasEverConnected = false;
    disconnect();
    connect();
  }

  function configureRemoteConnection(url: string, token: string) {
    const next = token.trim();
    if (serverUrl.value === url &&
        managedAccessToken.value === null &&
        accessToken.value === next) {
      connect();
      return;
    }
    const sameEndpoint = httpBase.value === url.replace(/\/+$/, '');
    reconnectProbePending = sameEndpoint &&
      (hasEverConnected || reconnectProbePending);
    serverUrl.value = url;
    accessToken.value = next;
    managedAccessToken.value = null;
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem('liveplay.serverUrl', url);
      window.localStorage?.setItem('liveplay.accessToken', accessToken.value);
    }
    hasEverConnected = false;
    disconnect();
    connect();
  }
  function clearLastError() {
    lastError.value = null;
  }

  // ---- Reactive state -----------------------------------------------
  const connected     = ref(false);
  const reconnecting  = ref(false);
  const lastErrorEvent = shallowRef<HeaderWarning | null>(null);
  const lastError = computed<string | null>({
    get: () => lastErrorEvent.value?.message ?? null,
    set: (message) => { lastErrorEvent.value = message ? { message, severity: 'urgent' } : null; },
  });
  const stopAllStatus = ref<'pending' | 'confirmed' | 'unconfirmed' | null>(null);
  const transportActivity = ref(0);
  const stopAllUnconfirmed = 'Stop All unconfirmed. Check the server connection.';
  const transportConfirmationMs = 2500;
  let stopAllRequest = 0;
  let stopRevision = 0;
  let unacknowledgedStart = '';
  let unacknowledgedContinue = '';
  const awaitingStopRevision = ref(false);
  const cues          = ref<ServerCue[]>([]);
  const mixerChannels = ref<ServerMixerChannel[]>([]);
  const devices       = ref<ServerDeviceInfo[]>([]);

  // Live meter snapshot, replaced wholesale on each WS frame. shallowRef
  // because we never mutate the object — only swap the whole reference.
  const meters = shallowRef<MetersBroadcast | null>(null);

  // Optional subscribers (e.g. useLiveMeters composable) can register a
  // callback to be invoked synchronously on every WS frame for sub-frame
  // smoothing if they need it.
  type MetersSubscriber = (m: MetersBroadcast) => void;
  const metersSubscribers = new Set<MetersSubscriber>();
  function onMeters(cb: MetersSubscriber): () => void {
    metersSubscribers.add(cb);
    return () => metersSubscribers.delete(cb);
  }

  // Subscribers for cue transport-state transitions emitted by the server.
  type CueStateSubscriber = (s: ServerCueState) => void;
  const cueStateSubscribers = new Set<CueStateSubscriber>();
  function onCueState(cb: CueStateSubscriber): () => void {
    cueStateSubscribers.add(cb);
    return () => cueStateSubscribers.delete(cb);
  }

  // Subscribers for the server's playback_snapshot message — sent once on
  // every (re)connect so the client can rebuild its idea of what's playing,
  // what's "Up Next", and any active preview without waiting for the next
  // transport edge to fire.
  type PlaybackSnapshotSubscriber = (s: ServerPlaybackSnapshot) => void;
  const playbackSnapshotSubscribers = new Set<PlaybackSnapshotSubscriber>();
  function onPlaybackSnapshot(cb: PlaybackSnapshotSubscriber): () => void {
    playbackSnapshotSubscribers.add(cb);
    return () => playbackSnapshotSubscribers.delete(cb);
  }

  // Verify a retained show on every new socket, even within the loss grace period.
  // socketSwap: this window replaced its own socket a moment ago (Stop All
  // leaving a stuck GO behind), with no real loss of the engine.
  type ReconnectedSubscriber = (signal: AbortSignal, info: { socketSwap: boolean }) => void;
  const reconnectedSubscribers = new Set<ReconnectedSubscriber>();
  function onReconnected(cb: ReconnectedSubscriber): () => void {
    reconnectedSubscribers.add(cb);
    return () => reconnectedSubscribers.delete(cb);
  }

  // Subscribers for multi-client doc_patch fan-out events.
  // Payload: { type: 'doc_patch', op: 'item_added'|'item_updated'|... , ... }
  type DocPatchSubscriber = (p: any) => void;
  const docPatchSubscribers = new Set<DocPatchSubscriber>();
  function onDocPatch(cb: DocPatchSubscriber): () => void {
    docPatchSubscribers.add(cb);
    return () => docPatchSubscribers.delete(cb);
  }

  // ---- WebSocket ----------------------------------------------------
  let ws: WebSocket | null = null;
  const pendingCommands = new Map<string, {
    timer: ReturnType<typeof setTimeout>;
    resolve: (ok: boolean) => void;
    onAck?: (instance: unknown) => void;
    outputWarning?: string;
  }>();
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectDelay = 1500;         // start higher; backs off to 10 s
  // True after this endpoint has opened successfully. Idempotent state pushes
  // preserve it; a genuine target change resets it for first-connect behavior.
  let hasEverConnected = false;
  // A transport recovery requires project reconciliation even if it completes
  // before the delayed connection-lost modal becomes visible.
  let reconnectProbePending = false;
  // Count of consecutive failed reconnect attempts. Resets on every onopen.
  // Informational only (surfaced in the modal) — the "we're really down"
  // decision is time-based, see below.
  const failedReconnectAttempts = ref(0);
  // True once we've decided the server is gone. Cleared on a successful
  // reconnect. UI binds to this to show the connection-lost modal and to
  // freeze every control that would otherwise mutate unreachable state.
  const connectionLost = ref(false);
  const showVerification = ref<'checking' | 'failed' | null>(null);
  const cueStartsBlocked = computed(() =>
    connectionLost.value || showVerification.value !== null || sessionLost.value || awaitingStopRevision.value ||
    // The engine can switch before its Open reply reaches the old workspace.
    projectLoad.value === 'open');
  let socketLifetime: AbortController | null = null;
  // Grace period before we shout about it. A WS bounce that heals inside this
  // window is invisible to the operator; anything longer gets the modal.
  // Time-based rather than attempt-based so the delay is predictable no matter
  // where the exponential backoff happens to be.
  const CONNECTION_LOST_DELAY_MS = 3000;
  let connectionLostTimer: ReturnType<typeof setTimeout> | null = null;

  // The engine sends meters 30 times a second whether or not anything
  // plays. A connection silent for this long belongs to an engine that has
  // stopped answering (hung, or its machine asleep) even though the socket
  // looks open: say so, as for any lost connection, and connect again. Some
  // engine work (opening a large show) can pause the meters for a few
  // seconds, so the limit is generous. Cleared by the next message.
  const SILENCE_LIMIT_MS = 8000;
  let lastMessageAt = 0;
  let silentLoss = false;
  if (typeof window !== 'undefined') {
    const watchdog = setInterval(() => {
      if (!connected.value || !ws || projectLoad.value === 'open' ||
          performance.now() - lastMessageAt < SILENCE_LIMIT_MS) return;
      console.warn('[liveplay] the engine has sent nothing for', SILENCE_LIMIT_MS, 'ms; reconnecting');
      silentLoss = true;
      connectionLost.value = true;
      forceReconnect();
    }, 1000);
    // Never the only thing keeping a process alive (tests, shutdown).
    (watchdog as unknown as { unref?: () => void }).unref?.();
  }

  function armConnectionLostTimer() {
    if (connectionLostTimer || connectionLost.value) return;
    connectionLostTimer = setTimeout(() => {
      connectionLostTimer = null;
      if (!connected.value) connectionLost.value = true;
    }, CONNECTION_LOST_DELAY_MS);
  }

  function clearConnectionLostTimer() {
    if (connectionLostTimer) {
      clearTimeout(connectionLostTimer);
      connectionLostTimer = null;
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnecting.value = true;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelay = Math.min(reconnectDelay * 2, 10000);
      connect();
    }, reconnectDelay);
  }

  function failPendingCommands(message: string) {
    if (pendingCommands.size === 0) return;
    for (const pending of pendingCommands.values()) {
      clearTimeout(pending.timer);
      pending.resolve(false);
    }
    pendingCommands.clear();
    lastError.value = message;
  }

  // Force an immediate reconnect attempt, resetting the backoff so the retry
  // happens now instead of up to 10 s from now. Used by the Reconnect button.
  // Deliberately does NOT clear `connectionLost`: the modal stays up until we
  // are actually back, otherwise a failed retry would flash the UI open and
  // then re-lock it a moment later.
  // Stop All replaces a socket an earlier GO may still be holding. The new
  // socket opens at once; only an open that soon after counts as that swap.
  let socketSwapAt = -Infinity;
  const SOCKET_SWAP_WINDOW_MS = 1000;
  function swapSocket() {
    socketSwapAt = performance.now();
    forceReconnect();
  }

  function forceReconnect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    reconnectDelay = 1500;
    failedReconnectAttempts.value = 0;
    if (hasEverConnected) reconnectProbePending = true;
    disconnect();
    connect();
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    let socket: WebSocket;
    try {
      // eslint-disable-next-line no-console
      console.log('[liveplay] connecting to', httpBase.value.replace(/^http/i, 'ws') + '/ws');
      socket = new WebSocket(wsUrl.value);
      ws = socket;
      stopRevision = 0;
      unacknowledgedStart = '';
      unacknowledgedContinue = '';
    } catch (e) {
      lastError.value = String(e);
      // eslint-disable-next-line no-console
      console.error('[liveplay] WebSocket constructor threw:', e);
      scheduleReconnect();
      return;
    }
    const lifetime = new AbortController();
    socketLifetime = lifetime;
    socket.onopen = () => {
      if (ws !== socket) return;
      const shouldProbeAfterReconnect = reconnectProbePending || !!currentProjectForImport.value;
      reconnectProbePending = false;
      const socketSwap = performance.now() - socketSwapAt < SOCKET_SWAP_WINDOW_MS;
      socketSwapAt = -Infinity;
      showVerification.value = currentProjectForImport.value ? 'checking' : null;
      connected.value = true;
      reconnecting.value = false;
      reconnectDelay = 1500;
      lastError.value = null;
      stopAllStatus.value = null;
      failedReconnectAttempts.value = 0;
      clearConnectionLostTimer();
      lastMessageAt = performance.now();
      // After silence, only a message proves the engine answers again.
      if (!silentLoss) connectionLost.value = false;
      if (shouldProbeAfterReconnect) {
        for (const cb of reconnectedSubscribers) {
          try { cb(lifetime.signal, { socketSwap }); } catch (e) { console.warn('[liveplay] reconnect handler threw:', e); }
        }
      }
      // Only refresh REST-backed catalogues on the very first connection.
      // Reconnects (e.g. transient Crow WS close-frame issues) don't change
      // those tables, so re-fetching every time produced a request storm
      // that masked any actual UI work.
      // Always re-check whether we're talking to a server on this same
      // machine — the URL might look remote (LAN IP) but route to loopback,
      // and /api/whoami is the only authoritative answer.
      void refreshIsLocalServer();
      if (!hasEverConnected) {
        hasEverConnected = true;
        void Promise.allSettled([fetchCues(), fetchMixerChannels(), fetchDevices()]);
      } else {
        // On reconnect, the server's playback_snapshot (sent immediately
        // after the WS open) covers transport/up-next/preview state, but
        // the project document itself may have been mutated by another
        // client while we were offline. Refetch the cue catalogue so any
        // cues added in the meantime show up; subscribers (useProject)
        // can listen on onPlaybackSnapshot to do a header re-sync as well.
        void Promise.allSettled([fetchCues(), fetchMixerChannels(), fetchDevices()]);
      }
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      lifetime.abort();
      socketLifetime = null;
      ws = null;
      const wasConnected = connected.value;
      connected.value = false;
      if (wasConnected) stopAllStatus.value = null;
      failPendingCommands('Connection closed before the server confirmed the command.');
      // Count pre-handshake closes — the socket bounced straight to close
      // without an onopen in between. Purely for display in the modal.
      if (!wasConnected && hasEverConnected) failedReconnectAttempts.value++;
      // Start (or keep) the grace-period countdown to the "connection lost"
      // lockout. Only meaningful once we've had a connection to lose: at cold
      // boot the welcome screen is the right place to notice a dead server,
      // not a modal over an empty app.
      if (hasEverConnected) {
        reconnectProbePending = true;
        armConnectionLostTimer();
      }
      scheduleReconnect();
    };

    socket.onerror = (ev) => {
      if (ws !== socket) return;
      lastError.value = 'WebSocket error';
      // onerror is followed by onclose; reconnection happens there.
      void ev;
    };

    socket.onmessage = (ev) => {
      if (ws !== socket) return;
      lastMessageAt = performance.now();
      if (silentLoss) {
        silentLoss = false;
        connectionLost.value = false;
      }
      let payload: any;
      try { payload = JSON.parse(ev.data); } catch { return; }
      if (!payload || typeof payload !== 'object' || !payload.type) return;
      if (Number.isSafeInteger(payload.stop_revision)) {
        stopRevision = Math.max(stopRevision, payload.stop_revision);
        awaitingStopRevision.value = false;
      }

      switch (payload.type) {
        case 'meters': {
          meters.value = payload as MetersBroadcast;
          for (const cb of metersSubscribers) cb(payload as MetersBroadcast);
          break;
        }
        case 'playback_snapshot': {
          // The snapshot is sparse: stopped cues and 0 dB channel gains are
          // omitted. Treat it as authoritative so state that changed while
          // this client was offline cannot survive the reconnect.
          const snap = payload as ServerPlaybackSnapshot;
          const active = new Map((snap.cues ?? []).map(c => [c.cue_id, c]));
          const notified = new Set<string>();
          for (const cue of cues.value) {
            const state = active.get(cue.id) ?? {
              cue_id: cue.id,
              transport: 0,
              playhead_seconds: 0,
            };
            cue.transport = state.transport as any;
            cue.playhead_seconds = state.playhead_seconds;
            noteCueEdge(state);
            for (const cb of cueStateSubscribers) cb(state);
            notified.add(cue.id);
          }
          // A cold reconnect can receive the snapshot before the catalogue.
          for (const state of snap.cues ?? []) {
            if (!notified.has(state.cue_id)) {
              for (const cb of cueStateSubscribers) cb(state);
            }
          }
          outputChannelGains.value = Object.fromEntries(
            (snap.output_channel_gains ?? []).map(g => [g.channel, g.db]),
          );
          for (const cb of playbackSnapshotSubscribers) cb(snap);
          break;
        }
        case 'cue_state': {
          // Mutate only the changed properties rather than replacing the whole
          // object.  Replacing triggers Vue to invalidate every component that
          // holds a reference to the old cue object; in-place mutation lets Vue
          // track the narrower `transport` / `playhead_seconds` dependencies
          // and avoids a broad re-render cascade across all PlaylistItems.
          noteCueEdge(payload);
          const idx = cues.value.findIndex(c => c.id === payload.cue_id);
          if (idx >= 0) {
            cues.value[idx].transport        = payload.transport;
            cues.value[idx].playhead_seconds = payload.playhead_seconds;
          }
          // Notify subscribers (e.g. useAudioEngine cleans up activeCues on stop).
          for (const cb of cueStateSubscribers) cb(payload as ServerCueState);
          break;
        }
        case 'device_state': {
          const device = payload.device as ServerDeviceInfo | undefined;
          if (!device || typeof device.id !== 'string') break;
          const idx = devices.value.findIndex(existing => existing.id === device.id);
          if (idx >= 0) devices.value[idx] = device;
          else devices.value.push(device);
          break;
        }
        case 'doc_patch': {
          // Handle output_channel_gain_changed locally before fanning out.
          if (payload.op === 'output_channel_gain_changed' &&
              typeof payload.channel === 'number' &&
              typeof payload.db === 'number') {
            outputChannelGains.value = {
              ...outputChannelGains.value,
              [payload.channel]: payload.db,
            };
          }
          // Multi-client mirror: another client (or the local mutator
          // itself) just changed something. Hand off to subscribers
          // (useProject installs one that applies the patch under
          // isHydrating so the local diff-watcher doesn't echo it back).
          for (const cb of docPatchSubscribers) cb(payload);
          break;
        }
        case 'pong':
          break;
        case 'command_ack': {
          const commandId = typeof payload.command_id === 'string' ? payload.command_id : '';
          if (commandId === unacknowledgedStart) unacknowledgedStart = '';
          if (commandId === unacknowledgedContinue) unacknowledgedContinue = '';
          const pending = pendingCommands.get(commandId);
          if (!pending) break;
          clearTimeout(pending.timer);
          pendingCommands.delete(commandId);
          const ok = payload.ok === true;
          if (!ok) lastError.value = pending.outputWarning ?? String(payload.error || 'Server rejected the command.');
          if (ok) pending.onAck?.(payload.playback_instance);
          pending.resolve(ok);
          break;
        }
        case 'playback_error': {
          if ((payload.code === 'music_backup' || payload.code === 'sequence_ended') && typeof payload.message === 'string') {
            lastErrorEvent.value = { message: payload.message, severity: 'advisory' };
            break;
          }
          if ((payload.code === 'output_device_unavailable' || payload.code === 'cue_prepare_failed')
              && typeof payload.message === 'string') {
            lastError.value = payload.message;
            const start = pendingCommands.get(unacknowledgedStart);
            if (start && payload.item_uuid) start.outputWarning = payload.message;
            break;
          }
          if (payload.code === 'sequence_target_invalid' && typeof payload.message === 'string') {
            const target = typeof payload.target_uuid === 'string' && payload.target_uuid
              ? ` (target ${payload.target_uuid})`
              : '';
            lastErrorEvent.value = {
              message: `${payload.message}${target}. The source cue is still playing.`,
              severity: 'advisory',
            };
            break;
          }
          const cueId = typeof payload.cue_id === 'string' ? payload.cue_id : '';
          const cueName = cues.value.find(c => c.id === cueId)?.display_name || cueId || 'audio cue';
          const at = typeof payload.playhead_seconds === 'number'
            ? ` at ${payload.playhead_seconds.toFixed(2)}s`
            : '';
          lastError.value = `Playback failed for ${cueName}${at}: decoder read error.`;
          break;
        }
        case 'error':
          lastError.value = String(payload.message || 'server error');
          break;
      }
    };
  }

  function disconnect() {
    socketLifetime?.abort();
    socketLifetime = null;
    ++stopAllRequest;
    stopAllStatus.value = null;
    awaitingStopRevision.value = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    // An intentional teardown isn't a lost connection. Any in-flight grace
    // period is void; a genuine failure after this re-arms it from onclose.
    clearConnectionLostTimer();
    const socket = ws;
    ws = null;
    if (socket) {
      socket.onopen = socket.onclose = socket.onerror = socket.onmessage = null;
      try { socket.close(); } catch {}
    }
    connected.value = false;
    reconnecting.value = false;
  }

  function wsSend(payload: Record<string, unknown>, requireAck = false,
                  onAck?: (instance: unknown) => void): Promise<boolean> {
    const startsCue = payload.type === 'go' || payload.type === 'play' || payload.type === 'audition' || payload.type === 'resume';
    const continuesCue = payload.type === 'cue_to_continue';
    if (((startsCue || continuesCue) && stopAllStatus.value === 'pending') ||
        (cueStartsBlocked.value && (startsCue || continuesCue || payload.type === 'set_next_item'))) {
      return Promise.resolve(false);
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      const state = ws ? ws.readyState : 'no-ws';
      lastError.value = 'Command was not sent because the server is disconnected.';
      if (hasEverConnected) connectionLost.value = true;
      // eslint-disable-next-line no-console
      console.warn('[liveplay] WS send rejected (readyState=' + state + '):', payload);
      return Promise.resolve(false);
    }
    if (startsCue) transportActivity.value++;

    if (!requireAck) {
      ws.send(JSON.stringify(payload));
      return Promise.resolve(true);
    }

    const commandId = crypto.randomUUID();
    if (startsCue) unacknowledgedStart = commandId;
    if (continuesCue) unacknowledgedContinue = commandId;
    const body = JSON.stringify({
      ...payload, command_id: commandId, ...(startsCue || continuesCue ? { stop_revision: stopRevision } : {}),
    });
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        pendingCommands.delete(commandId);
        lastError.value = `The server did not confirm the ${String(payload.type || 'transport')} command.`;
        resolve(false);
      }, transportConfirmationMs);
      pendingCommands.set(commandId, { timer, resolve, onAck });
      ws!.send(body);
    });
  }

  // ---- Transport (WS — low-latency) ---------------------------------
  function play(cue: CueId) { return wsSend({ type: 'play', cue_id: cue }, true); }
  function stop(cue: CueId) { return wsSend({ type: 'stop', cue_id: cue }, true); }
  function go(): Promise<boolean> { return wsSend({ type: 'go' }, true); }
  // follow=false cancels Cue to Continue for the pass that is playing now.
  function cueToContinue(itemUuid: string, follow = true): Promise<boolean> {
    return wsSend({ type: 'cue_to_continue', item_uuid: itemUuid, follow }, true);
  }
  // Omit fadeMs to let the server apply the project-wide Stop All fade
  // (settings.stopAllFadeMs, default 1000 ms). Pass a number (incl. 0 for an
  // instant panic) to override it for this call.
  async function stopAll(fadeMs?: number): Promise<boolean> {
    transportActivity.value++;
    const request = ++stopAllRequest;
    const socket = ws;
    stopAllStatus.value = 'pending';
    let confirmed = false;
    let replaceSocket = false;
    try {
      // The socket can be open while an earlier GO is holding its handler.
      const result = await rest<{ ok: boolean; stop_revision?: number }>('/api/transport/stop_all', {
        method: 'POST',
        body: JSON.stringify(fadeMs === undefined ? {} : { fade_ms: fadeMs }),
        signal: AbortSignal.timeout(transportConfirmationMs),
      });
      confirmed = result?.ok === true;
      if (confirmed && ws === socket && typeof result.stop_revision === 'number' &&
          Number.isSafeInteger(result.stop_revision)) {
        stopRevision = Math.max(stopRevision, result.stop_revision);
        replaceSocket = !!(unacknowledgedStart || unacknowledgedContinue);
      }
    } catch (error) {
      console.warn('[liveplay] Stop All confirmation failed:', error);
    }
    if (request === stopAllRequest) {
      if (replaceSocket) {
        // The canceled command can still occupy this socket until native work returns.
        failPendingCommands('Stop All canceled the pending cue command.');
        swapSocket();
        awaitingStopRevision.value = true;
      }
      stopAllStatus.value = confirmed ? 'confirmed' : 'unconfirmed';
      if (!confirmed) lastError.value = stopAllUnconfirmed;
      else if (lastError.value === stopAllUnconfirmed) lastError.value = null;
    }
    return confirmed;
  }
  function setGainDb(cue: CueId, db: number)
                                        { wsSend({ type: 'gain', cue_id: cue, db }); }
  function setFade(cue: CueId, inMs: number, outMs: number)
                                        { wsSend({ type: 'fade', cue_id: cue,
                                                   in_ms: inMs, out_ms: outMs }); }
  function ping()                       { wsSend({ type: 'ping' }); }

  // ---- REST helpers -------------------------------------------------
  function readableErrorBody(text: string): string {
    try {
      const body: unknown = JSON.parse(text);
      if (body && typeof body === 'object' && Object.hasOwn(body, 'error')
          && 'error' in body && typeof body.error === 'string') return body.error;
    } catch { /* Plain-text engine/proxy errors remain readable too. */ }
    return text;
  }
  async function rest<T = any>(path: string, init?: RequestInit): Promise<T> {
    const url = httpBase.value + path;
    // eslint-disable-next-line no-console
    console.log('[liveplay] rest start:', init?.method || 'GET', url);
    let res: Response;
    try {
      const headers = new Headers(init?.headers);
      const resource = path.split('?')[0];
      const projectScoped = resource.startsWith('/api/project/items') || resource.startsWith('/api/project/quickplay')
        || ['/api/project/save', '/api/project/document', '/api/project/theme', '/api/project/settings',
          '/api/project/repair', '/api/project/close', '/api/project/load',
          '/api/project/backups', '/api/project/backups/restore',
          '/api/waveform_generate'].includes(resource);
      if (projectScoped) {
        const session = headers.get('X-DWCUE-Project-Session') ?? projectSessionId.value;
        if (!session && (currentProjectForImport.value || headers.has('X-DWCUE-Project-Session')))
          throw new Error('Project session is unavailable; reconnect before editing this show');
        if (session) headers.set('X-DWCUE-Project-Session', session);
      }
      if (init?.body != null && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      if (effectiveAccessToken.value) {
        headers.set('Authorization', `Bearer ${effectiveAccessToken.value}`);
      }
      res = await fetch(url, {
        ...init,
        headers,
        signal: init?.signal ?? AbortSignal.timeout(30000),
      });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[liveplay] rest fetch threw:', e);
      throw e;
    }
    // eslint-disable-next-line no-console
    console.log('[liveplay] rest headers:', res.status, res.statusText, 'for', url);
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`${res.status} ${res.statusText} — ${readableErrorBody(text)}`);
    }
    let parsed: T;
    try {
      parsed = await (res.json() as Promise<T>);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[liveplay] rest json() failed for', url, ':', e);
      throw e;
    }
    // eslint-disable-next-line no-console
    console.log('[liveplay] rest done:', url);
    return parsed;
  }

  // The catalogue reply carries each cue's transport as it was when the engine
  // answered. A cue_state that arrived after the request went out is newer:
  // a slow reply must not bring a stopped cue back as playing.
  let cueEdgeCount = 0;
  const cueEdges = new Map<string, { at: number; transport: number; playhead_seconds: number }>();
  function noteCueEdge(state: { cue_id: string; transport: number; playhead_seconds: number }) {
    cueEdges.set(state.cue_id, { at: ++cueEdgeCount, transport: state.transport, playhead_seconds: state.playhead_seconds });
  }
  async function fetchCues() {
    const requestedAt = cueEdgeCount;
    const next = await rest<ServerCue[]>('/api/cues');
    for (const cue of next) {
      const edge = cueEdges.get(cue.id);
      if (edge && edge.at > requestedAt) {
        cue.transport = edge.transport as any;
        cue.playhead_seconds = edge.playhead_seconds;
      }
    }
    cues.value = next;
    const failed = next.find(c => c.decode_error);
    if (failed) {
      lastError.value = `Playback failed for ${failed.display_name || failed.id}: decoder read error.`;
    }
  }
  async function fetchMixerChannels() {
    mixerChannels.value = await rest<ServerMixerChannel[]>('/api/mixers');
  }
  async function fetchDevices() {
    devices.value = await rest<ServerDeviceInfo[]>('/api/devices');
  }
  // Every show document the engine hands over (whole, header or a page of
  // items) passes through convertLegacyQuickPlayNames here, so an engine that
  // still says the names from before QuickPlay was renamed is understood.
  async function fetchProject(signal?: AbortSignal) {
    return convertLegacyQuickPlayNames(await rest<any>('/api/project', {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : undefined,
    }));
  }
  // Lightweight header — everything except the items tree. Used by the
  // "open project" flow so the workspace shell paints before the items
  // array has even started downloading.
  async function getStateSummary() {
    return rest<any>('/api/state/summary');
  }

  /** Card music: a song through the normal outputs, outside the cue system. */
  async function cardMusic(body?: Record<string, unknown>) {
    return rest<{ active: boolean; itemUuid?: string; ownerUuid?: string; transport?: 'playing' | 'paused' | 'stopped' | 'ended'; playheadSec?: number }>(
      '/api/card-music', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  }

  async function fetchProjectHeader(signal?: AbortSignal) {
    return convertLegacyQuickPlayNames(await rest<{
      name: string;
      version: string;
      folderPath: string;
      createdAt: string;
      lastModified: string;
      theme: any;
      settings: any;
      quickPlaySlots: any[];
      quickPlaySlotKeys: any;
      playbackKeys: any;
      quickPlayItems: any[];
      itemCount: number;
      hasOpenProject: boolean;
      server: { projectFilePath: string; projectSessionId: string; mediaRoot: string;
                audioLoading: boolean; audioLoaded: number; audioTotal: number;
                audioReadiness?: ServerAudioReadiness };
    }>('/api/project/header', {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : undefined,
    }));
  }
  // Paged items. Caller drives the loop; we keep this stateless so it
  // composes with the open-project streaming logic in useProject.
  async function fetchProjectItemsPage(offset = 0, limit = 100, signal?: AbortSignal, expectedSessionId?: string) {
    return convertLegacyQuickPlayNames(await rest<{
      offset: number; limit: number; total: number; items: any[];
    }>(`/api/project/items?offset=${offset}&limit=${limit}`, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : undefined,
      headers: expectedSessionId === undefined ? undefined : { 'X-DWCUE-Project-Session': expectedSessionId },
    }));
  }
  async function fetchProjectProgress(signal?: AbortSignal) {
    return rest<ServerAudioReadiness>('/api/project/progress', { signal });
  }
  async function loadProjectWithDeadline(
    request: { path: string } | { create: { path: string; document: unknown } },
    expectedSessionId?: string,
  ) {
    const createPath = 'create' in request ? request.create.path : undefined;
    const action = createPath === undefined ? 'Open' : 'New Show';
    const endpoint = httpBase.value;
    const token = effectiveAccessToken.value;
    const session = expectedSessionId ?? (projectSessionId.value || undefined);
    const lease = await rest<{ openDeadlineMs?: number; createDeadlineSupported?: boolean; server?: { projectSessionId?: string } }>(
      '/api/project/header?open_deadline=1', { cache: 'no-store' },
    );
    if (httpBase.value !== endpoint || effectiveAccessToken.value !== token) {
      lastError.value = 'Server changed during the show request. Try again.';
      throw new Error(lastError.value);
    }
    if (!Number.isSafeInteger(lease?.openDeadlineMs) ||
        (createPath !== undefined && lease.createDeadlineSupported !== true)) {
      lastError.value = `Update the engine to use safe ${action} from this controller.`;
      throw new Error(lastError.value);
    }
    const boundSession = session ?? (lease.server?.projectSessionId || undefined);
    try {
      return await rest<any>('/api/project/load', {
        method: 'POST',
        headers: boundSession === undefined ? undefined : { 'X-DWCUE-Project-Session': boundSession },
        body: JSON.stringify({ ...request, openDeadlineMs: lease.openDeadlineMs }),
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('410 ')) {
        lastError.value = createPath === undefined
          ? 'Open expired before the engine switched shows.'
          : `New show saved at ${createPath}. Use Open Project when you are ready.`;
      } else if (createPath !== undefined && error instanceof Error && error.message.startsWith('412 ')) {
        lastError.value = 'New Show expired before writing the file. You can try again.';
      } else if (error instanceof Error && ['TimeoutError', 'TypeError', 'AbortError'].includes(error.name) &&
          httpBase.value === endpoint && effectiveAccessToken.value === token) {
        // A lost response can follow an already accepted switch. Rejoin the engine's show.
        forceReconnect();
        if (createPath !== undefined) {
          lastError.value = `New Show did not confirm completion. If the file appears at ${createPath}, use Open Project.`;
        }
      }
      throw error;
    }
  }
  async function loadProjectFromPath(path: string, expectedSessionId?: string) {
    const header = await loadProjectWithDeadline({ path }, expectedSessionId);
    void fetchCues().catch(() => {});
    void fetchMixerChannels().catch(() => {});
    return header;
  }
  async function loadProjectDocument(document: any, createPath: string) {
    return loadProjectWithDeadline({ create: { path: createPath, document } });
  }
  async function saveProjectTo(path?: string, document?: any, signal?: AbortSignal, expectedSessionId?: string) {
    // Authoritative-save: when the caller provides the latest document, send
    // it along so the server replaces its in-memory copy (and re-mirrors per-
    // cue properties to the audio engine) before writing to disk. Belt-and-
    // suspenders against the granular item-diff watcher missing an edit and
    // letting the file save with stale fades / volume / behaviour values.
    const body: Record<string, any> = {};
    if (path) body.path = path;
    if (document) body.document = document;
    return rest<any>('/api/project/save', {
      method: 'POST',
      headers: expectedSessionId === undefined ? undefined : { 'X-DWCUE-Project-Session': expectedSessionId },
      body: JSON.stringify(body),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
        : undefined,
    });
  }
  async function repairProject(): Promise<{ repaired: boolean; issues: string[] }> {
    return rest<any>('/api/project/repair', { method: 'POST', body: '{}' });
  }
  // Automatic copies of the show file, kept by the engine beside the show.
  async function listShowBackups(): Promise<{ name: string; savedAt: number; size: number }[]> {
    const result = await rest<any>('/api/project/backups');
    return Array.isArray(result?.backups) ? result.backups : [];
  }
  // The engine backs up the show as it is now, then reloads it from `name`.
  // A restore reopens the whole show; a large one on a slow drive can take
  // longer than an ordinary request is given, and giving up early would
  // report a failure for a restore the engine still completes.
  const RESTORE_TIMEOUT_MS = 2 * 60 * 1000;
  async function restoreShowBackup(name: string): Promise<void> {
    await rest<any>('/api/project/backups/restore', {
      method: 'POST', body: JSON.stringify({ name }), signal: AbortSignal.timeout(RESTORE_TIMEOUT_MS),
    });
  }
  // Close the project on the server (reset to no-project state). Mirrors the
  // local closeProject() in useProject so the server doesn't keep playing /
  // holding a project we've dismissed.
  async function closeProjectOnServer(expectedSession: string): Promise<{ closed: boolean }> {
    return rest<any>('/api/project/close', { method: 'POST', body: '{}',
      headers: { 'X-DWCUE-Project-Session': expectedSession } });
  }

  // True when the configured server is running on this same machine. Used
  // by import/export flows to decide whether to show the dual-dialog choice
  // (server vs. this computer) — picking files from "this computer" is
  // meaningless when the server IS this computer.
  //
  // We can't rely on hostname alone: the user may connect to a server on
  // their own machine via its LAN IP (192.168.x.x) instead of localhost.
  // The authoritative answer comes from /api/whoami, which reports back
  // whether the server saw the request arrive on its loopback interface.
  // The reactive `isLocalServer` ref is updated on every reconnect.
  const isLocalServer = ref<boolean>(false);

  // Synchronous loopback-hostname check as a fast-path — used as the
  // initial value before /api/whoami answers, and as the fallback when the
  // server isn't reachable yet.
  function urlLooksLocal(url: string): boolean {
    try {
      const h = new URL(url).hostname.toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
    } catch { return false; }
  }
  isLocalServer.value = urlLooksLocal(serverUrl.value);

  async function refreshIsLocalServer(): Promise<void> {
    try {
      const r = await rest<{ clientIp: string; isLocal: boolean }>('/api/whoami');
      isLocalServer.value = !!r.isLocal;
    } catch {
      // Network blip — fall back to URL heuristic so we still have an answer.
      isLocalServer.value = urlLooksLocal(serverUrl.value);
    }
  }

  // Package a project folder server-side into a canonical .dwcuepack archive.
  //  * outputPath set → archive written there on the server; no download token.
  //  * outputPath empty → archive staged in server temp dir; response carries
  //    a single-use download token streamed directly to a local file.
  async function exportProjectArchive(folderPath: string, projectName?: string,
                                      outputPath?: string, expectedSessionId?: string) {
    return rest<{
      archivePath: string;
      size: number;
      downloadToken?: string;
      downloadFilename?: string;
    }>('/api/project/export', {
      method: 'POST',
      headers: expectedSessionId ? { 'X-DWCUE-Project-Session': expectedSessionId } : undefined,
      signal: AbortSignal.timeout(60 * 60 * 1000),
      body: JSON.stringify({
        folderPath,
        projectName: projectName ?? '',
        outputPath:  outputPath  ?? '',
      }),
    });
  }

  // Stream the archive in Electron's main process so large shows never cross
  // the renderer IPC boundary as one giant ArrayBuffer.
  async function downloadArchiveToFile(token: string, folder: string, filename: string) {
    const api = window.electronAPI;
    if (!api?.downloadArchiveToFile) {
      throw new Error('Local archive download is unavailable');
    }
    const result = await api.downloadArchiveToFile({
      baseUrl: httpBase.value,
      token,
      folder,
      filename,
      accessToken: effectiveAccessToken.value,
    });
    if (result.success === false) throw new Error(result.error || 'download failed');
    return result.path;
  }

  // Upload a .dwcuepack archive and have the server extract it
  // into the server-side absolute extractPath.
  async function importProjectArchiveUpload(file: File | Blob,
                                            extractPath: string,
                                            filename?: string) {
    return uploadInChunks<{
      extractPath: string;
      projectFiles: string[];
    }>(file.size, {
      filename: filename ?? (file as File).name ?? 'import.dwcuepack',
      purpose: 'project_import',
      extract_path: extractPath,
    }, (offset, length) => file.slice(offset, offset + length),
    60 * 60 * 1000);
  }

  async function importProjectArchiveFromClientPath(
    filePath: string,
    extractPath: string,
    filename?: string,
  ) {
    const api = (globalThis as any).electronAPI;
    if (!api?.getBinaryFileInfo || !api?.readBinaryFileChunk) {
      throw new Error('Local archive access is unavailable');
    }
    const endpoint = httpBase.value;
    const accessToken = effectiveAccessToken.value;
    const info = await api.getBinaryFileInfo(filePath);
    if (httpBase.value !== endpoint || effectiveAccessToken.value !== accessToken)
      throw new Error('Server changed before archive upload.');
    if (!info?.success || !Number.isSafeInteger(info.size) || info.size < 0) {
      throw new Error(info?.error || 'Could not inspect local archive');
    }
    return uploadInChunks<{
      extractPath: string;
      projectFiles: string[];
    }>(info.size, {
      filename: filename ?? info.name ?? 'import.dwcuepack',
      purpose: 'project_import',
      extract_path: extractPath,
    }, async (offset, length) => {
      const chunk = await api.readBinaryFileChunk(filePath, offset, length);
      if (!chunk?.success || !(chunk.data instanceof ArrayBuffer)) {
        throw new Error(chunk?.error || 'Could not read local archive');
      }
      return chunk.data;
    }, 60 * 60 * 1000);
  }

  // Have the server extract a .dwcuepack archive that already exists
  // on its filesystem (chosen via the server file browser).
  async function importProjectArchiveFromServer(archivePath: string,
                                                extractPath: string) {
    return rest<{ extractPath: string; projectFiles: string[] }>(
      '/api/project/import',
      {
        method: 'POST',
        body: JSON.stringify({ archivePath, extractPath }),
        signal: AbortSignal.timeout(60 * 60 * 1000),
      });
  }
  // PUT the full project document. Server replaces in-memory state and
  // re-mirrors audio items into the engine.
  async function replaceProjectDocument(document: any, expectedSessionId?: string) {
    return rest<any>('/api/project/document', {
      method: 'PUT',
      headers: expectedSessionId === undefined ? undefined : { 'X-DWCUE-Project-Session': expectedSessionId },
      body: JSON.stringify(document),
    }).then(p => { fetchCues(); fetchMixerChannels(); return p; });
  }

  // ---- Item CRUD (server is the source of truth for project state) ----
  // `quickPlayOnly` routes the item into the server document's separate
  // quickPlayItems array (QuickPlay slots), not the playlist tree — keeping the two
  // lists distinct while still registering the cue with the engine.
  async function addProjectItem(item: any, parentUuid: string = '', quickPlayOnly: boolean = false) {
    return rest<any>('/api/project/items', {
      method: 'POST',
      body: JSON.stringify({ item, parentUuid, quickPlayOnly }),
    }).then(p => { fetchCues(); return p; });
  }
  async function updateProjectItem(uuid: string, patch: any, clientMutationId: string, expectedSessionId?: string) {
    return rest<any>(`/api/project/items/${encodeURIComponent(uuid)}`, {
      method: 'PATCH',
      headers: {
        'X-DWCUE-Mutation-ID': clientMutationId,
        ...(expectedSessionId !== undefined && { 'X-DWCUE-Project-Session': expectedSessionId }),
      },
      body: JSON.stringify(patch),
    });
  }
  async function removeProjectItem(uuid: string) {
    return rest<any>(`/api/project/items/${encodeURIComponent(uuid)}`, {
      method: 'DELETE',
    }).then(p => { fetchCues(); return p; });
  }
  async function reorderProjectItems(uuids: string[], parentUuid: string = '') {
    return rest<any>('/api/project/items/reorder', {
      method: 'POST',
      body: JSON.stringify({ uuids, parentUuid }),
    });
  }
  function shuffleProjectItems(before: string[], parentUuid: string, expectedSessionId: string) {
    return rest<{ status: 'ok'; uuids: string[] } | { status: 'playing' | 'changed' | 'tooFew' | 'linked' | 'upcoming' }>('/api/project/items/shuffle', {
      method: 'POST',
      headers: { 'X-DWCUE-Project-Session': expectedSessionId },
      body: JSON.stringify({ before, parentUuid }),
    });
  }

  // Transport by item uuid (preferred over cue_id — preserves duckingBehavior
  // and inPoint semantics on the server side). An optional start position lets
  // Properties audition from its playhead; ordinary plays still start at In.
  // The server routes group uuids through trigger_item so startBehavior fires.
  async function auditionItem(uuid: string, startSeconds: number): Promise<PlaybackInstance | null> {
    let instance: PlaybackInstance | null = null;
    const ok = await wsSend({ type: 'audition', item_uuid: uuid, start_seconds: startSeconds }, true, (value) => {
      if (!value || typeof value !== 'object') return;
      const receipt = value as Partial<PlaybackInstance>;
      if (typeof receipt.trigger_seq === 'number' && Number.isSafeInteger(receipt.trigger_seq) &&
          receipt.trigger_seq > 0 && typeof receipt.project_session_id === 'string' && receipt.project_session_id)
        instance = { trigger_seq: receipt.trigger_seq, project_session_id: receipt.project_session_id };
    });
    return ok ? instance : null;
  }

  function stopItemInstance(uuid: string, instance: PlaybackInstance) {
    // A separate command fails closed on older engines; never fall back to UUID-only stop.
    return wsSend({ type: 'stop_instance', item_uuid: uuid, ...instance }, true);
  }

  function playItem(uuid: string, startSeconds?: number) {
    return wsSend({
      type: 'play',
      item_uuid: uuid,
      ...(Number.isFinite(startSeconds) ? { start_seconds: startSeconds } : {}),
    }, true);
  }
  function stopItem(uuid: string)  { return wsSend({ type: 'stop', item_uuid: uuid }, true); }
  function pauseItem(uuid: string) { return wsSend({ type: 'pause', item_uuid: uuid }, true); }
  function resumeItem(uuid: string){ return wsSend({ type: 'resume', item_uuid: uuid }, true); }
  function pauseCueId(cueId: string) { return wsSend({ type: 'pause', cue_id: cueId }, true); }
  function resumeCueId(cueId: string){ return wsSend({ type: 'resume', cue_id: cueId }, true); }
  // Tell the server which item to play when the currently-playing item's
  // end-behavior fires "next". Pass null to clear.
  function setNextItem(uuid: string | null): Promise<boolean> {
    return wsSend({ type: 'set_next_item', item_uuid: uuid ?? '' }, true);
  }

  // ---- Shared operator UI state --------------------------------------
  // Selection, Show Mode and the display locale live on the server so every
  // client and control surface (Bitfocus Companion) agrees on them. These
  // senders are fire-and-forget: the server echoes the change back as a
  // doc_patch, and that echo — not the local call — is what updates state.
  function setSelection(uuid: string | null) {
    wsSend({ type: 'set_selection', item_uuid: uuid ?? '' });
  }
  function stepSelection(delta: number) {
    wsSend({ type: 'select_step', delta });
  }
  // Omit `enabled` to toggle.
  function setShowMode(enabled?: boolean) {
    wsSend(enabled === undefined
      ? { type: 'set_show_mode' }
      : { type: 'set_show_mode', enabled });
  }
  function setServerLocale(locale: string) {
    wsSend({ type: 'set_locale', locale });
  }
  // Low-latency seek over the WebSocket so scrub bars feel responsive. The
  // REST endpoint is still available for callers that want a guaranteed
  // ack (mostly tooling) — see seekItemREST below.
  function seekItem(uuid: string, seconds: number) {
    wsSend({ type: 'seek', item_uuid: uuid, seconds });
  }
  function seekCueId(cueId: string, seconds: number) {
    wsSend({ type: 'seek', cue_id: cueId, seconds });
  }
  function setPreviewRange(inSeconds: number, outSeconds: number, loop: boolean) {
    return wsSend({
      type: 'preview_range',
      in_seconds: inSeconds,
      out_seconds: outSeconds,
      loop,
    }, true);
  }
  async function seekItemREST(uuid: string, seconds: number) {
    return rest<any>(`/api/project/items/${encodeURIComponent(uuid)}/seek`, {
      method: 'POST',
      body: JSON.stringify({ seconds }),
    });
  }

  // QuickPlay slot bindings.
  async function setQuickPlaySlot(slot: number, itemUuid: string) {
    return rest<any>('/api/project/quickplay', {
      method: 'POST',
      body: JSON.stringify({ slot, itemUuid }),
    });
  }
  async function clearQuickPlaySlot(slot: number) {
    return rest<any>(`/api/project/quickplay/${slot}`, { method: 'DELETE' });
  }

  // Preview (DJ-style pre-listening on settings.previewDevice).
  async function startPreview(itemUuid: string) {
    transportActivity.value++;
    return rest<any>('/api/preview', {
      method: 'POST',
      body: JSON.stringify({ itemUuid }),
    });
  }
  async function stopPreview() {
    return rest<any>('/api/preview', { method: 'DELETE' });
  }
  async function fetchPreviewState() {
    return rest<{ active: boolean; itemUuid: string; cueId: string;
      revision?: number; project_session_id?: string }>('/api/preview');
  }

  // Master gain (dB). Server is the authority — REST POST persists and
  // broadcasts to every client via master_gain_changed doc_patch.
  async function setMasterGainDb(db: number) {
    return rest<any>('/api/master/gain', {
      method: 'POST',
      body: JSON.stringify({ db }),
    });
  }
  async function fetchMasterGainDb() {
    return rest<{ db: number }>('/api/master/gain');
  }

  // Per-output-channel gain. Broadcasts output_channel_gain_changed to all clients.
  async function setOutputChannelGainDb(channel: number, db: number) {
    return rest<any>(`/api/master/channels/${channel}/gain`, {
      method: 'POST',
      body: JSON.stringify({ db }),
    });
  }

  // Reactive map of per-output-channel gains (channel index → dB).
  const outputChannelGains = ref<Record<number, number>>({});

  // Theme + settings shallow-merge patches.
  async function patchTheme(patch: any) {
    return rest<any>('/api/project/theme', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
  async function replaceProjectPicture(destination: string, before: unknown, after: { card: import('~/types/card').CardDocument | null; image: string }, expectedSessionId: string, clientMutationId: string) {
    return rest<{ ok: true }>('/api/project/picture', {
      method: 'POST',
      headers: { 'X-DWCUE-Project-Session': expectedSessionId, 'X-DWCUE-Mutation-ID': clientMutationId },
      body: JSON.stringify({ destination, before, after }),
    });
  }
  async function patchSettings(patch: any, expectedSessionId?: string) {
    return rest<any>('/api/project/settings', {
      method: 'PATCH',
      headers: expectedSessionId === undefined ? undefined : { 'X-DWCUE-Project-Session': expectedSessionId },
      body: JSON.stringify(patch),
    });
  }
  async function addCueFromPath(filePath: string, displayName?: string) {
    const cue = await rest<ServerCue>('/api/cues', {
      method: 'POST',
      body: JSON.stringify({ file_path: filePath, display_name: displayName }),
    });
    // Refresh the cue list in the background — callers need the new cue id
    // (already returned by POST), they should NOT block on a secondary fetch.
    // Awaiting this was deadlocking play() when the GET stalled.
    fetchCues().catch(() => { /* best-effort */ });
    return cue;
  }
  async function removeCue(cueId: CueId) {
    await rest(`/api/cues/${encodeURIComponent(cueId)}`, { method: 'DELETE' });
    cues.value = cues.value.filter(c => c.id !== cueId);
  }
  async function setCueLtc(cueId: CueId, enabled: boolean, fps: number, offsetNs: number) {
    return rest(`/api/cues/${encodeURIComponent(cueId)}/ltc`, {
      method: 'POST',
      body: JSON.stringify({ enabled, fps, offset_ns: offsetNs }),
    });
  }

  // ---- Routing ------------------------------------------------------
  async function routeItemToMixer(cue: CueId, sourceCh: number,
                                  mixer: MixerChannelId, gainDb = 0) {
    return rest('/api/routing/item_to_mixer', {
      method: 'POST',
      body: JSON.stringify({ cue, source_channel: sourceCh, mixer, gain_db: gainDb }),
    });
  }
  async function routeMixerToMaster(mixer: MixerChannelId,
                                    masterChannel: MasterChannelIndex,
                                    gainDb = 0) {
    return rest('/api/routing/mixer_to_master', {
      method: 'POST',
      body: JSON.stringify({ mixer, master_channel: masterChannel, gain_db: gainDb }),
    });
  }
  async function assignMasterToDevice(masterChannel: MasterChannelIndex,
                                      device: DeviceId, hwChannel: number) {
    return rest('/api/routing/master_to_device', {
      method: 'POST',
      body: JSON.stringify({ master_channel: masterChannel, device, hw_channel: hwChannel }),
    });
  }
  async function createMixerChannel(name: string) {
    const out = await rest<{ id: MixerChannelId }>('/api/mixers', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    fetchMixerChannels().catch(() => {});   // fire-and-forget refresh
    return out.id;
  }
  async function removeMixerChannel(id: MixerChannelId) {
    await rest(`/api/mixers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    fetchMixerChannels().catch(() => {});
  }

  // ---- Devices ------------------------------------------------------
  async function openDevice(name = '', channels = 2) {
    const out = await rest<{ device_id: DeviceId }>('/api/devices/open', {
      method: 'POST',
      body: JSON.stringify({ name, channels }),
    });
    fetchDevices().catch(() => {});
    return out.device_id;
  }
  async function closeDevice(id: DeviceId) {
    await rest('/api/devices/close', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
    fetchDevices().catch(() => {});
  }
  async function recoverDevice(id: DeviceId) {
    return rest<{ accepted: true; request_id: number }>(
      `/api/devices/${encodeURIComponent(id)}/recover`,
      { method: 'POST' },
    );
  }

  // ---- Filesystem ---------------------------------------------------
  // filter: 'audio' (default), 'all', or a comma-separated extension list.
  // The server enforces it; the client only passes it through.
  async function listServerPath(path: string, filter: string = 'audio') {
    const url = '/api/fs/list?path=' + encodeURIComponent(path) +
                '&filter=' + encodeURIComponent(filter);
    return rest<ServerFsListing>(url);
  }
  async function createServerDirectory(path: string) {
    return rest<{ path: string }>('/api/fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  // ---- Upload -------------------------------------------------------
  async function uploadInChunks<T>(
    size: number,
    start: Record<string, unknown>,
    readChunk: (offset: number, length: number) =>
      Blob | ArrayBuffer | Promise<Blob | ArrayBuffer>,
    finishTimeoutMs = 30000,
    expectedSessionId?: string,
  ): Promise<T> {
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new RangeError('upload failed: invalid source size');
    }
    const endpoint = httpBase.value;
    const accessToken = effectiveAccessToken.value;
    const sameServer = () => httpBase.value === endpoint && effectiveAccessToken.value === accessToken;
    const session = await rest<{ upload_id: string; chunk_size: number }>(
      '/api/upload/start', {
        method: 'POST',
        headers: expectedSessionId ? { 'X-DWCUE-Project-Session': expectedSessionId } : undefined,
        body: JSON.stringify({ ...start, size }),
      });
    if (!/^[0-9a-f]{64}$/.test(session.upload_id)) {
      throw new Error('upload failed: invalid server upload session');
    }

    const uploadPath = `/api/upload/${session.upload_id}`;
    try {
      if (!Number.isSafeInteger(session.chunk_size) ||
          session.chunk_size < 64 * 1024 ||
          session.chunk_size > 8 * 1024 * 1024) {
        throw new Error('upload failed: invalid server chunk size');
      }
      for (let offset = 0; offset < size; offset += session.chunk_size) {
        const length = Math.min(session.chunk_size, size - offset);
        const body = await readChunk(offset, length);
        const bodyBytes = body instanceof Blob ? body.size : body.byteLength;
        if (bodyBytes !== length) {
          throw new Error('upload failed: source file changed while reading');
        }
        if (!sameServer()) throw new Error('Server changed during upload.');
        await rest(`${uploadPath}?offset=${offset}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body,
          signal: AbortSignal.timeout(120000),
        });
      }
      if (!sameServer()) throw new Error('Server changed during upload.');
      return await rest<T>(`${uploadPath}/finish`, {
        method: 'POST',
        signal: AbortSignal.timeout(finishTimeoutMs),
      });
    } catch (error) {
      if (sameServer()) await rest(uploadPath, {
        method: 'DELETE',
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
      throw error;
    }
  }

  async function uploadFile(file: File | Blob, filename?: string, expectedSessionId = projectSessionId.value) {
    return uploadInChunks<{ saved: string[] }>(file.size, {
      filename: filename ?? (file as File).name ?? 'audio',
    }, (offset, length) => file.slice(offset, offset + length), 30000, expectedSessionId);
  }

  // ---- Waveform fetch queue + cache --------------------------------
  // Caps concurrent waveform requests to avoid overwhelming the server
  // when many items enter the viewport simultaneously (e.g. initial mount).
  const WAVEFORM_CONCURRENCY = 3;
  const waveformCache = new Map<string, ServerWaveform>();
  let waveformInFlight = 0;
  const waveformQueue: Array<() => void> = [];

  function drainWaveformQueue() {
    while (waveformInFlight < WAVEFORM_CONCURRENCY && waveformQueue.length > 0) {
      const next = waveformQueue.shift()!;
      next();
    }
  }

  function appendAnalysisRange(params: URLSearchParams, range?: WaveformAnalysisRange) {
    if (Number.isFinite(range?.startMs)) {
      params.set('analysis_start_ms', String(Math.max(0, Math.round(range!.startMs!))));
    }
    if (Number.isFinite(range?.endMs)) {
      params.set('analysis_end_ms', String(Math.max(0, Math.round(range!.endMs!))));
    }
  }

  async function fetchWaveform(
    cueId: CueId,
    buckets = 1000,
    range?: WaveformAnalysisRange,
  ): Promise<ServerWaveform> {
    const params = new URLSearchParams({ buckets: String(buckets) });
    appendAnalysisRange(params, range);
    const key = `${cueId}:${params}`;
    if (waveformCache.has(key)) return waveformCache.get(key)!;

    return new Promise<ServerWaveform>((resolve, reject) => {
      const execute = async () => {
        waveformInFlight++;
        try {
          const data = await rest<ServerWaveform>(
            `/api/waveform/${encodeURIComponent(cueId)}?${params}`);
          waveformCache.set(key, data);
          resolve(data);
        } catch (e) {
          reject(e);
        } finally {
          waveformInFlight--;
          drainWaveformQueue();
        }
      };
      if (waveformInFlight < WAVEFORM_CONCURRENCY) {
        execute();
      } else {
        waveformQueue.push(execute);
      }
    });
  }

  function invalidateWaveformCache(cueId?: CueId) {
    if (cueId) {
      for (const key of waveformCache.keys()) {
        if (key.startsWith(`${cueId}:`)) waveformCache.delete(key);
      }
    } else {
      waveformCache.clear();
    }
  }
  async function fetchMetadata(path: string, signal?: AbortSignal) {
    return rest('/api/metadata?path=' + encodeURIComponent(path), {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
        : undefined,
    });
  }

  async function verifyAudioFile(path: string, fileRevision: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ path, verify_revision: fileRevision });
    return rest<Pick<ServerWaveform, 'file_revision' | 'duration_ms' | 'sample_rate' | 'source_channels'> & { verified: boolean }>(
      `/api/waveform_path?${params}`, {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : undefined,
      });
  }

  // Compute a waveform for an arbitrary server-side file path. Used right
  // after import so the client can show a waveform without the file needing
  // to be a registered engine cue yet.
  async function fetchWaveformByPath(
    filePath: string,
    buckets = 1000,
    range?: WaveformAnalysisRange,
    signal?: AbortSignal,
  ): Promise<ServerWaveform> {
    const params = new URLSearchParams({ path: filePath, buckets: String(buckets) });
    appendAnalysisRange(params, range);
    return rest<ServerWaveform>(`/api/waveform_path?${params}`, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : undefined,
    });
  }

  // A copy of a long video from a slow USB drive or network share can take
  // minutes. The engine keeps copying whatever the window does, so giving up
  // early only leaves the operator unsure, or copying the file twice.
  const MEDIA_COPY_TIMEOUT_MS = 60 * 60 * 1000;

  // Copy a server-side file into the project's media root. Returns the
  // absolute path of the copy. A no-op (returns the same path) if the file
  // is already inside the media root.
  async function copyToMedia(sourcePath: string, signal?: AbortSignal): Promise<string> {
    return (await copyToMediaResult(sourcePath, 'keep', signal)).destPath;
  }

  async function copyToMediaResult(
    sourcePath: string,
    duplicatePolicy: 'reuse' | 'skip' | 'keep',
    signal?: AbortSignal,
  ): Promise<{ destPath: string; duplicate: boolean; reused: boolean; skipped: boolean }> {
    const folder = currentProjectForImport.value?.folderPath.replace(/[\\/]+$/, '');
    if (!folder) throw new Error('Open a project before importing media.');
    const result = await rest<{
      dest_path: string;
      duplicate?: boolean;
      reused?: boolean;
      skipped?: boolean;
    }>('/api/copy_to_media', {
      method: 'POST',
      body: JSON.stringify({
        source_path: sourcePath,
        duplicate_policy: duplicatePolicy,
        expected_project_file_path: detachedProjectForImport.value?.projectPath ?? projectPathForImport.value,
        expected_media_root: `${folder}/media`,
      }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(MEDIA_COPY_TIMEOUT_MS)])
        : AbortSignal.timeout(MEDIA_COPY_TIMEOUT_MS),
    });
    return {
      destPath: result.dest_path,
      duplicate: result.duplicate === true,
      reused: result.reused === true,
      skipped: result.skipped === true,
    };
  }

  // Land a file dropped from the OS into the server's media root and return
  // the absolute server path it now lives at (or null on failure).
  //
  // Two transports, picked automatically so this works regardless of where the
  // server runs:
  //   * Local server — when Electron can give us the dropped file's OS path and
  //     the server shares this filesystem, ask the server to copy it in place
  //     (no byte transfer over the wire).
  //   * Remote server / browser / no path — upload bounded file slices.
  // copyToMedia failing (e.g. a remote server that can't see the path) falls
  // back to upload, so a misdetected "local" server still works.
  async function resolveDroppedFileToMedia(file: File): Promise<string | null> {
    const project = currentProjectForImport.value;
    const projectPath = projectPathForImport.value;
    const detached = detachedProjectForImport.value ? { ...detachedProjectForImport.value } : null;
    const isCurrent = () => detached
      ? sameQuickPlayMutationIdentity(detachedProjectForImport.value, detached)
      : currentProjectForImport.value === project && projectPathForImport.value === projectPath;
    const osPath = (import.meta.client && (window as any).electronAPI?.getFilePath)
      ? (window as any).electronAPI.getFilePath(file)
      : null;
    if (osPath && isLocalServer.value) {
      try {
        // An identical file already in the show's media is used again, as the
        // file picker does, instead of a second copy beside it.
        const path = (await copyToMediaResult(osPath, 'reuse')).destPath;
        if (!isCurrent()) throw new DOMException('Project changed during import', 'AbortError');
        return path;
      } catch (e) {
        if (!isCurrent()) throw new DOMException('Project changed during import', 'AbortError');
        if (e instanceof Error && /^4\d\d\b/.test(e.message) && !/^404\b/.test(e.message)) throw e;
        // A copy that ran out of time may still be running in the engine:
        // uploading now would land the same file twice.
        if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw e;
        console.warn('[import] copyToMedia failed, uploading bytes instead:', e);
      }
    }
    if (!isCurrent()) throw new DOMException('Project changed during import', 'AbortError');
    try {
      const res = await uploadFile(file, file.name);
      return res?.saved?.[0] ?? null;
    } catch (e) {
      console.error('[import] upload failed:', e);
      return null;
    }
  }

  // Queue an async waveform generation on the server. Returns immediately;
  // the result arrives as a { op: 'waveform_ready', item_uuid, channels, ... }
  // doc_patch over WebSocket once computation finishes.
  // Pass force=true to delete any cached waveform file and recompute from scratch.
  async function requestWaveformGeneration(path: string, itemUuid: string, force = false, fileRevision?: string): Promise<void> {
    await rest('/api/waveform_generate', {
      method: 'POST',
      body: JSON.stringify({ path, item_uuid: itemUuid, force, file_revision: fileRevision }),
    });
  }

  // ---- Cleanup ------------------------------------------------------
  function destroy() {
    disconnect();
  }

  return reactive({
    // state
    serverUrl,
    projectSessionId,
    accessToken,
    effectiveAccessToken,
    connected,
    reconnecting,
    connectionLost,
    showVerification,
    cueStartsBlocked,
    failedReconnectAttempts,
    lastError,
    lastErrorEvent,
    stopAllStatus,
    transportActivity,
    cues,
    mixerChannels,
    devices,
    meters,

    // config
    configureManagedConnection,
    configureRemoteConnection,
    clearLastError,

    // lifecycle
    connect,
    disconnect,
    forceReconnect,
    destroy,
    onMeters,
    onCueState,
    onDocPatch,
    onPlaybackSnapshot,
    onReconnected,

    // transport
    play,
    stop,
    go,
    cueToContinue,
    stopAll,
    setGainDb,
    setFade,
    setCueLtc,
    ping,

    // catalogue
    fetchCues,
    fetchMixerChannels,
    fetchDevices,
    addCueFromPath,
    removeCue,
    createMixerChannel,
    removeMixerChannel,

    // routing
    routeItemToMixer,
    routeMixerToMaster,
    assignMasterToDevice,

    // devices
    openDevice,
    closeDevice,
    recoverDevice,

    // fs / uploads / waveform
    listServerPath,
    createServerDirectory,
    uploadFile,
    fetchWaveform,
    fetchWaveformByPath,
    copyToMedia,
    copyToMediaResult,
    resolveDroppedFileToMedia,
    requestWaveformGeneration,
    invalidateWaveformCache,
    fetchMetadata,
    verifyAudioFile,

    // project I/O
    fetchProject,
    fetchProjectHeader,
    getStateSummary,
    cardMusic,
    fetchProjectItemsPage,
    fetchProjectProgress,
    loadProjectFromPath,
    loadProjectDocument,
    replaceProjectDocument,
    saveProjectTo,
    repairProject,
    listShowBackups,
    restoreShowBackup,
    closeProjectOnServer,
    isLocalServer,
    refreshIsLocalServer,
    exportProjectArchive,
    downloadArchiveToFile,
    importProjectArchiveUpload,
    importProjectArchiveFromClientPath,
    importProjectArchiveFromServer,

    // item CRUD via server
    addProjectItem,
    updateProjectItem,
    removeProjectItem,
    reorderProjectItems,
    shuffleProjectItems,

    // transport by item uuid
    playItem,
    auditionItem,
    stopItemInstance,
    stopItem,
    pauseItem,
    resumeItem,
    pauseCueId,
    resumeCueId,
    setNextItem,

    // shared operator UI state (server-owned; mirrored to every client)
    setSelection,
    stepSelection,
    setShowMode,
    setServerLocale,

    seekItem,
    seekCueId,
    setPreviewRange,
    seekItemREST,
    setMasterGainDb,
    fetchMasterGainDb,
    outputChannelGains,
    setOutputChannelGainDb,

    // QuickPlay bindings
    setQuickPlaySlot,
    clearQuickPlaySlot,

    // theme + settings
    patchTheme,
    patchSettings,
    replaceProjectPicture,

    // preview
    startPreview,
    stopPreview,
    fetchPreviewState,
  });
}
