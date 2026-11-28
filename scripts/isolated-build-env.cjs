// Build/test-command environment only. Never package or invoke this from the app.
const fs = require('node:fs');
const path = require('node:path');

function applyIsolatedBuildEnvironment(metadata, env = process.env) {
  if (!Object.hasOwn(metadata, 'dwcueIsolatedRoot')) return false;
  const root = metadata.dwcueIsolatedRoot;
  if (typeof root !== 'string' || !path.isAbsolute(root) || fs.realpathSync(root) !== root) {
    throw new Error('Invalid local development root; rebuild this app.');
  }
  const scratch = path.join(root, '.scratch');
  const profile = env.DWCUE_USERDATA || path.join(scratch, 'profile');
  if (path.dirname(profile) !== scratch || path.basename(profile).startsWith('.')) {
    throw new Error('Development profile must be a direct child of .scratch.');
  }
  const directories = [scratch, ...['home', 'tmp', 'cache'].map(name => path.join(scratch, name)), profile];
  for (const directory of directories) {
    if (fs.existsSync(directory) || fs.lstatSync(directory, { throwIfNoEntry: false })) {
      if (fs.realpathSync(directory) !== directory || !fs.statSync(directory).isDirectory()) {
        throw new Error('Development directories must not be symlinks.');
      }
    }
  }
  for (const directory of directories) fs.mkdirSync(directory, { recursive: true });
  Object.assign(env, {
    HOME: path.join(scratch, 'home'), TMPDIR: path.join(scratch, 'tmp'),
    TMP: path.join(scratch, 'tmp'), TEMP: path.join(scratch, 'tmp'),
    XDG_CACHE_HOME: path.join(scratch, 'cache'), DWCUE_USERDATA: profile,
  });
  return true;
}

module.exports = { applyIsolatedBuildEnvironment };
