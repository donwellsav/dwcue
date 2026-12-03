'use strict';

// Actual IPC/REST functions with process/network seams; no app, internet or devices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { mainContext, ipcHandler, sourceFunctions } = require('./recovery-test-helpers.cjs');
const quiet = { log() {}, warn() {}, error() {} };
const plain = value => JSON.parse(JSON.stringify(value));
const yt = () => mainContext({ YOUTUBE_SEARCH_RESULTS: 20 }, ['youtubeLength', 'parseYouTubeSearchResults']);
const input = mainContext({}, ['requireIpcString']).requireIpcString;

// Independent setup/cleanup outcomes, not simulated network or binary execution.
function denoFixture({ failExtract = false, cleanup = 'none', installed = false, supported = true } = {}) {
  const calls = { downloads: 0, extracts: 0, cleanup: [], warnings: [], errors: [], filesystem: 0 };
  const state = { failExtract, installed };
  const bin = path.join(__dirname, '../.scratch/deno-fixture/bin');
  const archive = path.join(bin, 'deno.zip');
  const extract = path.join(bin, 'deno-extract-fixture');
  const binary = path.join(bin, 'deno.exe');
  const ctx = mainContext({
    console: { log() {}, warn: (...args) => calls.warnings.push(args), error: (...args) => calls.errors.push(args) },
    path, process: { platform: 'win32', arch: 'x64' },
    app: { getPath: name => { assert.equal(name, 'userData'); return path.dirname(bin); } },
    DENO_RELEASE: { version: '1.2.3', tag: 'v1.2.3' },
    currentReleaseAsset: () => supported ? { name: 'deno.zip', archiveSha256: 'archive-hash', binarySha256: 'binary-hash' } : null,
    denoReady: false, denoPath: null, denoSetupPromise: null,
    fs: {
      mkdirSync: target => assert.equal(target, bin),
      mkdtempSync: () => extract,
      existsSync: () => true,
      unlinkSync(target) {
        assert.equal(target, archive); calls.cleanup.push('archive');
        if (cleanup === 'archive' || cleanup === 'both') throw Object.assign(new Error('archive locked'), { code: 'EBUSY' });
      },
      rmSync(target, options) {
        assert.equal(target, extract); assert.equal(options.recursive, true); assert.equal(options.force, true);
        calls.cleanup.push('directory');
        if (cleanup === 'directory' || cleanup === 'both') throw Object.assign(new Error('directory locked'), { code: 'EPERM' });
      },
    },
    getBinaryVersion: async target => target === binary && !state.installed ? null : 'deno 1.2.3',
    hasExpectedSha256: async (_target, hash) => { assert.equal(hash, 'binary-hash'); return true; },
    downloadVerifiedFile: async (_url, _destination, hash) => { assert.equal(hash, 'archive-hash'); calls.downloads++; return archive; },
    require: name => {
      assert.equal(name, 'extract-zip');
      return async (target, options) => {
        assert.equal(target, archive); assert.equal(options.dir, extract); calls.extracts++;
        if (state.failExtract) throw new Error('fixture extraction failed');
      };
    },
    replaceVerifiedFile: (candidate, destination) => {
      assert.equal(candidate, path.join(extract, 'deno.exe')); assert.equal(destination, binary); state.installed = true;
    },
  }, ['initializeDeno', 'setupDeno']);
  if (!supported) ctx.fs = new Proxy({}, { get() {
    calls.filesystem++;
    throw new Error('unsupported Deno target touched the filesystem');
  } });
  return { ctx, calls, state, binary };
}

