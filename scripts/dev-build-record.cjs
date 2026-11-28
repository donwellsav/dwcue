const fs = require('node:fs');
const path = require('node:path');

// Keep history even when pruning old bundles: a build number is never reused.
function reserveDevBuild(root, version) {
  const base = path.join(root, 'client/dist-electron');
  const history = path.join(base, 'build-history');
  fs.mkdirSync(history, { recursive: true });
  for (let number = 1; number <= 999999; number++) {
    const name = `Dev${number}`;
    const output = path.join(base, name);
    const recordPath = path.join(history, `${name}.json`);
    if (fs.existsSync(output)) continue;
    const record = { number, title: `DonWells Cue ${version} ${name}`, version,
      createdAt: new Date().toISOString(), status: 'reserved', output: `client/dist-electron/${name}` };
    try { fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' }); }
    catch (error) { if (error.code === 'EEXIST') continue; throw error; }
    // Exclusive directory creation protects existing output, including races.
    fs.mkdirSync(output);
    fs.copyFileSync(path.join(root, 'CHANGELOG.md'), path.join(history, `${name}-CHANGELOG.md`), fs.constants.COPYFILE_EXCL);
    return {
      number, output,
      finish(status) {
        fs.writeFileSync(recordPath, JSON.stringify({ ...record, status, finishedAt: new Date().toISOString() }, null, 2) + '\n');
      },
    };
  }
  throw new Error('Dev build number limit reached. Existing builds were not overwritten.');
}
module.exports = { reserveDevBuild };
