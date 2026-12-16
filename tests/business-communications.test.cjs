const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../components/voip-dashboard-content.tsx'), 'utf8');
const tree = ts.createSourceFile('phone.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function action(name, context) {
  let declaration;
  const visit = node => { if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name) declaration = node.getText(tree); ts.forEachChild(node, visit); };
  visit(tree); assert.ok(declaration);
  const code = ts.transpileModule(`const ${declaration}; module.exports = ${name};`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} }; vm.runInNewContext(code, { module, ...context }); return module.exports;
}
function harness() {
  const requests = [], sessions = [], messages = [];
  const context = {
    transferMode: 'consult', transferSession: { uid: 'transfer-1' }, isTransferring: false,
    crypto: { randomUUID: () => 'request-key' }, sanitizeCallableNumber: value => value,
    setTransferMsg: value => messages.push(value), setIsTransferring() {}, setTransferNumber() {},
    setTransferSession: value => sessions.push(value),
    apiRequest: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
      if (url === '/voice/api/active/') return { call: { uid: 'call-1' } };
      return { uid: 'transfer-1', status: 'ringing', detail: 'Ringing the colleague.' };
    },
  };
  return { requests, sessions, messages, context };
}
test('desktop attended transfer sends the selected extension and waits for confirmed session state', async () => {
  const h = harness(); await action('doTransfer', h.context)({ extension_uid: 'nicola-extension' });
  assert.equal(h.requests[1].url, '/voice/api/transfers/');
  assert.deepEqual(h.requests[1].body, { extension_uid: 'nicola-extension', mode: 'consult', call_uid: 'call-1', request_key: 'request-key' });
  assert.equal(h.sessions[0].status, 'ringing'); assert.ok(!h.messages.includes('Transferred.'));
});
test('desktop transfer failure preserves the call and never claims transfer completion', async () => {
  const h = harness(); h.context.apiRequest = async () => { throw new Error('Network unavailable'); };
  await action('doTransfer', h.context)({ extension_uid: 'nicola-extension' });
  assert.equal(h.sessions.length, 0); assert.equal(h.messages.at(-1), 'Network unavailable');
});
test('desktop consultation completes only through its explicit server control', async () => {
  const h = harness(); await action('controlTransfer', h.context)('complete');
  assert.deepEqual(h.requests[0], { url: '/voice/api/transfers/transfer-1/', body: { action: 'complete' } });
});
