'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {sales, publicSource} from '@/services/jigsaw-additions-service';
import {type JsonRecord} from '@/services/jigsaw-service';
import {Panel, Field, Notice, ResourceState, Status, Refresh, date, label, useAdditionResource} from './additions-ui';

export function SalesUnipile({onConnectionChange}:{onConnectionChange?:()=>void}={}) {
  const [pollConnection,setPollConnection]=useState(false);
  const resource=useAdditionResource<JsonRecord>('sales/workflows/unipile/',{results:[]},pollConnection);
  const account=useAdditionResource<JsonRecord>('sales/workflows/linkedin-account/',{});
  const [prefs,setPrefs]=useState({unipile_auto_enabled:false,unipile_api:'classic'});
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  useEffect(()=>{if(account.data.data)setPrefs({unipile_auto_enabled:!!account.data.data.unipile_auto_enabled,unipile_api:account.data.data.unipile_api||'classic'});},[account.data]);
  useEffect(()=>{setPollConnection(!!resource.data.connection_attempt?.poll);},[resource.data.connection_attempt?.poll]);
  useEffect(()=>{if(typeof resource.data.connected==='boolean'){account.reload();onConnectionChange?.();}},[resource.data.connected,account.reload,onConnectionChange]);
  useEffect(()=>{
    const refresh=()=>{resource.reload();account.reload();};
    const visible=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);
    return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};
  },[resource.reload,account.reload]);
  async function run(action:string,values:JsonRecord={}) {
    if(busy)return;setBusy(true);setError('');setMessage('');
    try {
      const result=await sales<JsonRecord>('workflows/unipile/','POST',{action,...values});
      if(result.authorize_url){const url=new URL(result.authorize_url);if(url.protocol!=='https:'||!['account.unipile.com','auth.unipile.com'].includes(url.hostname))throw new Error('Unexpected sign-in address.');window.location.assign(url.href);return;}
      setMessage(result.status==='queued'?'Queued for background processing. Refresh for the result.':'Saved.');resource.reload();account.reload();
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function save(){if(busy)return;setBusy(true);setError('');try{await sales('workflows/linkedin-account/','POST',{...prefs,send_mode:'unipile'});account.reload();resource.reload();setMessage('Your automatic sending preferences were saved.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const plan=resource.data.plan||{};
  const attempt=resource.data.connection_attempt;
  const linkedName=resource.data.connected?resource.data.profile?.name||'Connected LinkedIn account':'Connect your LinkedIn account';
  return <>
    <Panel title="Automatic LinkedIn · Unipile" subtitle="Uses the existing qualified lead pool. Two InMails and up to 20 separate connection requests each UK working day." action={<Refresh onClick={()=>{resource.reload();account.reload();}}/>}>
      <div className="jigsaw-card-pad jigsaw-form">
        <ResourceState {...resource}/><div className="jigsaw-inline"><Status value={resource.data.connected?'connected':attempt?.poll?'connecting':'not_connected'}/><strong>{linkedName}</strong></div>
        {resource.data.connected&&publicSource(resource.data.profile?.profile_url)&&<a className="jigsaw-link" href={publicSource(resource.data.profile.profile_url)} target="_blank" rel="noreferrer">View connected LinkedIn profile →</a>}
        {attempt&&<Notice error={['failed','expired'].includes(attempt.status)}>{attempt.message}{attempt.error_code&&<p className="jigsaw-small">Connection error: {attempt.error_code}</p>}{attempt.can_retry&&<button className="jigsaw-btn" disabled={busy} onClick={()=>run('retry-connection')}>Retry Account Verification</button>}</Notice>}
        <p className="jigsaw-small">Random times between 09:00 and 17:00 UK time, at least one hour between InMails. Weekends and bank holidays in England/Wales, Scotland and Northern Ireland are excluded.</p>
        {!resource.data.provider_configured&&<Notice>Ask a business administrator to save the Unipile v1 DSN, API key and webhook secret in Workflow Setup first.</Notice>}
        <div className="jigsaw-inline"><button className="jigsaw-btn jigsaw-btn-primary" disabled={busy||!resource.data.provider_configured} onClick={()=>run('connect')}>{resource.data.connected?'Reconnect Through Unipile':'Connect Through Unipile'}</button>{resource.data.connected&&<button className="jigsaw-link" disabled={busy} onClick={()=>run('disconnect')}>Disconnect &amp; Stop Automatic Sends</button>}</div>
        {resource.data.connected&&<><Field label="Connected LinkedIn Product"><select className="jigsaw-input" value={prefs.unipile_api} onChange={e=>setPrefs({...prefs,unipile_api:e.target.value})}><option value="classic">LinkedIn / Premium</option><option value="sales_navigator">Sales Navigator</option><option value="recruiter">Recruiter</option></select></Field><label className="jigsaw-small"><input type="checkbox" checked={prefs.unipile_auto_enabled} onChange={e=>setPrefs({...prefs,unipile_auto_enabled:e.target.checked})}/> Enable automatic sending for my connected account</label><button className="jigsaw-btn" disabled={busy} onClick={save}>Save Automatic Sending Preferences</button></>}
        <p className="jigsaw-small">Dry Run and the business Live setting still apply. Connecting an account does not enable automatic sends by itself.</p>
        {resource.data.connections_paused_until&&<Notice error>Connection requests are paused until at least {date(resource.data.connections_paused_until)}. Reason: {resource.data.pause_reason}. The next working-hours attempt checks whether LinkedIn allows sending again.</Notice>}
        <div className="sales-workflow-values"><span>InMails Planned<strong>{plan.inmails??0} / 2</strong></span><span>Connections Planned<strong>{plan.connections??0} / {resource.data.connection_daily_cap??20}</strong></span><span>Unique Leads Needed<strong>Up to 22</strong></span></div>
        {(plan.shortfall_inmails>0||plan.shortfall_connections>0)&&<Notice>Current shortfall: {plan.shortfall_inmails||0} InMail(s), {plan.shortfall_connections||0} connection request(s). Existing pool, provider credits, exclusions or remaining working hours may limit the total.</Notice>}
        <div className="jigsaw-inline"><button className="jigsaw-btn" disabled={busy||!resource.data.connected||!resource.data.enabled} onClick={()=>run('prepare')}>Prepare / Top Up Today</button><button className="jigsaw-btn" disabled={busy||!resource.data.connected} onClick={()=>run('release-preview')}>Release Today’s Preview After Live Setup</button></div>
        {error&&<Notice error>{error}</Notice>}{message&&<Notice>{message}</Notice>}
        <Link className="jigsaw-link" href="/dashboard/ai-jigsaw/sales/workflow-settings">Business Provider Setup →</Link><Link className="jigsaw-link" href="/dashboard/ai-jigsaw/sales/inbox">Read LinkedIn Replies in Unified Inbox →</Link>
        <details><summary className="jigsaw-link">Unipile Webhook Address</summary><p className="sales-workflow-url">{resource.data.webhook_url}</p><p className="jigsaw-small">Configure v1 Messaging and Users webhooks with the business secret header. Provider keys and LinkedIn credentials are not entered in this screen.</p></details>
      </div>
    </Panel>
    <Panel title="Automatic Delivery Queue" subtitle="Statuses reflect provider outcomes. Uncertain sends are held for a delivery check and are never blindly repeated."><div className="sales-workflow-rows">{(resource.data.results||[]).map((row:JsonRecord)=><article className="sales-workflow-record" key={row.uid}><div className="jigsaw-inline justify-between"><strong>{row.data.contact_name} · {row.data.company}</strong><Status value={row.status}/></div><p className="jigsaw-small">{label(row.data.type)} · Scheduled {date(row.due_at)}{row.data.sent_at&&` · Sent ${date(row.data.sent_at)}`}</p><p className="sales-message-body">{row.data.draft}</p>{row.data.error&&<Notice error>{row.data.error}</Notice>}{['ready','dry_run'].includes(row.status)&&<AutoDraft row={row} reload={resource.reload}/>}{['uncertain','needs_review'].includes(row.status)&&<ReviewDelivery row={row} reload={resource.reload}/>}</article>)}</div></Panel>
    {!!resource.data.hot_leads?.length&&<Panel title="Already-Connected Hot Leads" subtitle="No automatic message was sent to these leads."><div className="sales-workflow-rows">{resource.data.hot_leads.map((row:JsonRecord)=><article className="sales-workflow-record" key={row.uid}><strong>{row.company_name} · {row.data.contact_name}</strong><p>{row.data.body}</p><p className="jigsaw-small">{row.data.phone} · {row.data.email} · Score {row.data.score??'Not available'}</p>{publicSource(row.data.profile_url)&&<a className="jigsaw-link" href={publicSource(row.data.profile_url)} target="_blank" rel="noopener noreferrer">Open LinkedIn Profile →</a>}</article>)}</div></Panel>}
    {!!resource.data.ats_logs?.length&&<Panel title="JobAdder Communication Logs"><div className="jigsaw-card-pad">{resource.data.ats_logs.map((row:JsonRecord)=><p className="jigsaw-small" key={row.uid}>{row.company_name}: <Status value={row.status}/></p>)}</div></Panel>}
    {!!resource.data.exclusions?.length&&<Panel title="Skipped Leads & Reasons"><div className="jigsaw-card-pad">{resource.data.exclusions.map((row:JsonRecord,i:number)=><p className="jigsaw-small" key={i}>{row.name}: {row.reason}</p>)}</div></Panel>}
  </>;
}

function AutoDraft({row,reload}:{row:JsonRecord;reload:()=>void}) {
  const [body,setBody]=useState(row.data.draft),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function run(skip=false){if(busy)return;setBusy(true);setError('');try{await sales(`workflows/linkedin-actions/${row.uid}/${skip?'skip/':''}`,skip?'POST':'PATCH',skip?{}:{draft:body});reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <details><summary className="jigsaw-link">Edit or Skip Before Sending</summary><textarea className="jigsaw-input" maxLength={row.data.type==='connect'?299:600} value={body} onChange={e=>setBody(e.target.value)}/><div className="jigsaw-inline"><button className="jigsaw-btn" disabled={busy} onClick={()=>run()}>Save Copy</button><button className="jigsaw-link" disabled={busy} onClick={()=>run(true)}>Skip This Action</button></div>{error&&<Notice error>{error}</Notice>}</details>;
}

function ReviewDelivery({row,reload}:{row:JsonRecord;reload:()=>void}) {
  const [checked,setChecked]=useState(false),[outcome,setOutcome]=useState('sent'),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function save(){if(busy||!checked||!reason.trim())return;setBusy(true);setError('');try{await sales(`workflows/linkedin-actions/${row.uid}/reconcile/`,'POST',{provider_checked:true,outcome,reason});reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <details><summary className="jigsaw-link">Record a Verified Provider Outcome</summary><div className="jigsaw-form"><label className="jigsaw-small"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> I checked this action in Unipile and LinkedIn.</label><Field label="Verified Delivery"><select className="jigsaw-input" value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="sent">Confirmed Sent</option><option value="not_sent">Confirmed Not Sent — Queue Again</option></select></Field><Field label="Provider Reference / Check Notes"><input className="jigsaw-input" value={reason} onChange={e=>setReason(e.target.value)}/></Field><button className="jigsaw-btn" disabled={!checked||!reason.trim()||busy} onClick={save}>Save Verified Outcome</button>{error&&<Notice error>{error}</Notice>}</div></details>;
}
