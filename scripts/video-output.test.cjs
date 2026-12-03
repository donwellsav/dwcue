'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const windowPolicy = require('../client/electron/video-output-window.js');
const geometry = require('../client/electron/video-output-geometry.js');
const { mainContext } = require('./recovery-test-helpers.cjs');

class OutputWindow extends EventEmitter {
  constructor(physical = true) {
    super();
    if (physical) this.videoOutputTargetDisplayId = 2;
    this.fullscreen = true;
    this.destroyed = false;
    this.calls = [];
  }
  isDestroyed() { return this.destroyed; }
  isFullScreen() { return this.fullscreen; }
  isSimpleFullScreen() { return this.fullscreen; }
  setFullScreen(on) {
    this.calls.push(on);
    this.fullscreen = on;
    this.emit(on ? 'enter-full-screen' : 'leave-full-screen');
  }
  setSimpleFullScreen(on) { this.calls.push(on); this.fullscreen = on; }
}

function clock(t) {
  let now = 0;
  let id = 0;
  const timers = new Map();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(global, 'setTimeout', (callback, delay) => {
    const key = ++id;
    timers.set(key, { callback, at: now + delay });
    return key;
  });
  t.mock.method(global, 'clearTimeout', key => timers.delete(key));
  return {
    tick(ms) {
      const end = now + ms;
      while (true) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].callback();
      }
      now = end;
    },
    get pending() { return timers.size; },
  };
}

for (const platform of ['win32', 'darwin', 'linux']) {
  test(`${platform}: preview fullscreen remains toggleable`, () => {
    const output = new OutputWindow(false);
    assert.equal(windowPolicy.canToggleOutputFullscreen(output, platform), true);
    windowPolicy.setOutputFullscreen(output, platform, false);
    assert.deepEqual(output.calls, [false]);
  });
}

test('Windows audience output never accepts a request to leave fullscreen', () => {
  const output = new OutputWindow();
  assert.equal(windowPolicy.canToggleOutputFullscreen(output, 'win32'), false);
  windowPolicy.setOutputFullscreen(output, 'win32', false);
  assert.deepEqual(output.calls, []);
  windowPolicy.setOutputFullscreen(output, 'win32', true);
  assert.deepEqual(output.calls, [true]);
});

test('Mac audience remains borderless without native fullscreen Spaces; Linux policy is retained', () => {
  const output = new OutputWindow();
  assert.equal(windowPolicy.canToggleOutputFullscreen(output, 'darwin'), false);
  windowPolicy.setOutputFullscreen(output, 'darwin', false);
  windowPolicy.setOutputFullscreen(output, 'darwin', true);
  assert.deepEqual(output.calls, []);
  assert.equal(windowPolicy.canToggleOutputFullscreen(output, 'linux'), true);
});

test('window bounds stay logical; Windows permits the native fullscreen resize', () => {
  const bounds = { x: -1280, y: 120, width: 1280, height: 720 };
  const win = windowPolicy.physicalOutputWindowOptions('win32', bounds);
  assert.deepEqual({ x: win.x, y: win.y, width: win.width, height: win.height }, bounds);
  assert.equal(win.frame, false);
  assert.equal(win.resizable, true);
  assert.equal(win.fullscreen, true);
  assert.equal(win.closable, true);
  const mac = windowPolicy.physicalOutputWindowOptions('darwin', bounds);
  assert.equal(mac.fullscreenable, false);
  assert.equal(mac.fullscreen, undefined);
});

