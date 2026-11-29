import type { CardItem } from '~/types/project';

/** Manual playlist operation shared by buttons, keyboard, MIDI and card timers. */
export function useManualPlaylistPlayback() {
  const { findItemByUuid, selectedItems } = useProject();
  async function showPlaylistCard(card: CardItem) {
    return useLiveplayServer().playItem(card.uuid);
  }
  async function playNext() {
    const engine = useAudioEngine();
    const uuid = engine.effectiveNextUuid.value;
    if (!uuid) return false;
    const item = findItemByUuid(uuid);
    if (item?.type === 'card') return showPlaylistCard(item);
    return engine.playNext();
  }
  async function playSelected() {
    const uuid = Array.from(selectedItems.value).pop();
    if (!uuid) return false;
    const item = findItemByUuid(uuid);
    if (item?.type === 'card') return showPlaylistCard(item);
    if (item?.type === 'audio') return useAudioEngine().playCue(item);
    return false;
  }
  return { showPlaylistCard, playNext, playSelected };
}
