import { createTestCardConfig, TEST_CARD_PRESETS } from './test-card-config.mjs';

// Visual artwork only: no display selection, output operation or AV-sync player.
const FIELDS = Object.freeze(['name', 'cardType', 'animated', 'showInfo', 'showClock',
  'infoCircleAnimated', 'raster', 'fullsize', 'notFilledCard', 'mask', 'placeholder',
  'bars', 'grid', 'led', 'alteka', 'ramp', 'deghost']);
const TYPES = new Set(['alteka', 'bars', 'grid', 'ramp', 'placeholder', 'deghost', 'led']);
export const CARD_PATTERN_PRESETS = Object.freeze(TEST_CARD_PRESETS.filter(preset => TYPES.has(preset.cardType)));

function checkValues(input, normalized, label) {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    if (!normalized || typeof normalized !== 'object') throw new TypeError(`Invalid ${label}`);
    for (const key of Object.keys(input)) {
      if (!Object.hasOwn(normalized, key)) throw new TypeError(`Unsupported ${label}.${key}`);
      checkValues(input[key], normalized[key], `${label}.${key}`);
    }
  } else if (input !== normalized) throw new TypeError(`Invalid ${label}`);
}

/** Strict data-only subset of the existing visual settings. Optional fields use
 * their normal defaults; invalid supplied values are not silently substituted.
 */
export function validateCardPattern(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid visual pattern');
  const source = Object.fromEntries(Object.entries(input));
  const normalized = createTestCardConfig(source);
  if (!TYPES.has(normalized.cardType) || Object.hasOwn(source, 'cardType') && !TYPES.has(source.cardType)) {
    throw new TypeError('Unsupported visual pattern; AV Sync remains an explicit diagnostic');
  }
  const result = Object.fromEntries(FIELDS.map(key => [key, normalized[key]]));
  checkValues(source, result, 'visual pattern');
  return result;
}

/** Convert an existing native configuration without carrying output/audio state. */
export function cardPatternFromConfig(config) {
  const visual = Object.fromEntries(FIELDS.map(key => [key, config[key]]));
  if (config.windowed) {
    visual.notFilledCard = { ...config.notFilledCard, bounds: false };
    // LED geometry is derived by the native normalizer. Without native window
    // state it uses its fixed matrix, which the portable canvas fits exactly.
    if (config.cardType === 'led') visual.fullsize = false;
  }
  return validateCardPattern(visual);
}

export function createCardPattern(presetId = 'alteka') {
  const preset = CARD_PATTERN_PRESETS.find(entry => entry.id === presetId);
  if (!preset) throw new TypeError('Unknown visual pattern');
  return validateCardPattern({ cardType: preset.cardType, name: preset.label,
    ...(preset.barsType ? { bars: { type: preset.barsType } } : {}) });
}
