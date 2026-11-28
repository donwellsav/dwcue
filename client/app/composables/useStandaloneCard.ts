import type { CardItem } from '~/types/project';
import { cardRenderingProblems, resolveCardProjectColors } from '~/utils/cardRendering';
import { prepareCardFonts } from '~/utils/cardFonts';
import { prepareCardImages } from '~/utils/cardImages';

/** Deliberate playlist-card output; never called by opening/editing Cards. */
export function useStandaloneCard() {
  const { currentProject } = useProject();
  async function showCard(item: CardItem) {
    if (!window.cardStudio) throw new Error('Card output requires the desktop app.');
    const card = resolveCardProjectColors(item.card, currentProject.value?.settings.countdownColorBands);
    const problems = cardRenderingProblems(card);
    if (problems.length) throw new Error(problems.join(' '));
    const [fonts, images] = await Promise.all([prepareCardFonts(card), prepareCardImages(card)]);
    const failures = [...fonts.errors, ...images];
    if (failures.length) throw new Error(failures.join(' '));
    await window.cardStudio.apply(card);
    await window.cardStudio.selectOutput(true);
    return true;
  }
  return { showCard };
}
