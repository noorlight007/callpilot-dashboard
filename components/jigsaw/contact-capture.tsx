'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { jigsaw, type JsonRecord } from '@/services/jigsaw-service';
import { date, Empty, Field, label, Notice, Panel, Refresh, ResourceState, useAdditionResource } from './additions-ui';

const BASE = 'contact-capture/';
const METRICS = [
  ['emails_processed', 'Emails Processed', ''], ['new_clients', 'New Clients Added', 'client_created'],
  ['new_sites', 'New Sites Added', 'site_created'], ['new_contacts', 'New Contacts Added', 'contact_created'],
  ['contacts_updated', 'Existing Contacts Updated', 'contact_updated'], ['mobiles_added', 'Mobile Numbers Added', 'mobile_added'],
  ['duplicates_prevented', 'Duplicates Prevented', 'duplicate_prevented'],
];

export function ContactCapture() {
  const [period, setPeriod] = useState('all'), [action, setAction] = useState(''), [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [feedback, setFeedback] = useState('');
  const counters = useAdditionResource<JsonRecord>(`${BASE}dashboard/?period=${period}`, {});
  const status = useAdditionResource<JsonRecord>(`${BASE}status/`, {});
  const audit = useAdditionResource<JsonRecord>(`${BASE}audit/?period=${period}&action=${action}&limit=50&offset=${offset}`, { items: [] });
  const failed = useAdditionResource<JsonRecord>(`${BASE}emails/?status=dead&limit=100`, { items: [] });
  const refresh = () => { counters.reload(); status.reload(); audit.reload(); failed.reload(); };
  useEffect(() => {
    const timer = window.setInterval(() => { counters.reload(); status.reload(); audit.reload(); failed.reload(); }, 30000);
    return () => window.clearInterval(timer);
  }, [counters.reload, status.reload, audit.reload, failed.reload]);
  const run = async () => {
    setBusy(true); setFailure(''); setFeedback('');
    try { const result = await jigsaw<JsonRecord>(`${BASE}run/`, 'POST', {}); setFeedback(result.started ? 'Capture queued. Progress will update automatically.' : 'Capture is already running.'); refresh(); }
    catch (error) { setFailure((error as Error).message); } finally { setBusy(false); }
  };
  return <div className="jigsaw-stack">
    <Panel title="Contact Capture" subtitle="Read historical and new email, then enrich client records in JobAdder." action={<Refresh onClick={refresh} />}>
      <div className="jigsaw-card-pad jigsaw-form">
        <Notice>{counters.data.dry_run === false ? 'Live capture fills empty JobAdder fields and preserves existing details.' : 'Dry run: proposed changes are audited without writing to JobAdder. Alerts only mode also keeps capture in dry run.'}</Notice>
        <div className="jigsaw-inline"><select aria-label="Contact capture reporting period" className="jigsaw-input" value={period} onChange={event => { setPeriod(event.target.value); setOffset(0); }}>{[['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['all', 'All Time']].map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select><button className="jigsaw-btn jigsaw-btn-primary" disabled={busy || !status.data.enabled || status.data.running} onClick={run}>{status.data.running ? 'Capture Running' : 'Run Now'}</button></div>
        {failure && <Notice error>{failure}</Notice>}{feedback && <Notice>{feedback}</Notice>}
      </div><ResourceState {...counters} />{!counters.loading && !counters.error && <div className="jigsaw-card-pad jigsaw-additions-metrics">{METRICS.map(([key, name, filter]) => <button type="button" className="jigsaw-card jigsaw-stat" key={key} onClick={() => { setAction(filter); setOffset(0); document.getElementById('capture-audit')?.scrollIntoView({ behavior: 'smooth' }); }}><div><span className="jigsaw-stat-label">{name}</span><strong>{Number(counters.data[key] || 0).toLocaleString()}</strong></div></button>)}</div>}
    </Panel>
    <div className="jigsaw-grid-two"><Panel title="Mailbox Scan"><ResourceState {...status} /><div className="jigsaw-card-pad jigsaw-form">{(status.data.mailboxes || []).map((mailbox: JsonRecord) => <div key={mailbox.mailbox}><strong>{mailbox.mailbox}</strong><p className="jigsaw-small">{mailbox.error || (mailbox.historical_scan_complete ? 'History complete · watching for new email' : `${mailbox.folders_complete} of ${mailbox.folders} folders complete`)} · {mailbox.messages_seen} emails read</p><progress aria-label={`History progress for ${mailbox.mailbox}`} value={mailbox.folders_complete} max={Math.max(1, mailbox.folders)} style={{ width: '100%' }} /></div>)}{!status.data.mailboxes?.length && <p className="jigsaw-small">Connect Microsoft 365 and select the business mailboxes to scan.</p>}<Link className="jigsaw-link" href="/dashboard/ai-jigsaw/microsoft365">Microsoft 365 settings →</Link></div></Panel>
    <Panel title="Queue & JobAdder"><div className="jigsaw-card-pad jigsaw-form"><p className="jigsaw-small">Capture: {status.data.enabled ? 'Enabled' : 'Disabled'} · JobAdder copy: {status.data.index_ready ? 'Ready' : label(status.data.index_phase || 'Waiting for first run')}</p><p className="jigsaw-small">Clients / Sites / Contacts: {status.data.index_counts?.clients || 0} / {status.data.index_counts?.sites || 0} / {status.data.index_counts?.contacts || 0}</p><p className="jigsaw-small">Waiting: {status.data.queue?.pending || 0} · Failed: {status.data.queue?.dead || 0} · Email sweeps remaining: {status.data.jobadder_contacts_waiting_email_sweep || 0}</p><p className="jigsaw-small">Last run: {date(status.data.last_run_at)}</p>{status.data.jobadder_paused_until && <Notice>Rate limited until {date(status.data.jobadder_paused_until)}. Capture resumes automatically.</Notice>}{status.data.last_run?.error && <Notice error>{status.data.last_run.error}</Notice>}<Link className="jigsaw-link" href="/dashboard/connect-ats">JobAdder connection →</Link></div></Panel></div>
    <div id="capture-audit"><Panel title="Audit Trail" subtitle="Reporting periods use UK business time." action={<select aria-label="Audit activity" className="jigsaw-input" value={action} onChange={event => { setAction(event.target.value); setOffset(0); }}><option value="">All Activity</option>{METRICS.filter(row => row[2]).map(([, name, value]) => <option key={value} value={value}>{name}</option>)}<option value="conflict_noted">Different Number Seen</option><option value="person_skipped">Skipped</option></select>}><ResourceState {...audit} />{!audit.loading && !audit.error && (audit.data.items?.length ? <div className="jigsaw-table-wrap"><table className="jigsaw-table"><thead><tr><th>When</th><th>Activity</th><th>Detail</th><th>Mailbox</th></tr></thead><tbody>{audit.data.items.map((row: JsonRecord) => <tr key={row.id}><td>{date(row.created_at)}</td><td>{label(row.action)}{row.dry_run && <span className="jigsaw-badge amber">Dry Run</span>}</td><td>{row.summary}<details><summary>Details</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: 500 }}>{JSON.stringify(row.details, null, 2)}</pre></details></td><td>{row.mailbox}</td></tr>)}</tbody></table></div> : <Empty>No capture activity for this period.</Empty>)}<div className="jigsaw-card-pad jigsaw-inline"><button className="jigsaw-btn" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 50))}>Previous</button><span className="jigsaw-small">{audit.data.total || 0} events</span><button className="jigsaw-btn" disabled={offset + 50 >= (audit.data.total || 0)} onClick={() => setOffset(value => value + 50)}>Next</button></div></Panel></div>
    <Panel title="Failed Emails" subtitle="Failed email text is retained for a retry; processed email text is removed."><ResourceState {...failed} />{!failed.loading && !failed.error && (failed.data.items?.length ? failed.data.items.map((row: JsonRecord) => <FailedEmail key={row.id} row={row} onSaved={refresh} />) : <Empty>No failed emails.</Empty>)}</Panel>
    <CaptureSettings onSaved={refresh} />
  </div>;
}

