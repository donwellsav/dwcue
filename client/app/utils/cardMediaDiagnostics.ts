import type { CardAsset, CardDocument } from '../types/card';

export interface CardMediaFailure { asset: CardAsset | undefined; message: string }

// A font/layout edit must not erase a decoder error. Retain it only while the
// same visible layer still uses the same bytes; replaced/hidden media is stale.
export function currentCardMediaFailures(document: CardDocument, failures: ReadonlyMap<string, CardMediaFailure>) {
  const assets = new Map(document.assets.map(asset => [asset.id, asset]));
  const current = new Map<string, CardMediaFailure>();
  function visit(modules: CardDocument['modules']) {
    for (const module of modules) {
      if (!module.visible) continue;
      if (module.kind === 'group') visit(module.children);
      if (module.kind !== 'image' && module.kind !== 'video') continue;
      const failure = failures.get(module.id);
      const asset = assets.get(module.assetId);
      if (failure && failure.asset?.id === asset?.id && failure.asset?.mime === asset?.mime && failure.asset?.data === asset?.data) {
        current.set(module.id, { asset, message: `Cannot decode ${module.name}` });
      }
    }
  }
  visit(document.modules);
  return current;
}
