'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(ROOT, '.scratch'), { recursive: true });
const SUITE = fs.mkdtempSync(path.join(ROOT, '.scratch', 'repo-safety-tests-'));
const ENV = { ...process.env };
for (const key of Object.keys(ENV)) if (key.startsWith('GIT_')) delete ENV[key];
ENV.GIT_CONFIG_NOSYSTEM = '1';
ENV.GIT_CONFIG_GLOBAL = path.join(SUITE, 'empty-global-config');
ENV.GIT_TERMINAL_PROMPT = '0';
fs.writeFileSync(ENV.GIT_CONFIG_GLOBAL, '');
const URL = 'https://github.com/donwellsav/dwcue.git';
const ZERO = '0'.repeat(40);
let nextFixture = 0;

function run(cwd, command, args, expected = 0) {
  const result = spawnSync(command, args, { cwd, env: ENV, encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, expected, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return result;
}

function git(cwd, ...args) { return run(cwd, 'git', args).stdout.trim(); }
function cli(cwd, command, expected = 0, extra = []) {
  return run(cwd, process.execPath, ['scripts/repo-safety.cjs', command, ...extra], expected);
}

function fixture(install = true) {
  const dir = path.join(SUITE, `fixture ${++nextFixture} with spaces`);
  for (const folder of ['scripts', 'client', '.githooks']) fs.mkdirSync(path.join(dir, folder), { recursive: true });
  for (const name of ['scripts/repo-safety.cjs', '.githooks/pre-push']) fs.copyFileSync(path.join(ROOT, name), path.join(dir, name));
  for (const name of ['package.json', 'client/package.json']) fs.writeFileSync(path.join(dir, name), '{"version":"2.8.2"}\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Repository safety fixture');
  git(dir, 'config', 'user.email', 'fixture@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Isolated fixture, not application work');
  git(dir, 'remote', 'add', 'origin', URL);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'branch', '--set-upstream-to=origin/main', 'main');
  if (install) cli(dir, 'setup');
  return dir;
}

function update(dir, target = 'refs/heads/feature/test') {
  return `refs/heads/feature/test ${git(dir, 'rev-parse', 'HEAD')} ${target} ${ZERO}\n`;
}

function hook(dir, input, expected = 0, remote = 'origin', url = URL) {
  const filename = path.join(dir, '.hook-input');
  fs.writeFileSync(filename, input);
  const result = run(dir, 'git', ['hook', 'run', '--to-stdin=' + filename, 'pre-push', '--', remote, url], expected);
  assert.equal(result.stdout, '', 'A successful guard must not add push output');
  if (expected) assert.match(result.stderr, /Repository safety:/);
  else assert.equal(result.stderr, '');
  return result;
}

function snapshot(dir) {
  const result = {};
  function visit(folder) {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, item.name);
      if (item.isDirectory()) visit(full);
      else {
        const stat = fs.statSync(full);
        result[path.relative(dir, full)] = {
          mode: stat.mode, size: stat.size, mtime: stat.mtimeMs,
          hash: crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'),
        };
      }
    }
  }
  visit(dir);
  return result;
}

test('setup registers only the fixture and check/import are read-only', () => {
  const dir = fixture(false);
  assert.match(cli(dir, 'check', 1).stderr, /not registered/);
  const installed = JSON.parse(cli(dir, 'setup').stdout);
  assert.equal(installed.gitRoot, fs.realpathSync(dir));
  assert.equal(installed.origin, URL);
  assert.equal(installed.mainUpstream, 'origin/main');
  assert.equal(installed.pullFastForwardOnly, true);
  assert.equal(installed.automaticTagFollowing, false);
  assert.equal(git(dir, 'config', '--local', '--get', 'core.hooksPath'), '.githooks');
  assert.equal(git(dir, 'config', '--local', '--get', 'dwcue.canonicalRoot'), fs.realpathSync(dir));
  fs.writeFileSync(path.join(dir, 'importer.cjs'), "require('./scripts/repo-safety.cjs');\n");
  const before = snapshot(dir);
  const state = JSON.parse(cli(dir, 'check').stdout);
  assert.equal(state.version, '2.8.2');
  assert.equal(state.clientVersion, '2.8.2');
  assert.equal(state.branch, 'main');
  assert.equal(state.head, git(dir, 'rev-parse', 'HEAD'));
  assert.equal(state.networkContacted, false);
  const imported = run(dir, process.execPath, ['importer.cjs', 'setup']);
  assert.equal(imported.stdout, '');
  assert.equal(imported.stderr, '');
  assert.deepEqual(snapshot(dir), before, 'Check/import changed fixture files or index metadata');
});

