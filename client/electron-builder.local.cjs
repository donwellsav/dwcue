// Release runtime behavior, numbered Dev title, separate output, local signing.
// Use scripts/build-isolated-mac.cjs so the number is reserved before packaging.
const base = require('./electron-builder.config.js');
const number = process.env.DWCUE_DEV_BUILD_NUMBER;
if (!/^[1-9][0-9]{0,5}$/.test(number || '')) {
  throw new Error('A reserved DWCUE_DEV_BUILD_NUMBER is required; use build:isolated:mac.');
}
const developmentTitle = `DonWells Cue ${require('./package.json').version} Dev${number}`;
module.exports = {
  ...base,
  productName: developmentTitle,
  directories: { ...base.directories, output: `dist-electron/Dev${number}` },
  extraMetadata: {
    ...base.extraMetadata,
    dwcueDevelopmentTitle: developmentTitle,
  },
  mac: { ...base.mac, identity: '-', notarize: false },
};
