import type { CardItem } from '~/types/project';

/** Manual playlist operation shared by buttons, keyboard, MIDI and card timers. */
export function useManualPlaylistPlayback() {
  const { findItemByUuid, selectedItems } = useProject();
  async function showPlaylistCard(card: CardItem) {
    return useLiveplayServer().playItem(card.uuid);
  }
  async function playNext() {
    const engine = useAudioEngine();
    if (!engine.effectiveNextUuid.value) return false;
    // Cards and media share the exact native GO path. The card_play event
    // starts the card runtime and its timers; no alternate transport shortcut.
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
