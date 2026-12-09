const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const project = path.resolve(__dirname, '..');
const ts = require(path.join(project, 'node_modules/typescript'));
const React = require(path.join(project, 'node_modules/react'));
const { renderToStaticMarkup } = require(path.join(project, 'node_modules/react-dom/server'));
const moduleSource = fs.readFileSync(path.join(project, 'components/jigsaw/microsoft365-workflows.tsx'), 'utf8');
const exportsObject = { exports: {} };
vm.runInNewContext(ts.transpileModule(moduleSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, {
  module: exportsObject, exports: exportsObject.exports, Date, Number, Object, String, Set, Error, Array, URL, encodeURIComponent,
  require: name => name === 'react' ? React : name === 'react/jsx-runtime' ? require(path.join(project, 'node_modules/react/jsx-runtime')) : name === 'next/link' ? { default: props => React.createElement('a', props, props.children) } : name === 'lucide-react' ? { Mail: () => null, Info: () => null } : name === './record-contact-selector' ? { RecordContactSelector: () => React.createElement('span', null, 'Search records') } : name === '@/services/jigsaw-service' ? { jigsaw() {}, results: d => d?.results || [] } : require(name),
});
const { workflowDraft, workflowPayload, emailList, ImportedEmail, workflowReviewMessage } = exportsObject.exports;
const ready = () => workflowDraft({ mailboxes: ['staff@example.test'], notify_from: 'staff@example.test', timesheets_to: 'payroll@example.test', orders_notify_to: 'orders@example.test' });
test('workflow payload is limited to routing settings and omits app secrets and tenant edits', () => {
  const payload = workflowPayload(workflowDraft({ ...ready(), tenant_id: 'not-resubmitted', client_secret: 'SECRET', internal_domains: ['company.test'] }));
  assert.equal(payload.client_secret, undefined); assert.equal(payload.tenant_id, undefined); assert.deepEqual(Array.from(payload.internal_domains), ['company.test']);
  assert.equal(payload.document_fields, undefined);
});
test('enabled forwarding requires a selected sender and payroll recipient', () => {
  assert.throws(() => workflowPayload({ ...ready(), forward_timesheets: true, notify_from: 'outside@example.test' }), /sending mailbox/);
  assert.throws(() => workflowPayload({ ...ready(), forward_timesheets: true, timesheets_to: '' }), /payroll recipient/);
  assert.throws(() => workflowPayload({ ...ready(), notify_orders: true, orders_notify_to: '' }), /recipient for client orders/);
});
test('legacy document mappings never reappear in settings or outgoing requests', () => {
  const old = { Passport: { issue_date_field_id: 'not-valid', expiry_date_field_id: '3.5', attachment_type: 'Check' } };
  const draft = workflowDraft({ ...ready(), document_fields: old });
  assert.equal(draft.document_fields, undefined);
  assert.equal(workflowPayload({ ...draft, document_fields: old }).document_fields, undefined);
});
test('go-live time is sent with timezone while untouched blank time is omitted', () => {
  const draft = ready(); assert.equal(workflowPayload(draft).start_from, undefined);
  draft.start_from = '2026-11-16T12:30'; assert.match(workflowPayload(draft).start_from, /Z$/);
  draft.start_from = 'not-a-date'; assert.throws(() => workflowPayload(draft), /valid go-live date/);
});
test('mailbox/domain input normalizes and deduplicates values', () => { assert.deepEqual(Array.from(emailList('Example.test; example.test\nSECOND.test')), ['example.test', 'second.test']); });
const html = automation => renderToStaticMarkup(React.createElement(ImportedEmail, { email: { uid: 'email1', subject: 'Test', sender: 'candidate@example.test', mailbox: 'staff@example.test', body: '<script>untrusted()</script>', match_state: 'unknown', automation }, onMatched() {} }));
test('email shows document issues and escapes untrusted body text', () => { const result = html({ status: 'completed', issues: ['Printed holder name mismatch'], outcome: 'Saved with review needed' }); assert.match(result, /Printed holder name mismatch/); assert.match(result, /&lt;script&gt;/); assert.doesNotMatch(result, /<script>/); });
test('emails never request record selection, including legacy unmatched workflows', () => {
  for (const status of ['completed', 'needs_review', 'needs_match', 'queued', 'failed', 'processing']) {
    const result = html({ uid: 'run1', status });
    assert.doesNotMatch(result, /<select|Search records|Link record and resume|Choose the correct ATS record/);
    if (status === 'needs_match') assert.match(result, /Retry automatic matching/);
    else assert.doesNotMatch(result, /Retry automatic matching/);
  }
});
test('an imported message with no automation does not falsely claim to be matched or updating records', () => {
  const result = html(undefined);
  assert.match(result, /Imported/);
  assert.match(result, /No automatic workflow has been queued/);
  assert.doesNotMatch(result, /Matched automatically|Retry automatic matching|Search records|<select/);
});
test('a completed legacy workflow without a match is not presented as still processing', () => {
  const result = html({ uid: 'run1', status: 'completed' });
  assert.match(result, /No linked ATS record/);
  assert.match(result, /does not confirm a JobAdder update/);
  assert.doesNotMatch(result, /Automatic matching pending|Retry automatic matching/);
});
test('all matching candidate and client records are shown without claiming a failed write succeeded', () => {
  const result = renderToStaticMarkup(React.createElement(ImportedEmail, { email: {
    uid: 'email2', subject: 'Client booking', match_state: 'matched',
    matching: { mode: 'automatic', state: 'matched', record_kind: 'client', matched_count: 2, detail: 'Matched the client email to every client record.' },
    matched_records: [{ kind: 'client', ats_id: '42', name: 'Example One' }, { kind: 'candidate', ats_id: '73', name: '<script>unsafe()</script>' }],
    automation: { uid: 'run2', status: 'failed', outcome: 'Provider update failed. Retry its safe failed steps.' },
  }, onMatched() {} }));
  assert.match(result, /Matched automatically/); assert.match(result, /2 matching records/);
  assert.match(result, /Client #42/); assert.match(result, /Candidate #73/);
  assert.match(result, /Provider update failed/); assert.match(result, /&lt;script&gt;/);
  assert.doesNotMatch(result, /<select|<script>|records updated|Link record and resume/);
});



test('unclear attachment content is described as a document check rather than an uncertain provider send', () => {
  const message = workflowReviewMessage({ content_review_required: true });
  assert.match(message, /Check the attachment content/);
  assert.match(message, /affected files are held for a document check/);
  assert.doesNotMatch(message, /uncertain send|provider result|contact selection/);
});

test('an actual uncertain provider send retains its separate outcome warning', () => {
  assert.match(workflowReviewMessage({ content_review_required: false }), /Check the provider result/);
  assert.match(workflowReviewMessage({}), /uncertain send is not retried automatically/);
});

test('retry automatic matching queues the run without submitting a selected contact', async () => {
  const calls = [];
  const isolated = { exports: {} };
  const hooks = { ...React, useState: initial => [initial, () => {}] };
  vm.runInNewContext(ts.transpileModule(moduleSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, {
    module: isolated, exports: isolated.exports, Date, Number, Object, String, Set, Error, Array, URL, encodeURIComponent,
    require: name => name === 'react' ? hooks : name === 'react/jsx-runtime' ? require(path.join(project, 'node_modules/react/jsx-runtime')) : name === 'next/link' ? { default: props => React.createElement('a', props, props.children) } : name === 'lucide-react' ? { Mail: () => null, Info: () => null } : name === '@/services/jigsaw-service' ? { jigsaw: async (...args) => { calls.push(args); return { queued: true }; }, results: d => d?.results || [] } : require(name),
  });
  let refreshed = 0;
  const tree = isolated.exports.AutomaticRunMatch({ item: { run_uid: 'run/unsafe', contact_uid: 'must-not-be-sent' }, onMatched() { refreshed += 1; } });
  const button = tree.props.children[1].props.children;
  assert.equal(button.type, 'button');
  await button.props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'integrations/microsoft365/runs/run%2Funsafe/rematch/');
  assert.equal(calls[0][1], 'POST');
  assert.equal(Object.keys(calls[0][2]).length, 0);
  assert.equal(refreshed, 1);
});

test('automatic activity alerts have no person picker and include every communication channel', () => {
  const isolated = { exports: {} };
  const source = fs.readFileSync(path.join(project, 'components/jigsaw/automatic-record-matching.tsx'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, {
    module: isolated, exports: isolated.exports,
    require: name => name === 'react/jsx-runtime' ? require(path.join(project, 'node_modules/react/jsx-runtime')) : require(name),
  });
  const html = renderToStaticMarkup(React.createElement(isolated.exports.AutomaticRecordMatching, {
    payload: { email: '<script>bad()</script>@example.test', phone: '+447911123456' },
  }));
  assert.match(html, /calls, WhatsApp, SMS, email and documents/);
  assert.match(html, /Every ATS candidate and client record/);
  assert.match(html, /No record selection is required/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<select|<form|Link selected record|<script>/);
});


test('introduced business contacts show their verified company and separate JobAdder record', () => {
  const result = html({ status: 'completed', introduced_business_contacts: {
    status: 'processed', company: { id: 3417745, name: 'Concept Washroom Ltd' },
    contacts: [{ name: 'Andrew Burrows', ats_id: '777', status: 'created' }],
  } });
  assert.match(result, /Business contacts introduced in this email/);
  assert.match(result, /Concept Washroom Ltd/);
  assert.match(result, /Andrew Burrows · Created · JobAdder contact #777/);
  assert.doesNotMatch(result, /<select|Link record and resume/);
});
test('introduction conflicts and unclear companies are not presented as successful creations', () => {
  const conflict = html({ status: 'completed', introduced_business_contacts: {
    status: 'processed', contacts: [{ name: '<script>person</script>', status: 'identity_conflict' }],
  } });
  assert.match(conflict, /Not changed: phone or email belongs to a different person or company/);
  assert.match(conflict, /&lt;script&gt;/);
  assert.doesNotMatch(conflict, /<script>| · Created/);
  assert.match(html({ introduced_business_contacts: { status: 'sender_company_unclear', contacts: [] } }), /sender’s JobAdder company could not be confirmed/);
});
