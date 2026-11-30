'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell, MessageCircle, RefreshCw, Users, Zap } from 'lucide-react';
import { jigsaw, type Overview } from '@/services/jigsaw-service';

const ROOT = '/dashboard/ai-jigsaw';
const METRICS = {
  voip: [
    { key: 'contacts', label: 'ATS Contacts', icon: Users, href: `${ROOT}/workspace/contacts` },
    { key: 'messages', label: 'Messages', icon: MessageCircle, href: `${ROOT}/workspace/messages` },
  ],
  sales: [
    { key: 'unread_alerts', label: 'Unread Alerts', icon: Bell, href: `${ROOT}/workspace/alerts` },
    { key: 'pending_actions', label: 'Awaiting Review', icon: Zap, href: `${ROOT}/automations` },
  ],
} as const;

/** The overview counters now live with their business phone and sales actions. */
export function JigsawSectionMetrics({ section }: { section: keyof typeof METRICS }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    jigsaw<Overview>('overview/').then(result => { if (active) setData(result); })
      .catch(failure => { if (active) setError(failure.message || 'Unable to load these totals.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision]);
  return <section className="jigsaw-section-metrics" aria-label={section === 'voip' ? 'Business Line Totals' : 'Sales Alerts And Reviews'} aria-busy={loading}>
    <div className="jigsaw-metric-pair">
      {METRICS[section].map(({ key, label, icon: Icon, href }) => <Link href={href} className="jigsaw-card jigsaw-stat" key={key}>
        <div><span className="jigsaw-stat-label">{label}</span><strong>{loading || error ? '—' : (data?.metrics?.[key] ?? 0).toLocaleString()}</strong></div>
        <span className="jigsaw-icon"><Icon size={18} /></span>
      </Link>)}
    </div>
    <div className="jigsaw-metric-refresh">
      {error && <span role="alert">{error}</span>}
      <button className="jigsaw-link" disabled={loading} onClick={refresh}><RefreshCw size={14} aria-hidden="true" /> {loading ? 'Loading Totals…' : 'Refresh Totals'}</button>
    </div>
  </section>;
}
