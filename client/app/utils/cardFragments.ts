import { createCardDocument, createCardModule, validateCardDocument } from '../../electron/card-document.mjs';
import type { CardDocument, CardModule } from '~/types/card';
import { findCardModule } from './cardDraft';

function visit(modules: CardModule[], action: (module: CardModule) => void) {
  for (const module of modules) { action(module); visit(module.children, action); }
}

/** A selected subtree is an ordinary portable card, with only its dependencies.
 * Retain source canvas and ancestor groups (without siblings) so transforms,
 * inherited opacity and visibility remain intact for nested selections.
 */
export function cardSelectionPreset(input: CardDocument, id: string): CardDocument {
  const source = validateCardDocument(input);
  function branch(modules: CardModule[]): CardModule | undefined {
    for (const module of modules) {
      if (module.id === id) return module;
      const child = branch(module.children);
      if (child) return { ...module, children: [child] };
    }
  }
  const selected = branch(source.modules);
  if (!selected) throw new Error('Selected layer no longer exists');
  const timers = new Set<string>(); const assets = new Set<string>();
  visit([selected], module => {
    if (module.timerId) timers.add(module.timerId);
    if (module.assetId) assets.add(module.assetId);
  });
  return validateCardDocument({
    ...createCardDocument(findCardModule(source.modules, id)!.name), version: source.version, width: source.width, height: source.height,
    modules: [selected], timers: source.timers.filter(timer => timers.has(timer.id)),
    assets: source.assets.filter(asset => assets.has(asset.id)),
  });
}

/** Pure insertion: new module/media/source identities, retaining source-internal
 * sharing. No runtime operations; the caller commits the result as one edit.
 */
export function insertCardComposition(target: CardDocument, input: CardDocument): { document: CardDocument; groupId: string } {
  const document = validateCardDocument(target);
  const source = validateCardDocument(input);
  const timerIds = new Map(source.timers.map(timer => [timer.id, crypto.randomUUID()]));
  const assetIds = new Map(source.assets.map(asset => [asset.id, crypto.randomUUID()]));
  visit(source.modules, module => {
    module.id = crypto.randomUUID();
    if (module.timerId) module.timerId = timerIds.get(module.timerId)!;
    if (module.assetId) module.assetId = assetIds.get(module.assetId)!;
  });
  const group = createCardModule('group');
  group.name = source.name; group.x = 0; group.y = 0;
  group.width = source.width; group.height = source.height; group.children = source.modules;
  document.version = Math.max(document.version, source.version);
  document.modules.push(group);
  document.timers.push(...source.timers.map(timer => ({ ...timer, id: timerIds.get(timer.id)! })));
  document.assets.push(...source.assets.map(asset => ({ ...asset, id: assetIds.get(asset.id)! })));
  return { document: validateCardDocument(document), groupId: group.id };
}