for (const failExtract of [false, true]) for (const cleanup of ['none', 'archive', 'directory', 'both']) {
  test(`optional Deno setup preserves install result and attempts all cleanup: failed=${failExtract}, cleanup=${cleanup}`, async () => {
    const { ctx, calls, state, binary } = denoFixture({ failExtract, cleanup });
    const first = ctx.setupDeno();
    assert.equal(ctx.setupDeno(), first, 'one in-flight attempt');
    assert.equal(await first, !failExtract, 'cleanup must not replace the installation result with rejection');
    assert.equal(ctx.denoReady, !failExtract);
    assert.equal(ctx.denoPath, failExtract ? null : binary);
    assert.deepEqual(calls.cleanup, ['archive', 'directory'], 'independent cleanup, even if the first removal fails');
    assert.equal(calls.downloads, 1);
    assert.equal(calls.extracts, 1);
    assert.equal(calls.errors.length, failExtract ? 1 : 0);
    assert.equal(calls.warnings.length, cleanup === 'both' ? 2 : cleanup === 'none' ? 0 : 1);
    if (failExtract) {
      assert.equal(ctx.denoSetupPromise, null);
      state.failExtract = false;
      const retry = ctx.setupDeno();
      assert.notEqual(retry, first);
      assert.equal(await retry, true);
      assert.equal(calls.downloads, 2);
      assert.equal(ctx.denoReady, true);
      assert.equal(ctx.denoPath, binary);
    } else {
      assert.equal(ctx.setupDeno(), first, 'verified successful setup stays cached');
      assert.equal(calls.downloads, 1);
    }
  });
}

test('unexpected Deno initializer rejection is contained and forgotten for retry', async () => {
  const { ctx, calls, binary } = denoFixture();
  const initialize = ctx.initializeDeno;
  let reject;
  ctx.initializeDeno = () => new Promise((_resolve, fail) => { reject = fail; });
  ctx.denoReady = true;
  ctx.denoPath = 'stale-unverified-binary';
  const first = ctx.setupDeno();
  assert.equal(ctx.setupDeno(), first, 'concurrent callers share the rejecting attempt');
  reject(new Error('fixture unexpected setup failure'));
  assert.equal(await first, false);
  assert.equal(ctx.denoSetupPromise, null);
  assert.equal(ctx.denoReady, false, 'rejection clears pre-existing ready state');
  assert.equal(ctx.denoPath, null, 'rejection clears a stale binary path');
  assert.ok(calls.errors.length + calls.warnings.length > 0, 'failure is reported, not silenced');
  ctx.initializeDeno = initialize;
  const retry = ctx.setupDeno();
  assert.notEqual(retry, first);
  assert.equal(await retry, true);
  assert.equal(ctx.denoReady, true);
  assert.equal(ctx.denoPath, binary);
  assert.equal(calls.downloads, 1);
});

for (const supported of [false, true]) test(`Deno avoids staging work when unsupported or already verified: supported=${supported}`, async () => {
  const { ctx, calls, binary } = denoFixture({ supported, installed: true });
  assert.equal(await ctx.setupDeno(), supported);
  assert.equal(ctx.denoReady, supported);
  assert.equal(ctx.denoPath, supported ? binary : null);
  assert.equal(calls.downloads, 0);
  assert.equal(calls.extracts, 0);
  assert.deepEqual(calls.cleanup, []);
  if (!supported) assert.equal(calls.filesystem, 0, 'unsupported targets do not even probe or create directories');
  assert.equal(calls.errors.length, 0, 'unsupported is not a swallowed filesystem exception');
});

for (const [seconds, expected] of [[0, ''], [-1, ''], [null, ''], ['60', ''], [NaN, ''], [Infinity, ''], [Number.MAX_VALUE, ''], [59.49, '0:59'], [59.5, '1:00'], [3599.5, '1:00:00'], [86401, '24:00:01']]) {
  test(`YouTube duration ${String(seconds)} -> ${JSON.stringify(expected)}`, () => assert.equal(yt().youtubeLength(seconds), expected));
}

