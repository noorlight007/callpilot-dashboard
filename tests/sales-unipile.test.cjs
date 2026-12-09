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
const {SalesUnipile} = load('components/jigsaw/sales-unipile.tsx');
const render = (component,props={})=>renderToStaticMarkup(React.createElement(component,props));

test('Unipile shows distinct 22-lead targets and real shortfall without manual mark-sent controls',()=>{
 fixtures={'sales/workflows/unipile/':{connected:true,enabled:true,provider_configured:true,connection_daily_cap:20,plan:{inmails:2,connections:18,shortfall_connections:2},results:[]}};
 const html=render(SalesUnipile);assert.match(html,/Up to 22/);assert.match(html,/Current shortfall/);assert.match(html,/one hour between InMails/);assert.doesNotMatch(html,/I Sent This in LinkedIn|Copy &amp; Open Profile/);
});
test('Unipile provider review starts disabled and does not label an uncertain action sent',()=>{
 fixtures={'sales/workflows/unipile/':{results:[{uid:'uncertain',status:'uncertain',data:{type:'inmail',draft:'Hi Factory',contact_name:'Kim',company:'Factory'}}]}};
 const html=render(SalesUnipile);assert.match(html,/uncertain/);assert.match(html,/Record a Verified Provider Outcome/);assert.match(html,/<button[^>]*disabled=""[^>]*>Save Verified Outcome/);assert.doesNotMatch(html,/type="password"/);
});
test('hot connected leads show facts but never unsafe profile links',()=>{
 fixtures={'sales/workflows/unipile/':{results:[],hot_leads:[{uid:'hot',company_name:'Factory',data:{contact_name:'Kim',phone:'+447911123456',email:'kim@example.test',score:95,body:'New warehouse',profile_url:'javascript:alert(1)'}}]}};
 const html=render(SalesUnipile);assert.match(html,/No automatic message was sent/);assert.match(html,/New warehouse/);assert.match(html,/kim@example.test/);assert.doesNotMatch(html,/href="javascript:/);
});
test('automatic connection never displays the previous manual LinkedIn profile',()=>{
 fixtures={'sales/workflows/unipile/':{connected:false,results:[]},'sales/workflows/linkedin-account/':{status:'connected',data:{name:'Previous Manual Person'}}};
 const html=render(SalesUnipile);assert.doesNotMatch(html,/Previous Manual Person/);assert.match(html,/Connect your LinkedIn account/);
});
test('the connected name comes from the verified Unipile profile',()=>{
 fixtures={'sales/workflows/unipile/':{connected:true,profile:{name:'Steven Peddie',profile_url:'https://www.linkedin.com/in/steven'},results:[]},'sales/workflows/linkedin-account/':{data:{name:'Previous Manual Person'}}};
 const html=render(SalesUnipile);assert.match(html,/Steven Peddie/);assert.match(html,/View connected LinkedIn profile/);assert.doesNotMatch(html,/Previous Manual Person/);
});
test('pending verification explains the callback handoff and offers no live sending',()=>{
 fixtures={'sales/workflows/unipile/':{connected:false,provider_configured:true,connection_attempt:{status:'received',poll:true,message:'CallPilot is verifying its LinkedIn profile.'},results:[]}};
 const html=render(SalesUnipile);assert.match(html,/connecting/);assert.match(html,/verifying its LinkedIn profile/);assert.match(html,/<button[^>]*disabled=""[^>]*>Prepare \/ Top Up Today/);
});
test('a failed verification exposes its safe error and explicit retry',()=>{
 fixtures={'sales/workflows/unipile/':{connected:false,connection_attempt:{status:'failed',can_retry:true,message:'Verification failed.',error_code:'errors/disconnected_account'},results:[]}};
 const html=render(SalesUnipile);assert.match(html,/Retry Account Verification/);assert.match(html,/errors\/disconnected_account/);
});
