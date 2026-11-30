import type { CardItem } from '~/types/project';
import { prepareCardForOutput } from '~/utils/cardOutput';

// One activation per card cue at a time. Duplicate requests (GO plus the
// native card_play event) share it instead of racing apply/output/timers.
const pending = new Map<string, Promise<boolean>>();

/** Deliberate playlist-card output; never called by opening/editing Cards. */
export function useStandaloneCard() {
  const { currentProject } = useProject();
  async function activate(item: CardItem, startTimers: boolean, origin: 'playlist' | 'quickplay') {
    if (!window.cardStudio) throw new Error('Card output requires the desktop app.');
    const card = await prepareCardForOutput(item.card, currentProject.value?.settings.countdownColorBands);
    if ((await useLiveplayServer().getStateSummary()).active_card !== item.uuid) return false;
    // Apply, output selection and timer start happen in one main-process step.
    await window.cardStudio.playCue(card, origin, startTimers);
    if ((await useLiveplayServer().getStateSummary()).active_card !== item.uuid) {
      const status = await window.cardStudio.status();
      if (status.document?.id === item.card.id) await window.cardStudio.stopPlayback();
      return false;
    }
    return true;
  }
  function showCard(item: CardItem, startTimers = true, origin: 'playlist' | 'quickplay' = 'quickplay') {
    const existing = pending.get(item.uuid);
    if (existing) return existing;
    const run = activate(item, startTimers, origin).finally(() => pending.delete(item.uuid));
    pending.set(item.uuid, run);
    return run;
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
