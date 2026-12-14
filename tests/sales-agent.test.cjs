const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const calls = [];
let fixtures = {};
const jsx = require('react/jsx-runtime');
const service = {
  SALES_STATUSES: [['new_lead','New Lead'],['contacted','Contacted'],['interested','Interested'],['negotiating','Negotiating'],['client_won','Client Won']],
  sales: async () => ({}), salesSettingsPayload: value => value,
  publicSource: value => typeof value === 'string' && /^https:\/\//.test(value) ? value : undefined,
};
const elements = {
  label: value => String(value || '').replaceAll('_', ' '), date: value => value || '—',
  results: value => value?.results || [], matches: (row,query,keys) => !query || keys.some(key => String(row[key] || '').includes(query)),
};
function load(file) {
  const module = {exports:{}};
  const input = fs.readFileSync(path.join(root,file),'utf8');
  const output = ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const extras = file.endsWith('sales-navigator.tsx') ? '\nmodule.exports.testing={SalesOverview,SalesActivities,SalesReports,ClientDrawer,SalesEmailQueue,SalesJobAlerts,CampaignTargetForm,SalesDeliveryReview,SalesEmailEditor,TenderEvidence,SalesCompanies};' : '';
  const imports = {
    'react':React,'react/jsx-runtime':jsx,
    'next/navigation':{useRouter:()=>({push(){},replace(){}})},
    'next/link':{default:props=>React.createElement('a',props,props.children)},
    'lucide-react':new Proxy({},{get:()=>()=>null}),
    '@/services/jigsaw-additions-service':service,
    '@/services/jigsaw-service':elements,
    './jigsaw-section-metrics':{JigsawSectionMetrics:()=>null},
    './contact-capture':{ContactCapture:()=>React.createElement('section',null,'Contact Capture Workspace')},
    './sales-jobadder-leads':{SalesJobAdderLeads:()=>null},
    './sales-workflows':{SalesWorkflowWorkspace:()=>null,PaperworkFollowups:()=>null,SALES_WORKFLOW_TABS:[['paperwork','Paperwork'],['proposals','Rates Proposals'],['evidence','Evidence Library']]},
    './sales-tender-workspace':{SalesTenderWorkspace:()=>null},
    './business-phone-link':{BusinessPhoneLink:({number,children,...props})=>React.createElement('a',{...props,href:`/dashboard/ai-jigsaw/workspace/phone?number=${encodeURIComponent(number)}`},children)},
    './sales-experience':{SalesExperience:({children})=>React.createElement('div',null,children),SalesNumber:({value,suffix=''})=>React.createElement('span',null,String(value)+suffix),useSalesFeedback:()=>({success(){},failure(){},win(){}})},
    './additions-ui':{
      ...elements,
      Panel:({title,subtitle,action,children})=>React.createElement('section',null,React.createElement('h2',null,title),React.createElement('p',null,subtitle),action,children),
      Status:({value})=>React.createElement('span',null,value),Field:({label,children})=>React.createElement('label',null,label,children),
      Notice:({children})=>React.createElement('p',null,children),Empty:({children})=>React.createElement('p',null,children),
      ResourceState:()=>null,Refresh:()=>React.createElement('button',null,'Refresh'),Search:()=>React.createElement('input',{type:'search'}),
      useAdditionResource:(url,initial)=>{calls.push(url); return {data:fixtures[url] ?? initial,loading:false,error:'',reload(){}};},
    },
  };
  if(file.endsWith('sales-navigator.tsx')) imports['./sales-source-health']=load('components/jigsaw/sales-source-health.tsx');
  vm.runInNewContext(output+extras,{module,exports:module.exports,React,Date,Math,Number,String,Array,Object,Set,Error,URL,URLSearchParams,FormData,performance,encodeURIComponent,require:name=>imports[name] || (name.endsWith('.css') ? {} : require(name))});
  return module.exports;
}
const ui = load('components/jigsaw/sales-navigator.tsx');
const render = (Component,props={})=>renderToStaticMarkup(React.createElement(Component,props));
const reset = data=>{fixtures=data;calls.length=0;};

test('AI campaigns are hidden until enabled and connections have their own page',()=>{
  reset({'sales/features/':{ai_sales_calls:false}});
  const off=render(ui.SalesNavigator,{section:'ai-calls'});
  assert.doesNotMatch(off,/<option value="ai-calls">/);
  assert.match(off,/API Connections/);
  reset({'sales/features/':{ai_sales_calls:true}});
  assert.match(render(ui.SalesNavigator),/<option value="ai-calls">/);
});

