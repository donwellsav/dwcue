'use strict';

// Automated fixtures only. Never launch Electron, the server, or real shows.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const HELP = `Usage: npm run test:recovery -- [--build-dir <directory>]

Runs JS/source contracts and freshly builds/runs the device-free native fixtures.
Requires installed npm dependencies, Git, CMake >= 3.21, CTest and a C++20 compiler
The CMake fixture supports MSVC on Windows. The native build needs the normal
server dependencies: set VCPKG_ROOT, or reuse a configured tree with --build-dir.
Build directories must be inside this checkout and cannot traverse symlinks.
Default: .scratch/recovery-<host>-<arch>/engine (Release).

This does not build an installer, launch the app/server, open audio devices or
change real shows. Source contracts use mocks; native fixtures run on this host
only. Live Windows displays, audio and packaged offline import remain untested.
`;

function projectDirectory(value) {
  const directory = path.resolve(ROOT, value);
  const relative = path.relative(ROOT, directory);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Build directory must be a subdirectory of this checkout');
  }
  let current = ROOT;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) { if (error.code === 'ENOENT') break; throw error; }
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Not a real project directory: ${current}`);
  }
  return directory;
}

function parseArgs(args) {
  let buildDir = path.join('.scratch', `recovery-${process.platform}-${process.arch}`, 'engine');
  let chosen = false, help = false;
  for (let i = 0; i < args.length; ++i) {
    if (args[i] === '--help') { help = true; continue; }
    if (args[i] !== '--build-dir') throw new Error(`Unknown argument: ${args[i]}`);
    if (chosen) throw new Error('--build-dir may only be given once');
    const value = args[++i];
    if (!value || value.startsWith('-') || value.includes('\0')) throw new Error('--build-dir needs a directory');
    buildDir = value;
    chosen = true;
  }
  return { help, buildDir: projectDirectory(buildDir) };
}

function main(args = process.argv.slice(2), { spawn = spawnSync, log = console.log, error = console.error } = {}) {
  try {
    const options = parseArgs(args);
    if (options.help) { log(HELP); return 0; }
    // Validate the scratch parent too: the JS fixtures write only below it.
    const scratch = projectDirectory('.scratch');
    const steps = [
      ['Repository identity', process.execPath, ['scripts/repo-safety.cjs', 'check'], 15000],
      ['JS and cross-host source contracts', process.execPath, ['--test',
        'scripts/video-output.test.cjs', 'scripts/video-output-status.test.cjs',
        'scripts/import-recovery.test.cjs', 'scripts/windows-native-contract.test.cjs',
        'scripts/check-recovery.test.cjs', 'scripts/repo-safety.test.cjs'], 180000],
      ['Configure device-free native fixtures', 'cmake', ['-S', path.join(ROOT, 'server'), '-B', options.buildDir,
        '-DDWCUE_BUILD_RECOVERY_TESTS=ON', '-DCMAKE_BUILD_TYPE=Release'], 600000],
      ['Build device-free native fixtures', 'cmake', ['--build', options.buildDir,
        '--target', 'dwcue-native-recovery', '--config', 'Release', '--parallel', '2'], 1800000],
      ['Run device-free native fixtures', 'ctest', ['--test-dir', options.buildDir,
        '--build-config', 'Release', '--tests-regex', '^dwcue-native-recovery$',
        '--no-tests=error', '--output-on-failure', '--verbose'], 120000],
    ];
    for (const [label, command, argv, timeout] of steps) {
      log(`\n=== ${label} ===`);
      if (command === process.execPath && argv[0] === '--test') fs.mkdirSync(scratch, { recursive: true });
      const result = spawn(command, argv, { cwd: ROOT, stdio: 'inherit', shell: false, windowsHide: true, timeout });
      if (result.error) throw new Error(`${label}: ${result.error.message}`);
      if (result.status !== 0 || result.signal) {
        throw new Error(`${label}: ${result.signal ? `signal ${result.signal}` : `exit ${result.status}`}`);
      }
    }
    log(`\nPASS automated recovery checks on ${process.platform}/${process.arch}.`);
    log('Source contracts contain mocks; native fixtures cover this host only. No live display/audio or packaged-installer validation was performed.');
    return 0;
  } catch (failure) {
    error(`Recovery checks failed: ${failure.message}`);
    return 1;
  }
}

module.exports = { main, parseArgs };
if (require.main === module) process.exitCode = main();