test('YouTube JSON-lines parser skips junk/malformed entries, preserves order and live flags, bounds results', () => {
  const lines = ['warning: not JSON', '{}', 'null', '[]', '{"id":"bad/id","title":"bad"}', '{"id":"abcdef","title":42}', JSON.stringify({ id: 'abcdefghijk', title: '東京 🎶', channel: 'Channel', duration: 61, thumbnails: [{ url: 'http://unsafe.test/1' }, { url: 'https://safe.test/2' }], live_status: 'not_live' }), JSON.stringify({ id: 'bcdefghijkl', title: 'Live', uploader: 'Uploader', thumbnail: 'https://safe.test/live', live_status: 'is_live' }), ...Array.from({ length: 25 }, (_, i) => JSON.stringify({ id: `video_${i}`, title: `result ${i}`, duration: null }))];
  const rows = plain(yt().parseYouTubeSearchResults(lines.join('\r\n')));
  assert.equal(rows.length, 20);
  assert.deepEqual(rows.slice(0, 2), [
    { id: 'abcdefghijk', title: '東京 🎶', channelTitle: 'Channel', length: '1:01', thumbnail: 'https://safe.test/2', isLive: false },
    { id: 'bcdefghijkl', title: 'Live', channelTitle: 'Uploader', length: '', thumbnail: 'https://safe.test/live', isLive: true },
  ]);
  assert.equal(rows[19].title, 'result 17');
});

function search(globals = {}) {
  return ipcHandler('search-youtube', {
    console: quiet, requireTrustedIpc() {}, requireIpcString: input,
    youtubesearchapi: { GetListByKeyword() { throw new Error('legacy scraper must not be called'); } },
    waitForYtDlp: async () => {}, ytDlpPath: 'fake-yt-dlp', denoReady: false, denoPath: null,
    YOUTUBE_SEARCH_RESULTS: 20,
    parseYouTubeSearchResults: stdout => [{ title: stdout }],
    ...globals,
  });
}

test('search uses pinned yt-dlp, literal argv, finite output/time guards and optional Deno', async () => {
  const calls = [];
  const handler = search({ denoReady: true, denoPath: 'fake-deno', execFilePromise: async (...args) => { calls.push(args); return { stdout: 'fixture results' }; } });
  assert.deepEqual(await handler({}, '  music; $(touch NO)  '), [{ title: 'fixture results' }]);
  assert.equal(calls.length, 1);
  const [binary, args, options] = calls[0];
  assert.equal(binary, 'fake-yt-dlp');
  assert.ok(args.includes('ytsearch20:music; $(touch NO)'));
  assert.ok(args.includes('--flat-playlist'));
  assert.ok(args.includes('--skip-download'));
  assert.ok(args.includes('deno:fake-deno'));
  assert.equal(options.windowsHide, true);
  assert.ok(options.timeout > 0 && options.timeout <= 90000);
  assert.ok(options.maxBuffer > 0 && options.maxBuffer <= 1024 * 1024);
  assert.notEqual(options.shell, true);
});

for (const query of ['', '   ', 'a'.repeat(501), 'a\0b', null, { toString: () => 'music' }]) {
  test(`invalid search ${JSON.stringify(query)} rejects before tool startup`, async () => {
    let started = 0;
    await assert.rejects(search({ waitForYtDlp: async () => { started++; }, execFilePromise: async () => { started++; } })({}, query), /query/);
    assert.equal(started, 0);
  });
}

test('search trust check precedes startup and keeps actionable setup/process errors', async () => {
  let starts = 0;
  await assert.rejects(search({ requireTrustedIpc() { throw new Error('untrusted renderer'); }, waitForYtDlp: async () => { starts++; } })({}, 'x'), /untrusted renderer/);
  assert.equal(starts, 0);
  await assert.rejects(search({ waitForYtDlp: async () => { throw new Error('verified downloader unavailable; retry'); } })({}, 'x'), /verified downloader unavailable/);
  await assert.rejects(search({ execFilePromise: async () => { throw Object.assign(new Error('command failed'), { stderr: 'YouTube is temporarily unavailable' }); } })({}, 'x'), /YouTube is temporarily unavailable/);
});