test('six KPI cards link to their matching scopes and dedicated activity pages',()=>{
  reset({'sales/dashboard/?range=week':{metrics:{new_leads:8,calls_made:9,follow_ups:4,emails_sent:7,bookings:2,appointments:3}}});
  const html=render(ui.testing.SalesOverview,{onSelect(){}});
  assert.equal((html.match(/jigsaw-card jigsaw-stat/g)||[]).length,6);
  assert.match(html,/href="\/dashboard\/ai-jigsaw\/sales\/clients\?status=new_lead"/);
  assert.match(html,/href="\/dashboard\/ai-jigsaw\/sales\/follow-ups"/);
  assert.match(html,/href="\/dashboard\/ai-jigsaw\/sales\/calls-made\?range=week"/);
  assert.match(html,/href="\/dashboard\/ai-jigsaw\/sales\/emails-sent\?range=week"/);
  assert.match(html,/href="\/dashboard\/ai-jigsaw\/sales\/opportunities\?status=confirmed&amp;range=week"/);
});

test('dedicated follow-up page requests pending work across every age',()=>{
  reset({'sales/activities/?range=all&kind=follow_up&status=pending':{count:41,results:[{uid:'task',company_uid:'company',company_name:'Example',company_status:'interested',kind:'follow_up',body:'Call tomorrow',status:'pending'}]}});
  const html=render(ui.testing.SalesActivities,{page:'follow-ups',onSelect(){}});
  assert.match(html,/41 Total/); assert.match(html,/Client Status/); assert.match(html,/Activity State/);
  assert.ok(calls.includes('sales/activities/?range=all&kind=follow_up&status=pending'));
});

test('reports render conversion and real reporting data rather than the overview',()=>{
  reset({'sales/reports/?range=month':{conversion_rate:40,conversion:{won:2,total:5},pipeline:[{status:'client_won',total:2}],metrics:{calls_made:12,emails_sent:4},prospects_approved:6,prospect_triggers:[{trigger:'contract_win',total:7}],activity_by_day:[{date:'2026-11-29',calls:2,emails:1,bookings:0}]}});
  const html=render(ui.testing.SalesReports);
  assert.match(html,/40%/);assert.match(html,/Prospects Approved/);assert.match(html,/Pipeline by Status/);assert.match(html,/Daily Activity/);assert.doesNotMatch(html,/Sending Health/);
});

test('client drawer exposes one timeline, a stage stepper and contact actions while escaping data',()=>{
  reset({'sales/companies/company/brief/':{company:{name:'<script>unsafe</script>',status:'interested'},brief:['Why call','Last call','Current evidence'],contacts:[{uid:'person',contact_name:'Alex',email:'alex@example.test',phone:'+441234567890'}],timeline:[{uid:'a',kind:'call',body:'<img src=x>',status:'completed'}]}});
  const html=render(ui.testing.ClientDrawer,{uid:'company',onClose(){}});
  assert.match(html,/Client Pipeline/);assert.match(html,/Pre-Call Brief/);assert.match(html,/mailto:alex%40example.test/);assert.match(html,/WhatsApp/);assert.match(html,/Add Activity/);
  assert.match(html,/&lt;script&gt;unsafe/);assert.match(html,/&lt;img src=x&gt;/);
});

test('uncertain email cannot be approved again and confirmed delivery feedback is available',()=>{
  reset({'sales/email-queue/':{results:[{uid:'unknown',status:'uncertain',subject:'Unknown',body:'Check delivery'},{uid:'sent',status:'sent',subject:'Accepted',body:'Hello'}]},'sales/settings/':{settings:{consultant_email:'consultant@example.test'}}});
  const html=render(ui.testing.SalesEmailQueue);
  assert.doesNotMatch(html,/> Approve</);assert.match(html,/not automatically retried/);assert.match(html,/Record Delivery Feedback/);assert.match(html,/Spam Complaint/);
});

test('required media is owned by the dashboard and no runtime path uses the removable reference',()=>{
  const source=fs.readFileSync(path.join(root,'components/jigsaw/sales-experience.tsx'),'utf8');
  assert.doesNotMatch(source,/AI_Sales_Agent/);
  for(const name of ['orchestra','ride','fifth','swan','toccata','diesirae'])assert.ok(fs.statSync(path.join(root,`public/ai-sales/audio/${name}.mp3`)).size>0);
  assert.match(fs.readFileSync(path.join(root,'components/jigsaw/sales-agent.css'),'utf8'),/prefers-reduced-motion:reduce/);
});


