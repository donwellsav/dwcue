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
    const stopIfOwn = async () => {
      const status = await window.cardStudio!.status();
      if (status.document?.id === item.card.id) await window.cardStudio!.stopPlayback();
    };
    const card = await prepareCardForOutput(item.card, currentProject.value?.settings.countdownColorBands);
    if (!await isCurrent()) return false;
    const status = await window.cardStudio.apply(card, origin);
    if (!await isCurrent()) {
      await stopIfOwn();
      return false;
    }
    await window.cardStudio.selectOutput(true);
    if (!await isCurrent()) {
      await stopIfOwn();
      return false;
    }
    if (startTimers) {
      for (const timer of status.snapshot.timers) {
        if (!await isCurrent()) {
          await stopIfOwn();
          return false;
        }
        const currentTimer = (await window.cardStudio.status()).snapshot.timers.find(candidate => candidate.id === timer.id);
        if (!currentTimer || currentTimer.runId !== timer.runId) continue;
        // ON replays an ended countdown/target without resetting a running or
        // paused timer. This keeps repeat manual playback predictable.
        if (!currentTimer.running && currentTimer.mode !== 'countup' && currentTimer.valueMs <= 0) {
          await window.cardStudio.timer(currentTimer.id, 'reset', undefined, card.id, currentTimer.runId);
        }
        await window.cardStudio.timer(currentTimer.id, 'start', undefined, card.id, currentTimer.runId);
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
