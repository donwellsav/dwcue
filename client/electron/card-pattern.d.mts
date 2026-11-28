import type { TestCardConfig, TestCardPreset } from './test-card-config.mjs';
export type CardPattern = Pick<TestCardConfig, 'name' | 'cardType' | 'animated' | 'showInfo' | 'showClock'
  | 'infoCircleAnimated' | 'raster' | 'fullsize' | 'notFilledCard' | 'mask' | 'placeholder'
  | 'bars' | 'grid' | 'led' | 'alteka' | 'ramp' | 'deghost'>;
export const CARD_PATTERN_PRESETS: readonly TestCardPreset[];
export function validateCardPattern(input: unknown): CardPattern;
export function createCardPattern(presetId?: string): CardPattern;
export function cardPatternFromConfig(config: TestCardConfig): CardPattern;
