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
  { id: 'session-starting', label: 'Starting shortly · 5 min' },
  { id: 'coffee-break', label: 'Coffee break · 15 min' },
  { id: 'lunch-break', label: 'Lunch break · 30 min' },
  { id: 'qa-session', label: 'Q&A · 20 min' },
  { id: 'take-your-seats', label: 'Please take your seats · 5 min' },
  { id: 'session-in-progress', label: 'Session in progress' },
  { id: 'announcement', label: 'Announcement' },
  { id: 'thank-you', label: 'Thank you / closing' },
  { id: 'sponsor-thanks', label: 'Sponsor thanks' },
  { id: 'speaker-lower-third', label: 'Speaker lower third' },
] as const;
export type CardStarterPreset = typeof cardStarterPresets[number]['id'];
type ExpandedStarter = {
  title: string; subtitle?: string; footer?: string; timerName?: string;
  minutes?: number; clock?: boolean; layout?: 'lower-third';
};
const expandedStarters: Partial<Record<CardStarterPreset, ExpandedStarter>> = {
  'session-starting': { title: 'Starting shortly', minutes: 5, timerName: 'Until start', footer: 'Please make yourself comfortable' },
  'coffee-break': { title: 'Coffee break', minutes: 15, timerName: 'Coffee break', footer: 'We’ll see you after the break' },
  'lunch-break': { title: 'Lunch break', minutes: 30, timerName: 'Lunch break', footer: 'Please return when the timer reaches zero' },
  'qa-session': { title: 'Questions & discussion', minutes: 20, timerName: 'Q&A', footer: 'Thank you for your questions' },
  'take-your-seats': { title: 'Please take your seats', minutes: 5, timerName: 'Seating', footer: 'The next session will begin shortly' },
  'session-in-progress': { title: 'Session in progress', subtitle: 'Please silence your devices', clock: true },
  announcement: { title: 'Announcement', subtitle: 'Your message here\nAdd the details your audience needs' },
  'thank-you': { title: 'Thank you', subtitle: 'Safe travels\nSee you next time' },
  'sponsor-thanks': { title: 'Thank you to our sponsors', subtitle: 'Sponsor name\nSponsor name\nSponsor name' },
  'speaker-lower-third': { title: 'Speaker name', subtitle: 'Role · Organization', layout: 'lower-third' },
};

/** Starters are ordinary editable modules, never a special card type. Saving a
 * premade draft always creates a user preset; the supplied default is immutable. */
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
  function clock() {
    const module = createCardModule('clock');
    Object.assign(module, { name: 'Local clock', x: 460, y: 820, width: 1000, height: 150 });
    module.typography.size = 80; card.modules.push(module);
  }
  function timer(minutes: number, sourceName: string) {
    const id = crypto.randomUUID();
    card.timers.push({ id, name: sourceName, mode: 'countdown', durationSeconds: minutes * 60, targetEpochMs: 0, endBehavior: 'overtime' });
    const display = createCardModule('timer');
    Object.assign(display, { name: 'Time remaining', timerId: id, x: 120, y: 300, width: 1680, height: 460,
      colorMode: 'custom', bands: [{ startSeconds: 120, color: '#ffffff' }, { startSeconds: 30, color: '#eab308' }, { startSeconds: 0, color: '#ef4444' }] });
    Object.assign(display.typography, { size: 360, minSize: 80, fit: 'shrink', weight: 600 });
    card.modules.push(display);
    const progress = createCardModule('timer');
    Object.assign(progress, { name: 'Remaining time bar', timerId: id, timerFormat: 'bar', x: 180, y: 810, width: 1560, height: 40,
      colorMode: 'custom', bands: display.bands.map(band => ({ ...band })) });
    card.modules.push(progress);
  }
  const expanded = expandedStarters[name];
  if (expanded) {
    if (expanded.layout === 'lower-third') {
      const band = createCardModule('shape');
      Object.assign(band, { name: 'Name strap', x: 0, y: 690, width: 1920, height: 390, fill: '#172554' });
      card.modules.push(band);
      const speaker = title(expanded.title, 735, 86, 120);
      speaker.typography.align = 'left'; speaker.x = 120; speaker.width = 1500;
      const role = title(expanded.subtitle ?? '', 880, 48, 90);
      role.typography.align = 'left'; role.x = 120; role.width = 1500; role.typography.weight = 400;
    } else {
      title(expanded.title, 110, 100, 160);
      if (expanded.minutes) {
        timer(expanded.minutes, expanded.timerName ?? expanded.title);
        title(expanded.footer ?? '', 900, 52, 100);
      } else {
        title(expanded.subtitle ?? '', 360, 76, 320);
        if (expanded.clock) clock();
      }
    }
    return validateCardDocument(card);
  }
  if (name === 'welcome') {
    title('Welcome', 110, 100, 160);
    title('Event title\nMake yourself comfortable', 360, 76, 320);
    clock();
  } else {
    title(name === 'break-timer' ? 'We’ll be back shortly' : 'Speaker time', 110, 100, 160);
    timer(name === 'speaker-timer' ? 10 : 15, name === 'speaker-timer' ? 'Speaker' : 'Break');
    title(name === 'speaker-timer' ? 'Please wrap up at zero' : 'Thank you for your patience', 900, 52, 100);
  }
  return validateCardDocument(card);
}
