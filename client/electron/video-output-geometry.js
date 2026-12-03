'use strict';

// Is the audience window exactly on the display it was put on: covering it,
// and reaching onto no other?
//
// Electron positions windows in device-independent pixels. On Windows, when
// the control display and the output display use different scaling (a laptop
// at 150% feeding a projector at 100% is the normal case), a window created on
// or moved to the other display can come out the wrong physical size, and a
// "fullscreen" output then shows the desktop around a smaller picture.
//
// The page reports CSS viewport pixels; its screen size and Electron window
// bounds are unzoomed logical pixels. Normalize with the output's actual page
// zoom before comparing. Main applies these pure decisions to the real window.
//
// Too small leaves the desktop showing around the picture. Too big, shifted,
// or on the wrong display puts the picture on a screen it was not given, and
// that is corrected on every platform, not only where it has been seen.

// CSS pixels of slack for rounding under fractional scaling.
const COVERAGE_TOLERANCE = 2;
// Logical pixels of another display a window may touch through rounding.
const SPILL_TOLERANCE = 8;
// Retry exact placement, then stop and tell the operator.
const MAX_CORRECTIONS = 3;
// A misplaced output gets a bounded number of exact reseats.
const MAX_PLACEMENTS = 4;
const MAX_DIMENSION = 32768;

function wholePixels(value) {
  return Number.isInteger(value) && value > 0 && value <= MAX_DIMENSION ? value : null;
}

// Accept only the fields this check uses, from the output renderer.
function readViewportReport(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const innerWidth = wholePixels(value.innerWidth);
  const innerHeight = wholePixels(value.innerHeight);
  const screenWidth = wholePixels(value.screenWidth);
  const screenHeight = wholePixels(value.screenHeight);
  const pixelScale = typeof value.pixelScale === 'number' && Number.isFinite(value.pixelScale)
    && value.pixelScale >= 0.25 && value.pixelScale <= 8 ? value.pixelScale : null;
  if (!innerWidth || !innerHeight || !screenWidth || !screenHeight || !pixelScale) return null;
  return { innerWidth, innerHeight, screenWidth, screenHeight, pixelScale };
}

function viewportCoversScreen(report) {
  return report.innerWidth >= report.screenWidth - COVERAGE_TOLERANCE
    && report.innerHeight >= report.screenHeight - COVERAGE_TOLERANCE;
}

// A window bigger than the screen it is on reaches past that screen's edge.
function viewportExceedsScreen(report) {
  return report.innerWidth > report.screenWidth + COVERAGE_TOLERANCE
    || report.innerHeight > report.screenHeight + COVERAGE_TOLERANCE;
}

// More than a rounding sliver of the window lies on one of the other displays.
function spillsOntoOtherDisplay(windowBounds, otherBounds) {
  return otherBounds.some((other) => {
    const width = Math.min(windowBounds.x + windowBounds.width, other.x + other.width)
      - Math.max(windowBounds.x, other.x);
    const height = Math.min(windowBounds.y + windowBounds.height, other.y + other.height)
      - Math.max(windowBounds.y, other.y);
    return width > SPILL_TOLERANCE && height > SPILL_TOLERANCE;
  });
}

/**
 * What to do about the latest measurement of a physical output window.
 *
 * A physical output is borderless and cannot be moved or resized by hand, so
 * it must cover its display whether or not it is in fullscreen: the operator
 * leaving fullscreen (Esc is also Stop All) must not shrink the picture.
 *
 * - `none`: nothing to correct (it covers, or this platform is not corrected
 *   automatically).
 * - `reseat`: place the window on the display again, re-entering fullscreen
 *   when `fullscreen` is set. Fixes a window sized with another display's scale.
 * - `give-up`: stop changing the window during a show; warn the operator.
 *
 * `otherBounds` are every other display's bounds. Always check actual native
 * bounds as well as the viewport; never infer position from picture size.
 */
function planGeometryCorrection({
  platform, report, corrections, fullscreenWanted, onTargetDisplay, windowBounds, targetBounds, otherBounds = [], zoomFactor = 1,
}) {
  if (!report) return { action: 'none', covered: false };
  // CSS viewport pixels change with page zoom; screen/window bounds do not.
  const viewport = { ...report,
    innerWidth: Math.round(report.innerWidth * zoomFactor),
    innerHeight: Math.round(report.innerHeight * zoomFactor),
  };
  // Wayland does not expose trustworthy window positions.
  const positionKnown = platform !== 'linux';
  const tolerance = platform === 'win32' ? SPILL_TOLERANCE : COVERAGE_TOLERANCE;
  const boundsMismatch = positionKnown && windowBounds && targetBounds &&
    ['x', 'y', 'width', 'height'].some(key => Math.abs(windowBounds[key] - targetBounds[key]) > tolerance);
  const misplaced = viewportExceedsScreen(viewport)
    || (positionKnown && (!onTargetDisplay || boundsMismatch || spillsOntoOtherDisplay(windowBounds, otherBounds)));
  // Windows audience outputs always use native fullscreen. Mac audience outputs
  // use exact borderless bounds instead, never a native fullscreen Space.
  const fullscreen = platform === 'win32' || (platform !== 'darwin' && fullscreenWanted === true);
  if (misplaced) {
    if (corrections >= MAX_PLACEMENTS) return { action: 'give-up', covered: false, misplaced: true };
    return { action: 'reseat', covered: false, bounds: { ...targetBounds }, fullscreen };
  }
  const covered = viewportCoversScreen(viewport) && onTargetDisplay;
  if (covered) return { action: 'none', covered: true };
  if (platform !== 'win32' && platform !== 'darwin') return { action: 'none', covered: false };
  if (corrections >= MAX_CORRECTIONS) return { action: 'give-up', covered: false };
  // Never grow past assigned bounds to hide a short viewport. Retry exact
  // placement, then report the failure, including on a short Mac viewport.
  return { action: 'reseat', covered: false, bounds: { ...targetBounds }, fullscreen };
}

module.exports = {
  COVERAGE_TOLERANCE,
  MAX_CORRECTIONS,
  MAX_PLACEMENTS,
  planGeometryCorrection,
  readViewportReport,
  spillsOntoOtherDisplay,
  viewportCoversScreen,
  viewportExceedsScreen,
};
