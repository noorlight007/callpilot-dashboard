'use client';

import { useState } from 'react';
import { Play } from 'lucide-react';
import { results, type JsonRecord } from '@/services/jigsaw-service';
import { cleanup } from '@/services/jigsaw-additions-service';
import { date, Empty, Field, label, Notice, Panel, Refresh, ResourceState, Search, Status, useAdditionResource } from './additions-ui';

const BASE = 'candidate-cleanup/duplicates/';
export function DuplicateCleanup() {
  const dashboard = useAdditionResource<JsonRecord>(`${BASE}dashboard/`, {}, true);
  const [tab, setTab] = useState('strong'), [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  const active = ['queued', 'running'].includes(dashboard.data.latest_run?.status);
  const start = async () => {
    setBusy(true); setFailure('');
    try { await cleanup('duplicates/runs/', 'POST', { mode: dashboard.data.bootstrap_completed ? 'incremental' : 'bootstrap' }); dashboard.reload(); }
    catch (error) { setFailure((error as Error).message); }
    finally { setBusy(false); }
  };
  return <div className="jigsaw-stack"><Panel title="Duplicate Candidates, Companies & Contacts" subtitle="One initial metadata scan, then checks of new and edited records." action={<Refresh onClick={dashboard.reload} />}><ResourceState {...dashboard} />{!dashboard.loading && !dashboard.error && <div className="jigsaw-card-pad jigsaw-form">
    <DuplicateCapability capability={dashboard.data.capability || {}} />
    <div className="jigsaw-additions-metrics">{[['Records Checked', 'records'], ['Strong Matches', 'strong_matches'], ['Weaker Matches', 'weak_matches'], ['Completed Merges', 'merged']].map(([name, key]) => <div className="jigsaw-card jigsaw-stat" key={key}><div><span className="jigsaw-stat-label">{name}</span><strong>{dashboard.data.counts?.[key] ?? 0}</strong></div></div>)}</div>
    <div className="jigsaw-inline"><button type="button" className="jigsaw-btn jigsaw-btn-primary" disabled={busy || active} onClick={start}><Play size={15} />{dashboard.data.bootstrap_completed ? 'Check New & Edited Records' : 'Start One-Time Record Scan'}</button>{dashboard.data.latest_run && <Status value={dashboard.data.latest_run.status} />}</div>
    <p className="jigsaw-small">Last metadata check: {date(dashboard.data.last_polled_at)}. Strong matches need no individual approval. Weaker matches are listed for inspection. Merge logs distinguish completed merges from unavailable or unconfirmed operations.</p>
    {failure && <Notice error>{failure}</Notice>}
    <nav className="jigsaw-additions-tabs" aria-label="Duplicate cleanup sections">{[['strong', 'Strong Matches'], ['weak', 'Weaker Matches'], ['logs', 'Merge Log'], ['runs', 'Scan Progress']].map(([key, name]) => <button type="button" key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{name}</button>)}</nav>
  </div>}</Panel>{!dashboard.loading && !dashboard.error && (tab === 'runs' ? <DuplicateRuns active={active} /> : <DuplicateRecords key={tab} tab={tab} />)}</div>;
}

export function DuplicateCapability({ capability }: { capability: JsonRecord }) {
  if (['candidates', 'companies', 'contacts'].every(key => capability[key] === true)) return <Notice>Native merging is available. Strong matches merge automatically without per-record approval or notifications.</Notice>;
  return <Notice>JobAdder native merge API unavailable. Duplicate detection and master selection are available. No remote records have been merged by this module. {capability.detail}</Notice>;
}

function DuplicateRecords({ tab }: { tab: string }) {
  const [resource, setResource] = useState(''), [query, setQuery] = useState(''), [offset, setOffset] = useState(0);
  const params = new URLSearchParams({ offset: String(offset) });
  if (resource) params.set('resource', resource);
  if (query.trim()) params.set('search', query.trim());
  if (tab !== 'logs') params.set('strength', tab);
  const records = useAdditionResource<JsonRecord>(`${BASE}${tab === 'logs' ? 'merges' : 'matches'}/?${params}`, { results: [] }, true);
  const rows = results<JsonRecord>(records.data);
  return <Panel title={tab === 'logs' ? 'Merge Audit Log' : tab === 'weak' ? 'Weaker Matches · Listed Only' : 'Strong Duplicate Matches'} subtitle={tab === 'logs' ? 'Records, master, match reason, date and confirmed provider outcome.' : 'The master is selected using recent activity, placements and jobs.'} action={<Refresh onClick={records.reload} />}>
    <div className="jigsaw-card-pad jigsaw-form-grid"><Field label="Record Type"><select className="jigsaw-input" value={resource} onChange={event => { setResource(event.target.value); setOffset(0); }}><option value="">All Types</option>{['candidates', 'companies', 'contacts'].map(value => <option key={value} value={value}>{label(value)}</option>)}</select></Field><Field label="Search"><Search value={query} onChange={value => { setQuery(value); setOffset(0); }} placeholder="Search record ID, name or match reason" /></Field></div>
    <ResourceState {...records} />{!records.loading && !records.error && (rows.length ? <div className="jigsaw-table-wrap"><table className="jigsaw-table"><thead><tr><th>Type</th><th>Master</th><th>Other Records</th><th>Match Reason</th><th>Outcome</th><th>Date</th></tr></thead><tbody>{rows.map(row => <tr key={row.uid}><td>{label(row.resource)}</td><td><strong>{row.master_id}</strong>{row.records?.filter((record: JsonRecord) => String(record.id) === String(row.master_id)).map((record: JsonRecord) => <p className="jigsaw-small" key={record.id}>{record.name}</p>)}</td><td>{row.source_ids?.join(', ') || '—'}</td><td>{row.reason}</td><td><Status value={row.status} />{row.error_code && <p className="jigsaw-small">{label(row.error_code)}</p>}</td><td>{date(row.completed_at || row.updated_at || row.created_at)}</td></tr>)}</tbody></table></div> : <Empty>No {tab === 'logs' ? 'merge log entries' : 'matches'} for these filters.</Empty>)}
    <div className="jigsaw-card-pad jigsaw-inline"><button type="button" className="jigsaw-btn" disabled={!offset || records.loading} onClick={() => setOffset(Math.max(0, offset - 100))}>Previous</button><span className="jigsaw-small">{records.data.count ?? 0} total</span><button type="button" className="jigsaw-btn" disabled={records.data.next_offset == null || records.loading} onClick={() => setOffset(records.data.next_offset)}>Next</button></div>
  </Panel>;
}

function DuplicateRuns({ active }: { active: boolean }) {
  const runs = useAdditionResource<JsonRecord>(`${BASE}runs/`, { results: [] }, active);
  return <Panel title="Duplicate Scan Progress" subtitle="Background workers resume page by page; subsequent scans use change timestamps."><ResourceState {...runs} />{!runs.loading && !runs.error && (results<JsonRecord>(runs.data).length ? <div className="jigsaw-table-wrap"><table className="jigsaw-table"><thead><tr><th>Started</th><th>Mode</th><th>Type</th><th>Status</th><th>Checked</th><th>Details</th></tr></thead><tbody>{results<JsonRecord>(runs.data).map(row => <tr key={row.uid}><td>{date(row.created_at)}</td><td>{label(row.mode)}</td><td>{label(row.resource)}</td><td><Status value={row.status} /></td><td>{row.counts?.records_checked ?? 0}</td><td>{row.errors?.map((error: JsonRecord) => label(error.code)).join('; ') || '—'}</td></tr>)}</tbody></table></div> : <Empty>Start the one-time record scan to load existing records.</Empty>)}</Panel>;
}
