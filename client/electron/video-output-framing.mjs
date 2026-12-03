export const VIDEO_FRAME_PRESETS = [
  { id: '1080p', width: 1920, height: 1080 },
  { id: '720p', width: 1280, height: 720 },
  { id: 'uhd', width: 3840, height: 2160 },
  { id: 'dci4k', width: 4096, height: 2160 },
  { id: 'wuxga', width: 1920, height: 1200 },
  { id: 'wxga', width: 1280, height: 800 },
  { id: 'xga', width: 1024, height: 768 },
  { id: 'stage', width: 3840, height: 1080 },
  { id: 'portrait', width: 1080, height: 1920 },
];

export const VIDEO_FRAME_LIMITS = { minDimension: 64, maxDimension: 16384, minScale: 25, maxScale: 100 };
export const DEFAULT_VIDEO_FRAMING = { width: 1920, height: 1080, scale: 100, scaling: 'fit' };
// CSS pixels on each side: a strip this thin beside the canvas is closed.
const SLIVER = 2;

export function readVideoFraming(value) {
  const { width, height, scale, scaling, matchOutput } = value ?? {};
  const { minDimension, maxDimension, minScale, maxScale } = VIDEO_FRAME_LIMITS;
  if (![width, height].every(size => Number.isInteger(size) && size >= minDimension && size <= maxDimension)
      || !Number.isInteger(scale) || scale < minScale || scale > maxScale
      || !['fit', 'fill', 'limit'].includes(scaling)
      || (matchOutput !== undefined && typeof matchOutput !== 'boolean')
      || (matchOutput && scaling === 'limit')) return null;
  return { width, height, scale, scaling, ...(matchOutput ? { matchOutput } : {}) };
}

export function videoFrameLayout(width, height, framing, pixelScale) {
  const fraction = framing.scale / 100;
  const objectFit = framing.scaling === 'fill' ? 'cover' : 'contain';
  if (framing.matchOutput) return { width: width * fraction, height: height * fraction, objectFit };
  const aspect = framing.width / framing.height;
  // A screen that is almost the canvas's shape would show a strip of the
  // window a pixel or so wide beside a full-size canvas. The canvas then covers
  // the window instead, and the few pixels that overhang are cropped. Each side
  // is its own maximum, so neither falls short through rounding. A wider strip
  // is a bar and stays: the picture is never stretched and no more is cropped.
  if (framing.scale === VIDEO_FRAME_LIMITS.maxScale && framing.scaling !== 'limit') {
    const strip = Math.max(width - height * framing.width / framing.height,
      height - width * framing.height / framing.width) / 2;
    if (strip <= SLIVER) {
      return { width: Math.max(width, height * aspect), height: Math.max(height, width / aspect), objectFit };
    }
  }
  const maxWidth = framing.scaling === 'limit' ? framing.width / pixelScale : Infinity;
  const frameWidth = Math.min(width, height * aspect, maxWidth) * fraction;
  return { width: frameWidth, height: frameWidth / aspect, objectFit };
}

export function videoFrameCaptureRect(width, height, framing, pixelScale) {
  const frame = videoFrameLayout(width, height, framing, pixelScale);
  // Round outward so fractional display pixels cannot cut off the picture edge.
  // A frame that overhangs the window by a sliver is captured as the window shows it.
  const x = Math.floor(Math.max(0, (width - frame.width) / 2));
  const y = Math.floor(Math.max(0, (height - frame.height) / 2));
  return { x, y, width: width - 2 * x, height: height - 2 * y };
}
