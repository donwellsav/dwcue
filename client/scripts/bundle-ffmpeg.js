'use strict';

// electron-builder afterPack hook. Resolve the TARGET package explicitly:
// the wrapper packages otherwise select the host's binary in a cross-build.
const fs = require('node:fs');
const path = require('node:path');
const { ffmpegToolsFor, toolFileName } = require('../electron/ffmpeg-tools');
const ARCH_NAMES = new Map([[0, 'ia32'], [1, 'x64'], [2, 'armv7l'], [3, 'arm64'], [4, 'universal']]);

function bundleFfmpeg({ platform, arch, resourcesDir,
  resolvePackageDir = name => path.dirname(require.resolve(`${name}/package.json`)),
}) {
  if (platform !== 'win32') return;
  const pinned = ffmpegToolsFor(platform, arch);
  if (!pinned) throw new Error(`Unsupported Windows FFmpeg architecture: ${arch}`);
  // Validate both inputs before copying either; a missing optional dependency,
  // wrong version, directory or empty program must fail the build, not ship.
  const sources = ['ffmpeg', 'ffprobe'].map(tool => {
    const { packageName, packageVersion } = pinned[tool];
    const root = resolvePackageDir(packageName);
    const installed = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (installed.version !== packageVersion) {
      throw new Error(`${tool}: expected ${packageName}@${packageVersion}, found ${installed.version}`);
    }
    const filename = toolFileName(tool, platform);
    const source = path.join(root, filename);
    const stat = fs.statSync(source);
    if (!stat.isFile() || stat.size === 0) throw new Error(`${tool}: missing or empty program at ${source}`);
    return { source, filename };
  });
  const destination = path.join(resourcesDir, 'ffmpeg');
  fs.mkdirSync(destination, { recursive: true });
  for (const { source, filename } of sources) fs.copyFileSync(source, path.join(destination, filename));
}

async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const arch = ARCH_NAMES.get(context.arch);
  if (!arch) throw new Error(`Unsupported Windows FFmpeg architecture: ${String(context.arch)}`);
  bundleFfmpeg({ platform: 'win32', arch, resourcesDir: path.join(context.appOutDir, 'resources') });
}

module.exports = afterPack;
module.exports.bundleFfmpeg = bundleFfmpeg;
