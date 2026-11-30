import manifest from '../../public/assets/card-fonts/manifest.json';
import type { CardDocument, CardFont, CardModule, CardTypography } from '~/types/card';

export const cardFontFamilies = manifest.families;
export const cardFontRevision = manifest.revision;
const families = new Map(cardFontFamilies.map(family => [family.id, family]));
// FontFace objects belong to their creating window. Cache per document so the
// detached Cards window never registers faces created by the main window.
const loadsByDocument = new WeakMap<Document, Map<string, Promise<FontFace>>>();
// CSS string escaping, not HTML escaping. Names may contain quotes or controls.
function quoted(value: string) {
  return '"' + Array.from(value, character => `\\${character.codePointAt(0)!.toString(16)} `).join('') + '"';
}
export function cardFontFamily(font: CardFont) {
  return quoted(font.source === 'builtin' ? `DWCue-${font.family}` : font.family);
}
// Match the renderer: analog clocks and timer bars have no text. Only text
// layers render styled runs; their base face still supplies line-box metrics.
export function cardFontStyles(module: CardModule): CardTypography[] {
  if (module.kind === 'text') return [module.typography, ...module.runs.map(run => run.typography)];
  if ((module.kind === 'clock' && module.clockFormat !== 'analog')
    || (module.kind === 'timer' && module.timerFormat !== 'bar')) return [module.typography];
  return [];
}
export interface CardFontDiagnostics { errors: string[]; warnings: string[] }

/** Load only used faces; never substitute a local font for a bundled identity. */
export async function prepareCardFonts(card: CardDocument, targetDocument: Document = document): Promise<CardFontDiagnostics> {
  const errors = new Set<string>();
  const warnings = new Set<string>();
  const pending: Promise<void>[] = [];
  let loads = loadsByDocument.get(targetDocument);
  if (!loads) { loads = new Map(); loadsByDocument.set(targetDocument, loads); }
  const FontFaceClass = targetDocument.defaultView?.FontFace ?? FontFace;
  function queue(key: string, load: () => Promise<FontFace>, label: string) {
    if (!loads.has(key)) {
      const promise = load().catch(error => { loads!.delete(key); throw error; });
      loads!.set(key, promise);
    }
    pending.push(loads!.get(key)!.then(face => { targetDocument.fonts.add(face); }).catch(() => { errors.add(`Unable to load ${label}. Choose another font or retry loading before output.`); }));
  }
  function typography(value: CardTypography) {
    const font = value.font;
    if (font.source === 'local') {
      warnings.add(`${font.family} is a local-machine font; it is not included in portable presets.`);
      // FontFaceSet.check alone can return true for an unknown family. Loading
      // an explicit local face rejects when that face is actually unavailable.
      queue(`local:${font.family}`, async () => {
        return new FontFaceClass('DWCue-local-check', `local(${quoted(font.family)})`).load();
      }, `local font ${font.family}`);
      return;
    }
    const family = families.get(font.family);
    if (!family) {
      errors.add(`Bundled font ${font.family} is not available in this build. Choose another font.`);
      return;
    }
    if (family.version !== font.version) {
      warnings.add(`${family.family} uses this build's bundled revision instead of the saved revision.`);
    }
    const style = value.italic ? 'italic' : 'normal';
    const matching = family.faces.filter(face => face.style === style);
    const face = matching.find(face => value.weight >= face.weight[0]! && value.weight <= face.weight[1]!)
      ?? matching[0] ?? family.faces[0];
    if (!face) { errors.add(`No packaged face for ${family.family}.`); return; }
    if (face.style !== style || value.weight < face.weight[0]! || value.weight > face.weight[1]!) {
      warnings.add(`${family.family}: requested ${style} ${value.weight} is outside the packaged faces; the browser may approximate this style.`);
    }
    queue(`${family.id}:${face.filename}`, async () => {
      const source = new URL(`./assets/card-fonts/${family.id}/${encodeURIComponent(face.filename)}`, targetDocument.baseURI).href;
      const loaded = await new FontFaceClass(`DWCue-${family.id}`, `url(${quoted(source)})`, {
        style: face.style, weight: face.weight.join(' '), display: 'block',
      }).load();
      return loaded;
    }, family.family);
  }
  function visit(modules: CardModule[]) {
    for (const module of modules) if (module.visible) {
      cardFontStyles(module).forEach(typography);
      visit(module.children);
    }
  }
  visit(card.modules);
  await Promise.all(pending);
  return { errors: [...errors], warnings: [...warnings] };
}

/** Load one regular face of a bundled family so a picker can show its name in that font. */
export function loadCardFontPreview(familyId: string, targetDocument: Document = document) {
  const family = families.get(familyId);
  const face = family?.faces.find(entry => entry.style === 'normal' && 400 >= entry.weight[0]! && 400 <= entry.weight[1]!) ?? family?.faces[0];
  if (!family || !face) return Promise.resolve();
  let loads = loadsByDocument.get(targetDocument);
  if (!loads) { loads = new Map(); loadsByDocument.set(targetDocument, loads); }
  const key = `${family.id}:${face.filename}`;
  if (!loads.has(key)) {
    const FontFaceClass = targetDocument.defaultView?.FontFace ?? FontFace;
    const source = new URL(`./assets/card-fonts/${family.id}/${encodeURIComponent(face.filename)}`, targetDocument.baseURI).href;
    const promise = new FontFaceClass(`DWCue-${family.id}`, `url(${quoted(source)})`, { style: face.style, weight: face.weight.join(' '), display: 'block' })
      .load().catch(error => { loads!.delete(key); throw error; });
    loads.set(key, promise);
  }
  return loads.get(key)!.then(loaded => { targetDocument.fonts.add(loaded); }).catch(() => {});
}
