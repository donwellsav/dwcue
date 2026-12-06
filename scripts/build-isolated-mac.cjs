#!/usr/bin/env node
// Build a real local .app, including its engine, without shared writable caches.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.scratch');

function run(command, args, options = {}) {
  console.log(`> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(command)} failed (${result.status ?? result.signal})`);
}

function build() {
  if (process.platform !== 'darwin') throw new Error('This local bundle command requires macOS.');
  if (process.env.HOME !== path.join(scratch, 'home') || process.env.DWCUE_USERDATA !== path.join(scratch, 'profile')) {
    run(process.execPath, [path.join(__dirname, 'isolated-run.cjs'), process.execPath, __filename]);
    return;
  }
  const vcpkg = path.join(scratch, 'vcpkg');
  const baseline = JSON.parse(fs.readFileSync(path.join(root, 'server/vcpkg.json'), 'utf8'))['builtin-baseline'];
  if (!/^[0-9a-f]{40}$/.test(baseline)) throw new Error('Expected the repository-pinned vcpkg baseline.');
  const env = { ...process.env,
    VCPKG_ROOT: vcpkg,
    VCPKG_DOWNLOADS: path.join(scratch, 'vcpkg-downloads'),
    VCPKG_DEFAULT_BINARY_CACHE: path.join(scratch, 'vcpkg-cache'),
    VCPKG_BINARY_SOURCES: `clear;files,${path.join(scratch, 'vcpkg-cache')},readwrite`,
    VCPKG_DISABLE_METRICS: '1', VCPKG_MAX_CONCURRENCY: '4', CMAKE_BUILD_PARALLEL_LEVEL: '4',
    NODE_COMPILE_CACHE: path.join(scratch, 'node-compile-cache'),
    MAC_SIGNING: 'false', CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  };
  // Do not import a signing certificate or contact a notarization account.
  for (const name of Object.keys(env)) if (/^(CSC_|WIN_CSC_|APPLE_)/.test(name)) delete env[name];
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  for (const directory of [env.VCPKG_DOWNLOADS, env.VCPKG_DEFAULT_BINARY_CACHE, env.NODE_COMPILE_CACHE]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  const options = { env };
  if (!fs.existsSync(path.join(vcpkg, '.git'))) {
    run('git', ['clone', 'https://github.com/microsoft/vcpkg.git', vcpkg], options);
  }
  const shallow = spawnSync('git', ['-C', vcpkg, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8', env });
  if (shallow.status !== 0) throw new Error('Cannot inspect the candidate-local vcpkg checkout.');
  if (shallow.stdout.trim() === 'true') run('git', ['-C', vcpkg, 'fetch', '--unshallow', 'origin'], options);
  run('git', ['-C', vcpkg, 'checkout', '--detach', baseline], options);
  const vcpkgBinary = path.join(vcpkg, 'vcpkg');
  if (!fs.existsSync(vcpkgBinary)) run(path.join(vcpkg, 'bootstrap-vcpkg.sh'), ['-disableMetrics'], options);
  const arch = process.arch === 'x64' ? 'x86_64' : 'arm64';
  const triplet = process.arch === 'x64' ? 'x64-osx-dwcue' : 'arm64-osx-dwcue';
  run('cmake', ['-S', 'server', '-B', 'server/build', '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release',
    `-DCMAKE_TOOLCHAIN_FILE=${vcpkg}/scripts/buildsystems/vcpkg.cmake`, `-DVCPKG_TARGET_TRIPLET=${triplet}`,
    `-DCMAKE_OSX_ARCHITECTURES=${arch}`, '-DCMAKE_OSX_DEPLOYMENT_TARGET=13.3',
    '-UCMAKE_CXX_FLAGS_RELEASE',
      ...(root.includes(' ') ? [`-DVCPKG_OVERLAY_PORTS=${require('./ffmpeg-spaces-port.cjs').prepareFFmpegOverlay(root, vcpkg)}`] : []),
    ], options);
  run('cmake', ['--build', 'server/build', '--parallel', '4'], options);
  run('npm', ['run', 'build:nuxt'], options);
  // A version is built once. A second build needs the next version first.
  const version = require('../client/package.json').version;
  const devName = `${version}dev`;
  const devDir = path.join(root, 'client/dist-electron', devName);
  if (fs.existsSync(devDir)) {
    throw new Error(`${devName} was already built. Versions are used once: run "npm run bump -- patch" before building again.`);
  }
  const tag = spawnSync('git', ['tag', '--list', `v${version}`], { cwd: root, encoding: 'utf8' });
  if (tag.stdout.trim()) throw new Error(`v${version} is already released. Run "npm run bump -- patch" before building.`);
  run(process.execPath, [path.join(root, 'node_modules/electron-builder/cli.js'), '--mac',
    process.arch === 'x64' ? '--x64' : '--arm64', '--dir', '--config', 'electron-builder.local.cjs', '--publish', 'never'],
    { ...options, cwd: path.join(root, 'client') });
  console.log(`${devName}: client/dist-electron/${devName}`);
}

if (require.main === module) {
  try { build(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
