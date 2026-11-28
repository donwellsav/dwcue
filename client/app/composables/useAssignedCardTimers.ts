import { computed, onBeforeUnmount, watch } from 'vue';
import type { AudioItem, GroupItem, PlaylistItem } from '~/types/project';
import type { CardDocument } from '~/types/card';

/** The control window owns assignment lifecycle, even with video output closed. */
export function useAssignedCardTimers() {
  const { currentProject, activeCues, findItemByUuid } = useProject();
  const server = useLiveplayServer();
  const session = computed(() => server.projectSessionId || null);
  const topology = computed(() => {
    const parents = new Map<string, GroupItem[]>();
    const groups: GroupItem[] = [];
    const walk = (items: PlaylistItem[], ancestors: GroupItem[]) => {
      for (const item of items) {
        parents.set(item.uuid, ancestors);
        if (item.type === 'group') { groups.push(item); walk(item.children, [...ancestors, item]); }
      }
    };
    walk(currentProject.value?.items ?? [], []);
    return { parents, groups };
  });
  // Meter positions are deliberately absent: only transport edges and assignment
  // changes cross IPC. Native clocks keep ticking without renderer polling.
  const transport = computed(() => JSON.stringify([...activeCues.value].map(([uuid, cue]) => [uuid, cue.isPaused, cue.triggerSeq])));
  const assignments = computed(() => [currentProject.value?.settings.videoStandbyCard, ...topology.value.groups.map(group => group.card)]);
  const enabled = computed(() => currentProject.value?.settings.videoCardWhenNoVideo !== false);
  const healthy = computed(() => server.connected && server.devices.some(device => device.is_clock_master === true && device.runtime_state === 'running'));
  const stop = watch([transport, assignments, enabled, healthy, session], () => {
    // Reconnection is not a new group start. Keep native clocks while the
    // transport projection is temporarily unavailable.
    if (!server.connected) return;
    const scopes = new Map<string, { key: string; card: CardDocument | null | undefined; playing: boolean }>();
    for (const [uuid, cue] of activeCues.value) {
      const item = findItemByUuid(uuid);
      if (item?.type !== 'audio' || item.hasVideo) continue;
      const playing = !cue.isPaused && healthy.value;
      scopes.set('playlist', { key: 'playlist', card: currentProject.value?.settings.videoStandbyCard, playing: playing || scopes.get('playlist')?.playing === true });
      for (const group of topology.value.parents.get(uuid) ?? []) {
        const key = `group:${group.uuid}`;
        scopes.set(key, { key, card: group.card, playing: playing || scopes.get(key)?.playing === true });
      }
    }
    void window.cardStudio?.syncAssigned(session.value, [...scopes.values()], enabled.value).catch(error => {
      console.error('Could not synchronize assigned card timers:', error);
    });
  }, { immediate: true, deep: true });
  onBeforeUnmount(() => {
    stop();
    void window.cardStudio?.syncAssigned(null, [], false).catch(error => console.error('Could not clear assigned card timers:', error));
  });
}