test('get-info uses the same unbounded-hours duration formatter, not a wrapping Date', async () => {
  const handler = ipcHandler('get-youtube-info', {
    requireTrustedIpc() {}, requireIpcString: input, waitForYtDlp: async () => {}, ytDlpPath: 'fake', denoReady: false,
    youtubeLength: yt().youtubeLength,
    execFilePromise: async () => ({ stdout: JSON.stringify({ id: 'abcdefghijk', title: 'long', duration: 86401 }) }),
  });
  assert.equal((await handler({}, 'abcdefghijk')).length, '24:00:01');
});

test('REST surfaces engine error text without JSON noise while retaining HTTP status prefixes', async () => {
  for (const [status, statusText, body, expected] of [[409, 'Conflict', '{"error":"Missing media — relink it"}', '409 Conflict — Missing media — relink it'], [404, 'Not Found', 'gone', '404 Not Found — gone'], [412, 'Precondition Failed', '{"error":"show changed"}', '412 Precondition Failed — show changed']]) {
    const ctx = sourceFunctions('client/app/composables/useLiveplayServer.ts', ['rest', 'readableErrorBody'], {
      console: quiet, Headers, AbortSignal, httpBase: { value: 'http://fixture' }, effectiveAccessToken: { value: '' },
      fetch: async () => ({ ok: false, status, statusText, text: async () => body }),
    });
    await assert.rejects(ctx.rest('/api/fixture'), error => error.message === expected);
  }
});

test('operator errors remove only the Electron wrapper and retain meaningful prefixes', () => {
  const { operatorMessage } = sourceFunctions('client/app/components/YouTubeImportModal.vue', ['operatorMessage']);
  for (const [message, expected] of [["Error invoking remote method 'search-youtube': Error: Network unavailable", 'Network unavailable'], ['404 Not Found — missing', '404 Not Found — missing'], ["Error invoking remote method 'x': TypeError: 412 Precondition Failed — show changed", '412 Precondition Failed — show changed'], ['', 'fallback']]) {
    assert.equal(operatorMessage(new Error(message), 'fallback'), expected);
  }
});

test('pinned tool selectors reject inherited platform/architecture entries', () => {
  const tools = require('../client/electron/ffmpeg-tools.js');
  Object.defineProperty(Object.prototype, 'constructor:x64', { configurable: true, value: { poisoned: true } });
  try {
    assert.equal(tools.ffmpegToolsFor('constructor', 'x64'), null);
    for (const key of ['__proto__', 'prototype', 'toString', 'constructor']) assert.equal(tools.ffmpegToolsFor('win32', key), null);
    assert.match(tools.ffmpegToolsFor('win32', 'x64').ffmpeg.url, /win32-x64-4\.1\.0\.tgz$/);
    assert.equal(tools.ffmpegToolsFor('win32', 'arm64'), null);
  } finally { delete Object.prototype['constructor:x64']; }
});

function packageFixture(t, arch) {
  fs.mkdirSync(path.join(__dirname, '../.scratch'), { recursive: true });
  const root = fs.mkdtempSync(path.join(__dirname, '../.scratch/ffmpeg-package-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // Independent expectations from the current lock/pins; do not derive expected
  // filenames/versions from the packaging function under test.
  assert.equal(arch, 'x64');
  const pinned = { tools: {
    ffmpeg: { packageName: '@ffmpeg-installer/win32-x64', packageVersion: '4.1.0' },
    ffprobe: { packageName: '@ffprobe-installer/win32-x64', packageVersion: '5.1.0' },
  } };
  const packages = new Map();
  for (const [name, tool] of Object.entries(pinned.tools)) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: tool.packageVersion }));
    fs.writeFileSync(path.join(dir, `${name}.exe`), `fixture-${arch}-${name}`);
    packages.set(tool.packageName, dir);
  }
  return { root, pinned, packages, options: { platform: 'win32', arch, resourcesDir: path.join(root, 'resources'), resolvePackageDir: name => { assert.ok(packages.has(name)); return packages.get(name); } } };
}

