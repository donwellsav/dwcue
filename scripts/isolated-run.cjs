#!/usr/bin/env node
// Environment separation for trusted local commands, not an OS sandbox.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.scratch');
const scoped = {};
require('./isolated-build-env.cjs').applyIsolatedBuildEnvironment({ dwcueIsolatedRoot: root }, scoped);
for (const name of ['npm-cache', 'electron-cache', 'builder-cache', 'verification', 'vcpkg', 'vcpkg-downloads', 'vcpkg-cache', 'node-compile-cache', 'engine-state']) {
  const directory = path.join(scratch, name);
  if (fs.lstatSync(directory, { throwIfNoEntry: false }) &&
      (fs.realpathSync(directory) !== directory || !fs.statSync(directory).isDirectory())) {
    throw new Error(`Local command directory must not be a symlink: ${name}`);
  }
  fs.mkdirSync(directory, { recursive: true });
}
const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/isolated-run.cjs <command> [arguments...]');
  process.exit(2);
}
const env = {
  ...process.env, ...scoped,
  npm_config_cache: path.join(scratch, 'npm-cache'),
  ELECTRON_CACHE: path.join(scratch, 'electron-cache'),
  ELECTRON_BUILDER_CACHE: path.join(scratch, 'builder-cache'),
  PLAYWRIGHT_BROWSERS_PATH: path.join(scratch, 'browsers'),
  VCPKG_ROOT: path.join(scratch, 'vcpkg'),
  VCPKG_DOWNLOADS: path.join(scratch, 'vcpkg-downloads'),
  VCPKG_DEFAULT_BINARY_CACHE: path.join(scratch, 'vcpkg-cache'),
  VCPKG_BINARY_SOURCES: `clear;files,${path.join(scratch, 'vcpkg-cache')},readwrite`,
  VCPKG_DISABLE_METRICS: '1', VCPKG_MAX_CONCURRENCY: '4',
  NODE_COMPILE_CACHE: path.join(scratch, 'node-compile-cache'),
  LIVEPLAY_STATE_DIR: path.join(scratch, 'engine-state'),
  NUXT_TELEMETRY_DISABLED: '1',
};
// Do not inherit an unrelated source tree, package overlay or signing account.
for (const name of Object.keys(env)) {
  if (/^(CSC_|WIN_CSC_|APPLE_)/.test(name) || ['VCPKG_OVERLAY_PORTS', 'VCPKG_OVERLAY_TRIPLETS'].includes(name)) delete env[name];
}
env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
const child = spawn(command, args, { cwd: root, stdio: 'inherit', env });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
