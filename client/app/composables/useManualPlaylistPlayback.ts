import type { CardItem } from '~/types/project';
import { useStandaloneCard } from './useStandaloneCard';
import { followingPlaylistMedia } from '~/utils/playlistMedia';

/** Manual playlist operation shared by buttons, keyboard, MIDI and card timers. */
export function useManualPlaylistPlayback() {
  const { findItemByUuid, findItemByIndex, selectedItems } = useProject();
  const currentCardUuid = useState<string>('playlist-current-card-uuid', () => '');
  async function armFollowing(card: CardItem) {
    const next = followingPlaylistMedia(card, findItemByIndex);
    return useAudioEngine().setNextItem(next?.uuid ?? '');
  }
  async function showPlaylistCard(card: CardItem) {
    const shown = await useStandaloneCard().showCard(card, true, 'playlist');
    if (!shown) return false;
    currentCardUuid.value = card.uuid;
    if (!await armFollowing(card)) throw new Error('The card is on, but the next playlist item could not be armed.');
    return true;
  }
  async function playNext() {
    const engine = useAudioEngine();
    const uuid = engine.effectiveNextUuid.value;
    if (!uuid) return false;
    const item = findItemByUuid(uuid);
    if (item?.type === 'card') return showPlaylistCard(item);
    // Leaving a manual card must restore ordinary cue/assigned-card routing.
    if (window.cardStudio) {
      const status = await window.cardStudio.status();
      if (status.outputSelected) await window.cardStudio.selectOutput(false);
    }
    const played = await engine.playNext();
    if (played) currentCardUuid.value = '';
    return played;
  }
  async function playSelected() {
    const uuid = Array.from(selectedItems.value).pop();
    if (!uuid) return false;
    const item = findItemByUuid(uuid);
    if (item?.type === 'card') return showPlaylistCard(item);
    if (item?.type === 'audio') {
      const played = await useAudioEngine().playCue(item);
      if (played) currentCardUuid.value = '';
      return played;
    }
    return false;
  }
  return { showPlaylistCard, playNext, playSelected };
}
