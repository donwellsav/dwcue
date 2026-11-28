import type { CardModule } from '~/types/card';

type Box = Pick<CardModule, 'x' | 'y' | 'width' | 'height'>;
export const cardResizeDirections = [
  { name: 'nw', x: -1, y: -1 }, { name: 'n', x: 0, y: -1 }, { name: 'ne', x: 1, y: -1 },
  { name: 'e', x: 1, y: 0 }, { name: 'se', x: 1, y: 1 }, { name: 's', x: 0, y: 1 },
  { name: 'sw', x: -1, y: 1 }, { name: 'w', x: -1, y: 0 },
] as const;
export type CardResizeDirection = typeof cardResizeDirections[number]['name'];

/** Resize an affine box at an edge/corner, fixing its opposite rendered anchor. */
export function resizeCardBoxAtHandle(module: CardModule, dx: number, dy: number, sceneScale: number, direction: CardResizeDirection, proportional = false): Box | null {
  const handle = cardResizeDirections.find(handle => handle.name === direction);
  const frame = cardResizeFrame(module);
  if (!handle || !frame || !Number.isFinite(dx + dy + sceneScale) || sceneScale <= 0) return null;
  const { a, b, c, d, determinant } = frame;
  const localX = (d * dx - c * dy) / determinant / sceneScale;
  const localY = (a * dy - b * dx) / determinant / sceneScale;
  let width = handle.x ? Math.max(1, Math.min(16384, module.width + handle.x * localX)) : module.width;
  let height = handle.y ? Math.max(1, Math.min(16384, module.height + handle.y * localY)) : module.height;
  if (proportional && handle.x && handle.y) {
    const horizontal = handle.x * localX / module.width, vertical = handle.y * localY / module.height;
    const change = Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical;
    const factor = Math.max(1 / Math.min(module.width, module.height), Math.min(16384 / Math.max(module.width, module.height), 1 + change));
    width = module.width * factor; height = module.height * factor;
  }
  const halfWidth = (width - module.width) / 2, halfHeight = (height - module.height) / 2;
  const x = module.x + (a * handle.x - 1) * halfWidth + c * handle.y * halfHeight;
  const y = module.y + b * handle.x * halfWidth + (d * handle.y - 1) * halfHeight;
  if (![x, y, width, height].every(Number.isFinite) || Math.abs(x) > 65536 || Math.abs(y) > 65536) return null;
  return { x, y, width, height };
}

/** Match CardModuleView's rotate · skew · scale around the box center.
 * Perspective content is edited numerically: its projected corners are not
 * the outer box corners. A collapsed affine transform has no inverse. */
export function cardResizeFrame(module: CardModule) {
  if (module.warp.mode === 'perspective') return null;
  const radians = Math.PI / 180;
  const cos = Math.cos(module.rotation * radians), sin = Math.sin(module.rotation * radians);
  const tx = Math.tan(module.skewX * radians), ty = Math.tan(module.skewY * radians);
  const a = (cos - sin * ty) * module.scaleX, b = (sin + cos * ty) * module.scaleX;
  const c = (cos * tx - sin) * module.scaleY, d = (sin * tx + cos) * module.scaleY;
  const determinant = a * d - b * c;
  if (![a, b, c, d, determinant].every(Number.isFinite) || Math.abs(determinant) < 1e-8) return null;
  return { a, b, c, d, determinant,
    x: module.x + module.width / 2 + a * module.width / 2 + c * module.height / 2,
    y: module.y + module.height / 2 + b * module.width / 2 + d * module.height / 2 };
}

/** Resize from the rendered bottom-right corner, preserving rendered top-left.
 * Screen deltas are divided by the scene scale, then the module's affine
 * transform is inverted. Center-origin CSS needs a position correction too.
 * Width/height use the existing document limits; invalid moves are ignored. */
export function resizeCardBox(module: CardModule, dx: number, dy: number, sceneScale: number): Box | null {
  const frame = cardResizeFrame(module);
  if (!frame || !Number.isFinite(dx + dy + sceneScale) || sceneScale <= 0) return null;
  const { a, b, c, d, determinant } = frame;
  const width = Math.max(1, Math.min(16384, module.width + (d * dx - c * dy) / determinant / sceneScale));
  const height = Math.max(1, Math.min(16384, module.height + (a * dy - b * dx) / determinant / sceneScale));
  const halfWidth = (width - module.width) / 2, halfHeight = (height - module.height) / 2;
  const x = module.x + (a - 1) * halfWidth + c * halfHeight;
  const y = module.y + b * halfWidth + (d - 1) * halfHeight;
  if (![x, y, width, height].every(Number.isFinite) || Math.abs(x) > 65536 || Math.abs(y) > 65536) return null;
  return { x, y, width, height };
}
