import { cardStarterPresets, createCardStarter, createVisualCard } from './cardPresets';
import { CARD_PATTERN_PRESETS } from '../../electron/card-pattern.mjs';

/** The same premade visual cards in the designer and playlist gallery. */
export const cardCatalog = [
  ...cardStarterPresets.map(preset => ({ id: preset.id, label: preset.label, card: createCardStarter(preset.id) })),
  ...CARD_PATTERN_PRESETS.map(preset => ({ id: `pattern:${preset.id}`, label: preset.label, card: createVisualCard(preset.id) })),
];
