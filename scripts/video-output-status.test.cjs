'use strict';

// Actual status and Settings expressions; no Electron startup, windows or devices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const vue = require('vue');
const { mainContext } = require('./recovery-test-helpers.cjs');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const english = JSON.parse(read('client/locales/en.json'));
const unassignedMessage = 'No audience display is assigned. Choose an audience display, or use the preview window.';
const missingMessage = 'The assigned display is not connected. The output window will return automatically when it comes back.';

const settingsScript = /<script setup[^>]*>([\s\S]*?)<\/script>/.exec(read('client/app/components/ProjectSettingsModal.vue'))[1];
const settings = ts.createSourceFile('settings.ts', settingsScript, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const warningExpressions = settings.statements.filter(ts.isVariableStatement)
  .flatMap(node => [...node.declarationList.declarations])
  .filter(node => ts.isIdentifier(node.name) && node.name.text === 'voWarningText');
assert.equal(warningExpressions.length, 1, 'Settings warning must have one real computed expression');
function warningText(status, t = key => key.split('.').reduce((tree, part) => tree?.[part], english)) {
  return vm.runInNewContext(warningExpressions[0].initializer.getText(settings), {
    computed: vue.computed, voStatus: { value: status }, t,
  }, { timeout: 1000 }).value;
}

const control = { id: 1, label: 'Control', displayFrequency: 60 };
const audience = { id: 2, label: 'Audience', displayFrequency: 60 };
function status({ enabled = true, count = 2, assignment = {}, target = null, shared = false, uncovered = false, signal = null } = {}) {
  const cfg = { displayId: null, displayFingerprint: null, framing: {}, ...assignment };
  const displays = [control, audience].slice(0, count);
  const context = mainContext({
    readVideoOutputConfig: () => cfg, videoOutputDisplays: () => displays,
    resolveVideoOutputDisplay: () => target, videoOutputSessionEnabled: enabled,
    videoOutputWindow: null, macVideoSignal: signal, broadcastFormats: [],
    mainWindow: { isDestroyed: () => false, getBounds: () => ({}) },
    screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => control, getDisplayMatching: () => shared ? audience : control },
    videoOutputGeometry: { uncovered }, os: { networkInterfaces: () => ({}) },
    videoOutputPlaybackError: null, videoOutputRendererReady: false,
    videoOutputRendererResponsive: false, videoOutputRecoveryRequired: false,
    videoOutputRestarting: false, videoOutputPictureHealth: null, videoOutputTestCard: false,
    testCardPlayback: { playback: null, error: null },
  }, ['videoOutputStatus']);
  return context.videoOutputStatus();
}

// Independent expectations: no saved assignment != saved assignment disconnected.
for (const [name, assignment] of [
  ['null assignment', {}],
  ['empty assignment', { displayId: '', displayFingerprint: '' }],
  ['absent assignment', { displayId: undefined, displayFingerprint: undefined }],
]) {
  test(`multiple displays, ${name}: choose an audience display, not reconnect one`, () => {
    const result = status({ assignment });
    assert.equal(result.warning, 'display-unassigned');
    assert.equal(result.targetId, null);
    assert.equal(warningText(result), unassignedMessage);
  });
}
for (const [name, assignment] of [
  ['saved display ID', { displayId: '2' }],
  ['saved fingerprint only', { displayFingerprint: 'remembered-panel' }],
  ['both saved', { displayId: '2', displayFingerprint: 'remembered-panel' }],
  ['nonempty zero ID', { displayId: '0' }],
]) {
  test(`multiple displays, ${name} absent: retain disconnected-display warning`, () => {
    const result = status({ assignment });
    assert.equal(result.warning, 'display-missing');
    assert.equal(warningText(result), missingMessage);
  });
}
for (const assignment of [{}, { displayId: '2' }, { displayFingerprint: 'remembered-panel' }]) {
  test(`one logical display retains single-display/mirroring warning: ${JSON.stringify(assignment)}`, () => {
    const result = status({ count: 1, assignment });
    assert.equal(result.warning, 'single-display');
    assert.equal(warningText(result), english.settings.videoOutputWarnSingleDisplay);
  });
}
for (const assignment of [{}, { displayId: '2' }]) {
  test(`disabled output has no display warning: ${JSON.stringify(assignment)}`, () => {
    const result = status({ enabled: false, assignment });
    assert.equal(result.warning, null);
    assert.equal(warningText(result), '');
  });
}
for (const [name, options, expected] of [
  ['connected audience', {}, null],
  ['control/audience overlap', { shared: true, uncovered: true }, 'display-shared-with-control'],
  ['uncovered audience', { uncovered: true }, 'display-not-covered'],
]) {
  test(`${name}: preserve existing warning precedence`, () => {
    assert.equal(status({ target: audience, assignment: { displayId: '2' }, ...options }).warning, expected);
  });
}
test('pending macOS signal format keeps priority over a missing assignment target', () => {
  const result = status({ assignment: { displayId: '2' }, signal: { state: { phase: 'applying', actual: { hz: 60 } } } });
  assert.equal(result.warning, 'signal-format');
  assert.equal(warningText(result, key => key), 'settings.videoSignal.phase.applying');
});
for (const warning of [undefined, null, '__proto__', 'constructor', 'toString', 'not-a-warning']) {
  test(`unknown/unset warning ${String(warning)} cannot select a Settings message`, () => {
    assert.equal(warningText({ warning }), '');
  });
}

test('new Settings message uses the real English fallback when another locale lacks it', async () => {
  const module = { exports: {} };
  const code = ts.transpileModule(read('client/app/utils/localization.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require: name => { assert.equal(name, 'vue'); return vue; },
  }, { timeout: 1000 });
  const scope = vue.effectScope();
  try {
    const localization = scope.run(() => module.exports.createLocalization(vue.ref('fr'), vue.ref([]), {
      bridge: () => ({
        getAvailableLocales: async () => [{ code: 'en' }, { code: 'fr' }],
        getLocaleData: async code => code === 'en' ? english : { settings: { videoOutputWarnMissing: 'French disconnected message' } },
      }),
      saved: () => null, persist() {}, report: error => { throw error; },
    }));
    assert.equal(await localization.initialize(), true);
    assert.equal(localization.currentLocale.value, 'fr');
    assert.equal(localization.t('settings.videoOutputWarnMissing'), 'French disconnected message');
    assert.equal(warningText({ warning: 'display-unassigned' }, localization.t), unassignedMessage);
  } finally { scope.stop(); }
});