const scales = [[1, 1920, 1080], [1.25, 1536, 864], [1.5, 1280, 720], [1.75, 1097, 617], [2, 960, 540]];
for (const [scale, width, height] of scales) {
  const targetBounds = { x: -width, y: 120, width, height };
  const base = {
    platform: 'win32', fullscreenWanted: true, onTargetDisplay: true,
    targetBounds, windowBounds: targetBounds,
    otherBounds: [{ x: 0, y: 0, width: 1920, height: 1080 }],
  };
  const report = { innerWidth: width, innerHeight: height, screenWidth: width, screenHeight: height, pixelScale: scale };
  test(`scale ${scale}: exact audience coverage needs no correction`, () => {
    assert.deepEqual(geometry.planGeometryCorrection({ ...base, report, corrections: 0 }), { action: 'none', covered: true });
  });
  test(`scale ${scale}: every oversized Windows reseat stays fullscreen and on target`, () => {
    const oversized = { ...report, innerWidth: width + 14, innerHeight: height + 7 };
    for (let corrections = 0; corrections < geometry.MAX_PLACEMENTS; corrections++) {
      const result = geometry.planGeometryCorrection({ ...base, report: oversized, corrections });
      assert.equal(result.action, 'reseat');
      assert.equal(result.fullscreen, true, `correction ${corrections}`);
      assert.deepEqual(result.bounds, targetBounds);
    }
    assert.equal(geometry.planGeometryCorrection({ ...base, report: oversized, corrections: geometry.MAX_PLACEMENTS }).action, 'give-up');
  });
  test(`scale ${scale}: short Windows viewport must not fall back to enlarged windowed output`, () => {
    const short = { ...report, innerWidth: width - 100, innerHeight: height - 60 };
    for (let corrections = 0; corrections < geometry.MAX_CORRECTIONS; corrections++) {
      const result = geometry.planGeometryCorrection({ ...base, report: short, corrections });
      assert.equal(result.action, 'reseat');
      assert.equal(result.fullscreen, true);
      assert.deepEqual(result.bounds, targetBounds);
    }
    assert.equal(geometry.planGeometryCorrection({ ...base, report: short, corrections: geometry.MAX_CORRECTIONS }).action, 'give-up');
  });
}

test('rounding tolerances and spill boundaries distinguish an adjacent display from a sliver', () => {
  const report = { innerWidth: 1918, innerHeight: 1078, screenWidth: 1920, screenHeight: 1080, pixelScale: 1.25 };
  assert.equal(geometry.viewportCoversScreen(report), true);
  assert.equal(geometry.viewportExceedsScreen({ ...report, innerWidth: 1922 }), false);
  assert.equal(geometry.viewportExceedsScreen({ ...report, innerWidth: 1923 }), true);
  const other = [{ x: 1920, y: 0, width: 1920, height: 1080 }];
  assert.equal(geometry.spillsOntoOtherDisplay({ x: 0, y: 0, width: 1928, height: 1080 }, other), false);
  assert.equal(geometry.spillsOntoOtherDisplay({ x: 0, y: 0, width: 1929, height: 1080 }, other), true);
});

test('viewport reports reject invalid dimensions/scales instead of using them for resizing', () => {
  const good = { innerWidth: 1920, innerHeight: 1080, screenWidth: 1920, screenHeight: 1080, pixelScale: 1 };
  assert.deepEqual(geometry.readViewportReport(good), good);
  for (const value of [null, [], '', { ...good, innerWidth: 0 }, { ...good, innerWidth: 32769 }, { ...good, innerWidth: 1.5 }, { ...good, innerWidth: '1920' }, { ...good, pixelScale: NaN }, { ...good, pixelScale: 0.24 }, { ...good, pixelScale: 8.01 }]) {
    assert.equal(geometry.readViewportReport(value), null);
  }
  assert.ok(geometry.readViewportReport({ ...good, innerWidth: 32768, pixelScale: 0.25 }));
  assert.ok(geometry.readViewportReport({ ...good, pixelScale: 8 }));
});

test('Windows display labels use native rectangle conversion, not rounded multiplication', () => {
  const display = { size: { width: 1097, height: 617 }, bounds: { x: -1097, y: 0, width: 1097, height: 617 }, scaleFactor: 1.75 };
  const convert = (window, rect) => {
    assert.equal(window, null);
    assert.equal(rect, display.bounds);
    return { x: -1920, y: 0, width: 1920, height: 1080 };
  };
  assert.deepEqual(windowPolicy.displayPixelSize(display, 'win32', convert), { width: 1920, height: 1080 });
  assert.deepEqual(windowPolicy.displayPixelSize(display, 'darwin', () => { throw new Error('must not call'); }), display.size);
  assert.deepEqual(windowPolicy.displayPixelSize(display, 'win32', () => { throw new Error('unavailable'); }), display.size);
});

test('an unintended Windows audience exit is restored once, coalescing repeated events', t => {
  const timer = clock(t);
  const output = new OutputWindow();
  windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => true, isBusy: () => false });
  output.fullscreen = false;
  output.emit('leave-full-screen');
  output.emit('leave-full-screen');
  assert.equal(timer.pending, 1);
  timer.tick(149);
  assert.deepEqual(output.calls, []);
  timer.tick(1);
  assert.deepEqual(output.calls, [true]);
});

