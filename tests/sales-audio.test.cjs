const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
function load(name) {
  const source=fs.readFileSync(path.join(__dirname,'../components/jigsaw',name),'utf8');
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};
  vm.runInNewContext(out,{module,exports:module.exports,require,Boolean,setInterval,clearInterval});
  return module.exports;
}
const {SalesAudioController}=load('sales-audio.ts');
function setup() {
  const players=[], timers=new Map(); let id=0;
  const controller=new SalesAudioController(url=>{
    const player={url,volume:0,currentTime:0,loop:false,preload:'none',onended:null,playing:false,
      play(){this.playing=true;return Promise.resolve();},pause(){this.playing=false;}};
    players.push(player);return player;
  },{every:fn=>{timers.set(++id,fn);return id;},clear:id=>timers.delete(id)});
  const tick=()=>{for(const fn of [...timers.values()])fn();};
  return {controller,players,timers,tick};
}
test('rapid section changes stop every obsolete crossfade player',async()=>{
  const {controller,players,tick}=setup();controller.setAllowed(true);
  await controller.playTrack('orchestra');tick();
  await controller.playTrack('ride');tick();
  await controller.playTrack('fifth');
  assert.equal(players[0].playing,false);
  for(let i=0;i<12;i++)tick();
  assert.deepEqual(players.map(p=>p.playing),[false,false,true]);
  controller.setAllowed(false);
  assert.ok(players.every(p=>!p.playing));
});
test('incoming, dialing or active calls suppress music and celebration audio',async()=>{
  const {businessCallIsBusy}=load('business-call-activity.tsx');
  const {controller,players,timers}=setup();controller.setAllowed(true);
  await controller.playTrack('orchestra');controller.sting();
  for(const state of [{incoming:true},{dialing:true},{active:true}]) {
    assert.equal(businessCallIsBusy(state),true);
    controller.setAllowed(!businessCallIsBusy(state));
    assert.ok(players.every(p=>!p.playing));assert.equal(timers.size,0);
  }
  assert.equal(businessCallIsBusy(null),false);
  assert.equal(businessCallIsBusy({active:false,incoming:false,dialing:false}),false);
});
test('a pending play promise cannot restart audio after call interruption',async()=>{
  let resolvePlay;
  const player={volume:0,currentTime:0,loop:false,preload:'none',onended:null,playing:false,
    play(){return new Promise(resolve=>{resolvePlay=()=>{this.playing=true;resolve();};});},pause(){this.playing=false;}};
  const controller=new SalesAudioController(()=>player,{every:()=>{throw Error('No fade after interruption');},clear(){}});
  controller.setAllowed(true);const pending=controller.playTrack('ride');
  controller.setAllowed(false);resolvePlay();
  assert.equal(await pending,'superseded');assert.equal(player.playing,false);
});
