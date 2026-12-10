// Versioned, data-only portable cards. Never serialize live timer state or code.
import { createCardPattern, validateCardPattern } from './card-pattern.mjs';
export const CARD_DOCUMENT_VERSION = 1;
export const CARD_MODULE_KINDS = Object.freeze(['text', 'timer', 'clock', 'image', 'video', 'shape', 'group', 'pattern']);
const KINDS = new Set(CARD_MODULE_KINDS);
const MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']);
const MAX_ASSET_BYTES = 50 * 1024 * 1024;
export const MAX_CARD_FILE_BYTES = 100 * 1024 * 1024;
const own = (o, k, fallback) => Object.hasOwn(o, k) ? o[k] : fallback;
function object(v, label) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new TypeError(`${label} must be an object`);
  return v;
}
function text(v, label, max = 1000) {
  if (typeof v !== 'string' || v.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v)) {
    throw new TypeError(`Invalid ${label}`);
  }
  return v;
}
function id(v, label) {
  text(v, label, 128);
  if (!v || /\s/u.test(v)) throw new TypeError(`Invalid ${label}`);
  return v;
}
function numeric(v, label, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new TypeError(`Invalid ${label}`);
  return v;
}
function choice(v, choices, label) {
  if (!choices.includes(v)) throw new TypeError(`Invalid ${label}`);
  return v;
}
function bool(v, label) {
  if (typeof v !== 'boolean') throw new TypeError(`Invalid ${label}`);
  return v;
}
function color(v) {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(v)) throw new TypeError('Invalid color');
  return v;
}
function list(v, label, max) {
  if (!Array.isArray(v) || v.length > max) throw new TypeError(`Invalid ${label}`);
  return v;
}
function font(v) {
  object(v, 'font');
  return { source: choice(v.source, ['builtin', 'local'], 'font source'),
    family: text(v.family, 'font family', 200), version: text(v.version, 'font version', 100) };
}
function typography(v) {
  object(v, 'typography');
  return {
    font: font(v.font), size: numeric(v.size, 'font size', 1, 16384),
    weight: numeric(v.weight, 'font weight', 1, 1000), italic: bool(v.italic, 'italic'),
    color: color(v.color), align: choice(v.align, ['left', 'center', 'right', 'justify'], 'alignment'),
    verticalAlign: choice(v.verticalAlign, ['top', 'center', 'bottom'], 'vertical alignment'),
    lineHeight: numeric(v.lineHeight, 'line height', 0.1, 10),
    letterSpacing: numeric(v.letterSpacing, 'letter spacing', -100, 1000),
    fit: choice(v.fit, ['fixed', 'shrink', 'box'], 'text fit'),
    minSize: numeric(v.minSize, 'minimum font size', 1, v.size),
    tabular: bool(v.tabular, 'tabular numbers'),
    strokeColor: color(v.strokeColor), strokeWidth: numeric(v.strokeWidth, 'stroke width', 0, 100),
    shadowColor: color(v.shadowColor), shadowBlur: numeric(v.shadowBlur, 'shadow blur', 0, 100),
    shadowX: numeric(v.shadowX, 'shadow X', -1000, 1000), shadowY: numeric(v.shadowY, 'shadow Y', -1000, 1000),
  };
}
export function createCardModule(kind, moduleId = crypto.randomUUID()) {
  if (!KINDS.has(kind)) throw new TypeError('Unknown module kind');
  return {
    id: id(moduleId, 'module ID'), kind, name: kind === 'timer' ? 'Timer display' : kind,
    x: 100, y: 100, width: 800, height: 200, rotation: 0, scaleX: 1, scaleY: 1,
    skewX: 0, skewY: 0, opacity: 1, visible: true, locked: false,
    warp: { mode: 'none', amount: 0, corners: [0, 0, 1, 0, 1, 1, 0, 1] },
    text: kind === 'text' ? 'Your text' : '', runs: [], timerId: '', assetId: '',
    fit: 'contain', fill: '#000000', borderColor: '#ffffff', borderWidth: 0, radius: 0,
    clockFormat: '24h', timeZone: '', timerFormat: 'auto', colorMode: 'project', bands: [],
    animation: { kind: 'none', duration: 10 }, children: [],
    ...(kind === 'pattern' ? { pattern: createCardPattern() } : {}),
    typography: { font: { source: 'builtin', family: 'inter', version: '06bfe0d62a98375cb09c942fa18e68bd32cff057' }, size: 96, weight: 400,
      italic: false, color: '#ffffff', align: 'center', verticalAlign: 'center', lineHeight: 1.2,
      letterSpacing: 0, fit: 'fixed', minSize: 24, tabular: true,
      strokeColor: '#000000', strokeWidth: 0, shadowColor: '#00000080', shadowBlur: 0, shadowX: 0, shadowY: 0 },
  };
}
function moduleData(v, depth, ids) {
  object(v, 'module');
  if (depth > 8 || ids.size >= 256) throw new RangeError('Card module limit exceeded');
  const moduleId = id(v.id, 'module ID');
  if (ids.has(moduleId)) throw new TypeError('Duplicate module ID');
  ids.add(moduleId);
  if (!KINDS.has(v.kind)) throw new TypeError('Unknown module kind');
  const d = createCardModule(v.kind, moduleId);
  const m = { ...d };
  for (const k of ['name', 'text']) m[k] = text(own(v, k, d[k]), k, k === 'text' ? 50000 : 200);
  for (const k of ['x', 'y']) m[k] = numeric(own(v, k, d[k]), k, -65536, 65536);
  for (const k of ['width', 'height']) m[k] = numeric(own(v, k, d[k]), k, 1, 16384);
  m.rotation = numeric(own(v, 'rotation', 0), 'rotation', -36000, 36000);
  for (const k of ['scaleX', 'scaleY']) m[k] = numeric(own(v, k, 1), k, -100, 100);
  for (const k of ['skewX', 'skewY']) m[k] = numeric(own(v, k, 0), k, -85, 85);
  m.opacity = numeric(own(v, 'opacity', 1), 'opacity', 0, 1);
  for (const k of ['visible', 'locked']) m[k] = bool(own(v, k, d[k]), k);
  for (const k of ['timerId', 'assetId']) m[k] = text(own(v, k, ''), k, 128);
  m.typography = typography(own(v, 'typography', d.typography));
  m.runs = list(own(v, 'runs', []), 'text runs', 1024).map(r => {
    object(r, 'text run');
    return { text: text(r.text, 'run text', 50000), typography: typography(r.typography) };
  });
  for (const k of ['fill', 'borderColor']) m[k] = color(own(v, k, d[k]));
  m.borderWidth = numeric(own(v, 'borderWidth', 0), 'border width', 0, 1000);
  m.radius = numeric(own(v, 'radius', 0), 'radius', 0, 8192);
  m.fit = choice(own(v, 'fit', 'contain'), ['contain', 'cover', 'fill'], 'media fit');
  m.clockFormat = choice(own(v, 'clockFormat', '24h'), ['24h', '12h', 'analog'], 'clock format');
  m.timeZone = text(own(v, 'timeZone', ''), 'time zone', 100);
  if (m.timeZone) new Intl.DateTimeFormat('en', { timeZone: m.timeZone });
  m.timerFormat = choice(own(v, 'timerFormat', 'auto'), ['auto', 'hms', 'ms', 'seconds', 'stacked', 'bar', 'ring'], 'timer format');
  m.colorMode = choice(own(v, 'colorMode', 'project'), ['project', 'custom', 'fixed'], 'timer color mode');
  m.bands = list(own(v, 'bands', []), 'color bands', 32).map(b => ({
    startSeconds: numeric(b.startSeconds, 'band start', 0, 31536000), color: color(b.color),
  }));
  const warp = object(own(v, 'warp', d.warp), 'warp');
  m.warp = { mode: choice(warp.mode, ['none', 'arc', 'perspective'], 'warp mode'),
    amount: numeric(warp.amount, 'warp amount', -180, 180),
    corners: list(warp.corners, 'warp corners', 8).map(n => numeric(n, 'corner', -10, 10)) };
  if (m.warp.corners.length !== 8) throw new TypeError('Eight corner coordinates required');
  const animation = object(own(v, 'animation', d.animation), 'animation');
  m.animation = { kind: choice(animation.kind, ['none', 'pulse', 'pan', 'gradient'], 'animation kind'),
    duration: numeric(animation.duration, 'animation duration', 0.5, 3600) };
  m.children = list(own(v, 'children', []), 'children', 256).map(c => moduleData(c, depth + 1, ids));
  if (m.kind !== 'group' && m.children.length) throw new TypeError('Only groups contain modules');
  if (m.kind === 'pattern') m.pattern = validateCardPattern(v.pattern);
  return m;
}

