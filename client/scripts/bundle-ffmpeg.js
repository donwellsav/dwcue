'use strict';

// electron-builder afterPack hook: the Windows app carries ffmpeg and ffprobe.
//
// Video conversion (a video the computer cannot show) and the YouTube and
// Spotify importers run them. A show machine often has no internet, so on
// Windows they come with the installer instead of being downloaded the first
// time they are needed. They are the same pinned builds the app would
// otherwise download (electron/ffmpeg-tools.js), installed by npm from the
// lock file. Other platforms are unchanged and still download on first use.
//
// The build fails rather than produce a Windows installer without them.

const fs = require('node:fs');
const path = require('node:path');
const { ffmpegToolsFor, toolFileName } = require('../electron/ffmpeg-tools.js');

const BUNDLED_PLATFORMS = new Set(['win32']);
// electron-builder's Arch enum, as passed in the hook context.
const ARCH_NAMES = Object.freeze({ 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' });
const TOOLS = Object.freeze(['ffmpeg', 'ffprobe']);

const pinnedVersion = url => /-(\d+\.\d+\.\d+)\.tgz$/.exec(url)?.[1] ?? null;

/**
 * Copy the pinned ffmpeg and ffprobe into `<resourcesDir>/ffmpeg/`.
 * Returns the copied paths, or null on a platform that does not bundle them.
 */
function bundleFfmpeg({ platform, arch, resourcesDir, resolvePackageDir }) {
  if (!BUNDLED_PLATFORMS.has(platform)) return null;
  const pinned = ffmpegToolsFor(platform, arch);
  if (!pinned) throw new Error(`No pinned ffmpeg for ${platform}/${arch}.`);
  const target = path.join(resourcesDir, 'ffmpeg');
  fs.mkdirSync(target, { recursive: true });
  const copied = [];
  for (const tool of TOOLS) {
    const name = `@${tool}-installer/${platform}-${arch}`;
    let dir;
    try {
      dir = resolvePackageDir(name);
    } catch {
      throw new Error(`${name} is not installed; run "npm ci --include=optional" before packaging.`);
    }
    const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const wanted = pinnedVersion(pinned[tool].url);
    if (version !== wanted) {
      throw new Error(`${name} ${version} is installed but ${wanted} is pinned in electron/ffmpeg-tools.js.`);
    }
    const file = toolFileName(tool, platform);
    const source = path.join(dir, file);
    if (!fs.existsSync(source)) throw new Error(`${source} is missing.`);
    const destination = path.join(target, file);
    fs.copyFileSync(source, destination);
    copied.push(destination);
  }
  return copied;
}

function resolvePackageDir(name) {
  return path.dirname(require.resolve(`${name}/package.json`, { paths: [path.join(__dirname, '..')] }));
}

module.exports = async function afterPack(context) {
  const copied = bundleFfmpeg({
    platform: context.electronPlatformName,
    arch: ARCH_NAMES[context.arch] ?? String(context.arch),
    resourcesDir: path.join(context.appOutDir, 'resources'),
    resolvePackageDir,
  });
  if (copied) console.log(`  • bundled ffmpeg  ${copied.join(', ')}`);
};
module.exports.bundleFfmpeg = bundleFfmpeg;