test('fullscreen recovery is bounded but resumes after the rolling time window', t => {
  const timer = clock(t);
  const output = new OutputWindow();
  windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => true, isBusy: () => false });
  for (let i = 0; i < 6; i++) {
    output.fullscreen = false;
    output.emit('leave-full-screen');
    timer.tick(150);
  }
  assert.equal(output.calls.length, 5);
  // The sixth exit already happened: no new event may be needed to recover.
  timer.tick(9249);
  assert.equal(output.calls.length, 5);
  timer.tick(1);
  assert.equal(output.calls.length, 6);
  assert.equal(output.isFullScreen(), true);
  assert.equal(timer.pending, 0);
});

test('no fullscreen recovery for previews, Mac outputs, closed/stale windows or geometry operations', t => {
  const timer = clock(t);
  for (const [platform, physical] of [['win32', false], ['darwin', true], ['linux', true]]) {
    const output = new OutputWindow(physical);
    windowPolicy.keepOutputFullscreen(output, platform, { isCurrent: () => true, isBusy: () => false });
    output.fullscreen = false;
    output.emit('leave-full-screen');
    timer.tick(200);
    assert.deepEqual(output.calls, []);
  }
  for (const invalidation of ['stale', 'destroyed', 'busy', 'closed']) {
    const output = new OutputWindow();
    let current = true;
    let busy = false;
    windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => current, isBusy: () => busy });
    output.fullscreen = false;
    output.emit('leave-full-screen');
    if (invalidation === 'stale') current = false;
    if (invalidation === 'destroyed') output.destroyed = true;
    if (invalidation === 'busy') busy = true;
    if (invalidation === 'closed') output.emit('closed');
    timer.tick(200);
    assert.deepEqual(output.calls, [], invalidation);
  }
});

for (const initiallyBusy of [true, false]) test(`fullscreen exit waits for geometry to settle (initially busy=${initiallyBusy})`, t => {
  const timer = clock(t);
  const output = new OutputWindow();
  let busy = initiallyBusy;
  windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => true, isBusy: () => busy });
  output.fullscreen = false;
  output.emit('leave-full-screen');
  busy = true; // Includes a geometry operation that starts after the exit.
  timer.tick(200);
  assert.deepEqual(output.calls, []);
  busy = false;
  timer.tick(150);
  assert.deepEqual(output.calls, [true]);
  assert.equal(timer.pending, 0);
});

test('busy fullscreen recovery eventually stops polling and close cancels a deferred recovery', t => {
  const timer = clock(t);
  const output = new OutputWindow();
  windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => true, isBusy: () => true });
  output.fullscreen = false;
  output.emit('leave-full-screen');
  timer.tick(2000);
  assert.equal(timer.pending, 0);
  assert.deepEqual(output.calls, []);
  output.emit('leave-full-screen');
  timer.tick(150);
  output.emit('closed');
  assert.equal(timer.pending, 0);
  timer.tick(2000);
  assert.deepEqual(output.calls, []);
});

function audience(overrides = {}) {
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  return {
    platform: 'win32', corrections: 0, fullscreenWanted: true, onTargetDisplay: true,
    targetBounds: bounds, windowBounds: bounds,
    otherBounds: [{ x: -1920, y: 0, width: 1920, height: 1080 }],
    report: { innerWidth: 1920, innerHeight: 1080, screenWidth: 1920, screenHeight: 1080, pixelScale: 1 },
    ...overrides,
  };
}

for (const platform of ['win32', 'darwin']) {
  for (const zoomFactor of [0.8, 1, 1.25, 1.5, 2]) {
    test(`${platform}: page zoom ${zoomFactor} is not mistaken for wrong native window size`, () => {
      const bounds = { x: -960, y: 0, width: 960, height: 540 };
      const result = geometry.planGeometryCorrection(audience({
        platform, zoomFactor, targetBounds: bounds, windowBounds: bounds, otherBounds: [],
        report: { innerWidth: 960 / zoomFactor, innerHeight: 540 / zoomFactor,
          screenWidth: 960, screenHeight: 540, pixelScale: 2 * zoomFactor },
      }));
      assert.deepEqual(result, { action: 'none', covered: true });
    });
  }
  test(`${platform}: a matching-size viewport shifted into unoccupied desktop is not coverage`, () => {
    const result = geometry.planGeometryCorrection(audience({ platform, windowBounds: { x: 100, y: 0, width: 1920, height: 1080 } }));
    assert.equal(result.action, 'reseat');
    assert.deepEqual(result.bounds, { x: 0, y: 0, width: 1920, height: 1080 });
  });
}

