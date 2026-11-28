import type { CardDocument, CardModule } from '~/types/card';

/** Decode the images actually drawn, only on an explicit Assign/Apply action.
 * No video players, persistent cache, clocks or output changes are created. */
export async function prepareCardImages(card: CardDocument, targetDocument: Document = document): Promise<string[]> {
  const assets = new Map(card.assets.map(asset => [asset.id, asset]));
  const decoded = new Map<string, boolean>();
  const errors: string[] = [];
  function bundled(source: string) {
    return source.startsWith('/assets/') ? new URL(`.${source}`, targetDocument.baseURI).href : source;
  }
  async function image(source: string, label: string) {
    if (!decoded.has(source)) {
      const element = targetDocument.createElement('img');
      try {
        if (!source) throw new Error('Missing image');
        element.src = source;
        await element.decode();
        decoded.set(source, element.naturalWidth > 0 && element.naturalHeight > 0);
      } catch { decoded.set(source, false); }
      finally { element.removeAttribute('src'); }
    }
    if (!decoded.get(source)) errors.push(`Cannot decode ${label}. Choose another image before assigning or applying this card.`);
  }
  async function visit(modules: CardModule[]) {
    for (const part of modules) {
      if (!part.visible) continue;
      if (part.kind === 'group') await visit(part.children);
      else if (part.kind === 'image') {
        const asset = assets.get(part.assetId);
        await image(asset ? `data:${asset.mime};base64,${asset.data}` : '', `image in “${part.name}”`);
      } else if (part.kind === 'pattern' && part.pattern) {
        const pattern = part.pattern;
        if (pattern.mask.enabled) await image(bundled(pattern.mask.image), `mask in “${part.name}”`);
        if (pattern.cardType === 'alteka' && pattern.alteka.showLogo) {
          const source = pattern.alteka.logo ? bundled(pattern.alteka.logo)
            : new URL('./assets/icons/SVG/app_icon_lightmode@web.svg', targetDocument.baseURI).href;
          await image(source, `logo in “${part.name}”`);
        }
      }
    }
  }
  await visit(card.modules);
  return errors;
}
