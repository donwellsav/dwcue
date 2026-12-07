// Release runtime behavior with a dev title, separate output, local signing.
// The dev copy is named after the source version plus "dev" (e.g. 2.8.6dev);
// each version is built once. Use scripts/build-isolated-mac.cjs.
const base = require('./electron-builder.config.js');
const devName = `${require('./package.json').version}dev`;
const developmentTitle = `DonWells Cue ${devName}`;
module.exports = {
  ...base,
  productName: developmentTitle,
  directories: { ...base.directories, output: `dist-electron/${devName}` },
  extraMetadata: {
    ...base.extraMetadata,
    dwcueDevelopmentTitle: developmentTitle,
  },
  mac: { ...base.mac, identity: '-', notarize: false },
};
