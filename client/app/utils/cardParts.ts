// Ready-made parts for the Cards page palette. Each one is built only from the
// part kinds the card renderer already draws (text, shape, group), so Video
// Output and saved shows need nothing new to show them.
import { createCardModule } from '../../electron/card-document.mjs';
import type { CardDocument, CardModule } from '~/types/card';

export type CardPartId = 'box-outline' | 'circle-outline' | 'title-subtitle' | 'lower-third' | 'box' | 'rounded-box' | 'circle' | 'line-h' | 'line-v' | 'badge';

function text(content: string, x: number, y: number, width: number, height: number, size: number, weight = 400, align: 'left' | 'center' | 'right' = 'center'): CardModule {
  const module = createCardModule('text') as CardModule;
  Object.assign(module, { name: content, text: content, x, y, width, height });
  Object.assign(module.typography, { size, weight, align });
  return module;
}
function shape(name: string, x: number, y: number, width: number, height: number, fill: string, radius = 0): CardModule {
  const module = createCardModule('shape') as CardModule;
  Object.assign(module, { name, x, y, width, height, fill, radius });
  return module;
}
// An outline shape: see-through inside, drawn with a border in the shape's colour.
function outline(module: CardModule, u: number): CardModule {
  module.borderColor = module.fill; module.borderWidth = Math.max(2, Math.round(10 * u)); module.fill = `${module.fill}00`;
  return module;
}
function group(name: string, children: CardModule[]): CardModule {
  const module = createCardModule('group') as CardModule;
  const left = Math.min(...children.map(child => child.x)); const top = Math.min(...children.map(child => child.y));
  const right = Math.max(...children.map(child => child.x + child.width)); const bottom = Math.max(...children.map(child => child.y + child.height));
  // Children are drawn inside the group's box, so their positions are made relative to it.
  for (const child of children) { child.x -= left; child.y -= top; }
  Object.assign(module, { name, x: left, y: top, width: right - left, height: bottom - top, children });
  return module;
}

/** Builds a new part sized and placed for this card (centred, or along the bottom for a lower third). */
export function buildCardPart(id: CardPartId, card: Pick<CardDocument, 'width' | 'height'>): CardModule {
  const W = card.width; const H = card.height; const u = Math.min(W, H) / 1080;
  const centre = (w: number, h: number) => ({ x: Math.round((W - w) / 2), y: Math.round((H - h) / 2) });
  switch (id) {
    case 'title-subtitle': {
      const w = Math.round(W * 0.8); const t = centre(w, 300 * u);
      return group('Title and subtitle', [
        text('Title', t.x, t.y, w, Math.round(170 * u), Math.round(120 * u), 700),
        text('Subtitle', t.x, t.y + Math.round(180 * u), w, Math.round(110 * u), Math.round(60 * u)),
      ]);
    }
    case 'lower-third': {
      const x = Math.round(W * 0.06); const w = Math.round(W * 0.55); const h = Math.round(190 * u); const y = Math.round(H - h - H * 0.08);
      return group('Lower third', [
        shape('Lower third bar', x, y, w, h, '#101827', Math.round(10 * u)),
        text('Name', x + Math.round(40 * u), y + Math.round(20 * u), w - Math.round(80 * u), Math.round(90 * u), Math.round(64 * u), 700, 'left'),
        text('Title or role', x + Math.round(40 * u), y + Math.round(110 * u), w - Math.round(80 * u), Math.round(60 * u), Math.round(40 * u), 400, 'left'),
      ]);
    }
    case 'box': { const w = Math.round(600 * u); const h = Math.round(340 * u); const p = centre(w, h); return shape('Box', p.x, p.y, w, h, '#1e90ff'); }
    case 'rounded-box': { const w = Math.round(600 * u); const h = Math.round(340 * u); const p = centre(w, h); return shape('Rounded box', p.x, p.y, w, h, '#1e90ff', Math.round(40 * u)); }
    case 'circle': { const d = Math.round(400 * u); const p = centre(d, d); return shape('Circle', p.x, p.y, d, d, '#1e90ff', d); }
    case 'box-outline': { const w = Math.round(600 * u); const h = Math.round(340 * u); const p = centre(w, h); return outline(shape('Box outline', p.x, p.y, w, h, '#1e90ff'), u); }
    case 'circle-outline': { const d = Math.round(400 * u); const p = centre(d, d); return outline(shape('Circle outline', p.x, p.y, d, d, '#1e90ff', d), u); }
    case 'line-h': { const w = Math.round(W * 0.6); const h = Math.max(1, Math.round(8 * u)); const p = centre(w, h); return shape('Line', p.x, p.y, w, h, '#ffffff'); }
    case 'line-v': { const h = Math.round(H * 0.6); const w = Math.max(1, Math.round(8 * u)); const p = centre(w, h); return shape('Vertical line', p.x, p.y, w, h, '#ffffff'); }
    case 'badge': {
      const w = Math.round(360 * u); const h = Math.round(110 * u); const p = centre(w, h);
      return group('Badge', [
        shape('Badge background', p.x, p.y, w, h, '#d32f2f', Math.round(h / 2)),
        text('LIVE', p.x, p.y, w, h, Math.round(60 * u), 700),
      ]);
    }
  }
}