test('packaging fixtures create their scratch parent independently of other suites', t => {
  fs.mkdirSync(path.join(__dirname, '../.scratch'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(__dirname, '../.scratch/fixture-parent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(fs.existsSync(path.join(dir, '.scratch')), false);
  const isolated = sourceFunctions('scripts/import-recovery.test.cjs', ['packageFixture'], {
    fs, path, assert, __dirname: path.join(dir, 'scripts'),
  });
  const fixture = isolated.packageFixture(t, 'x64');
  assert.ok(fs.existsSync(path.join(fixture.root, 'ffprobe/package.json')));
});

for (const arch of ['x64']) test(`packaging carries both pinned Windows ${arch} tools, never host binaries`, t => {
  const fixture = packageFixture(t, arch);
  const { bundleFfmpeg } = require('../client/scripts/bundle-ffmpeg.js');
  bundleFfmpeg(fixture.options);
  for (const name of ['ffmpeg', 'ffprobe']) assert.equal(fs.readFileSync(path.join(fixture.options.resourcesDir, 'ffmpeg', `${name}.exe`), 'utf8'), `fixture-${arch}-${name}`);
});

for (const defect of ['version', 'missing', 'empty']) test(`packaging rejects ${defect} probe before shipping`, t => {
  const fixture = packageFixture(t, 'x64');
  const probe = fixture.packages.get(fixture.pinned.tools.ffprobe.packageName);
  if (defect === 'version') fs.writeFileSync(path.join(probe, 'package.json'), '{"version":"wrong"}');
  if (defect === 'missing') fs.unlinkSync(path.join(probe, 'ffprobe.exe'));
  if (defect === 'empty') fs.writeFileSync(path.join(probe, 'ffprobe.exe'), '');
  assert.throws(() => require('../client/scripts/bundle-ffmpeg.js').bundleFfmpeg(fixture.options), /ffprobe|ENOENT/);
});

test('afterPack is wired; non-Windows is a no-op; unsupported Windows targets fail closed', async () => {
  assert.equal(require('../client/package.json').build.afterPack, 'scripts/bundle-ffmpeg.js');
  const hook = require('../client/scripts/bundle-ffmpeg.js');
  await hook({ electronPlatformName: 'darwin', arch: 3, appOutDir: 'unused' });
  for (const arch of [0, 3, 99, 'constructor', '__proto__']) await assert.rejects(hook({ electronPlatformName: 'win32', arch, appOutDir: 'unused' }), /Unsupported/);
});

for (const probeRuns of [true, false]) test(`packaged startup checks both bundled tools (probe runnable=${probeRuns}) before network`, async t => {
  const fixture = packageFixture(t, 'x64');
  fs.mkdirSync(path.join(fixture.options.resourcesDir, 'ffmpeg'), { recursive: true });
  for (const name of ['ffmpeg', 'ffprobe']) fs.writeFileSync(path.join(fixture.options.resourcesDir, 'ffmpeg', `${name}.exe`), 'fixture');
  const runs = [];
  let pinnedCalls = 0;
  const ctx = mainContext({
    console: quiet, fs, path, app: { isPackaged: true }, process: { platform: 'win32', arch: 'x64', resourcesPath: fixture.options.resourcesDir },
    ffmpegPath: null, FFMPEG_TOOL_NAMES: ['ffmpeg', 'ffprobe'], toolFileName: name => `${name}.exe`,
    ffmpegToolRuns: async name => { runs.push(path.basename(name)); return path.basename(name) !== 'ffprobe.exe' || probeRuns; },
    ffmpegToolsFor: () => { pinnedCalls++; return {}; }, installPinnedFfmpeg: async () => 'pinned-fallback', findSystemFfmpeg: async () => null,
  }, ['bundledFfmpegPath', 'initializeFfmpeg']);
  assert.equal(await ctx.initializeFfmpeg(), true);
  assert.ok(runs.includes('ffmpeg.exe') && runs.includes('ffprobe.exe'));
  assert.equal(pinnedCalls, probeRuns ? 0 : 1);
  assert.equal(ctx.ffmpegPath, probeRuns ? path.join(fixture.options.resourcesDir, 'ffmpeg', 'ffmpeg.exe') : 'pinned-fallback');
});
