const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function compile(source, context = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
    { module, exports: module.exports, URL, ...context });
  return module.exports;
}
const { createJobAdderCallOpener, jobAdderProfiles } = compile(fs.readFileSync(path.join(root, 'lib/jobadder-call-profiles.ts'), 'utf8'));
const profiles = [
  { kind: 'candidate', ats_id: '534819', url: 'https://eu3.jobadder.com/candidates/534819?tab=2&activityView=Note' },
  { kind: 'client', ats_id: '15424312', url: 'https://eu3.jobadder.com/contacts/15424312' },
];
test('opens both roles once per call, and opens them again for the next call', () => {
  const opened = [], open = createJobAdderCallOpener(url => { opened.push(url); return true; });
  open('incoming-1', profiles); open('incoming-1', profiles); open('incoming-1', profiles);
  assert.deepEqual(opened, profiles.map(row => row.url));
  open('outbound-2', profiles);
  assert.equal(opened.length, 4);
});
test('blocked tabs are reported without retrying on every SDK update', () => {
  let calls = 0;
  const open = createJobAdderCallOpener(() => { calls++; return false; });
  assert.equal(open('call-1', profiles).length, 2);
  assert.equal(open('call-1', profiles).length, 0);
  assert.equal(calls, 2);
});
test('untrusted URLs, API URLs, duplicates and unsupported roles are excluded', () => {
  const bad = ['http://my.jobadder.com/11', 'https://jobadder.com.attacker.test/11', 'javascript:alert(1)',
    'https://api.jobadder.com/v2/candidates/11', 'https://user:password@my.jobadder.com/11'];
  const actual = jobAdderProfiles([...profiles, ...profiles, ...bad.map(url => ({ ...profiles[0], url })),
    { ...profiles[0], kind: 'supplier' }]);
  assert.equal(actual.length, 2);
});

const source = fs.readFileSync(path.join(root, 'components/voip-dashboard-content.tsx'), 'utf8');
const ast = ts.createSourceFile('phone.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let effect;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect'
    && node.arguments[0]?.getText(ast).includes('profileOpenerRef.current?.')) effect = node.arguments[0].getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(effect, 'Production call profile effect exists');
function runEffect(context) {
  compile(`module.exports.run = ${effect}`, {
    phoneOfCall: call => call?.number, callId: call => call.id, recoveredCallId: call => call.recoveredCallId,
    jobAdderProfiles, setBlockedProfileUrls() {}, ...context,
  }).run();
}
test('production effect opens for inbound ringing and outbound calls with the correct phone match', () => {
  const opened = [], opener = createJobAdderCallOpener(url => { opened.push(url); return true; });
  const call = { id: 'inbound', number: '+447911123456' };
  const context = { incomingCall: call, activeCall: null, profileOpenerRef: { current: opener },
    callerLookup: { phone: call.number, loading: false, data: { match_state: 'matched', jobadder_profiles: profiles } } };
  runEffect(context);
  runEffect({ ...context, incomingCall: null, activeCall: call }); // Answering the same call.
  assert.equal(opened.length, 2);
  runEffect({ ...context, incomingCall: null, activeCall: { ...call, id: 'outbound' } });
  assert.equal(opened.length, 4);
});
test('late, ambiguous and unknown lookups never pop the wrong profile', () => {
  const opened = [], call = { id: 'call-1', number: '+447911123456' };
  const base = { incomingCall: call, activeCall: null, profileOpenerRef: { current: createJobAdderCallOpener(url => { opened.push(url); return true; }) } };
  for (const match_state of ['ambiguous', 'unknown']) runEffect({ ...base,
    callerLookup: { phone: call.number, data: { match_state, jobadder_profiles: profiles } } });
  runEffect({ ...base, callerLookup: { phone: '+447911999999', data: { match_state: 'matched', jobadder_profiles: profiles } } });
  runEffect({ ...base, incomingCall: null, callerLookup: { phone: call.number, data: { match_state: 'matched', jobadder_profiles: profiles } } });
  assert.equal(opened.length, 0);
});