test('real Git invokes the installed hook for normal updates, creation, deletion and no-op', () => {
  const dir = fixture();
  hook(dir, update(dir));
  hook(dir, '');
  hook(dir, '\n');
  const head = git(dir, 'rev-parse', 'HEAD');
  hook(dir, `(delete) ${ZERO} refs/heads/obsolete ${head}\n`);
  hook(dir, update(dir) + update(dir, 'refs/heads/feature/second'));
  for (const name of ['constructor', '__proto__', 'toString', 'main-fix', 'Main', 'é', 'é', '😀']) {
    hook(dir, `refs/heads/${name} ${head} refs/heads/${name} ${ZERO}\n`);
  }
  hook(dir, update(dir, 'refs/tags/main')); // Only the exact main branch is protected.
  hook(dir, update(dir).replace(/\n$/, '\r\n'));
});

test('main updates/deletion and a forbidden update after a valid one reject the whole push', () => {
  const dir = fixture();
  const head = git(dir, 'rev-parse', 'HEAD');
  for (const input of [
    update(dir, 'refs/heads/main'),
    `(delete) ${ZERO} refs/heads/main ${head}\n`,
    update(dir) + update(dir, 'refs/heads/main'),
    update(dir, 'refs/heads/main') + update(dir),
  ]) assert.match(hook(dir, input, 1).stderr, /Direct main push refused/);
});

test('malformed protocol inputs fail closed, including mixed valid/invalid updates', () => {
  const dir = fixture();
  const good = update(dir);
  for (const input of [
    'not a hook update\n',
    good.trim() + ' extra\n',
    good.replace(ZERO, '0'.repeat(39)),
    good.replace(ZERO, 'g'.repeat(40)),
    update(dir, 'refs/heads/bad..name'),
    update(dir, '--help'),
    good + 'broken\n',
  ]) assert.match(hook(dir, input, 1).stderr, /malformed/);
});

test('HTTPS/SSH approved destinations work; other hosts, owners, repositories and credentials do not', () => {
  const dir = fixture();
  for (const url of [URL, 'https://github.com/donwellsav/dwcue', 'git@github.com:donwellsav/dwcue.git', 'ssh://git@github.com/donwellsav/dwcue.git', 'ssh://git@github.com:22/donwellsav/dwcue.git']) {
    git(dir, 'remote', 'set-url', 'origin', url);
    hook(dir, update(dir), 0, 'origin', url);
  }
  git(dir, 'remote', 'set-url', 'origin', URL);
  for (const url of ['https://github.com.evil.invalid/donwellsav/dwcue.git', 'https://example.invalid/donwellsav/dwcue.git', 'https://github.com/other/dwcue.git', 'https://github.com/donwellsav/dwcue-site.git', 'https://github.com/donwellsav/dwcue.git/extra', 'https://username:private@example.invalid/donwellsav/dwcue.git', dir]) {
    hook(dir, update(dir), 1, 'origin', url);
    git(dir, 'remote', 'set-url', 'origin', url);
    const rejected = cli(dir, 'check', 1);
    assert.doesNotMatch(rejected.stderr, /private/);
    git(dir, 'remote', 'set-url', 'origin', URL);
  }
  for (const remote of ['other', 'constructor', '__proto__']) hook(dir, update(dir), 1, remote);
  git(dir, 'remote', 'set-url', '--push', 'origin', 'DISABLED');
  assert.match(cli(dir, 'check', 1).stderr, /Origin fetch\/push/);
});

test('another clone, stale registered root, extra remotes, missing settings and mismatched versions reject', () => {
  const dir = fixture();
  const other = fixture();
  assert.match(run(other, process.execPath, [path.join(dir, 'scripts/repo-safety.cjs'), 'check'], 1).stderr, /Wrong checkout/);
  git(dir, 'config', 'dwcue.canonicalRoot', other);
  assert.match(cli(dir, 'check', 1).stderr, /not registered/);
  assert.match(cli(dir, 'setup', 1).stderr, /differs/);
  git(dir, 'config', 'dwcue.canonicalRoot', fs.realpathSync(dir));
  git(dir, 'remote', 'add', 'other', URL);
  assert.match(cli(dir, 'check', 1).stderr, /exactly one remote/);
  git(dir, 'remote', 'remove', 'other');
  for (const key of ['pull.ff', 'push.followTags', 'core.hooksPath']) {
    git(dir, 'config', '--unset', key);
    assert.match(cli(dir, 'check', 1).stderr, /missing or changed/);
    cli(dir, 'setup');
  }
  fs.writeFileSync(path.join(dir, 'client/package.json'), '{"version":"2.8.3"}\n');
  assert.match(cli(dir, 'check', 1).stderr, /versions must agree/);
});

test('unknown and prototype-colliding command selectors do not dispatch or mutate', () => {
  const dir = fixture();
  const before = snapshot(dir);
  for (const command of ['', 'unknown', 'constructor', '__proto__', 'toString']) {
    assert.match(cli(dir, command, 1).stderr, /Usage:/);
  }
  assert.match(cli(dir, 'check', 1, ['unexpected']).stderr, /Usage:/);
  assert.deepEqual(snapshot(dir), before);
});

