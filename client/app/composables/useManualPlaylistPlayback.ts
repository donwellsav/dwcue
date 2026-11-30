import type { CardItem } from '~/types/project';
import { useStandaloneCard } from './useStandaloneCard';

/** Manual playlist operation shared by buttons, keyboard, MIDI and card timers. */
export function useManualPlaylistPlayback() {
  const { findItemByUuid, selectedItems } = useProject();
  async function showPlaylistCard(card: CardItem) {
    const played = await useLiveplayServer().playItem(card.uuid);
    if (!played) return false;
    try {
      const applied = await useStandaloneCard().showCard(card, true, 'playlist');
      if (!applied) {
        await useLiveplayServer().stopItem(card.uuid).catch(() => false);
        return false;
      }
      return true;
    } catch (cause) {
      await useLiveplayServer().stopItem(card.uuid).catch(() => false);
      throw cause;
    }
  }
  async function playNext() {
    const engine = useAudioEngine();
    const uuid = engine.effectiveNextUuid.value;
    if (!uuid) return false;
    const item = findItemByUuid(uuid);
    const played = await engine.playNext();
    if (!played) return false;
    const summary = await useLiveplayServer().getStateSummary();
    const cardUuid = summary.active_card || (item?.type === 'card' ? item.uuid : '');
    const card = cardUuid ? findItemByUuid(cardUuid) : null;
    if (card?.type === 'card') {
      try {
        // Native GO owns the cue transition; this applies its card runtime even
        // if a renderer event arrives late. Applying the same card is idempotent.
        const applied = await useStandaloneCard().showCard(card, true, 'playlist');
        if (!applied) {
          await useLiveplayServer().stopItem(card.uuid).catch(() => false);
          return false;
        }
      } catch (cause) {
        await useLiveplayServer().stopItem(card.uuid).catch(() => false);
        throw cause;
      }
    }
    return true;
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