export function createCardDocument(name = 'Custom Card') {
  return { version: CARD_DOCUMENT_VERSION, id: crypto.randomUUID(), name: text(name, 'card name', 200),
    width: 1920, height: 1080, outputFit: 'height', modules: [], timers: [], assets: [] };
}
export function validateCardDocument(input) {
  const v = object(input, 'card');
  if (v.version !== 1 && v.version !== 2) throw new TypeError('Unsupported card version');
  const d = { version: CARD_DOCUMENT_VERSION, id: id(v.id, 'card ID'), name: text(v.name, 'card name', 200),
    width: numeric(v.width, 'card width', 1, 16384), height: numeric(v.height, 'card height', 1, 16384),
    outputFit: choice(own(v, 'outputFit', 'height'), ['height', 'contain'], 'card output sizing'),
    modules: [], timers: [], assets: [] };
  const slideshow = numeric(own(v, 'slideshowSeconds', 0), 'slideshow interval', 0, 3600);
  if (slideshow > 0) d.slideshowSeconds = slideshow;
  const fade = numeric(own(v, 'fadeSeconds', 0), 'fade time', 0, 10);
  if (fade > 0) d.fadeSeconds = fade;
  // Background (matte) colour behind every part; black when missing.
  const background = own(v, 'background', undefined);
  if (background !== undefined) d.background = color(background);
  const timerIds = new Set();
  d.timers = list(v.timers, 'timers', 64).map(t => {
    object(t, 'timer');
    const timerId = id(t.id, 'timer ID');
    if (timerIds.has(timerId)) throw new TypeError('Duplicate timer ID');
    timerIds.add(timerId);
    return { id: timerId, name: text(t.name, 'timer name', 200),
      mode: choice(t.mode, ['countdown', 'countup', 'target'], 'timer mode'),
      durationSeconds: numeric(t.durationSeconds, 'duration', 0, 31536000),
      targetEpochMs: numeric(t.targetEpochMs, 'target time', 0, 8640000000000000),
      endBehavior: choice(t.endBehavior, ['hold', 'overtime'], 'end behavior'),
      ...(own(t, 'endFlash', false) === true ? { endFlash: true } : {}) };
  });
  const assetIds = new Set();
  let assetBytes = 0;
  d.assets = list(v.assets, 'assets', 128).map(a => {
    object(a, 'asset');
    const assetId = id(a.id, 'asset ID');
    if (assetIds.has(assetId)) throw new TypeError('Duplicate asset ID');
    assetIds.add(assetId);
    if (!MIME_TYPES.has(a.mime)) throw new TypeError('Unsupported asset type');
    const data = text(a.data, 'asset data', Math.ceil(MAX_ASSET_BYTES / 3) * 4);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(data) || !data) {
      throw new TypeError('Invalid base64 media');
    }
    assetBytes += data.length;
    if (assetBytes > MAX_CARD_FILE_BYTES * 0.8) throw new RangeError('Card assets exceed portable limit');
    return { id: assetId, name: text(a.name, 'asset name', 200), mime: a.mime, data };
  });
  const moduleIds = new Set();
  d.modules = list(v.modules, 'modules', 256).map(m => moduleData(m, 0, moduleIds));
  // One background per card. Older cards drew it as a full-card "Background"
  // shape at the bottom; that becomes the card's background colour (the matte),
  // so there are never two backgrounds.
  const first = d.modules[0];
  if (first && first.kind === 'shape' && first.name === 'Background' && first.x <= 0 && first.y <= 0
    && first.x + first.width >= d.width && first.y + first.height >= d.height && first.visible && first.opacity === 1
    && first.rotation === 0 && first.borderWidth === 0 && first.warp.mode === 'none' && first.animation.kind === 'none'
    && /^#[0-9a-f]{6}(?:ff)?$/iu.test(first.fill)) {
    d.background = first.fill.slice(0, 7);
    d.modules.shift();
  }
  let needsPatterns = false;
  function references(modules) {
    for (const m of modules) {
      if (m.kind === 'pattern') {
        if (v.version < 2) throw new TypeError('Visual patterns require card version 2');
        needsPatterns = true;
      }
      if (m.kind === 'timer' && (!m.timerId || !timerIds.has(m.timerId))) throw new TypeError('Missing timer source');
      if ((m.kind === 'image' || m.kind === 'video') && (!m.assetId || !assetIds.has(m.assetId))) throw new TypeError('Missing media asset');
      if (m.assetId) {
        const a = d.assets.find(a => a.id === m.assetId);
        if (!a || (m.kind === 'image' && !a.mime.startsWith('image/')) || (m.kind === 'video' && !a.mime.startsWith('video/'))) {
          throw new TypeError('Mismatched media asset');
        }
      }
      references(m.children);
    }
  }
  references(d.modules);
  d.version = needsPatterns ? 2 : 1;
  return d;
}
export function serializeCardDocument(input) {
  const result = JSON.stringify(validateCardDocument(input), null, 2);
  if (new TextEncoder().encode(result).length > MAX_CARD_FILE_BYTES) throw new RangeError('Card file too large');
  return result;
}
export function parseCardDocument(contents) {
  if (typeof contents !== 'string' || new TextEncoder().encode(contents).length > MAX_CARD_FILE_BYTES) throw new RangeError('Card file too large');
  return validateCardDocument(JSON.parse(contents));
}
