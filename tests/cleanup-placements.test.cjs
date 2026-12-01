const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const project = path.resolve(__dirname, '..');
const ts = require(path.join(project, 'node_modules/typescript'));
const React = require(path.join(project, 'node_modules/react'));
const { renderToStaticMarkup } = require(path.join(project, 'node_modules/react-dom/server'));
const results = value => Array.isArray(value) ? value : value?.results || [];
function load(file, extras = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(project, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, Date, Number, Object, String, Set, Error, Array, URLSearchParams, encodeURIComponent,
    require: name => extras[name] || (name === 'react' ? React : name === 'react/jsx-runtime' ? require(path.join(project, 'node_modules/react/jsx-runtime')) : name === 'lucide-react' ? new Proxy({}, { get: () => () => null }) : name === '@/services/jigsaw-service' ? { jigsaw() {}, results } : name === '@/services/jigsaw-additions-service' ? { cleanup() {} } : require(name)),
  }); return module.exports;
}
const ui = load('components/jigsaw/additions-ui.tsx');
const resource = data => ({ data, loading: false, error: '', reload() {}, setData() {} });
const duplicate = load('components/jigsaw/duplicate-cleanup.tsx', { './additions-ui': ui });
const certificate = load('components/jigsaw/candidate-cleanup.tsx', { './additions-ui': ui, './duplicate-cleanup': duplicate });
const html = (component, props) => renderToStaticMarkup(React.createElement(component, props));
test('live placement list displays candidate, client, dates and placement recruiter', () => {
  const output = html(certificate.LivePlacements, { count: 2, rows: [{ placement_id: '81', candidate_id: '51', candidate_name: 'Maya Reed', client_name: 'Example Ltd', start_date: '2026-11-01', end_date: null, recruiter: 'Steven' }] });
  assert.match(output, /Maya Reed/); assert.match(output, /Example Ltd/); assert.match(output, /Steven/); assert.match(output, /No end date/);
  assert.match(output, /Showing 1 of 2/);
});
test('unavailable native merge is explicit and never offers a merge approval action', () => {
  const output = html(duplicate.DuplicateCapability, { capability: { candidates: false, companies: false, contacts: false } });
  assert.match(output, /native merge API unavailable/); assert.match(output, /No remote records have been merged/);
  assert.doesNotMatch(output, /Approve|Merge now/);
});
test('certificate dashboard uses live placement counts and removes nightly scans and qualification tagging', () => {
  const page = load('components/jigsaw/candidate-cleanup.tsx', { './additions-ui': { ...ui, useAdditionResource: () => resource({ live_placements_count: 23, live_placements: [], counts: {}, settings: {} }) }, './duplicate-cleanup': duplicate });
  const output = html(page.CertificateCleanup);
  assert.match(output, /23/); assert.match(output, /Check Live Placements/);
  assert.match(output, /stop when the placement ends/); assert.doesNotMatch(output, /Daily Scan|Nightly|Job Category/);
});
test('duplicate dashboard shows a one-time scan until bootstrap finishes, then only changed records', () => {
  const view = done => load('components/jigsaw/duplicate-cleanup.tsx', { './additions-ui': { ...ui, useAdditionResource: () => resource({ bootstrap_completed: done, counts: {}, capability: {} }) } });
  assert.match(html(view(false).DuplicateCleanup), /Start One-Time Record Scan/);
  assert.match(html(view(true).DuplicateCleanup), /Check New &amp; Edited Records/);
});
