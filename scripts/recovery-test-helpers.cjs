'use strict';

// Execute selected, actual main-process functions without booting Electron,
// opening real shows, or acquiring devices. AST selection avoids text slicing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const source = ts.createSourceFile('main.js', fs.readFileSync(path.join(__dirname, '../client/electron/main.js'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

function mainContext(globals, names) {
  const wanted = new Set(names);
  const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && wanted.has(node.name?.text));
  assert.equal(declarations.length, wanted.size, 'each requested main function must exist exactly once');
  const context = vm.createContext({ console, ...globals });
  vm.runInContext(declarations.map(node => node.getText(source)).join('\n'), context, { timeout: 1000 });
  return context;
}

function ipcHandler(channel, globals) {
  const matches = source.statements.filter(ts.isExpressionStatement).map(node => node.expression)
    .filter(node => ts.isCallExpression(node) && node.expression.getText(source) === 'ipcMain.handle'
      && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === channel);
  assert.equal(matches.length, 1, `IPC handler ${channel} must exist exactly once`);
  return vm.runInNewContext(`(${matches[0].arguments[1].getText(source)})`, { console, ...globals }, { timeout: 1000 });
}

// Also exercise actual nested REST helpers and Vue script-setup functions,
// without mounting an app or starting its connection/device lifecycle.
function sourceFunctions(file, names, globals = {}) {
  let text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  if (file.endsWith('.vue')) text = /<script setup[^>]*>([\s\S]*?)<\/script>/.exec(text)?.[1] || '';
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const wanted = new Set(names);
  const declarations = [];
  const visit = node => {
    if (ts.isFunctionDeclaration(node) && wanted.has(node.name?.text)) declarations.push(node.getText(parsed));
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  assert.equal(declarations.length, wanted.size, 'each requested source function must exist exactly once');
  const code = ts.transpileModule(declarations.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = vm.createContext({ console, Error, ...globals });
  vm.runInContext(code, context, { timeout: 1000 });
  return context;
}

module.exports = { mainContext, ipcHandler, sourceFunctions };
