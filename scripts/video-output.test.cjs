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

// Shared actual-source lifecycle with explicit OS/window seams, not live displays.
function outputLifecycle(t, platform, { physical = true, enabled = true } = {}) {
  const timer = clock(t);
  const screen = new EventEmitter();
  const control = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  let target = { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
  const original = new OutputWindow(physical);
  let bounds = { ...target.bounds };
  original.getBounds = () => bounds;
  original.setBounds = value => { original.calls.push(value); bounds = { ...value }; };
  original.webContents = { getZoomFactor: () => 1 };
  const events = { hidden: 0, shown: 0, closed: 0, created: 0 };
  original.hide = () => events.hidden++;
  original.show = () => events.shown++;
  screen.getAllDisplays = () => [control, target].filter(Boolean);
  screen.getDisplayMatching = rect => target && rect.x === target.bounds.x ? target : control;
  const context = mainContext({
    process: { platform }, setTimeout, clearTimeout, screen,
    console: { warn() {}, error() {} },
    macVideoSignal: null, videoOutputWatchdogInstalled: false, videoOutputWatchdogTimer: null,
    videoOutputSessionEnabled: enabled, videoOutputWindow: original,
    videoOutputGeometry: { busy: false, corrections: 0, fullscreenWanted: true, actions: [], uncovered: false,
      report: { innerWidth: 960, innerHeight: 540, screenWidth: 1920, screenHeight: 1080, pixelScale: 1 } },
    readVideoOutputConfig: () => ({ displayId: '2' }), resolveVideoOutputDisplay: () => target,
    usesNativeFullscreen: windowPolicy.usesNativeFullscreen, planGeometryCorrection: geometry.planGeometryCorrection,
    recordVideoOutputGeometry() {}, broadcastVideoOutputStatus() {},
    resetVideoOutputGeometry: () => { context.videoOutputGeometry = { busy: false }; },
    seatPhysicalOutput: (window, _platform, nextBounds) => window.setBounds(nextBounds),
    closeVideoOutputWindow: options => {
      assert.equal(options.preserveSession, true);
      events.closed++; original.destroyed = true; original.emit('closed'); context.videoOutputWindow = null;
    },
    createVideoOutputWindow: () => {
      assert.ok(target); events.created++;
      context.videoOutputWindow = new OutputWindow();
      context.videoOutputWindow.videoOutputTargetDisplayId = target.id;
    },
  }, ['evaluateVideoOutputGeometry', 'installVideoOutputWatchdog', 'videoOutputTargetDisplay',
    'parkVideoOutputWindow', 'restoreVideoOutputWindow']);
  return { context, original, events, timer, screen, get target() { return target; }, setTarget(value) { target = value; } };
}

for (const platform of ['darwin', 'win32']) for (const invalidation of [
  'display-lost', 'display-moved', 'display-resized', 'reassigned', 'replacement', 'geometry-reset', 'destroyed', 'none',
]) {
  test(`${platform}: geometry second placement respects ${invalidation} and settles its own generation`, t => {
    const fixture = outputLifecycle(t, platform);
    const { context, original, timer } = fixture;
    const oldGeometry = context.videoOutputGeometry;
    context.evaluateVideoOutputGeometry(original);
    const initialCalls = original.calls.length;
    assert.equal(initialCalls, 2, 'leave fullscreen and place once');
    assert.equal(oldGeometry.busy, true);
    if (invalidation === 'display-lost') fixture.setTarget(null);
    if (invalidation === 'display-moved') fixture.setTarget({ ...fixture.target, bounds: { ...fixture.target.bounds, x: -1920 } });
    if (invalidation === 'display-resized') fixture.setTarget({ ...fixture.target, bounds: { ...fixture.target.bounds, width: 1280, height: 720 } });
    if (invalidation === 'reassigned') original.videoOutputTargetDisplayId = 3;
    if (invalidation === 'replacement') context.videoOutputWindow = new OutputWindow(false);
    if (invalidation === 'geometry-reset') context.videoOutputGeometry = { busy: true };
    if (invalidation === 'destroyed') original.destroyed = true;
    timer.tick(119);
    assert.equal(original.calls.length, initialCalls);
    timer.tick(1);
    assert.equal(original.calls.length, initialCalls + (invalidation === 'none' ? platform === 'win32' ? 2 : 1 : 0));
    if (invalidation === 'none' && platform === 'win32') assert.equal(original.calls.at(-1), true);
    if (context.videoOutputWindow === original && context.videoOutputGeometry === oldGeometry && !original.destroyed) {
      timer.tick(299);
      assert.equal(oldGeometry.busy, true);
      timer.tick(1);
      assert.equal(oldGeometry.busy, false, 'aborted stale placement must not leave the surviving generation busy forever');
    } else {
      timer.tick(500);
      if (invalidation === 'geometry-reset') assert.equal(context.videoOutputGeometry.busy, true, 'old timer cannot clear a new generation');
    }
    assert.equal(timer.pending, 0);
  });
}

for (const platform of ['darwin', 'win32']) for (const scenario of ['lost', 'new-id', 'preview', 'disabled', 'present']) {
  test(`${platform}: watchdog takes down lost physical output immediately, preserving ${scenario}`, t => {
    const fixture = outputLifecycle(t, platform, { physical: scenario !== 'preview', enabled: scenario !== 'disabled' });
    const { context, original, events, timer, screen } = fixture;
    context.installVideoOutputWatchdog();
    if (scenario === 'lost' || scenario === 'preview' || scenario === 'disabled') fixture.setTarget(null);
    if (scenario === 'new-id') fixture.setTarget({ ...fixture.target, id: 3 });
    screen.emit('display-metrics-changed');
    const lost = scenario === 'lost' || scenario === 'new-id';
    assert.equal(events.hidden, lost && platform === 'darwin' ? 1 : 0, 'hide a lost Mac owner at notification time');
    assert.equal(events.closed, lost && platform === 'win32' ? 1 : 0, 'close a lost Windows owner before debounce');
    assert.equal(events.created, 0);
    timer.tick(299);
    assert.equal(events.created, 0);
    assert.equal(events.shown, 0);
    timer.tick(1);
    if (scenario === 'new-id') {
      assert.equal(context.videoOutputWindow.videoOutputTargetDisplayId, 3, 'resolved new ID owns the recovered output');
      assert.equal(events.shown, platform === 'darwin' ? 1 : 0);
      assert.equal(events.created, platform === 'win32' ? 1 : 0);
      assert.equal(context.videoOutputWindow === original, platform === 'darwin');
    } else {
      assert.equal(events.created, 0);
      assert.equal(events.shown, 0);
      assert.equal(original.calls.length, 0, 'no window move or fullscreen mutation');
    }
    assert.equal(context.videoOutputSessionEnabled, scenario !== 'disabled');
    assert.equal(timer.pending, 0);
  });
}

for (const phase of ['before-first-restore', 'during-geometry']) test(`Windows unplug cannot revive an old audience window: ${phase}`, t => {
  const fixture = outputLifecycle(t, 'win32');
  const { context, original, events, timer, screen } = fixture;
  context.installVideoOutputWatchdog();
  windowPolicy.keepOutputFullscreen(original, 'win32', {
    isCurrent: () => context.videoOutputWindow === original && context.videoOutputSessionEnabled,
    isBusy: () => context.videoOutputGeometry.busy,
  });
  if (phase === 'during-geometry') context.evaluateVideoOutputGeometry(original);
  else original.setFullScreen(false);
  const beforeUnplug = original.calls.length;
  fixture.setTarget(null);
  screen.emit('display-removed', {}, { id: 2 });
  assert.equal(events.closed, 1, 'lost output is removed before any pending restore or placement');
  timer.tick(2000);
  assert.equal(original.calls.length, beforeUnplug, 'neither pending timer revives or repositions the removed window');
  assert.equal(events.closed, 1);
  assert.equal(events.created, 0);
  assert.equal(context.videoOutputSessionEnabled, true, 'still armed for an actual reconnect');
  assert.equal(context.videoOutputWindow, null);
  assert.equal(timer.pending, 0);
});

// Actual lifecycle/resolution/policy functions; only OS, renderer and process
// boundaries are fake. No Electron launch, native child or display acquisition.
function integratedOutput(t, platform, native = false) {
  const timer = clock(t);
  const control = { id: 1, internal: true, label: 'Operator', size: { width: 1920, height: 1080 },
    bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const target = { id: 2, internal: false, label: 'Audience', size: { width: 1280, height: 720 },
    bounds: { x: 1920, y: 0, width: 1280, height: 720 }, scaleFactor: 1.5 };
  let displays = [control, target];
  let context;
  const windows = [], events = [], writes = [], commands = [], owners = [];
  const blockers = new Set();
  let nextBlocker = 0;
  const cfg = { displayId: '2', displayFingerprint: '1280x720:Audience', displayLookalikes: [], signalFormat: 'current' };
  const screen = new EventEmitter();
  screen.getAllDisplays = () => displays;
  screen.getDisplayMatching = bounds => displays.find(d => d.bounds.x === bounds.x && d.bounds.y === bounds.y) || control;
  const freshGeometry = (fullscreenWanted = false) => ({ report: null, corrections: 0, fullscreenWanted,
    busy: false, settleTimer: null, uncovered: false, recorded: null, actions: [] });
  class BrowserWindow extends OutputWindow {
    constructor(options) {
      super(false);
      this.options = options;
      this.fullscreen = options.fullscreen === true;
      this.bounds = { x: options.x ?? 0, y: options.y ?? 0, width: options.width, height: options.height };
      this.visible = false;
      this.webContents = new EventEmitter();
      this.webContents.getZoomFactor = () => 1;
      this.contentView = { addChildView() {} };
      windows.push(this);
    }
    getBounds() { return { ...this.bounds }; }
    getContentSize() { return [this.bounds.width, this.bounds.height]; }
    setBounds(bounds) { this.calls.push({ ...bounds }); this.bounds = { ...bounds }; this.emit('resize'); }
    setAlwaysOnTop() {}
    moveTop() {}
    setVisibleOnAllWorkspaces() {}
    hide() { this.visible = false; events.push({ type: 'hide', window: this }); }
    show() { this.visible = true; events.push({ type: 'show', window: this }); }
    destroy() {
      events.push({ type: 'destroy', window: this, owner: context.videoOutputWindow,
        geometry: context.videoOutputGeometry, enabled: context.videoOutputSessionEnabled });
      this.destroyed = true;
      this.visible = false;
      this.emit('closed');
    }
  }
  context = mainContext({
    ...windowPolicy, process: { platform }, path: require('node:path'),
    __dirname: require('node:path').join(__dirname, '../client/electron'),
    setTimeout, clearTimeout, console: { warn() {}, error() {} }, screen,
    powerMonitor: new EventEmitter(), BrowserWindow,
    View: class { setBackgroundColor() {} setBounds() {} setVisible() {} },
    mainWindow: { isDestroyed: () => false, getBounds: () => control.bounds },
    videoOutputWindow: null, videoOutputSessionEnabled: true, videoOutputScreens: cfg,
    videoOutputLookalikes: new Set(), videoOutputWindowsPreservingSession: new WeakSet(),
    videoOutputWatchdogInstalled: false, videoOutputWatchdogTimer: null,
    videoOutputGeometry: freshGeometry(), newVideoOutputGeometry: freshGeometry,
    videoOutputPowerSaveId: null, videoOutputAutoRestartTimer: null, videoOutputReadyTimer: null,
    videoOutputTestCardConnection: null, macVideoSignal: null,
    readVideoOutputConfig: () => ({ ...cfg }),
    writeVideoOutputConfig: value => { writes.push(value); Object.assign(cfg, value); },
    claimSoleOutput: window => windowPolicy.claimSoleOutput(window, platform),
    powerSaveBlocker: {
      start() { const id = ++nextBlocker; blockers.add(id); return id; },
      isStarted: id => blockers.has(id), stop: id => blockers.delete(id),
    },
    testCardPlayback: { async update() {} }, loadVideoOutputWindow: async () => {},
    planGeometryCorrection: geometry.planGeometryCorrection,
    recordVideoOutputGeometry() {}, broadcastVideoOutputStatus() {},
  }, ['createVideoOutputWindow', 'closeVideoOutputWindow', 'resetVideoOutputGeometry',
    'resolveVideoOutputDisplay', 'videoOutputFingerprint', 'videoOutputLookalikeIds',
    'videoOutputTargetDisplay', 'isMacAudienceDisplay', 'syncMacVideoSignal', 'reconcileMacVideoSignal',
    'parkVideoOutputWindow', 'restoreVideoOutputWindow', 'installVideoOutputWatchdog', 'evaluateVideoOutputGeometry']);
  let report;
  if (native) {
    const { PassThrough } = require('node:stream');
    const { createMacVideoSignal } = require('../client/electron/mac-video-signal.js');
    context.macVideoSignal = createMacVideoSignal(() => 'fixture-display-helper', () => context.reconcileMacVideoSignal(), () => {
      const owner = new EventEmitter();
      owner.stdout = new PassThrough();
      owner.stdin = new EventEmitter();
      const send = (line, done) => { commands.push(JSON.parse(line)); done?.(); };
      owner.stdin.write = send;
      owner.stdin.end = send;
      owner.kill = () => owner.emit('close');
      owners.push(owner);
      return owner;
    });
    report = fields => owners.at(-1).stdout.write(JSON.stringify({
      revision: commands.at(-1).revision, uuid: '12345678-1234-1234-1234-123456789abc',
      phase: 'current', id: '2', canPresent: true, ...fields,
    }) + '\n');
    context.syncMacVideoSignal();
    report({});
  } else context.createVideoOutputWindow();
  context.installVideoOutputWatchdog();
  t.after(() => {
    context.closeVideoOutputWindow();
    if (context.macVideoSignal) {
      context.macVideoSignal.configure({ id: null, control: '1', enabled: false, format: 'current' });
      for (const owner of owners) { owner.emit('close'); owner.stdout.destroy(); }
    }
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
  });
  return { context, timer, target, control, cfg, screen, windows, events, writes, blockers, commands, report,
    setDisplays: value => { displays = value; },
    stray: () => { const window = new BrowserWindow({ width: 960, height: 540 }); windowPolicy.claimSoleOutput(window, platform); return window; },
  };
}

for (const phase of ['before-placement', 'busy-restore']) test(`Windows actual teardown/new-ID creation fences old timers: ${phase}`, t => {
  const f = integratedOutput(t, 'win32');
  const { context, timer, target, screen, events, windows, cfg, writes, blockers } = f;
  const old = context.videoOutputWindow;
  const generation = context.videoOutputGeometry;
  old.setFullScreen(false);
  generation.report = { innerWidth: 640, innerHeight: 360, screenWidth: 1280, screenHeight: 720, pixelScale: 1.5 };
  context.evaluateVideoOutputGeometry(old);
  old.setFullScreen(false);
  if (phase === 'busy-restore') { timer.tick(120); old.setFullScreen(false); timer.tick(30); }
  const callsBeforeLoss = old.calls.length;
  const replacement = { ...target, id: 3, bounds: { x: -1280, y: 120, width: 1280, height: 720 } };
  f.setDisplays([f.control, replacement]);
  screen.emit('display-removed', {}, target);
  assert.equal(old.isDestroyed(), true);
  assert.equal(context.videoOutputWindow, null);
  const destruction = events.find(e => e.type === 'destroy' && e.window === old);
  assert.equal(destruction.owner, null, 'release ownership before synchronous closed callback');
  assert.notEqual(destruction.geometry, generation, 'reset old geometry before destruction');
  assert.equal(destruction.enabled, true, 'programmatic teardown preserves armed session');
  assert.equal(blockers.size, 0);
  old.emit('closed');
  assert.equal(context.videoOutputSessionEnabled, true, 'late old callback cannot disarm recovery');
  const stray = f.stray();
  timer.tick(299);
  assert.equal(context.videoOutputWindow, null);
  timer.tick(1);
  const current = context.videoOutputWindow;
  assert.notEqual(current, old);
  assert.equal(current.videoOutputTargetDisplayId, 3);
  assert.equal(current.isFullScreen(), true);
  assert.deepEqual(current.getBounds(), replacement.bounds);
  assert.equal(cfg.displayId, '3');
  assert.equal(writes.length, 1, 'actual unique fingerprint resolution persists the new ID');
  assert.equal(stray.isDestroyed(), true, 'actual claimant removes a leftover before showing replacement');
  assert.equal(events.findIndex(e => e.type === 'destroy' && e.window === stray) < events.findIndex(e => e.type === 'show' && e.window === current), true);
  timer.tick(1500);
  assert.equal(old.calls.length, callsBeforeLoss, 'no old placement or fullscreen call after teardown');
  assert.equal(windows.filter(w => !w.isDestroyed()).length, 1);
  assert.equal(blockers.size, 1);
  current.setFullScreen(false);
  timer.tick(149);
  assert.equal(current.isFullScreen(), false);
  timer.tick(1);
  assert.equal(current.isFullScreen(), true, 'actual create wired recovery on the replacement');
  old.emit('closed');
  assert.equal(context.videoOutputWindow, current);
  assert.equal(context.videoOutputSessionEnabled, true);
  assert.equal(timer.pending, 0);
});

for (const exclusion of ['ambiguous', 'control-only', 'known-lookalike']) test(`actual resolver never reacquires an excluded display: ${exclusion}`, t => {
  const f = integratedOutput(t, 'win32');
  const candidate = { ...f.target, id: 3 };
  if (exclusion === 'control-only') { f.control.size = f.target.size; f.control.label = f.target.label; }
  if (exclusion === 'known-lookalike') f.cfg.displayLookalikes = ['3'];
  f.setDisplays(exclusion === 'control-only'
      ? [f.control, { ...candidate, id: 4, label: 'Other', size: { width: 1024, height: 768 } }]
      : exclusion === 'ambiguous'
        ? [f.control, candidate, { ...candidate, id: 4 }] : [f.control, candidate]);
  f.screen.emit('display-removed', {}, f.target);
  f.timer.tick(300);
  assert.equal(f.context.videoOutputWindow, null);
  assert.equal(f.context.videoOutputSessionEnabled, true);
  assert.equal(f.cfg.displayId, '2');
  assert.equal(f.writes.length, 0);
  f.setDisplays([f.control, { ...candidate, id: 5 }]);
  f.screen.emit('display-added');
  f.timer.tick(300);
  assert.equal(f.context.videoOutputWindow.videoOutputTargetDisplayId, 5);
  assert.equal(f.cfg.displayId, '5');
  assert.equal(f.windows.filter(w => !w.isDestroyed()).length, 1);
});

for (const order of ['native-first', 'electron-first']) for (const ready of [false, true]) test(`actual Mac readback/watchdog reacquisition: ${order}, canPresent=${ready}`, t => {
  const f = integratedOutput(t, 'darwin', true);
  const old = f.context.videoOutputWindow;
  const generation = f.context.videoOutputGeometry;
  const replacement = { ...f.target, id: 3, bounds: { x: -1280, y: 120, width: 1280, height: 720 } };
  f.setDisplays([f.control, replacement]);
  if (order === 'native-first') f.report({ id: '3', canPresent: ready });
  f.screen.emit('display-removed', {}, f.target);
  if (order === 'electron-first') {
    assert.equal(f.context.macVideoSignal.state.canPresent, false, 'removal invalidates native readback immediately');
    assert.equal(old.visible, false);
    f.report({ id: null, phase: 'missing', canPresent: false });
    const previousRevision = f.commands.at(-1).revision;
    f.timer.tick(300);
    assert.equal(f.commands.at(-1).revision, previousRevision + 1, 'Electron reappearance rechecks a native missing report');
    assert.equal(f.commands.at(-1).uuid, '12345678-1234-1234-1234-123456789abc');
    f.report({ revision: previousRevision, id: '3', canPresent: true });
    assert.equal(old.visible, false, 'stale revision cannot restore output');
    f.report({ id: '3', canPresent: ready });
  } else {
    f.timer.tick(300);
    assert.equal(f.commands.length, 1, 'late removal of the old numeric ID cannot invalidate confirmed new ownership');
  }
  assert.equal(old.visible, ready);
  if (!ready) {
    assert.equal(f.context.videoOutputGeometry, generation, 'unconfirmed output is not reseated');
    f.report({ id: '3', canPresent: true });
  }
  assert.equal(f.context.videoOutputWindow, old, 'Mac restores the kept generation, not a new renderer');
  assert.equal(old.videoOutputTargetDisplayId, 3);
  assert.equal(old.visible, true);
  assert.deepEqual(old.getBounds(), replacement.bounds);
  assert.notEqual(f.context.videoOutputGeometry, generation);
  assert.deepEqual(old.calls.filter(call => typeof call === 'boolean'), [], 'no native fullscreen Space');
  assert.equal(f.windows.length, 1);
  assert.equal(f.blockers.size, 1);
  assert.equal(f.writes.length, 0, 'native UUID ownership is not replaced by fingerprint guessing');
  assert.equal(f.context.videoOutputSessionEnabled, true);
  assert.equal(f.timer.pending, 0);
});

// Picture framing. Expected sizes are worked by hand from the window and the
// canvas: fitting scales the canvas by the smaller of the two ratios and
// leaves bars, covering by the larger.
const framingModule = import('../client/electron/video-output-framing.mjs');
const fullHd = scaling => ({ width: 1920, height: 1080, scale: 100, scaling });
const closeTo = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 0.001, `${label}: ${actual} is not ${expected}`);

for (const scaling of ['fit', 'fill']) {
  for (const [width, height, frameWidth, frameHeight] of [
    [1920, 1080, 1920, 1080],          // the canvas's own shape
    [1366, 768, 1366, 768.375],        // strip of 0.33 px left and right
    [1360, 768, 1365.3333, 768],       // strip of 1.5 px top and bottom
    [1920, 1079, 1920, 1080],          // one row short: 0.89 px
    [1918, 1080, 1920, 1080],          // two columns short: 0.56 px
    [1097, 617, 1097, 617.0625],       // Full HD at 175% Windows scaling: 0.06 px
    [1920, 1084, 1927.1111, 1084],     // exactly 2 px top and bottom
    [1924, 1080, 1924, 1082.25],       // exactly 2 px left and right
  ]) {
    test(`full size ${scaling}: a sliver beside the canvas is closed on a ${width}x${height} window`, async () => {
      const { videoFrameLayout, videoFrameCaptureRect } = await framingModule;
      const frame = videoFrameLayout(width, height, fullHd(scaling), 1);
      closeTo(frame.width, frameWidth, 'width');
      closeTo(frame.height, frameHeight, 'height');
      assert.ok(frame.width >= width && frame.height >= height, 'no side falls short of the window');
      closeTo(frame.width / frame.height, 16 / 9, 'the canvas keeps its shape');
      assert.equal(frame.objectFit, scaling === 'fill' ? 'cover' : 'contain');
      assert.deepEqual(videoFrameCaptureRect(width, height, fullHd(scaling), 1), { x: 0, y: 0, width, height },
        'a capture takes what the window shows');
    });
  }

  for (const [width, height, frameWidth, frameHeight, capture] of [
    [1920, 1085, 1920, 1080, { x: 0, y: 2, width: 1920, height: 1081 }],     // 2.5 px: just a bar
    [1925, 1080, 1920, 1080, { x: 2, y: 0, width: 1921, height: 1080 }],     // 2.5 px: just a bar
    [1920, 1200, 1920, 1080, { x: 0, y: 60, width: 1920, height: 1080 }],    // 16:10
    [1728, 1117, 1728, 972, { x: 0, y: 72, width: 1728, height: 973 }],      // a MacBook screen
    [1024, 768, 1024, 576, { x: 0, y: 96, width: 1024, height: 576 }],       // 4:3
    [2048, 1080, 1920, 1080, { x: 64, y: 0, width: 1920, height: 1080 }],    // wider than the canvas
    [1080, 1920, 1080, 607.5, { x: 0, y: 656, width: 1080, height: 608 }],   // portrait
  ]) {
    test(`full size ${scaling}: a ${width}x${height} window keeps the whole canvas and its bars`, async () => {
      const { videoFrameLayout, videoFrameCaptureRect } = await framingModule;
      const frame = videoFrameLayout(width, height, fullHd(scaling), 1);
      closeTo(frame.width, frameWidth, 'width');
      closeTo(frame.height, frameHeight, 'height');
      assert.ok(frame.width <= width && frame.height <= height, 'nothing is cropped');
      closeTo(frame.width / frame.height, 16 / 9, 'the canvas keeps its shape');
      assert.deepEqual(videoFrameCaptureRect(width, height, fullHd(scaling), 1), capture);
    });
  }
}

test('full size keeps bars beside a canvas that is not 16:9', async () => {
  const { videoFrameLayout } = await framingModule;
  const frame = videoFrameLayout(1920, 1080, { width: 1024, height: 768, scale: 100, scaling: 'fit' }, 1);
  closeTo(frame.width, 1440, 'width');
  closeTo(frame.height, 1080, 'height');
});

test('below full size the whole canvas is fitted, then scaled, and a sliver is not closed', async () => {
  const { videoFrameLayout, videoFrameCaptureRect } = await framingModule;
  for (const [width, height, scale, frameWidth, frameHeight] of [
    [1366, 768, 99, 1351.68, 760.32],
    [1728, 1117, 99, 1710.72, 962.28],
    [1728, 1117, 90, 1555.2, 874.8],
    [1920, 1080, 90, 1728, 972],
    [1920, 1200, 25, 480, 270],
  ]) {
    for (const scaling of ['fit', 'fill']) {
      const frame = videoFrameLayout(width, height, { ...fullHd(scaling), scale }, 1);
      closeTo(frame.width, frameWidth, `${width}x${height} at ${scale}% width`);
      closeTo(frame.height, frameHeight, `${width}x${height} at ${scale}% height`);
    }
  }
  assert.deepEqual(videoFrameCaptureRect(1728, 1117, { ...fullHd('fit'), scale: 90 }, 1),
    { x: 86, y: 121, width: 1556, height: 875 });
});

test('a capped canvas is never enlarged, not even to close a sliver, and still shrinks to fit', async () => {
  const { videoFrameLayout } = await framingModule;
  for (const [width, height, pixelScale, frameWidth, frameHeight] of [
    [1920, 1200, 1, 1920, 1080],       // bars stay
    [2560, 1440, 1, 1920, 1080],       // stays at canvas size on a bigger screen
    [1024, 768, 1, 1024, 576],         // shrinks into a smaller window
    [1920, 1079, 1, 1918.2222, 1079],  // a sliver stays: the canvas is not enlarged
    [1728, 1117, 2, 960, 540],         // canvas pixels are display pixels
  ]) {
    const frame = videoFrameLayout(width, height, fullHd('limit'), pixelScale);
    closeTo(frame.width, frameWidth, `${width}x${height} width`);
    closeTo(frame.height, frameHeight, `${width}x${height} height`);
    assert.equal(frame.objectFit, 'contain');
  }
});

test('matching the output window is the window, scaled', async () => {
  const { videoFrameLayout } = await framingModule;
  const matched = { ...fullHd('fit'), matchOutput: true };
  assert.deepEqual(videoFrameLayout(1728, 1117, matched, 2), { width: 1728, height: 1117, objectFit: 'contain' });
  assert.deepEqual(videoFrameLayout(1728, 1117, { ...matched, scale: 50, scaling: 'fill' }, 2),
    { width: 864, height: 558.5, objectFit: 'cover' });
});
