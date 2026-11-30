import { createCardDocument, createCardModule, validateCardDocument } from '../../electron/card-document.mjs';
import type { CardDocument, CardModule, CardModuleKind, CardTimerDefinition, CardTypography } from '~/types/card';
import { cloneCardData } from './cardClone';

// Media strings are immutable and shared between history entries. Dragging a
// title must not clone a 50 MB background into every Undo step.
function copyDesign(card: CardDocument): CardDocument {
  return { ...card, modules: cloneCardData(card.modules), timers: cloneCardData(card.timers), assets: card.assets.map(asset => ({ ...asset })) };
}
function signature(card: CardDocument) {
  return JSON.stringify({ ...card, assets: card.assets.map(({ id, name, mime }) => ({ id, name, mime })) });
}
export function findCardModule(modules: CardModule[], id: string): CardModule | undefined {
  for (const module of modules) {
    if (module.id === id) return module;
    const child = findCardModule(module.children, id);
    if (child) return child;
  }
}
function findContainer(modules: CardModule[], id: string): CardModule[] | undefined {
  if (modules.some(module => module.id === id)) return modules;
  for (const module of modules) {
    const nested = findContainer(module.children, id);
    if (nested) return nested;
  }
}
function modulePath(modules: CardModule[], id: string): CardModule[] {
  for (const module of modules) {
    if (module.id === id) return [module];
    const nested = modulePath(module.children, id);
    if (nested.length) return [module, ...nested];
  }
  return [];
}
function assertEditable(modules: CardModule[], id: string, ignoreSelf = false) {
  const path = modulePath(modules, id);
  if (!path.length) throw new Error('Module no longer exists');
  const locked = (ignoreSelf ? path.slice(0, -1) : path).find(module => module.locked);
  if (locked) throw new Error(`Unlock ${locked.name} before editing its contents`);
}
function newIds(module: CardModule): CardModule {
  return { ...cloneCardData(module), id: crypto.randomUUID(), children: module.children.map(newIds) };
}

