'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { BarChart3, Bot, CalendarDays, Clock3, Database, Mail, MessageCircle, Mic, Phone, RefreshCw, Sparkles, Zap, type LucideIcon } from 'lucide-react';
import type { Overview } from '@/services/jigsaw-service';
import { JIGSAW_AUTOMATIONS, JIGSAW_HEADLINE, JIGSAW_SECTIONS } from './jigsaw-presentation';

const ROOT = '/dashboard/ai-jigsaw';
const ICONS: Record<string, LucideIcon> = {
  'ai-calls': Mic, agents: Bot, sales: Sparkles, ai: Sparkles, voip: Phone,
  whatsapp: MessageCircle, microsoft365: Mail, calendar: CalendarDays,
  ats: Database, timesheets: Clock3, xero: BarChart3, automations: Zap,
};

// The handover is a visual reference; connection states always come from the business API.
export const OVERVIEW_LAYERS = JIGSAW_SECTIONS.map((section) => ({
  ...section,
  ...(section.key === 'ai' ? { name: 'AI Providers', description: 'Connect OpenAI and Claude.' } : {}),
  href: section.key === 'agents' ? `${ROOT}/agents` : section.href || `${ROOT}/${section.key}`,
}));

export function isOverviewLayerConnected(overview: Overview, key: string): boolean {
  return overview.layers.some((layer) => layer.key === key && layer.enabled && layer.status === 'connected');
}

const MAP_POINTS = [
  [520, 55, -34], [725, 78.4, -34], [875.1, 142.5, -34], [930, 230, 44],
  [875.1, 317.5, 44], [725, 381.6, 44], [520, 405, 44], [315, 381.6, 44],
  [164.9, 317.5, 44], [110, 230, 44], [164.9, 142.5, -34], [315, 78.4, -34],
];

function ConnectionMap({ overview, onRefresh }: { overview: Overview; onRefresh?: () => void }) {
  const connected = OVERVIEW_LAYERS.filter((item) => isOverviewLayerConnected(overview, item.key)).length;
  const notConnected = OVERVIEW_LAYERS.length - connected;
  const nodes = [...OVERVIEW_LAYERS, { key: 'automations', name: 'Automations', href: `${ROOT}/automations` }];
  return <section className="jigsaw-overview-map" aria-label="AI Jigsaw Connection Map">
    <div className="jigsaw-map-mobile" aria-label="Your AI Jigsaw Connections">
      <div className="jigsaw-map-mobile-hub"><strong>AI Jigsaw</strong><span>CallPilot</span></div>
      {nodes.map(item => {
        const workflow = item.key === 'automations';
        const connected = isOverviewLayerConnected(overview, item.key);
        const status = workflow ? 'Your Workflow' : connected ? 'Connected' : 'Not Connected';
        const Icon = ICONS[item.key];
        return <Link key={item.key} href={item.href} className={`jigsaw-map-mobile-node ${workflow ? 'workflow' : connected ? 'connected' : 'disconnected'}`} aria-label={`${item.name}: ${status}`}>
          <span><Icon size={18} aria-hidden="true" /></span><span>{item.name}</span>
        </Link>;
      })}
    </div>
    <div className="jigsaw-overview-map-scroll" tabIndex={0} role="region" aria-label="Connection map. Scroll horizontally on smaller screens.">
      <svg viewBox="0 0 1040 460" className="jigsaw-overview-map-svg" role="group" aria-labelledby="jigsaw-map-title jigsaw-map-description">
        <title id="jigsaw-map-title">Your AI Jigsaw Connections</title>
        <desc id="jigsaw-map-description">{connected} connected, {notConnected} not connected, and Automations. Select a connection to open its page.</desc>
        {nodes.map((item, index) => {
          const workflow = item.key === 'automations';
          const connected = workflow || isOverviewLayerConnected(overview, item.key);
          const [x, y] = MAP_POINTS[index];
          const color = workflow ? '#F5A524' : connected ? '#21C08B' : '#E5484D';
          return <g key={`line-${item.key}`} aria-hidden="true">
            <line x1="520" y1="230" x2={x} y2={y} stroke={color} strokeWidth="2" className={connected ? 'jigsaw-map-line' : 'jigsaw-map-broken'} />
            {connected && <line x1="520" y1="230" x2={x} y2={y} stroke={color} strokeWidth="3" className="jigsaw-map-flow" style={{ animationDelay: `${index * .15}s` }} />}
          </g>;
        })}
        <g aria-hidden="true">
          <circle className="jigsaw-map-halo" cx="520" cy="230" r="70" fill="#1A56F0" opacity=".12" />
          <circle cx="520" cy="230" r="62" fill="#1A56F0" />
          <text x="520" y="228" textAnchor="middle" fontSize="17" fontWeight="700" fill="#FFFFFF">AI Jigsaw</text>
          <text x="520" y="250" textAnchor="middle" fontSize="12" fontWeight="500" fill="#DCE6FF">CallPilot</text>
        </g>
        {nodes.map((item, index) => {
          const workflow = item.key === 'automations';
          const connected = workflow || isOverviewLayerConnected(overview, item.key);
          const status = workflow ? 'Your Workflow' : connected ? 'Connected' : 'Not Connected';
          const [x, y, labelOffset] = MAP_POINTS[index];
          const color = workflow ? '#F5A524' : connected ? '#21C08B' : '#E5484D';
          const Icon = ICONS[item.key];
          return <Link key={item.key} href={item.href} className="jigsaw-map-link" aria-label={`${item.name}: ${status}`}>
            <title>{`${item.name}: ${status}`}</title>
            <circle cx={x} cy={y} r={connected ? 26 : 30} fill="none" stroke={color} strokeWidth="2" className={connected ? 'jigsaw-map-ping' : 'jigsaw-map-alert'} style={{ animationDelay: `${index * .25}s` }} />
            <circle className="jigsaw-map-node" cx={x} cy={y} r="26" fill="#FFFFFF" stroke={color} strokeWidth="2.5" />
            <Icon x={x - 11} y={y - 11} width="22" height="22" stroke={color} strokeWidth="2" aria-hidden="true" />
            <text x={x} y={y + labelOffset} textAnchor="middle" fontSize="13" fontWeight="600" fill="#0B0D12">{item.name}</text>
          </Link>;
        })}
      </svg>
    </div>
    <div className="jigsaw-map-legend">
      <span><i className="connected" aria-hidden="true" />Connected ({connected})</span>
      <span><i className="disconnected" aria-hidden="true" />Not Connected ({notConnected})</span>
      <span><i className="workflow" aria-hidden="true" />Automations</span>
      {onRefresh && <button type="button" className="jigsaw-map-refresh" onClick={onRefresh} aria-label="Refresh connection status" title="Refresh connection status"><RefreshCw size={16} aria-hidden="true" /></button>}
    </div>
  </section>;
}

