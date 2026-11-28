import { createCardDocument, createCardModule, validateCardDocument } from '../../electron/card-document.mjs';
import type { CardModule } from '~/types/card';
import { cardPatternFromConfig, createCardPattern } from '../../electron/card-pattern.mjs';
import type { TestCardConfig } from '../../electron/test-card-config.mjs';

export function createVisualCard(source: string | TestCardConfig) {
  const pattern = typeof source === 'string' ? createCardPattern(source) : cardPatternFromConfig(source);
  const card = createCardDocument(pattern.name); card.version = 2;
  if (typeof source !== 'string' && source.windowed) {
    card.width = source.window.width; card.height = source.window.height;
    if (pattern.cardType !== 'led') pattern.fullsize = true;
    pattern.notFilledCard.bounds = false;
  }
  const part = createCardModule('pattern');
  Object.assign(part, { name: pattern.name, x: 0, y: 0, width: card.width, height: card.height, pattern });
  card.modules.push(part);
  return validateCardDocument(card);
}

export const cardStarterPresets = [
  { id: 'speaker-timer', label: 'Speaker timer' },
  { id: 'break-timer', label: 'Break timer' },
  { id: 'welcome', label: 'Welcome screen' },
  { id: 'chroma-green', label: 'Chroma green' },
  { id: 'chroma-blue', label: 'Chroma blue' },
] as const;
export type CardStarterPreset = typeof cardStarterPresets[number]['id'];
/** Starters are ordinary editable modules, never a special card type. */
export function createCardStarter(name: CardStarterPreset) {
  const preset = cardStarterPresets.find(preset => preset.id === name);
  if (!preset) throw new Error('Unknown card starter');
  const card = createCardDocument(); card.name = preset.label;
  const background = createCardModule('shape');
  Object.assign(background, { name: 'Background', x: 0, y: 0, width: 1920, height: 1080, locked: true,
    fill: name === 'chroma-green' ? '#00ff00' : name === 'chroma-blue' ? '#0000ff' : '#101827' });
  card.modules.push(background);
  if (name.startsWith('chroma-')) return validateCardDocument(card);
  function title(text: string, y: number, size: number, height: number): CardModule {
    const module = createCardModule('text');
    Object.assign(module, { name: text, text, x: 120, y, width: 1680, height });
    Object.assign(module.typography, { size, minSize: 30, weight: 600, fit: 'shrink' });
    card.modules.push(module); return module;
  }
  title(name === 'welcome' ? 'Welcome' : name === 'break-timer' ? 'We’ll be back shortly' : 'Speaker time', 110, 100, 160);
  if (name === 'welcome') {
    title('Event title\nMake yourself comfortable', 360, 76, 320);
    const clock = createCardModule('clock');
    Object.assign(clock, { name: 'Local clock', x: 460, y: 820, width: 1000, height: 150 });
    clock.typography.size = 80; card.modules.push(clock);
  } else {
    const id = crypto.randomUUID();
    card.timers.push({ id, name: name === 'speaker-timer' ? 'Speaker' : 'Break', mode: 'countdown',
      durationSeconds: name === 'speaker-timer' ? 600 : 900, targetEpochMs: 0, endBehavior: 'overtime' });
    const timer = createCardModule('timer');
    Object.assign(timer, { name: 'Time remaining', timerId: id, x: 120, y: 300, width: 1680, height: 460,
      colorMode: 'custom', bands: [{ startSeconds: 120, color: '#ffffff' }, { startSeconds: 30, color: '#eab308' }, { startSeconds: 0, color: '#ef4444' }] });
    Object.assign(timer.typography, { size: 360, minSize: 80, fit: 'shrink', weight: 600 });
    card.modules.push(timer);
    const progress = createCardModule('timer');
    Object.assign(progress, { name: 'Remaining time bar', timerId: id, timerFormat: 'bar', x: 180, y: 810, width: 1560, height: 40,
      colorMode: 'custom', bands: structuredClone(timer.bands) });
    card.modules.push(progress);
    title(name === 'speaker-timer' ? 'Please wrap up at zero' : 'Thank you for your patience', 900, 52, 100);
  }
  return validateCardDocument(card);
}