function availableTimerName(base: string, card: CardDocument) {
  const names = new Set(card.timers.map(timer => timer.name));
  if (!names.has(base)) return base;
  for (let index = 2; ; index++) {
    const suffix = ` ${index}`;
    const candidate = base.slice(0, 200 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix;
    if (!names.has(candidate)) return candidate;
  }
}

/** Design-only transactions. Never sends native operations or stores running time. */
export class CardDraft {
  #document: CardDocument;
  #undo: CardDocument[] = [];
  #redo: CardDocument[] = [];
  #saved: string;
  constructor(document = createCardDocument()) {
    this.#document = validateCardDocument(document);
    this.#saved = signature(this.#document);
  }
  get document() { return copyDesign(this.#document); }
  get canUndo() { return this.#undo.length > 0; }
  get canRedo() { return this.#redo.length > 0; }
  get dirty() { return signature(this.#document) !== this.#saved; }
  // Async saves record what was written, not edits made while awaiting I/O.
  markSaved(document = this.#document) { this.#saved = signature(document); }
  isLocked(id: string, ancestorsOnly = false) {
    const path = modulePath(this.#document.modules, id);
    return (ancestorsOnly ? path.slice(0, -1) : path).some(module => module.locked);
  }
  align(id: string, alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') {
    return this.edit(card => {
      assertEditable(card.modules, id);
      const path = modulePath(card.modules, id);
      const module = path.at(-1)!;
      const parent = path.at(-2) ?? card;
      switch (alignment) {
        case 'left': module.x = 0; break;
        case 'center': module.x = (parent.width - module.width) / 2; break;
        case 'right': module.x = parent.width - module.width; break;
        case 'top': module.y = 0; break;
        case 'middle': module.y = (parent.height - module.height) / 2; break;
        case 'bottom': module.y = parent.height - module.height; break;
        default: throw new Error('Unknown alignment');
      }
    });
  }
  edit(change: (document: CardDocument) => void) {
    const next = copyDesign(this.#document);
    change(next);
    const priorAssets = new Map(this.#document.assets.map(asset => [asset.id, asset]));
    for (const asset of next.assets) {
      const prior = priorAssets.get(asset.id);
      if (prior && (prior.data !== asset.data || prior.mime !== asset.mime)) {
        throw new Error('Replacement media needs a new asset ID');
      }
    }
    const valid = validateCardDocument(next);
    if (signature(valid) === signature(this.#document)) return false;
    this.#undo.push(this.#document);
    if (this.#undo.length > 40) this.#undo.shift();
    this.#document = valid;
    this.#redo = [];
    return true;
  }
  undo() {
    const previous = this.#undo.pop();
    if (!previous) return;
    this.#redo.push(this.#document); this.#document = previous;
  }
  redo() {
    const next = this.#redo.pop();
    if (!next) return;
    this.#undo.push(this.#document); this.#document = next;
  }
  add(kind: CardModuleKind, parentId?: string, options: { timerMode?: CardTimerDefinition['mode']; timerFormat?: CardModule['timerFormat']; clockFormat?: CardModule['clockFormat'] } = {}) {
    if (kind === 'image' || kind === 'video') throw new Error('Import media before adding an image or video module');
    const module = createCardModule(kind);
    this.edit(card => {
      const parent = parentId ? findCardModule(card.modules, parentId) : undefined;
      if (parentId && (!parent || parent.kind !== 'group')) throw new Error('Choose a group');
      if (parentId) assertEditable(card.modules, parentId);
      if (kind === 'timer') {
        const mode = options.timerMode ?? 'countdown';
        const label = mode === 'countup' ? 'Stopwatch' : mode === 'target' ? 'Countdown to time' : 'Countdown timer';
        module.name = availableTimerName(label, card);
        module.timerId = crypto.randomUUID();
        module.timerFormat = options.timerFormat ?? 'auto';
        card.timers.push({ id: module.timerId, name: module.name, mode, durationSeconds: 600,
          targetEpochMs: mode === 'target' ? Date.now() + 600000 : 0, endBehavior: 'overtime' });
      }
      if (kind === 'clock') {
        module.clockFormat = options.clockFormat ?? '24h';
        module.name = module.clockFormat === 'analog' ? 'Analog clock' : `${module.clockFormat === '12h' ? '12' : '24'}-hour clock`;
      }
      if (kind === 'pattern') card.version = 2;
      (parent?.children ?? card.modules).push(module);
    });
    return module.id;
  }
  update(id: string, change: (module: CardModule) => void, unlock = false) {
    return this.edit(card => {
      const module = findCardModule(card.modules, id);
      if (!module) throw new Error('Module no longer exists');
      assertEditable(card.modules, id, unlock);
      change(module);
    });
  }
  remove(id: string) {
    return this.edit(card => {
      const modules = findContainer(card.modules, id);
      const index = modules?.findIndex(module => module.id === id) ?? -1;
      if (!modules || index < 0) return;
      assertEditable(card.modules, id);
      modules.splice(index, 1);
      // Sources are deliberately retained: another display can share a timer,
      // and removing a display must not implicitly stop its live source.
    });
  }
  duplicate(id: string) {
    let copiedId = '';
    this.edit(card => {
      const modules = findContainer(card.modules, id);
      const index = modules?.findIndex(module => module.id === id) ?? -1;
      if (!modules || index < 0) throw new Error('Module no longer exists');
      assertEditable(card.modules, id, true);
      const copy = newIds(modules[index]!);
      copy.x += 24; copy.y += 24; copy.name += ' copy'; copy.locked = false;
      copiedId = copy.id;
      // Timer source IDs stay shared. Making an independent source is explicit.
      modules.splice(index + 1, 0, copy);
    });
    return copiedId;
  }
  reorder(id: string, direction: -1 | 1) {
    return this.edit(card => {
      const modules = findContainer(card.modules, id);
      const index = modules?.findIndex(module => module.id === id) ?? -1;
      if (!modules || index < 0 || index + direction < 0 || index + direction >= modules.length) return;
      assertEditable(card.modules, id);
      const [module] = modules.splice(index, 1);
      modules.splice(index + direction, 0, module!);
    });
  }
  fitToParent(id: string) {
    return this.edit(card => {
      assertEditable(card.modules, id);
      const path = modulePath(card.modules, id);
      const module = path.at(-1)!;
      const parent = path.at(-2) ?? card;
      module.x = 0; module.y = 0; module.width = parent.width; module.height = parent.height;
    });
  }
  replaceMedia(id: string, asset: import('../types/card').CardAsset) {
    return this.edit(card => {
      assertEditable(card.modules, id);
      const module = findCardModule(card.modules, id)!;
      if (module.kind !== 'image' && module.kind !== 'video') throw new Error('Choose an image or video layer');
      if (!asset.mime.startsWith(`${module.kind === 'image' ? 'image' : 'video'}/`)) throw new Error(`Choose ${module.kind === 'image' ? 'an image' : 'a video'} for this layer`);
      if (card.assets.some(item => item.id === asset.id)) throw new Error('Replacement media needs a new asset ID');
      const previousId = module.assetId;
      card.assets.push({ ...asset }); module.assetId = asset.id;
      // Other displays may still use the old media. Undo retains the old bytes.
      const used = (modules: CardModule[]): boolean => modules.some(item => item.assetId === previousId || used(item.children));
      if (!used(card.modules)) card.assets = card.assets.filter(item => item.id !== previousId);
    });
  }
  removeTimerSource(id: string) {
    return this.edit(card => {
      if (!card.timers.some(timer => timer.id === id)) throw new Error('Timer source no longer exists');
      const connected = (modules: CardModule[]): boolean => modules.some(module => (module.kind === 'timer' && module.timerId === id) || connected(module.children));
      if (connected(card.modules)) throw new Error('Remove or reconnect every display before removing its timer source');
      card.timers = card.timers.filter(timer => timer.id !== id);
      // Draft only: applied sources remain accessible through live controls.
    });
  }
  independentTimer(id: string) {
    let sourceId = '';
    this.edit(card => {
      assertEditable(card.modules, id);
      const module = findCardModule(card.modules, id)!;
      if (module.kind !== 'timer') throw new Error('Choose a timer display');
      const source = card.timers.find(timer => timer.id === module.timerId);
      if (!source) throw new Error('Timer source no longer exists');
      sourceId = crypto.randomUUID();
      const base = (source.name || 'Timer').slice(0, 195).replace(/[\uD800-\uDBFF]$/, '') + ' copy';
      card.timers.push({ ...source, id: sourceId, name: availableTimerName(base, card) });
      module.timerId = sourceId;
      // Copy setup only. Native time remains untouched until Apply, which
      // creates this new ID stopped and retains the original source's state.
    });
    return sourceId;
  }
  applyStyle(ids: string[], typography: CardTypography) {
    return this.edit(card => {
      for (const id of ids) {
        const module = findCardModule(card.modules, id);
        if (!module) throw new Error('Module no longer exists');
        assertEditable(card.modules, id);
        module.typography = cloneCardData(typography);
      }
    });
  }
  moveBefore(id: string, targetId: string) {
    if (id === targetId) return;
    return this.edit(card => {
      assertEditable(card.modules, id);
      const modules = findContainer(card.modules, id);
      if (!modules || modules !== findContainer(card.modules, targetId)) throw new Error('Reorder parts within the same group.');
      const [module] = modules.splice(modules.findIndex(item => item.id === id), 1);
      modules.splice(modules.findIndex(item => item.id === targetId), 0, module!);
    });
  }
}