test('Mac short viewport is reseated without native fullscreen Spaces or enlargement, then warned', () => {
  const options = audience({ platform: 'darwin', fullscreenWanted: false,
    report: { innerWidth: 960, innerHeight: 540, screenWidth: 1920, screenHeight: 1080, pixelScale: 2 } });
  for (let corrections = 0; corrections < geometry.MAX_CORRECTIONS; corrections++) {
    const result = geometry.planGeometryCorrection({ ...options, corrections });
    assert.equal(result.action, 'reseat');
    assert.equal(result.fullscreen, false);
    assert.deepEqual(result.bounds, options.targetBounds);
  }
  assert.equal(geometry.planGeometryCorrection({ ...options, corrections: geometry.MAX_CORRECTIONS }).action, 'give-up');
});

test('a Windows physical output cannot use oversized windowed compensation, even with stale false intent', () => {
  const result = geometry.planGeometryCorrection(audience({ corrections: 2, fullscreenWanted: false,
    report: { innerWidth: 960, innerHeight: 540, screenWidth: 1920, screenHeight: 1080, pixelScale: 1 } }));
  assert.equal(result.action, 'reseat');
  assert.equal(result.fullscreen, true);
  assert.deepEqual(result.bounds, { x: 0, y: 0, width: 1920, height: 1080 });
});

function geometryContext(t, platform, report, overrides = {}) {
  clock(t);
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const output = new OutputWindow();
  output.getBounds = () => bounds;
  output.setBounds = value => output.calls.push(value);
  output.webContents = { getZoomFactor: () => 1 };
  const outcomes = [];
  const context = mainContext({
    console: { warn() {}, error() {} }, process: { platform }, setTimeout, clearTimeout,
    videoOutputWindow: output,
    videoOutputGeometry: { report, corrections: 0, busy: false, compensated: false,
      actions: [], uncovered: false, fullscreenWanted: true, ...overrides },
    videoOutputTargetDisplay: () => ({ id: 2, bounds }),
    screen: { getDisplayMatching: () => ({ id: 2 }), getAllDisplays: () => [{ id: 2, bounds }] },
    usesNativeFullscreen: windowPolicy.usesNativeFullscreen, planGeometryCorrection: geometry.planGeometryCorrection,
    recordVideoOutputGeometry: (_window, _target, outcome) => outcomes.push(outcome),
    broadcastVideoOutputStatus() {},
  }, ['evaluateVideoOutputGeometry']);
  return { context, output, outcomes };
}

test('main passes the real output page zoom to coverage decisions', t => {
  const fixture = geometryContext(t, 'win32', {
    innerWidth: 1280, innerHeight: 720, screenWidth: 1920, screenHeight: 1080, pixelScale: 1.5,
  });
  fixture.output.webContents.getZoomFactor = () => 1.5;
  fixture.context.evaluateVideoOutputGeometry(fixture.output);
  assert.deepEqual(fixture.output.calls, []);
  assert.deepEqual(fixture.outcomes, ['covered']);
});

test('main exposes persistent Mac undersizing and clears the warning after actual coverage', t => {
  const { context, output } = geometryContext(t, 'darwin', {
    innerWidth: 960, innerHeight: 540, screenWidth: 1920, screenHeight: 1080, pixelScale: 2,
  }, { corrections: geometry.MAX_CORRECTIONS });
  context.evaluateVideoOutputGeometry(output);
  assert.equal(context.videoOutputGeometry.uncovered, true);
  context.videoOutputGeometry.report = { innerWidth: 1920, innerHeight: 1080, screenWidth: 1920, screenHeight: 1080, pixelScale: 2 };
  context.evaluateVideoOutputGeometry(output);
  assert.equal(context.videoOutputGeometry.uncovered, false);
});