test('Australian target review requires a destination state and explicit consent',()=>{
  reset({'sales/prospects/?status=approved':{results:[{uid:'p',company:'Example',contact_name:'Alex',phone:'+61234567890'}]}});
  const html=render(ui.testing.CampaignTargetForm,{uid:'campaign',onSaved(){},onCancel(){}});
  assert.match(html,/Australian State \/ Territory/);assert.match(html,/I have recorded consent/);assert.match(html,/Add Target/);assert.match(html,/disabled=""/);
});

test('uncertain mail requires explicit delivery review and draft editing does not send',()=>{
  reset({});
  const review=render(ui.testing.SalesDeliveryReview,{row:{uid:'unknown'},onSaved(){}});
  assert.match(review,/verified the provider delivery outcome/);assert.match(review,/Confirmed Not Sent/);assert.match(review,/disabled=""/);
  const editor=render(ui.testing.SalesEmailEditor,{row:{uid:'draft',subject:'Hello',body:'Hello Alex'},onSaved(){}});
  assert.match(editor,/Edit Draft/);assert.doesNotMatch(editor,/Send Now/);
});


test('published tender lots, winners and dates are visible without inventing missing fields',()=>{
  reset({});
  const html=render(ui.testing.TenderEvidence,{row:{notice_type:'award',metadata:{winners:['<Supplier>'],contract_end:'2027-11-29',lots:[{id:'1',title:'Industrial staffing',value:{amount:12000,currency:'GBP'}}]}}});
  assert.match(html,/Published Winners/);assert.match(html,/&lt;Supplier&gt;/);assert.match(html,/Industrial staffing/);assert.match(html,/12000 GBP/);assert.match(html,/Contract Ends/);assert.doesNotMatch(html,/Contract Starts/);
});
test('client page uses the full filtered total even when a response is bounded',()=>{
  reset({'sales/companies/?range=all':{count:800,results:[{uid:'company',name:'Example',status:'new_lead'}]}});
  assert.match(render(ui.testing.SalesCompanies,{pipeline:false,onSelect(){}}),/800 Total/);
});


test('source health separates empty success, provider errors and unverified portal coverage',()=>{
  const health=load('components/jigsaw/sales-source-health.tsx');
  const html=render(health.SourceStatusList,{statuses:{
    find_a_tender:{status:'completed',imported:0,fetched:200,detail:'No notices passed the filters.'},
    web_research:{status:'failed',code:'research_unavailable',retryable:false,providers:{openai:{code:'provider_request_failed',http_status:400,detail:'Check model/tool access.'}}},
    council_planning:{status:'research_available_not_verified',mode:'coverage',detail:'No complete UK feed.'}
  }});
  assert.match(html,/0 matching records processed/);
  assert.match(html,/200 source records checked/);
  assert.match(html,/HTTP 400/);
  assert.match(html,/Check model\/tool access/);
  assert.match(html,/Research \/ manual import only/);
  assert.match(html,/Correct access\/settings/);
  assert.doesNotMatch(html,/Public Research And Import/);
});

test('source retries require enabled sync and remain distinct from outbound sales',()=>{
  const health=load('components/jigsaw/sales-source-health.tsx');
  reset({'sales/settings/':{settings:{source_sync_enabled:false,source_status:{}}}});
  const disabled=render(health.SalesSourceHealth);
  assert.match(disabled,/disabled=""[^>]*>Sync \/ Retry Sources/);
  assert.match(disabled,/Enable Scheduled Prospect Source Sync/);
  reset({'sales/settings/':{settings:{source_sync_enabled:true,source_status:{}}}});
  const enabled=render(health.SalesSourceHealth);
  assert.doesNotMatch(enabled,/disabled=""[^>]*>Sync \/ Retry Sources/);
  assert.match(enabled,/coverage labels do not confirm a direct portal connection/);
});


test('source health explains actual AI timeout and JobAdder skip reasons without marking them connected',()=>{
  const health=load('components/jigsaw/sales-source-health.tsx');
  reset({'sales/settings/':{source_code_revision:'new',settings:{source_sync_enabled:true,source_status:{
    jobadder:{status:'completed',stored_client_contacts:3482,skipped:3482,skip_reasons:{missing_company:3482}},
    web_research:{status:'failed',code:'research_unavailable',providers:{openai:{code:'provider_timeout',detail:'Timed out'}}}
  }}}});
  const html=render(health.SalesSourceHealth);
  assert.match(html,/3482 stored client contacts/);
  assert.match(html,/missing company: 3482/);
  assert.match(html,/Refresh JobAdder Contacts/);
  assert.match(html,/key was not rejected/);
  assert.match(html,/Restart the Celery workers/);
  assert.match(html,/Needs attention/);
});