test('setup never replaces an existing custom hooks path or active default hook', () => {
  const custom = fixture(false);
  git(custom, 'config', 'core.hooksPath', 'custom-hooks');
  const before = snapshot(custom);
  assert.match(cli(custom, 'setup', 1).stderr, /existing hooksPath/);
  assert.deepEqual(snapshot(custom), before);
  const active = fixture(false);
  const hookPath = path.join(active, '.git/hooks/pre-push');
  fs.writeFileSync(hookPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const activeBefore = snapshot(active);
  assert.match(cli(active, 'setup', 1).stderr, /Existing active Git hooks/);
  assert.deepEqual(snapshot(active), activeBefore);
});

// Inspect only the supported event/input/condition subset, without adding a YAML
// dependency to the app. Full YAML is also validated by the repository's editor
// language server during this change; no workflow is dispatched by these tests.
function block(source, heading) {
  const lines = source.split('\n');
  const start = lines.indexOf(heading);
  assert.notEqual(start, -1, `Missing workflow heading ${heading}`);
  const indent = heading.length - heading.trimStart().length;
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (line.trim() && !line.trimStart().startsWith('#') && line.length - line.trimStart().length <= indent) break;
    end++;
  }
  return lines.slice(start + 1, end).join('\n');
}

test('release initiation is manual and publication is independently opt-in', () => {
  const source = fs.readFileSync(path.join(ROOT, '.github/workflows/build-release.yml'), 'utf8');
  assert.equal((source.match(/^on:$/gm) || []).length, 1);
  const events = block(source, 'on:');
  assert.deepEqual([...events.matchAll(/^  ([\w-]+):/gm)].map(match => match[1]), ['workflow_dispatch']);
  const publication = block(source, '      publish_release:');
  assert.match(publication, /^        default: false$/m);
  assert.match(publication, /^        type: boolean$/m);
  const release = block(source, '  release:');
  const condition = release.match(/^    if: (.+)$/m)?.[1];
  assert.equal(condition, "${{ github.event_name == 'workflow_dispatch' && inputs.publish_release == true }}");
  // Exact allowlisted expression above, evaluated only over documented typed
  // workflow inputs; expected answers are specified independently below.
  const evaluate = new Function('github', 'inputs', 'return ' + condition.slice(3, -2).trim());
  for (const [event, input, expected] of [
    ['workflow_dispatch', true, true], ['workflow_dispatch', false, false],
    ['workflow_dispatch', undefined, false], ['push', true, false],
    ['pull_request', true, false], ['release', true, false],
  ]) assert.equal(evaluate({ event_name: event }, { publish_release: input }), expected);
  assert.match(block(source, '  website:'), /^    needs: \[check-version, release\]$/m);
  const website = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-website.yml'), 'utf8');
  assert.deepEqual([...block(website, 'on:').matchAll(/^  ([\w-]+):/gm)].map(match => match[1]), ['workflow_dispatch']);
});

test('website publication creates and verifies the source tag before creating its release', () => {
  const source = fs.readFileSync(path.join(ROOT, '.github/workflows/build-release.yml'), 'utf8');
  const release = block(source, '  release:');
  const createTag = release.indexOf('- name: Create source tag');
  const verify = release.indexOf('- name: Verify source tag and website credentials');
  const createRelease = release.indexOf('- name: Create Release');
  assert.ok(createTag >= 0 && createTag < verify && verify < createRelease);
  const tag = block(source, '      - name: Create source tag');
  const dollar = String.fromCharCode(36);
  assert.ok(tag.includes(`git tag "${dollar}RELEASE_TAG" "${dollar}GITHUB_SHA"`));
  assert.ok(tag.includes(`git push origin "refs/tags/${dollar}RELEASE_TAG"`));
  assert.ok(tag.includes(`Refusing to overwrite existing ${dollar}RELEASE_TAG`));
});

test('website-only publication mirrors released Mac assets before verifying and deploying', () => {
  const source = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-website.yml'), 'utf8');
  const mirror = source.indexOf('- name: Mirror published macOS installers');
  const verify = source.indexOf('- name: Verify installer URLs before changing the site');
  const publish = source.indexOf('- name: Publish generated site files');
  assert.ok(mirror >= 0 && mirror < verify && verify < publish);
  const step = block(source, '      - name: Mirror published macOS installers');
  assert.match(step, /releases\/download\/\$RELEASE_TAG/);
  assert.match(step, /r2 object put "dwcue-site\/downloads\/\$file"/);
  assert.match(step, /for arch in arm64 x64/);
  assert.match(step, /for ext in dmg zip/);
});
