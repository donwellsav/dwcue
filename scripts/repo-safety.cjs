#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = fs.realpathSync(path.join(__dirname, '..'));
const HOOK = '#!/bin/sh\nexec node scripts/repo-safety.cjs pre-push "$@"\n';
const COMMANDS = new Set(['check', 'setup', 'pre-push']);

function git(args, optional = false) {
  const result = spawnSync('git', ['--no-optional-locks', ...args], {
    cwd: process.cwd(), encoding: 'utf8', windowsHide: true,
  });
  if (result.error) throw result.error;
  if (optional && result.status === 1) return '';
  if (result.status !== 0) throw new Error(`Git inspection failed (${args[0]}).`);
  return result.stdout.trim();
}

function config(key) {
  return git(['config', '--get', key], true);
}

function approvedURL(value) {
  // Fixed repository identity, not arbitrary host/user-provided selectors.
  return /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com(?::22)?\/)donwellsav\/dwcue(?:\.git)?\/?$/i.test(value);
}

function identity() {
  const actual = fs.realpathSync(git(['rev-parse', '--show-toplevel']));
  if (actual !== ROOT) throw new Error('Wrong checkout: run this checkout\'s own repository tooling.');
  const remotes = git(['remote']).split('\n');
  if (remotes.length !== 1 || remotes[0] !== 'origin') {
    throw new Error('Expected exactly one remote named origin.');
  }
  const fetch = git(['remote', 'get-url', '--all', 'origin']).split('\n');
  const push = git(['remote', 'get-url', '--push', '--all', 'origin']).split('\n');
  if (fetch.length !== 1 || push.length !== 1 || !approvedURL(fetch[0]) || !approvedURL(push[0])) {
    // Do not echo an unapproved URL: it could contain credentials.
    throw new Error('Origin fetch/push must point directly to GitHub donwellsav/dwcue.');
  }
  const rootVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const clientVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'client/package.json'), 'utf8')).version;
  if (typeof rootVersion !== 'string' || !rootVersion || rootVersion !== clientVersion) {
    throw new Error('Root and client package versions must agree.');
  }
  return { gitRoot: actual, origin: fetch[0], version: rootVersion, clientVersion };
}

function installed() {
  if (config('dwcue.canonicalRoot') !== ROOT) {
    throw new Error('This checkout is not registered. Run npm run repo:setup in the intended checkout.');
  }
  if (config('pull.ff') !== 'only' || config('push.followTags') !== 'false' || config('core.hooksPath') !== '.githooks') {
    throw new Error('Local Git safeguards are missing or changed. Run npm run repo:setup.');
  }
  const hook = path.join(ROOT, '.githooks/pre-push');
  if (fs.readFileSync(hook, 'utf8') !== HOOK) throw new Error('The tracked pre-push hook is missing or changed.');
  if (process.platform !== 'win32' && (fs.statSync(hook).mode & 0o111) === 0) {
    throw new Error('The pre-push hook is not executable. Run npm run repo:setup.');
  }
}

function report(state) {
  console.log(JSON.stringify({
    ...state,
    branch: git(['branch', '--show-current']) || '(detached HEAD)',
    head: git(['rev-parse', 'HEAD']),
    mainUpstream: git(['for-each-ref', '--format=%(upstream:short)', 'refs/heads/main']) || null,
    hooksPath: config('core.hooksPath'),
    pullFastForwardOnly: config('pull.ff') === 'only',
    automaticTagFollowing: config('push.followTags') !== 'false',
    networkContacted: false,
  }, null, 2));
}

function setup(state) {
  const priorRoot = config('dwcue.canonicalRoot');
  if (priorRoot && priorRoot !== ROOT) throw new Error('Registered checkout location differs; do not silently repurpose a copied repository.');
  const priorHooks = config('core.hooksPath');
  if (priorHooks && priorHooks !== '.githooks') throw new Error('An existing hooksPath needs review before replacement.');
  const oldHooks = path.join(git(['rev-parse', '--absolute-git-dir']), 'hooks');
  if (!priorHooks && fs.existsSync(oldHooks)) {
    const active = fs.readdirSync(oldHooks).filter(name => {
      const item = path.join(oldHooks, name);
      return !name.endsWith('.sample') && fs.statSync(item).isFile() && (fs.statSync(item).mode & 0o111) !== 0;
    });
    if (active.length) throw new Error('Existing active Git hooks need review before replacement.');
  }
  const hook = path.join(ROOT, '.githooks/pre-push');
  if (fs.readFileSync(hook, 'utf8') !== HOOK) throw new Error('Unexpected pre-push hook contents.');
  if (process.platform !== 'win32') fs.chmodSync(hook, 0o755);
  git(['config', '--local', 'dwcue.canonicalRoot', ROOT]);
  git(['config', '--local', 'pull.ff', 'only']);
  git(['config', '--local', 'push.followTags', 'false']);
  git(['config', '--local', 'core.hooksPath', '.githooks']);
  installed();
  report(state);
}

function prePush(remoteName, remoteURL) {
  if (remoteName !== 'origin' || !approvedURL(remoteURL)) {
    throw new Error('Push refused: use the approved origin, not another remote or URL.');
  }
  const format = git(['rev-parse', '--show-object-format']);
  const oid = format === 'sha1' ? /^[0-9a-f]{40}$/i : format === 'sha256' ? /^[0-9a-f]{64}$/i : null;
  if (!oid) throw new Error('Unsupported Git object format.');
  const input = fs.readFileSync(0, 'utf8');
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields = line.trim().split(/\s+/);
    if (fields.length !== 4 || !oid.test(fields[1]) || !oid.test(fields[3]) ||
        !fields[2].startsWith('refs/') ||
        spawnSync('git', ['check-ref-format', fields[2]], { windowsHide: true }).status !== 0) {
      throw new Error('Push refused: malformed pre-push update.');
    }
    if (fields[2] === 'refs/heads/main') {
      throw new Error('Direct main push refused. Push a feature branch and use a pull request.');
    }
  }
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!COMMANDS.has(command) || args.length !== (command === 'pre-push' ? 2 : 0)) {
    throw new Error('Usage: repo-safety.cjs check | setup | pre-push <remote> <url>');
  }
  const state = identity();
  if (command === 'setup') return setup(state);
  installed();
  if (command === 'check') report(state);
  else prePush(args[0], args[1]);
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    console.error(`Repository safety: ${error.message}`);
    process.exitCode = 1;
  }
}
