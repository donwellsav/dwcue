import { cardStarterPresets, createCardStarter, createVisualCard } from './cardPresets';
import { CARD_PATTERN_PRESETS } from '../../electron/card-pattern.mjs';

const excludedPremadePatterns = new Set(['placeholder', 'led', 'bars-sdi']);
const excludedPremadeStarters = new Set(['chroma-green', 'chroma-blue']);

/** The same premade visual cards in the designer and playlist gallery. */
export const cardCatalog = [
  ...cardStarterPresets.filter(preset => !excludedPremadeStarters.has(preset.id))
    .map(preset => ({ id: preset.id, label: preset.label, card: createCardStarter(preset.id) })),
  ...CARD_PATTERN_PRESETS.filter(preset => !excludedPremadePatterns.has(preset.id))
    .map(preset => ({ id: `pattern:${preset.id}`, label: preset.label, card: createVisualCard(preset.id) })),
];
