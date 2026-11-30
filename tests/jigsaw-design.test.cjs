const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();
function load(relative) {
  const filename = path.resolve(root, relative);
  if (cache.has(filename)) return cache.get(filename);
  const module = { exports: {} };
  cache.set(filename, module.exports);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const imports = {
    'react': React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/link': { default: ({ children, ...props }) => React.createElement('a', props, children) },
    'lucide-react': new Proxy({}, { get: () => () => null }),
  };
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require(name) {
      if (imports[name]) return imports[name];
      if (name.startsWith('.')) {
        const target = path.resolve(path.dirname(filename), name);
        const extension = ['.tsx', '.ts'].find(ext => fs.existsSync(target + ext));
        return load(path.relative(root, target + extension));
      }
      throw new Error(`Unexpected runtime import: ${name}`);
    },
  }, { filename });
  cache.set(filename, module.exports);
  return module.exports;
}
const { JigsawOverview } = load('components/jigsaw/jigsaw-overview.tsx');
const { JigsawSetup } = load('components/jigsaw/jigsaw-setup.tsx');
const destinations = {
  'AI Calls': '/dashboard/ai-call-flow-options',
  'AI Agents': '/dashboard/ai-jigsaw/agents',
  'AI Sales Agent': '/dashboard/ai-jigsaw/sales',
  'AI Providers': '/dashboard/ai-jigsaw/ai',
  'VoIP Business Lines': '/dashboard/ai-jigsaw/voip',
  'WhatsApp & SMS': '/dashboard/ai-jigsaw/whatsapp',
  'Email': '/dashboard/ai-jigsaw/microsoft365',
  'Calendar & Booking': '/dashboard/ai-jigsaw/calendar',
  'CRM / ATS': '/dashboard/ai-jigsaw/ats',
  'Timesheets': '/dashboard/ai-jigsaw/timesheets',
  'Financials': '/dashboard/ai-jigsaw/xero',
  'Automations': '/dashboard/ai-jigsaw/automations',
};
const keys = ['ai-calls', 'agents', 'sales', 'ai', 'voip', 'whatsapp', 'microsoft365', 'calendar', 'ats', 'timesheets', 'xero'];
const overview = layers => ({
  organization: { uid: 'business-a', name: 'My Actual Business' }, mode: 'observation',
  layers, metrics: { contacts: 11, messages: 19, unread_alerts: 7, pending_actions: 3 },
  recent_events: [], capabilities: {}, observation_started_at: '2026-11-30T00:00:00Z',
});
const connection = (key, enabled = true, status = 'connected') => ({ key, enabled, status });
const render = data => renderToStaticMarkup(React.createElement(JigsawOverview, { overview: data }));
const decode = text => text.replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('&quot;', '"');
const articles = html => [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g)].map(match => match[1]);
const label = text => text.replace(/<[^>]*>/g, '').trim();
function cards(html) {
  return articles(html).map(article => ({
    name: decode(label(article.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)[1])),
    href: decode(article.match(/<a\b[^>]*href="([^"]+)"/)[1]),
    action: label(article.match(/<a\b[^>]*>([\s\S]*?)<\/a>/)[1]),
    html: article,
  }));
}

test('overview cards and map use business connections instead of sample or inferred statuses', () => {
  const html = render(overview([connection('ai'), connection('voip', false), connection('ats', true, 'attention_required')]));
  const rows = cards(html);
  assert.equal(rows.find(row => row.name === 'AI Providers').action, 'Manage');
  assert.equal(rows.find(row => row.name === 'VoIP Business Lines').action, 'Connect');
  assert.equal(rows.find(row => row.name === 'CRM / ATS').action, 'Connect');
  assert.equal(rows.find(row => row.name === 'AI Calls').action, 'Connect');
  assert.equal(rows.find(row => row.name === 'AI Agents').action, 'Connect');
  assert.match(html, /aria-label="AI Providers: Connected"/);
  assert.match(html, /aria-label="VoIP Business Lines: Not Connected"/);
  assert.match(html, /aria-label="CRM \/ ATS: Not Connected"/);
  assert.match(html, /Connected \(1\)/);
  assert.match(html, /Not Connected \(10\)/);
});

