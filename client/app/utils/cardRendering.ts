import type { CardDocument, CardModule } from '~/types/card';
import { cardPerspectiveMatrix } from './cardGeometry';
import { normalizeCountdownColorBands } from '../types/project';
import { cloneCardData } from './cardClone';

/** Audience windows have no editor project state. Capture colors on explicit
 * Apply, without mutating the draft or changing live output as settings change. */
export function resolveCardProjectColors(document: CardDocument, bands?: { startSeconds: number; color: string }[]): CardDocument {
  const result = cloneCardData(document);
  function visit(modules: CardModule[]) {
    for (const module of modules) {
      if (module.kind === 'timer' && module.colorMode === 'project') {
        module.colorMode = 'custom'; module.bands = normalizeCountdownColorBands(bands).map(band => ({ ...band }));
      }
      visit(module.children);
    }
  }
  visit(result.modules); return result;
}

/** Check renderability before applying a draft, not after it reaches an output. */
export const CARD_BACKGROUND_IMAGE = 'Background image';
/** Slideshow: among top-level "Background image" parts, only the current one is shown. */
export function cardSlideshowModules(document: CardDocument, epochMs: number) {
  const images = document.modules.filter(module => module.kind === 'image' && module.name === CARD_BACKGROUND_IMAGE && module.visible);
  if (images.length < 2) return document.modules;
  const interval = (document.slideshowSeconds ?? 0) > 0 ? document.slideshowSeconds! * 1000 : 0;
  const shown = images[interval ? Math.floor(epochMs / interval) % images.length : 0];
  return document.modules.filter(module => !images.includes(module) || module === shown);
}
export function cardRenderingProblems(document: CardDocument): string[] {
  const problems: string[] = [];
  function visit(modules: CardModule[]) {
    for (const module of modules) {
      try {
        if (module.warp.mode === 'perspective') cardPerspectiveMatrix(module.width, module.height, module.warp.corners);
        if (module.warp.mode === 'arc' && (module.kind !== 'text' && module.kind !== 'clock' && module.kind !== 'timer'
          || module.kind === 'clock' && module.clockFormat === 'analog'
          || module.kind === 'timer' && ['bar', 'ring'].includes(module.timerFormat))) throw new Error('Curve is for text and numeric displays; use perspective for graphics');
        if (module.warp.mode === 'arc' && module.typography.fit !== 'fixed') throw new Error('Curved text currently requires fixed font size');
        if (module.kind === 'clock' && module.timeZone) new Intl.DateTimeFormat('en-GB', { timeZone: module.timeZone });
      } catch (error) { problems.push(`${module.name}: ${error instanceof Error ? error.message : String(error)}`); }
      visit(module.children);
    }
  }
  visit(document.modules);
  return problems;
}