for (const invalidation of ['replacement', 'geometry-reset', 'reassigned', 'display-moved', 'display-lost', 'destroyed', 'none']) {
  test(`watchdog delayed placement respects ${invalidation}`, t => {
    const timer = clock(t);
    const screen = new EventEmitter();
    let target = { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
    screen.getAllDisplays = () => [{ id: 1 }, target].filter(Boolean);
    const original = new OutputWindow();
    original.getBounds = () => ({ x: 0, y: 0, width: 1280, height: 720 });
    original.setBounds = bounds => original.calls.push(bounds);
    const replacement = new OutputWindow(false);
    replacement.setBounds = bounds => replacement.calls.push(bounds);
    const context = mainContext({
      process: { platform: 'darwin' }, setTimeout, clearTimeout,
      screen, macVideoSignal: null, videoOutputWatchdogInstalled: false,
      videoOutputWatchdogTimer: null, videoOutputSessionEnabled: true,
      videoOutputWindow: original, videoOutputGeometry: {},
      readVideoOutputConfig: () => ({ displayId: '2' }), resolveVideoOutputDisplay: () => target,
      videoOutputTargetDisplay: window => window.videoOutputTargetDisplayId === target?.id ? target : null,
      broadcastVideoOutputStatus() {},
    }, ['installVideoOutputWatchdog']);
    context.installVideoOutputWatchdog();
    screen.emit('display-metrics-changed');
    timer.tick(300);
    assert.equal(original.calls.length, 1);
    if (invalidation === 'replacement') context.videoOutputWindow = replacement;
    if (invalidation === 'geometry-reset') context.videoOutputGeometry = {};
    if (invalidation === 'reassigned') original.videoOutputTargetDisplayId = 3;
    if (invalidation === 'display-moved') target = { ...target, bounds: { ...target.bounds, x: -1920 } };
    if (invalidation === 'display-lost') target = null;
    if (invalidation === 'destroyed') original.destroyed = true;
    timer.tick(80);
    assert.equal(replacement.calls.length, 0);
    assert.equal(original.calls.length, invalidation === 'none' ? 2 : 1);
  });
}

for (const invalidation of ['closed', 'stale', 'already-fullscreen']) {
  test(`cooldown restore respects ${invalidation} without another exit event`, t => {
    const timer = clock(t);
    const output = new OutputWindow();
    let current = true;
    windowPolicy.keepOutputFullscreen(output, 'win32', { isCurrent: () => current, isBusy: () => false });
    for (let i = 0; i < 6; i++) {
      output.fullscreen = false;
      output.emit('leave-full-screen');
      timer.tick(150);
    }
    if (invalidation === 'closed') output.emit('closed');
    if (invalidation === 'stale') current = false;
    if (invalidation === 'already-fullscreen') output.fullscreen = true;
    timer.tick(12000);
    assert.equal(output.calls.length, 5);
    assert.equal(timer.pending, 0);
  });
}

for (const platform of ['darwin', 'win32']) for (const waiting of [false, true]) {
  test(`${platform}: display reconnect ${waiting ? 'promotes a waiting preview by recreation' : 'does not move an ordinary preview'}`, t => {
    const timer = clock(t);
    const screen = new EventEmitter();
    const target = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
    screen.getAllDisplays = () => [target, { id: 2 }];
    screen.getDisplayMatching = () => target;
    const preview = new OutputWindow(false);
    preview.fullscreen = false;
    preview.videoOutputWaitingForDisplay = waiting;
    preview.getBounds = () => ({ x: 100, y: 100, width: 960, height: 540 });
    preview.setBounds = value => preview.calls.push(value);
    let closed = 0, created = 0;
    const context = mainContext({
      process: { platform }, setTimeout, clearTimeout, screen,
      macVideoSignal: null, videoOutputWatchdogInstalled: false,
      videoOutputWatchdogTimer: null, videoOutputSessionEnabled: true,
      videoOutputWindow: preview, videoOutputGeometry: {},
      readVideoOutputConfig: () => ({ displayId: '1' }), resolveVideoOutputDisplay: () => target,
      videoOutputTargetDisplay: () => null,
      closeVideoOutputWindow: () => { closed++; }, createVideoOutputWindow: () => { created++; },
      broadcastVideoOutputStatus() {},
    }, ['installVideoOutputWatchdog']);
    context.installVideoOutputWatchdog();
    screen.emit('display-added');
    timer.tick(500);
    assert.equal(preview.calls.length, 0, 'never resize/move a normal framed preview as physical output');
    assert.equal(closed, waiting ? 1 : 0);
    assert.equal(created, waiting ? 1 : 0);
  });
}