function FailedEmail({ row, onSaved }: { row: JsonRecord; onSaved: () => void }) {
  const [reviewed, setReviewed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const uncertain = String(row.last_error || '').includes('Uncertain JobAdder write');
  const retry = async () => { setBusy(true); setError(''); try { await jigsaw(`${BASE}emails/${row.id}/retry/`, 'POST', { reviewed_in_jobadder: reviewed }); onSaved(); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); } };
  return <div className="jigsaw-card-pad jigsaw-form"><h3>{row.subject || 'No subject'}</h3><p className="jigsaw-small">{row.from_addr} · {row.mailbox} · {row.attempts} attempts</p><p className="jigsaw-small">{row.last_error}</p>{uncertain && <label className="jigsaw-inline jigsaw-small"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I checked whether this write was applied in JobAdder.</label>}{error && <Notice error>{error}</Notice>}<div><button className="jigsaw-btn" disabled={busy || (uncertain && !reviewed)} onClick={retry}>Retry Email</button></div></div>;
}

function CaptureSettings({ onSaved }: { onSaved: () => void }) {
  const settings = useAdditionResource<JsonRecord>(`${BASE}settings/`, {});
  const [draft, setDraft] = useState<JsonRecord>({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), [feedback, setFeedback] = useState('');
  useEffect(() => { setDraft({ ...settings.data, dry_run: settings.data.configured_dry_run !== false }); }, [settings.data]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setFeedback('');
    const keys = ['enabled', 'dry_run', 'mailboxes', 'own_domains', 'own_phones', 'exclude_domains', 'history_start', 'no_address_site_policy', 'note_on_conflict', 'allow_domain_company_name', 'ai_mode'];
    try { await jigsaw(`${BASE}settings/`, 'PUT', Object.fromEntries(keys.map(key => [key, draft[key]]))); setFeedback('Contact Capture settings saved.'); settings.reload(); onSaved(); }
    catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  };
  return <Panel title="Contact Capture Settings" subtitle="A business owner or administrator can change these settings."><ResourceState {...settings} />{!settings.loading && !settings.error && <form className="jigsaw-card-pad jigsaw-form" onSubmit={save}>
    {[['enabled', 'Capture contacts automatically'], ['dry_run', 'Dry run (record proposed changes only)'], ['note_on_conflict', 'Add a JobAdder note when a different number is found'], ['allow_domain_company_name', 'Allow a new company name derived from its email domain']].map(([key, name]) => <label className="jigsaw-inline jigsaw-small" key={key}><input type="checkbox" checked={!!draft[key]} onChange={event => setDraft(previous => ({ ...previous, [key]: event.target.checked }))} />{name}</label>)}
    <Field label="Mailboxes" hint="Leave empty to scan every mailbox selected in this business’s Microsoft 365 connection."><div className="jigsaw-form">{(settings.data.available_mailboxes || []).map((mailbox: string) => <label className="jigsaw-inline jigsaw-small" key={mailbox}><input type="checkbox" checked={(draft.mailboxes || []).includes(mailbox)} onChange={event => setDraft(previous => ({ ...previous, mailboxes: event.target.checked ? [...(previous.mailboxes || []), mailbox] : (previous.mailboxes || []).filter((value: string) => value !== mailbox) }))} />{mailbox}</label>)}</div></Field>
    <div className="jigsaw-form-grid">{[['own_domains', 'Own Email Domains'], ['own_phones', 'Own Phone Numbers'], ['exclude_domains', 'Excluded Supplier Domains']].map(([key, name]) => <Field key={key} label={name} hint="Comma separated."><input className="jigsaw-input" value={Array.isArray(draft[key]) ? draft[key].join(', ') : draft[key] || ''} onChange={event => setDraft(previous => ({ ...previous, [key]: event.target.value }))} /></Field>)}<Field label="History Start" hint="Leave blank to scan the whole email history."><input type="date" className="jigsaw-input" value={draft.history_start || ''} onChange={event => setDraft(previous => ({ ...previous, history_start: event.target.value }))} /></Field><Field label="AI Extraction"><select className="jigsaw-input" value={draft.ai_mode || 'gaps'} onChange={event => setDraft(previous => ({ ...previous, ai_mode: event.target.value }))}><option value="off">Off</option><option value="gaps">Fill Gaps</option><option value="always">Always</option></select></Field><Field label="Unknown Site"><select className="jigsaw-input" value={draft.no_address_site_policy || 'create_new'} onChange={event => setDraft(previous => ({ ...previous, no_address_site_policy: event.target.value }))}><option value="create_new">Create New Site</option><option value="head_office">Use Head Office</option></select></Field></div>
    {error && <Notice error>{error}</Notice>}{feedback && <Notice>{feedback}</Notice>}<div><button className="jigsaw-btn jigsaw-btn-primary" disabled={busy} type="submit">Save Capture Settings</button></div>
  </form>}</Panel>;
}
