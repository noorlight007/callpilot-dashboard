'use client';

import {useEffect, useState} from 'react';
import {sales} from '@/services/jigsaw-additions-service';
import {jigsaw, type JsonRecord} from '@/services/jigsaw-service';
import {Notice, Refresh, date, label, useAdditionResource} from './additions-ui';

const names: Record<string,string> = {jobadder:'JobAdder',sell2wales:'Sell2Wales',web_research:'AI Web Research',companies_house:'Companies House',etendersni:'eTendersNI'};
const states: Record<string,string> = {completed:'Completed',paging:'Reading more pages',failed:'Needs attention',managed_by_lead_workflow:'Managed in JobAdder Leads',research_disabled:'AI research disabled',research_unavailable:'AI research unavailable',research_available_not_verified:'Research / manual import only',manual_access_required:'Portal account / manual import required',public_research_and_import:'Research / manual import only',research_and_import:'Research / manual import only'};

export function SourceStatusList({statuses}:{statuses:JsonRecord}) {
  if (!Object.keys(statuses).length) return <p className="jigsaw-small">No source results yet. Save your settings, then run Sync / Retry Sources.</p>;
  return <div className="jigsaw-form" aria-label="Sales source health">{Object.entries(statuses).map(([key,raw])=>{
    const row = raw as JsonRecord;
    return <article key={key} className="jigsaw-form" style={{borderTop:'1px solid #eaecf0',paddingTop:12}}>
      <div className="jigsaw-inline"><strong>{names[key] || label(key)}</strong><span className={`jigsaw-badge ${row.status==='failed'?'red':row.status==='completed'||row.status==='ready'?'green':''}`}>{states[row.status] || label(row.status)}</span></div>
      {row.imported!=null&&<p className="jigsaw-small">{row.imported} matching records processed{row.fetched!=null?` · ${row.fetched} source records checked`:''}</p>}
      {row.detail&&<p className="jigsaw-small">{row.detail}</p>}
      {row.stored_client_contacts!=null&&<p className="jigsaw-small">{row.stored_client_contacts} stored client contacts · {row.skipped || 0} skipped</p>}{row.skip_reasons&&Object.entries(row.skip_reasons).map(([reason,count])=><p className="jigsaw-small" key={reason}>{label(reason)}: {String(count)}</p>)}{row.checked_at&&<p className="jigsaw-small">Last checked: {date(row.checked_at)}</p>}
      {row.code&&<p className="jigsaw-small">{label(row.code)}{row.http_status?` · HTTP ${row.http_status}`:''}</p>}
      {row.failed_notice_types?.length>0&&<p className="jigsaw-small">Notice types still unavailable: {row.failed_notice_types.join(', ')}. Successful types are retained.</p>}{row.retry_at&&<p className="jigsaw-small">Automatic retry: {date(row.retry_at)}</p>}
      {row.status==='failed'&&!row.retryable&&<p className="jigsaw-small">Correct access/settings, then press Sync / Retry Sources.</p>}
      {row.providers&&Object.entries(row.providers).map(([provider,value])=>{const error=value as JsonRecord;return <p key={provider} className="jigsaw-small"><strong>{label(provider)}:</strong> {error.detail} · {label(error.code)}{error.http_status?` · HTTP ${error.http_status}`:''}</p>;})}
    </article>;
  })}</div>;
}

export function SalesSourceHealth() {
  const [poll,setPoll]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const resource=useAdditionResource<JsonRecord>('sales/settings/',{},poll);
  const settings=resource.data.settings || {};
  useEffect(()=>{if(resource.data.source_sync_running)setPoll(true);},[resource.data.source_sync_running]);
  useEffect(()=>{if(!poll)return;const timer=window.setTimeout(()=>setPoll(false),120000);return()=>window.clearTimeout(timer);},[poll]);
  async function retry(){setBusy(true);setError('');setMessage('');try{await sales('sources/sync/','POST');setPoll(true);setMessage('Source sync queued. Each source continues independently; no sales messages are sent.');resource.reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function refreshContacts(){setBusy(true);setError('');try{await jigsaw('contacts/sync/','POST',{});setMessage('JobAdder contact refresh queued. Wait for completion in Contacts, then run Sync / Retry Sources again.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <div className="jigsaw-form"><h3>Source health</h3><p className="jigsaw-small">Zero matches can be a successful search. Research coverage labels do not confirm a direct portal connection. Counts describe processed matches, not guaranteed new unique clients.</p><div className="jigsaw-inline"><button className="jigsaw-btn" disabled={busy||!!resource.data.source_sync_running||!settings.source_sync_enabled} onClick={retry}>{resource.data.source_sync_running?'Source sync running…':'Sync / Retry Sources'}</button><Refresh onClick={resource.reload}/><button className="jigsaw-btn" disabled={busy} onClick={refreshContacts}>Refresh JobAdder Contacts</button></div>{!settings.source_sync_enabled&&<p className="jigsaw-small">Enable Scheduled Prospect Source Sync in Sales Settings and save first.</p>}{error&&<Notice error>{error}</Notice>}{resource.error&&<Notice error>{resource.error}</Notice>}{message&&<Notice>{message}</Notice>}{resource.data.source_code_revision&&settings.source_status?.web_research?.status==='failed'&&settings.source_status.web_research.adapter_revision!==resource.data.source_code_revision&&<p className="jigsaw-small">This saved AI result predates the current source adapter. Restart the Celery workers after deployment, then retry sources.</p>}{settings.source_status?.web_research?.providers?.openai?.code==='provider_timeout'&&<p className="jigsaw-small">OpenAI research timed out. Your API key was not rejected. After deploying the extended research timeout, restart the Celery worker and retry; Claude is an optional fallback.</p>}<SourceStatusList statuses={settings.source_status || {}}/></div>;
}