export function JigsawOverview({ overview, onRefresh }: { overview: Overview; onRefresh?: () => void }) {
  return <div className="jigsaw-overview">
    <header className="jigsaw-overview-hero">
      <h1 className="jigsaw-overview-headline">{JIGSAW_HEADLINE}</h1>
      <div className="jigsaw-overview-actions">
        <Link className="jigsaw-overview-button" href={`${ROOT}/setup`}>Setup guide</Link>
        <Link className="jigsaw-overview-button primary" href={`${ROOT}/workspace/calls`}>Open workspace</Link>
      </div>
    </header>
    <ConnectionMap overview={overview} onRefresh={onRefresh} />
    <section className="jigsaw-overview-layers" aria-labelledby="jigsaw-connected-layers">
      <h2 id="jigsaw-connected-layers">Your Connected Layers</h2>
      <div className="jigsaw-overview-grid">
        {OVERVIEW_LAYERS.map((item, index) => {
          const connected = isOverviewLayerConnected(overview, item.key);
          const Icon = ICONS[item.key];
          const status = connected ? 'Connected' : 'Not Connected';
          const action = connected ? 'Manage' : 'Connect';
          return <article key={item.key} id={`layer-${item.key}`} className={`jigsaw-overview-tile ${connected ? 'connected' : 'disconnected'}`} style={{ '--tile-delay': `${index * .05}s` } as CSSProperties}>
            <div className="jigsaw-overview-tile-top">
              <span className="jigsaw-overview-icon"><Icon size={22} aria-hidden="true" /></span>
              <span className="jigsaw-overview-status"><i aria-hidden="true" />{status}</span>
            </div>
            <div className="jigsaw-overview-tile-copy">
              <span className="jigsaw-overview-number">{String(item.number).padStart(2, '0')}</span>
              <h3>{item.name}</h3>
              <p>{item.description}</p>
            </div>
            <Link className="jigsaw-overview-button" href={item.href} aria-label={`${action} ${item.name}`}>{action}</Link>
          </article>;
        })}
        <article className="jigsaw-overview-tile workflow" style={{ '--tile-delay': '.55s' } as CSSProperties}>
          <div className="jigsaw-overview-tile-top">
            <span className="jigsaw-overview-icon"><Zap size={22} aria-hidden="true" /></span>
            <span className="jigsaw-overview-status"><i aria-hidden="true" />Your Workflow</span>
          </div>
          <div className="jigsaw-overview-tile-copy">
            <span className="jigsaw-overview-number">CONNECT THE DOTS</span>
            <h3>Automations</h3>
            <p>{JIGSAW_AUTOMATIONS}</p>
          </div>
          <Link className="jigsaw-overview-button" href={`${ROOT}/automations`}>Open</Link>
        </article>
      </div>
    </section>
  </div>;
}
