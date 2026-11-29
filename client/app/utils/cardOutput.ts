import type { CardDocument } from '~/types/card';
import { validateCardDocument } from '../../electron/card-document.mjs';
import { cloneCardData } from './cardClone';
import { cardRenderingProblems, resolveCardProjectColors } from './cardRendering';
import { prepareCardFonts } from './cardFonts';
import { prepareCardImages } from './cardImages';

/** Validate and prepare one immutable snapshot before assignment or output. */
export async function prepareCardForOutput(design: CardDocument, bands?: { startSeconds: number; color: string }[], targetDocument?: Document) {
  const card = resolveCardProjectColors(validateCardDocument(cloneCardData(design)), bands);
  const problems = cardRenderingProblems(card);
  if (problems.length) throw new Error(problems.join(' '));
  const [fonts, images] = await Promise.all([
    prepareCardFonts(card, targetDocument),
    prepareCardImages(card, targetDocument),
  ]);
  const failures = [...fonts.errors, ...images];
  if (failures.length) throw new Error(failures.join(' '));
  return card;
}
