const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
let fixtures = {};
const calls = [];
function load(file, overrides = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const imports = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'next/link': { default: props => React.createElement('a', props, props.children) },
    'lucide-react': new Proxy({}, { get: () => () => null }),
    '@/services/jigsaw-service': { results: value => Array.isArray(value) ? value : value?.results || [] },
    '@/services/jigsaw-additions-service': { sales: (...args) => calls.push(args), publicSource: value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined; } catch {} } },
    './additions-ui': {
      label: value => String(value ?? '').replaceAll('_', ' '), date: value => value || '—',
      Panel: ({title, subtitle, action, children}) => React.createElement('section', null, React.createElement('h2', null, title), React.createElement('p', null, subtitle), action, children),
      Status: ({value}) => React.createElement('span', null, value),
      Field: ({label, children}) => React.createElement('label', null, label, children),
      Notice: ({children, error}) => React.createElement('div', { role: error ? 'alert' : 'status' }, children),
      Empty: ({children}) => React.createElement('p', null, children),
      ResourceState: ({error}) => error ? React.createElement('p', {role:'alert'}, error) : null,
      Refresh: () => React.createElement('button', null, 'Refresh'),
      useAdditionResource: (url, initial) => ({ data: fixtures[url] || initial, loading: false, error: '', reload() {} }),
    },
    ...overrides,
  };
  vm.runInNewContext(source, { module, exports: module.exports, React, Date, Math, Number, String, Array, Object, Set, Error, URL, URLSearchParams, Intl, globalThis: {}, encodeURIComponent, require: name => imports[name] || (name.endsWith('.css') ? {} : require(name)) });
  return module.exports;
}
const service = load('services/sales-leads-service.ts', { './jigsaw-additions-service': { sales: (...args) => calls.push(args) } });
const ui = load('components/jigsaw/sales-jobadder-leads.tsx', { '@/services/sales-leads-service': service });
const render = (Component, props = {}) => renderToStaticMarkup(React.createElement(Component, props));

test('daily lead settings are separate from outbound email settings and reject invalid schedule or scores', () => {
  const value = service.leadSettingsPayload({ enabled: true, daily_target: '20', run_time: '08:30', timezone: 'Europe/London', minimum_score: 65, sending_mailbox: 'never@example.test', daily_cap: 99 });
  assert.equal(value.daily_target, 20); assert.equal(value.minimum_score, 65); assert.equal(value.enabled, true);
  assert.equal(value.sending_mailbox, undefined); assert.equal(value.daily_cap, undefined);
  assert.throws(() => service.leadSettingsPayload({ run_time: '25:00', timezone: 'Europe/London' }), /start time/);
  assert.throws(() => service.leadSettingsPayload({ run_time: '08:00', timezone: 'Fake/City' }), /timezone/);
  assert.throws(() => service.leadSettingsPayload({ run_time: '08:00', timezone: 'Europe/London', minimum_score: 101 }), /between 0 and 100/);
  assert.throws(() => service.leadCount(0), /between 1 and 100/);
  assert.throws(() => service.leadCount(20.5), /between 1 and 100/);
});

test('partial and failed searches never claim the requested twenty clients were imported', () => {
  const partial = service.leadRunSummary({ status: 'partial', requested_count: 20, counts: { imported: 7 } });
  assert.match(partial, /7 of 20/); assert.match(partial, /fewer qualifying opportunities/);
  assert.doesNotMatch(partial, /20 unique/);
  assert.match(service.leadRunSummary({ status: 'failed' }), /could not finish/);
  assert.match(service.leadRunSummary({ status: 'qualifying', requested_count: 20, counts: {} }), /continues in the background/);
  assert.match(service.leadRunSummary({ status: 'completed', requested_count: 20, counts: { imported: 20 } }), /20 unique, qualified/);
});

test('opportunity scores out of range remain unknown instead of displaying the old calling priority', () => {
  assert.equal(service.opportunityScore(98), 98);
  assert.equal(service.opportunityScore(150), null);
  assert.equal(service.opportunityScore('unknown'), null);
  assert.equal(service.opportunityScore(null), null);
});

test('lead results prioritise the mobile number and show evidence, LinkedIn and an AI score', () => {
  const html = render(ui.SalesGeneratedLeads, { rows: [{ company_name: '<Client>', contact_name: 'Alex', title: 'Operations Director', mobile: '+447911123456', phone: '+442079460000', email: 'alex@example.test', website: 'https://company.example', linkedin_url: 'https://linkedin.com/in/alex', reason: 'New factory opens next month', evidence: '<script>untrusted</script>', source_url: 'https://company.example/expansion', score: 88 }] });
  assert.match(html, /Mobile/); assert.match(html, /447911123456/); assert.doesNotMatch(html, /442079460000/);
  assert.match(html, /Operations Director/); assert.match(html, /Supporting Evidence/); assert.match(html, /LinkedIn/); assert.match(html, /88/); assert.match(html, /\/ 100/);
  assert.match(html, /&lt;Client&gt;/); assert.match(html, /&lt;script&gt;/);
});

test('evidence links cannot execute scripts and missing results are explicit', () => {
  const html = render(ui.SalesGeneratedLeads, { rows: [{ company_name: 'Example', source_url: 'javascript:alert(1)', linkedin_url: 'data:text/html,unsafe', score: 150 }] });
  assert.doesNotMatch(html, /javascript:|data:text/); assert.match(html, /Not scored/);
  assert.match(render(ui.SalesGeneratedLeads, { rows: [] }), /No clients were imported/);
});

test('progress shows actual exclusion counts and reports setup failures visibly', () => {
  const html = render(ui.LeadRunProgress, { run: { status: 'blocked', requested_count: 20, counts: { examined: 80, qualified: 0, imported: 0, duplicates: 30, live_placements_excluded: 12 }, errors: [{ code: 'ai_unavailable', detail: 'AI connection needs attention' }] } });
  assert.match(html, /80/); assert.match(html, /Duplicates Skipped/); assert.match(html, /Live Placements Excluded/); assert.match(html, /AI connection needs attention/); assert.match(html, /role="alert"/);
});

test('manual search and daily scheduling are available without excluding Active Client status', () => {
  fixtures = { 'sales/leads/settings/': { settings: {}, readiness: { jobadder_connected: true, ai_connected: true } } };
  const html = render(ui.SalesJobAdderLeads);
  assert.match(html, /Generate 20 Clients/); assert.match(html, /Enable Daily JobAdder Lead Search/);
  assert.match(html, /Active Client remain eligible unless they have a live placement/);
  assert.match(html, /Minimum AI Opportunity Score/); assert.match(html, /Europe\/London/);
});

test('lead service calls the existing sales API namespace and unwraps paged run results', () => {
  calls.length = 0;
  service.salesLeads('runs/', 'POST', { count: 20, idempotency_key: 'stable' });
  assert.equal(calls[0][0], 'leads/runs/'); assert.equal(calls[0][1], 'POST'); assert.equal(calls[0][2].idempotency_key, 'stable');
  assert.equal(service.leadRun({ run: { uid: 'run' }, leads: [{ company_name: 'Client' }] }).leads[0].company_name, 'Client');
  for (const status of ['queued', 'scanning', 'qualifying', 'importing']) assert.ok(service.ACTIVE_LEAD_RUNS.has(status));
  for (const status of ['completed', 'partial', 'blocked', 'failed']) assert.ok(!service.ACTIVE_LEAD_RUNS.has(status));
});
