const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const project = path.resolve(__dirname, '..');
const ts = require(path.join(project, 'node_modules/typescript'));
const React = require(path.join(project, 'node_modules/react'));
const { renderToStaticMarkup } = require(path.join(project, 'node_modules/react-dom/server'));

function load(file, extra = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(project, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, Date, Number, Object, String, Array, Math, JSON,
    require: name => extra[name] || (name === 'react' ? React : name === 'react/jsx-runtime' ? require(path.join(project, 'node_modules/react/jsx-runtime')) : name === 'next/link' ? { default: props => React.createElement('a', props, props.children) } : name === 'lucide-react' ? new Proxy({}, { get: () => () => null }) : name === '@/services/jigsaw-service' ? { jigsaw() { throw Error('Unexpected API write during render'); } } : require(name)),
  });
  return module.exports;
}
const ui = load('components/jigsaw/additions-ui.tsx');
function render({ dryRun = true, failed = [], error = '' } = {}) {
  const fixtures = {
    dashboard: { dry_run: dryRun, emails_processed: 123, new_clients: 2, new_sites: 3, new_contacts: 4, contacts_updated: 5, mobiles_added: 6, duplicates_prevented: 7 },
    status: { enabled: true, queue: { pending: 8, dead: failed.length }, mailboxes: [{ mailbox: 'sales@agency.test', historical_scan_complete: true, messages_seen: 123, folders_complete: 2, folders: 2 }], index_ready: true },
    audit: { total: 1, items: [{ id: 1, action: 'client_created', summary: '<script>untrusted email</script>', details: { company: '<img src=x>' }, mailbox: 'sales@agency.test', dry_run: dryRun }] },
    emails: { items: failed }, settings: { enabled: true, configured_dry_run: dryRun, available_mailboxes: ['sales@agency.test'] },
  };
  const resource = endpoint => ({ data: fixtures[endpoint.split('/')[1].split('?')[0]] || {}, loading: false, error, reload() {}, setData() {} });
  const { ContactCapture } = load('components/jigsaw/contact-capture.tsx', { './additions-ui': { ...ui, useAdditionResource: resource } });
  return renderToStaticMarkup(React.createElement(ContactCapture));
}
test('contact capture renders seven counters, scan progress and dry-run state', () => {
  const html = render();
  for (const name of ['Emails Processed', 'New Clients Added', 'New Sites Added', 'New Contacts Added', 'Existing Contacts Updated', 'Mobile Numbers Added', 'Duplicates Prevented']) assert.ok(html.includes(name), name);
  assert.match(html, /Dry run: proposed changes/);
  assert.match(html, /History complete/);
  assert.match(html, /123/);
  assert.match(html, /Contact Capture Settings/);
});
test('email-derived audit content is escaped and live mode is explicit', () => {
  const html = render({ dryRun: false });
  assert.match(html, /Live capture fills empty JobAdder fields/);
  assert.match(html, /&lt;script&gt;untrusted email&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
test('uncertain provider writes require checking JobAdder before retry', () => {
  const html = render({ failed: [{ id: 1, subject: 'Uncertain capture', last_error: 'Uncertain JobAdder write. Check JobAdder before retrying this email.', attempts: 1 }] });
  assert.match(html, /I checked whether this write was applied in JobAdder/);
  assert.match(html, /disabled="">Retry Email/);
});
test('capture failures are visible with retry controls and the sales route is wired', () => {
  assert.match(render({ error: 'Mailbox unavailable' }), /role="alert"/);
  assert.match(render({ error: 'Mailbox unavailable' }), /Try again/);
  const navigation = fs.readFileSync(path.join(project, 'components/jigsaw/sales-navigator.tsx'), 'utf8');
  assert.match(navigation, /\['contact-capture', 'Contact Capture'\]/);
  assert.match(navigation, /active === 'contact-capture' \? <ContactCapture/);
});
