const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const React = require('react');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../components/jigsaw/jobadder-mapping-settings.tsx'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const values = [], effects = [], memos = [], requests = [];
  let cursor = 0, effectCursor = 0, memoCursor = 0, dirty = false, pending = [];
  const same = (a, b) => a && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const hooks = {
    useState(initial) { const i = cursor++; if (!(i in values)) values[i] = initial; return [values[i], update => { const value = typeof update === 'function' ? update(values[i]) : update; if (!Object.is(value, values[i])) { values[i] = value; dirty = true; } }]; },
    useCallback(fn, deps) { const i = memoCursor++; if (!memos[i] || !same(memos[i].deps, deps)) memos[i] = { fn, deps }; return memos[i].fn; },
    useEffect(callback, deps) { const i = effectCursor++; if (!effects[i] || !same(effects[i].deps, deps)) pending.push(() => { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: callback() }; }); },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    module, exports: module.exports, require: name => name === 'react' ? hooks : name === 'next/link' ? { default: 'a' }
      : name === 'lucide-react' ? new Proxy({}, { get: () => 'span' }) : name === '@/services/jigsaw-service' ? {
        JigsawApiError: class extends Error {}, jigsaw: (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject })),
      } : require(name),
  });
  return { requests, render() { let tree; do { dirty = false; cursor = 0; effectCursor = 0; memoCursor = 0; tree = module.exports.JobAdderMappingSettings(); const work = pending; pending = []; work.forEach(run => run()); } while (dirty); return tree; } };
}
function find(element, match) {
  if (!element || typeof element !== 'object') return null;
  if (match(element)) return element;
  for (const child of React.Children.toArray(element.props?.children)) { const result = find(child, match); if (result) return result; }
  return null;
}
const field = (tree, label) => find(tree, element => element.props?.['aria-label'] === label);
const config = { connected: true, can_manage: true, mappings: { status_ids: {}, consultant_ids: {}, draft_job_status_id: null,
  record_url_templates: { candidate: 'https://eu3.jobadder.com/candidates/{id}' } }, workflows: [], members: [] };

test('owner can save and clear profile URL formats without loading provider catalogs or changing other mappings', async () => {
  const h = harness(); h.render(); h.requests[0].resolve(config); await settle();
  let tree = h.render();
  assert.equal(field(tree, 'Candidate profile URL format').props.value, config.mappings.record_url_templates.candidate);
  field(tree, 'Client contact profile URL format').props.onChange({ target: { value: 'https://eu3.jobadder.com/contacts/{id}' } });
  tree = h.render();
  const submit = find(tree, element => element.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].args[0], 'jobadder/mappings/');
  assert.equal(h.requests[1].args[1], 'PATCH');
  assert.equal(JSON.stringify(h.requests[1].args[2]), JSON.stringify({ record_url_templates: { client: 'https://eu3.jobadder.com/contacts/{id}' } }));
  h.requests[1].resolve({ ...config, mappings: { ...config.mappings, record_url_templates: {
    ...config.mappings.record_url_templates, client: 'https://eu3.jobadder.com/contacts/{id}',
  } } }); await submit;
  tree = h.render();
  field(tree, 'Candidate profile URL format').props.onChange({ target: { value: '' } });
  const clear = find(h.render(), element => element.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(JSON.stringify(h.requests[2].args[2]), JSON.stringify({ record_url_templates: { candidate: null } }));
  h.requests[2].resolve(config); await clear;
});
test('staff cannot see or edit business profile URL settings', async () => {
  const h = harness(); h.render(); h.requests[0].resolve({ ...config, can_manage: false }); await settle();
  assert.equal(field(h.render(), 'Candidate profile URL format'), null);
  assert.equal(find(h.render(), element => element.type === 'form'), null);
});

test('confirmed EU3 formats are shown without creating unsaved overrides', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve({ ...config, mappings: { ...config.mappings, record_url_templates: {} }, profile_url_defaults: {
    candidate: 'https://eu3.jobadder.com/candidates/{id}?tab=2&activityView=Note',
    client: 'https://eu3.jobadder.com/contacts/{id}',
  } }); await settle();
  const tree = h.render();
  assert.equal(field(tree, 'Candidate profile URL format').props.value, '');
  assert.equal(field(tree, 'Candidate profile URL format').props.placeholder, 'https://eu3.jobadder.com/candidates/{id}?tab=2&activityView=Note');
  assert.equal(field(tree, 'Client contact profile URL format').props.placeholder, 'https://eu3.jobadder.com/contacts/{id}');
  const submit = find(tree, element => element.type === 'form').props.onSubmit({ preventDefault() {} });
  await submit;
  assert.equal(h.requests.length, 1);
});
