'use strict';

// The engine binary the script tests start.
//
// DWCUE_TEST_SERVER_BINARY wins. Otherwise the built one in server/build: a
// single-config build (Ninja, Make; CI) writes it there, a Visual Studio build
// writes it to server/build/Release. When both exist, the newer one is used so
// a stale build is never tested by mistake.

const fs = require('node:fs');
const path = require('node:path');

const EXE_NAME = process.platform === 'win32' ? 'dwcue-server.exe' : 'dwcue-server';
const BUILD_DIR = path.resolve(__dirname, '..', 'server', 'build');

function testServerBinary() {
  if (process.env.DWCUE_TEST_SERVER_BINARY) return process.env.DWCUE_TEST_SERVER_BINARY;
  const candidates = [path.join(BUILD_DIR, EXE_NAME), path.join(BUILD_DIR, 'Release', EXE_NAME)]
    .map((file) => { try { return { file, mtime: fs.statSync(file).mtimeMs }; } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
  return candidates[0]?.file ?? path.join(BUILD_DIR, EXE_NAME);
}

module.exports = testServerBinary;