test('enabling and disabling a connection changes its status in both presentations and the legend', () => {
  const enabled = render(overview([connection('whatsapp')]));
  const disabled = render(overview([connection('whatsapp', false)]));
  const activeCard = cards(enabled).find(row => row.name === 'WhatsApp & SMS');
  const inactiveCard = cards(disabled).find(row => row.name === 'WhatsApp & SMS');
  assert.equal(activeCard.action, 'Manage');
  assert.equal(inactiveCard.action, 'Connect');
  assert.match(enabled, /aria-label="WhatsApp &amp; SMS: Connected"/);
  assert.match(disabled, /aria-label="WhatsApp &amp; SMS: Not Connected"/);
  assert.match(enabled, /Connected \(1\)/);
  assert.match(disabled, /Connected \(0\)/);
  assert.match(disabled, /Not Connected \(11\)/);
});

test('all connected and empty business accounts have accurate totals without counting Automations', () => {
  const connected = render(overview(keys.map(key => connection(key))));
  const empty = render(overview([]));
  assert.match(connected, /Connected \(11\)/);
  assert.match(connected, /Not Connected \(0\)/);
  assert.equal(cards(connected).filter(row => row.action === 'Manage').length, 11);
  assert.equal(cards(empty).filter(row => row.action === 'Connect').length, 11);
  assert.match(empty, /aria-label="Automations: Your Workflow"/);
  assert.equal(cards(empty).find(row => row.name === 'Automations').action, 'Open');
});

test('every card and map node navigates to a real destination, including AI Sales Agent', () => {
  const html = render(overview([]));
  const renderedCards = cards(html);
  assert.equal(renderedCards.length, 12);
  assert.deepEqual(Object.fromEntries(renderedCards.map(row => [row.name, row.href])), destinations);
  for (const [name, href] of Object.entries(destinations)) {
    const accessibleLabel = name.replaceAll('&', '&amp;');
    assert.ok(html.includes(`href="${href}" class="jigsaw-map-link" aria-label="${accessibleLabel}:`), `${name} map link`);
  }
  assert.doesNotMatch(html, /href="#"|ai-jigsaw-ui/);
});

test('overview is generic and does not restore the removed metric boxes or reference organisation', () => {
  const html = render(overview([connection('ats')]));
  assert.match(html, /Stop copying messages into your CRM/);
  assert.match(html, /Your Connected Layers/);
  assert.doesNotMatch(html, /JobAdder|Sage|Recruitment Direct|Your Organisation|ATS Contacts|Unread Alerts|Awaiting Review|7 of 7|Built around your recruitment workflow/);
});

test('setup renders ten working integration steps without asking for removed document mappings', () => {
  const html = renderToStaticMarkup(React.createElement(JigsawSetup));
  assert.equal((html.match(/class="jigsaw-setup-step"/g) || []).length, 10);
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*class="jigsaw-setup-action"/g)].map(match => decode(match[1]));
  assert.deepEqual(links, [
    '/dashboard/users', '/dashboard/phone-numbers', '/dashboard/ai-jigsaw/ats',
    '/dashboard/ai-jigsaw/whatsapp', '/dashboard/ai-jigsaw/ai', '/dashboard/ai-jigsaw/microsoft365',
    '/dashboard/ai-jigsaw/timesheets', '/dashboard/ai-jigsaw/xero', '/dashboard/ai-jigsaw/automations',
    '/dashboard/ai-jigsaw/workspace/phone',
  ]);
  assert.match(html, /Only an authorised administrator/);
  assert.doesNotMatch(html, /document types|candidate document mapping|JobAdder|Recruitment Direct|Sage|href="#"|ai-jigsaw-ui/);
});
