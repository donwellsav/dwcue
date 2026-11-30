import type { CardItem } from '~/types/project';
import { prepareCardForOutput } from '~/utils/cardOutput';

/** Deliberate playlist-card output; never called by opening/editing Cards. */
export function useStandaloneCard() {
  const { currentProject } = useProject();
  async function showCard(item: CardItem, startTimers = true, origin: 'playlist' | 'quickplay' = 'quickplay') {
    if (!window.cardStudio) throw new Error('Card output requires the desktop app.');
    const isCurrent = async () => {
      const summary = await useLiveplayServer().getStateSummary();
      return summary.active_card === item.uuid;
    };
    const card = await prepareCardForOutput(item.card, currentProject.value?.settings.countdownColorBands);
    if (!await isCurrent()) return false;
    const status = await window.cardStudio.apply(card, origin);
    if (!await isCurrent()) return false;
    await window.cardStudio.selectOutput(true);
    if (!await isCurrent()) {
      await window.cardStudio.stopPlayback();
      return false;
    }
    if (startTimers) {
      for (const timer of status.snapshot.timers) {
        if (!await isCurrent()) {
          await window.cardStudio.stopPlayback();
          return false;
        }
        // ON replays an ended countdown/target without resetting a running or
        // paused timer. This keeps repeat manual playback predictable.
        if (!timer.running && timer.mode !== 'countup' && timer.valueMs <= 0) {
          await window.cardStudio.timer(timer.id, 'reset', undefined, card.id, timer.runId);
        }
        await window.cardStudio.timer(timer.id, 'start', undefined, card.id, timer.runId);
      }
    }
    return true;
  }
  async function returnToCuePicture() {
    if (!window.cardStudio) return;
    const { activeCues } = useAudioEngine();
    const activeUuid = [...activeCues.value.keys()].find(uuid => useProject().findItemByUuid(uuid)?.type === 'card');
    if (activeUuid) {
      if (!await useLiveplayServer().stopItem(activeUuid)) throw new Error('Could not stop the active card cue.');
    } else {
      await window.cardStudio.stopPlayback();
    }
  }
  return { showCard, returnToCuePicture };
}
