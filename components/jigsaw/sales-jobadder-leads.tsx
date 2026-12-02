'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarDays, Check, ExternalLink, Sparkles } from 'lucide-react';
import { results, type JsonRecord } from '@/services/jigsaw-service';
import { publicSource } from '@/services/jigsaw-additions-service';
import { ACTIVE_LEAD_RUNS, leadCount, leadRun, leadRunSummary, leadSettingsPayload, opportunityScore, salesLeads } from '@/services/sales-leads-service';
import { date, Empty, Field, label, Notice, Panel, Refresh, ResourceState, Status, useAdditionResource } from './additions-ui';
import './sales-jobadder-leads.css';

const BASE = 'sales/leads/';
const ROOT = '/dashboard/ai-jigsaw/sales';

export function SalesJobAdderLeads({ onSelect }: { onSelect?: (uid: string) => void }) {
  const setup = useAdditionResource<JsonRecord>(`${BASE}settings/`, {});
  const [selected, setSelected] = useState(''), [active, setActive] = useState(false);
  const runs = useAdditionResource<JsonRecord>(`${BASE}runs/`, { results: [] }, active);
  const [count, setCount] = useState(20), [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [feedback, setFeedback] = useState('');
  const requestKey = useRef('');
  const recent = results<JsonRecord>(runs.data);
  const readiness = setup.data.readiness || {};
  useEffect(() => {
    if (!selected) {
      const latest = recent[0] || setup.data.latest_run;
      if (latest?.uid) { setSelected(latest.uid); setActive(ACTIVE_LEAD_RUNS.has(latest.status)); }
    }
  }, [recent[0]?.uid, setup.data.latest_run?.uid, selected]);
  const generate = async () => {
    setBusy(true); setFailure(''); setFeedback('');
    try {
      const requestedCount = leadCount(count);
      requestKey.current ||= globalThis.crypto?.randomUUID?.() || `dashboard-leads-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const next = leadRun(await salesLeads('runs/', 'POST', { count: requestedCount, idempotency_key: requestKey.current }));
      if (!next.uid) throw new Error('The server did not confirm this search. Try again to check the same request.');
      requestKey.current = ''; setSelected(next.uid); setActive(ACTIVE_LEAD_RUNS.has(next.status));
      setFeedback('Your search has been queued. You can leave this page and return to see the results.'); runs.reload();
    } catch (error) { setFailure((error as Error).message); }
    finally { setBusy(false); }
  };
  const unavailable = readiness.ready === false || readiness.can_generate === false || readiness.jobadder_connected === false || readiness.ai_connected === false;
  return <div className="jigsaw-stack sales-lead-workspace">
    <Panel title="Qualified JobAdder Leads" subtitle="Find staffing opportunities, rank the evidence and add the best new clients to AI Sales Agent." action={<Refresh onClick={() => { setup.reload(); runs.reload(); }} />}>
      <div className="jigsaw-card-pad jigsaw-form">
        <div className="sales-lead-workflow" aria-label="Lead generation workflow">{['Search JobAdder contacts', 'Check live placements', 'AI qualification & ranking', 'Import unique clients'].map((name, index) => <span key={name}><b>{index + 1}</b>{name}{index < 3 && <ArrowRight size={14} aria-hidden="true" />}</span>)}</div>
        <p className="jigsaw-small">Contacts with a mobile number come first; office numbers are used when a mobile is unavailable. Companies marked Active Client remain eligible unless they have a live placement. Previously processed companies and contacts are skipped.</p>
        <ResourceState {...setup} />
        {!setup.loading && !setup.error && <>
          {unavailable && <Notice error>{readiness.detail || 'Connect JobAdder and an AI provider before generating leads.'} <Link className="jigsaw-link" href={`${ROOT}/connections`}>Open API Connections →</Link></Notice>}
          <div className="sales-lead-generate"><Field label="Clients To Find"><input className="jigsaw-input" type="number" min={1} max={100} value={count} onChange={event => { setCount(Number(event.target.value)); requestKey.current = ''; }} /></Field><button type="button" className="jigsaw-btn jigsaw-btn-primary" disabled={busy || active || unavailable} onClick={generate}><Sparkles size={16} />{busy ? 'Starting Search…' : `Generate ${count || 20} Clients`}</button></div>
          <p className="jigsaw-small">The search continues through available records, then selects the highest-scoring qualified clients. Imported leads appear here and in Sales Navigator. Calls and emails follow their existing settings.</p>
        </>}
        {failure && <Notice error>{failure}</Notice>}{feedback && <Notice>{feedback}</Notice>}
      </div>
    </Panel>
    {selected && <SalesLeadRun key={selected} uid={selected} onSelect={onSelect} onActivity={setActive} onFinished={runs.reload} />}
    <div className="jigsaw-grid-two sales-lead-columns"><SalesLeadSchedule resource={setup} /><Panel title="Recent Lead Searches" subtitle="Open a run to see its actual progress and imported clients." action={<Refresh onClick={runs.reload} />}><ResourceState {...runs} />{!runs.loading && !runs.error && (recent.length ? <div className="sales-lead-run-list">{recent.slice(0, 20).map(row => <button type="button" key={row.uid} className={`sales-lead-run-choice ${selected === row.uid ? 'selected' : ''}`} onClick={() => { setSelected(row.uid); setActive(ACTIVE_LEAD_RUNS.has(row.status)); }}><span><strong>{Number(row.counts?.imported || 0)} / {row.requested_count ?? row.count ?? 20} clients</strong><small>{date(row.created_at)} · {label(row.source || 'Manual')}</small></span><Status value={row.status} /></button>)}</div> : <Empty>No lead searches yet. Generate your first batch above.</Empty>)}</Panel></div>
  </div>;
}

function SalesLeadSchedule({ resource }: { resource: ReturnType<typeof useAdditionResource<JsonRecord>> }) {
  const [draft, setDraft] = useState<JsonRecord>({ enabled: false, daily_target: 20, run_time: '08:00', timezone: 'Europe/London', minimum_score: 60 });
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [feedback, setFeedback] = useState('');
  useEffect(() => { if (!resource.loading && !resource.error) setDraft(previous => ({ ...previous, ...(resource.data.settings || {}) })); }, [resource.data, resource.loading, resource.error]);
  const change = (key: string, value: unknown) => setDraft(previous => ({ ...previous, [key]: value }));
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setFailure(''); setFeedback('');
    try { await salesLeads('settings/', 'PATCH', leadSettingsPayload(draft)); setFeedback('Daily lead search settings saved.'); resource.reload(); }
    catch (error) { setFailure((error as Error).message); }
    finally { setBusy(false); }
  };
  return <Panel title="Daily Lead Search" subtitle="Automatically prepare a fresh batch for your sales team each day."><form className="jigsaw-card-pad jigsaw-form" onSubmit={save}>
    <label className="jigsaw-inline jigsaw-small"><input type="checkbox" checked={!!draft.enabled} disabled={resource.loading || busy} onChange={event => change('enabled', event.target.checked)} />Enable Daily JobAdder Lead Search</label>
    <div className="jigsaw-form-grid"><Field label="Qualified Clients Per Day"><input className="jigsaw-input" type="number" min={1} max={100} required value={draft.daily_target} onChange={event => change('daily_target', Number(event.target.value))} /></Field><Field label="Daily Start Time"><input className="jigsaw-input" type="time" required value={draft.run_time} onChange={event => change('run_time', event.target.value)} /></Field><Field label="Timezone"><input className="jigsaw-input" required value={draft.timezone} placeholder="Europe/London" onChange={event => change('timezone', event.target.value)} /></Field><Field label="Minimum AI Opportunity Score" hint="Only opportunities meeting this score can be selected."><input className="jigsaw-input" type="number" min={0} max={100} required value={draft.minimum_score} onChange={event => change('minimum_score', Number(event.target.value))} /></Field></div>
    <p className="jigsaw-small"><CalendarDays size={14} aria-hidden="true" /> Scheduling uses the chosen timezone, including daylight saving. If fewer qualified clients exist, the run reports the shortfall.</p>
    {failure && <Notice error>{failure}</Notice>}{feedback && <Notice>{feedback}</Notice>}<div><button type="submit" className="jigsaw-btn" disabled={busy || resource.loading || !!resource.error}><Check size={15} />{busy ? 'Saving…' : 'Save Daily Search'}</button></div>
  </form></Panel>;
}

function SalesLeadRun({ uid, onSelect, onActivity, onFinished }: { uid: string; onSelect?: (uid: string) => void; onActivity: (active: boolean) => void; onFinished: () => void }) {
  const [poll, setPoll] = useState(true);
  const runResource = useAdditionResource<JsonRecord>(`${BASE}runs/${encodeURIComponent(uid)}/`, {}, poll);
  const run = leadRun(runResource.data), active = ACTIVE_LEAD_RUNS.has(run.status);
  const lastStatus = useRef('');
  useEffect(() => {
    if (!run.status) return;
    onActivity(active); setPoll(active);
    if (lastStatus.current && ACTIVE_LEAD_RUNS.has(lastStatus.current) && !active) onFinished();
    lastStatus.current = run.status;
  }, [run.status, active, onActivity, onFinished]);
  return <Panel title="Lead Search Progress" subtitle={run.created_at ? `Started ${date(run.created_at)}` : 'Loading your search…'} action={<Refresh onClick={runResource.reload} />}><ResourceState {...runResource} />{!runResource.loading && !runResource.error && <><LeadRunProgress run={run} /><SalesGeneratedLeads rows={Array.isArray(run.leads) ? run.leads : []} active={active} onSelect={onSelect} /></>}</Panel>;
}

export function LeadRunProgress({ run }: { run: JsonRecord }) {
  const counts = run.counts || {}, active = ACTIVE_LEAD_RUNS.has(run.status);
  const notes = [run.detail, run.reason, ...(Array.isArray(run.errors) ? run.errors.map((error: unknown) => typeof error === 'string' ? error : (error as JsonRecord)?.detail || (error as JsonRecord)?.message || label((error as JsonRecord)?.code)) : [])].filter(Boolean);
  return <div className="jigsaw-card-pad jigsaw-form"><div className="jigsaw-inline justify-between"><strong>{leadRunSummary(run)}</strong><Status value={run.status} /></div>
    <div className="sales-lead-counts">{[['examined', 'Contacts Checked'], ['qualified', 'Qualified Clients'], ['imported', 'Imported'], ['duplicates', 'Duplicates Skipped'], ['live_placements_excluded', 'Live Placements Excluded']].map(([key, name]) => <div key={key}><strong>{Number(counts[key] || 0).toLocaleString()}</strong><span>{name}</span></div>)}</div>
    {active && <p className="jigsaw-small"><span className="jigsaw-spinner" /> {label(run.status)} · Background work continues when you leave this page.</p>}
    {notes.map((note, index) => <Notice key={index} error={['blocked', 'failed'].includes(run.status)}>{String(note)}</Notice>)}
  </div>;
}

export function SalesGeneratedLeads({ rows, active = false, onSelect }: { rows: JsonRecord[]; active?: boolean; onSelect?: (uid: string) => void }) {
  if (!rows.length) return <Empty>{active ? 'Qualified clients will appear here as the final selection is imported.' : 'No clients were imported in this run.'}</Empty>;
  return <div className="sales-lead-results">{rows.map((row, index) => {
    const company = row.company_name || (typeof row.company === 'string' ? row.company : row.company?.name) || 'Company';
    const score = opportunityScore(row.ai_opportunity_score ?? row.score), phone = row.mobile || row.phone || row.office;
    const source = publicSource(row.source_url), website = publicSource(row.website), linkedin = publicSource(row.linkedin_url || row.linkedin);
    return <article className="sales-generated-lead" key={row.prospect_uid || row.uid || `${company}-${index}`}><div className="jigsaw-inline justify-between"><div className="sales-lead-company"><span className="sales-lead-place">{index + 1}</span><div><h3>{company}</h3><p className="jigsaw-small">{row.contact_name || 'Contact not stated'}{row.title || row.job_title ? ` · ${row.title || row.job_title}` : ''}</p></div></div><span className="sales-lead-score" aria-label="AI opportunity score">{score === null ? 'Not scored' : <><strong>{score}</strong><small>/ 100</small></>}</span></div>
      <div className="sales-lead-contact">{phone && <span><strong>{row.mobile ? 'Mobile' : 'Telephone'}:</strong> {phone}</span>}{row.email && <span><strong>Email:</strong> <a className="jigsaw-link" href={`mailto:${encodeURIComponent(row.email)}`}>{row.email}</a></span>}</div>
      {(row.reason || row.reason_for_business || row.evidence) && <p className="sales-lead-reason">{row.reason || row.reason_for_business || row.evidence}</p>}
      {row.evidence && row.reason && row.evidence !== row.reason && <p className="jigsaw-small">{row.evidence}</p>}
      <div className="jigsaw-inline sales-lead-links">{source && <a className="jigsaw-link" href={source} target="_blank" rel="noopener noreferrer">Supporting Evidence <ExternalLink size={13} /></a>}{website && <a className="jigsaw-link" href={website} target="_blank" rel="noopener noreferrer">Website <ExternalLink size={13} /></a>}{linkedin && <a className="jigsaw-link" href={linkedin} target="_blank" rel="noopener noreferrer">LinkedIn <ExternalLink size={13} /></a>}{row.company_uid && onSelect ? <button type="button" className="jigsaw-link" onClick={() => onSelect(row.company_uid)}>Open Sales Client →</button> : <Link className="jigsaw-link" href={`${ROOT}/navigator`}>Open Sales Navigator →</Link>}</div>
    </article>;
  })}</div>;
}
