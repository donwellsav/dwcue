'use strict';

// Orchestration seams below are mocks, not a native Windows verification.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { main, parseArgs } = require('./check-recovery.cjs');
const root = path.resolve(__dirname, '..');
const runner = path.join(__dirname, 'check-recovery.cjs');

function run(args = [], failAt = -1, failure = { status: 7 }) {
  const calls = [], messages = [], errors = [];
  const code = main(args, {
    spawn(command, argv, options) {
      calls.push({ command, argv, options });
      return calls.length - 1 === failAt ? failure : { status: 0, signal: null };
    },
    log: message => messages.push(message), error: message => errors.push(message),
  });
  return { code, calls, messages, errors };
}

test('default build is isolated by host/architecture; npm exposes the one command', () => {
  assert.deepEqual(parseArgs([]), { help: false, buildDir: path.join(root, '.scratch', `recovery-${process.platform}-${process.arch}`, 'engine') });
  assert.equal(require('../package.json').scripts['test:recovery'], 'node scripts/check-recovery.cjs');
});
for (const name of ['engine with spaces', '東京 🎶', '__proto__', 'constructor', 'toString']) {
  test(`build directory is an arbitrary name, not a selector: ${name}`, () => {
    assert.equal(parseArgs(['--build-dir', path.join('.scratch', name)]).buildDir, path.join(root, '.scratch', name));
  });
}
for (const args of [
  ['--unknown'], ['__proto__'], ['constructor'], ['toString'],
  ['--help', '--unknown'], ['--build-dir'], ['--build-dir', ''],
  ['--build-dir', '--help'], ['--build-dir', 'a\0b'],
  ['--build-dir', '.scratch/a', '--build-dir', '.scratch/b'],
  ['--build-dir', '.'], ['--build-dir', '..'], ['--build-dir', '../dwcue-sibling/engine'],
]) {
  test(`invalid arguments fail before any subprocess: ${JSON.stringify(args)}`, () => {
    const result = run(args);
    assert.equal(result.code, 1);
    assert.equal(result.calls.length, 0);
    assert.equal(result.errors.length, 1);
    assert.ok(!result.messages.some(message => message.includes('PASS')));
  });
}

test('symlinks/junctions and ordinary files cannot redirect a build directory', t => {
  fs.mkdirSync(path.join(root, '.scratch'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, '.scratch/recovery-paths-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'real'));
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(path.join(dir, 'file'), 'not a build directory');
  for (const name of ['redirect/child', 'file/child']) {
    assert.throws(() => parseArgs(['--build-dir', path.join(dir, name)]), /Not a real project directory/);
  }
});

test('literal argv, step order, Release and CTest target selection; never run a guessed server binary', () => {
  const build = path.join(root, '.scratch', 'engine with spaces');
  const result = run(['--build-dir', build]);
  assert.equal(result.code, 0);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.calls.map(call => call.command), [process.execPath, process.execPath, 'cmake', 'cmake', 'ctest']);
  for (const call of result.calls) {
    assert.equal(call.options.cwd, root);
    assert.equal(call.options.shell, false);
    assert.equal(call.options.windowsHide, true);
    assert.ok(call.options.timeout > 0);
  }
  assert.deepEqual(result.calls[0].argv, ['scripts/repo-safety.cjs', 'check']);
  assert.deepEqual(result.calls[1].argv, ['--test',
    'scripts/video-output.test.cjs', 'scripts/video-output-status.test.cjs',
    'scripts/import-recovery.test.cjs', 'scripts/windows-native-contract.test.cjs',
    'scripts/check-recovery.test.cjs', 'scripts/repo-safety.test.cjs']);
  assert.deepEqual(result.calls[2].argv, ['-S', path.join(root, 'server'), '-B', build,
    '-DDWCUE_BUILD_RECOVERY_TESTS=ON', '-DCMAKE_BUILD_TYPE=Release']);
  assert.deepEqual(result.calls[3].argv, ['--build', build, '--target', 'dwcue-native-recovery', '--config', 'Release', '--parallel', '2']);
  assert.deepEqual(result.calls[4].argv, ['--test-dir', build, '--build-config', 'Release',
    '--tests-regex', '^dwcue-native-recovery$', '--no-tests=error', '--output-on-failure', '--verbose']);
  assert.match(result.messages.join('\n'), /PASS automated recovery checks on/);
  assert.match(result.messages.join('\n'), /native fixtures cover this host only/);
  assert.match(result.messages.join('\n'), /No live display\/audio or packaged-installer validation/);
});

for (const [name, failure] of [
  ['nonzero exit', { status: 7 }],
  ['signal', { status: null, signal: 'SIGTERM' }],
  ['missing tool', { status: null, error: new Error('spawn ENOENT') }],
  ['timeout', { status: null, error: new Error('spawn ETIMEDOUT') }],
]) {
  for (let step = 0; step < 5; ++step) {
    test(`${name} at step ${step + 1} stops the run and cannot report success`, () => {
      const result = run([], step, failure);
      assert.equal(result.code, 1);
      assert.equal(result.calls.length, step + 1);
      assert.equal(result.errors.length, 1);
      assert.ok(!result.messages.some(message => message.includes('PASS')));
    });
  }
}

test('CTest rejects an empty test selection rather than reporting success', t => {
  fs.mkdirSync(path.join(root, '.scratch'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, '.scratch/recovery-no-tests-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'CTestTestfile.cmake'), '# Intentionally no registered tests.\n');
  const result = spawnSync('ctest', ['--test-dir', dir, '--tests-regex', '^dwcue-native-recovery$', '--no-tests=error'], {
    cwd: root, encoding: 'utf8', timeout: 10000, shell: false, windowsHide: true,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /No tests were found/);
});

test('help does not execute checks or require compiler/dependency setup', () => {
  const result = run(['--help']);
  assert.equal(result.code, 0);
  assert.equal(result.calls.length, 0);
  assert.equal(result.errors.length, 0);
  assert.match(result.messages[0], /Usage: npm run test:recovery/);
  assert.match(result.messages[0], /VCPKG_ROOT/);
});

test('real Node file import is inert; direct CLI help/invalid arguments preserve exit/stdout/stderr', t => {
  fs.mkdirSync(path.join(root, '.scratch'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, '.scratch/recovery-inert-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const importer = path.join(dir, 'importer.cjs');
  fs.writeFileSync(importer, `const tool = require(${JSON.stringify(runner)}); if (typeof tool.main !== 'function') throw new Error('missing main'); console.log('inert import');\n`);
  const options = { cwd: dir, encoding: 'utf8', timeout: 10000, env: { ...process.env, PATH: '' }, windowsHide: true };
  const imported = spawnSync(process.execPath, [importer], options);
  assert.ifError(imported.error);
  assert.equal(imported.status, 0);
  assert.equal(imported.stdout, 'inert import\n');
  assert.equal(imported.stderr, '');
  const helped = spawnSync(process.execPath, [runner, '--help'], options);
  assert.equal(helped.status, 0);
  assert.match(helped.stdout, /^Usage: npm run test:recovery/);
  assert.equal(helped.stderr, '');
  const invalid = spawnSync(process.execPath, [runner, '--unknown'], options);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /Unknown argument: --unknown/);
  assert.deepEqual(fs.readdirSync(dir), ['importer.cjs']);
});
