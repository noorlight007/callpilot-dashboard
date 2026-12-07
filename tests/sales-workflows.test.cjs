const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const ts = require('typescript');
let fixtures = {};
const root = path.resolve(__dirname, '..');
function load(file) {
  const mod = {exports:{}};
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022}}).outputText;
  const ui = {
    Panel:({title,subtitle,children})=>React.createElement('section',null,React.createElement('h2',null,title),subtitle,children),
    Field:({label,children})=>React.createElement('label',null,label,children),
    Notice:({children})=>React.createElement('aside',null,children),
    Empty:({children})=>React.createElement('p',null,children),
    ResourceState:()=>null, Refresh:()=>null,
    Status:({value})=>React.createElement('span',null,value), date:value=>String(value||''), label:value=>String(value||'').replaceAll('_',' '),
    useAdditionResource:(url, initial)=>({data:fixtures[url]||initial,loading:false,error:'',reload(){}}),
  };
  const imports = {
    react:React, 'react/jsx-runtime':require('react/jsx-runtime'), 'next/link':{default:props=>React.createElement('a',props,props.children)},
    'lucide-react':new Proxy({},{get:()=>()=>null}), './additions-ui':ui, './sales-unipile':{SalesUnipile:()=>null},
    '@/services/jigsaw-additions-service':{sales:async()=>({}),downloadJigsawFile:async()=>{}, publicSource:value=>typeof value==='string'&&value.startsWith('https://')?value:undefined},
    '@/services/jigsaw-service':{results:data=>data?.results||[]}, '@/lib/baseUrl':{BASE_URL:'https://api.example.test/api/v1'},
  };
  if(file.endsWith('sales-tender-workspace.tsx')) imports['./sales-workflows']=load('components/jigsaw/sales-workflows.tsx');
  const extra = file.endsWith('sales-tender-workspace.tsx')?'\nmodule.exports.testing={TenderDetail,Question};':'';
  vm.runInNewContext(compiled+extra,{module:mod,exports:mod.exports,require:name=>imports[name]||(name.endsWith('.css')?{}:require(name)),URL,URLSearchParams,FormData,Date,Math,Object,String,Number,Array,Set});
  return mod.exports;
}
const workflows = load('components/jigsaw/sales-workflows.tsx');
const tenders = load('components/jigsaw/sales-tender-workspace.tsx');
const render = (component,props={})=>renderToStaticMarkup(React.createElement(component,props));
test('paperwork shows all business steps and does not offer manual signature or credit ticks',()=>{
  fixtures={'sales/workflows/paperwork/':{results:[{uid:'pw',company_name:'Factory',data:{steps:{proposal:{status:'sent'},terms:{status:'signed'},credit_form:{status:'completed'},credit_check:{status:'approved'},live_in_ats:{status:'not_started'},first_booking:{status:'not_started'}},terms_requests:{}}}]}};
  const html=render(workflows.SalesWorkflowWorkspace,{section:'paperwork'});
  assert.match(html,/Factory/);assert.match(html,/credit check/);assert.match(html,/first booking/);
  assert.match(html,/Send Selected Terms/);assert.doesNotMatch(html,/Mark Credit Approved|Mark Terms Signed/);
});
test('LinkedIn presents manual send and copy controls without credential inputs',()=>{
  fixtures={'sales/workflows/linkedin-today/':{results:[{uid:'action',status:'drafted',data:{contact_name:'Kim',company:'Factory',type:'inmail',draft:'Hello Kim',profile_url:'https://www.linkedin.com/in/kim',uses_credit:true}}]}};
  const html=render(workflows.SalesWorkflowWorkspace,{section:'linkedin'});
  assert.match(html,/Copy &amp; Open Profile/);assert.match(html,/I Sent This in LinkedIn/);
  assert.doesNotMatch(html,/type="password"|Automatically Send InMail/);
});
test('tender workspace keeps portal submission manual and buyer score separate',()=>{
  fixtures={'sales/workflows/tenders/tender/workspace/':{tender:{title:'Recruitment Tender',buyer:'Council'},workflow:{status:'submitted',data:{approved_at:'2026-12-01'}},documents:[],questions:[],jobs:[]}};
  const html=render(tenders.testing.TenderDetail,{uid:'tender',back(){}});
  assert.match(html,/Record Receipt/);assert.match(html,/Buyer&#x27;s Actual Score/);
  assert.match(html,/never submits a bid automatically/);assert.match(html,/Manager: Approve This Version/);
});
test('evidence has expiry, approval and authenticated download controls',()=>{
  fixtures={'sales/workflows/evidence/':{results:[{uid:'evidence',status:'approved',expires_at:'2027-01-01',data:{title:'Insurance',kind:'insurance',text:'Approved policy',filename:'policy.pdf'}}]}};
  const html=render(workflows.SalesWorkflowWorkspace,{section:'evidence'});
  assert.match(html,/Insurance/);assert.match(html,/Expires/);assert.match(html,/Download/);
  assert.doesNotMatch(html,/href=".*private_media/);
});
test('workflow outbox requires a provider check before retrying uncertain sends',()=>{
  fixtures={'sales/workflows/outbox/':{results:[{uid:'outbox',status:'uncertain',data:{channel:'email',recipient:'client@example.test',subject:'Rates',body:'Our rates'}}]}};
  const html=render(workflows.SalesWorkflowWorkspace,{section:'workflow-outbox'});
  assert.match(html,/provider&#x27;s delivery records/);assert.match(html,/Confirmed Not Sent/);
  assert.match(html,/Record Verified Outcome/);
});
