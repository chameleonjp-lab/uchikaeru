import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../index.html',import.meta.url),'utf8');
const baseline=process.env.ORIGINAL_PAGE?await readFile(process.env.ORIGINAL_PAGE,'utf8'):null;
const t=Date.parse('2026-12-06T14:59:59Z');
const uuid=n=>'83f1e99b-1546-4a6f-8870-'+String(n).padStart(12,'0');
const marker='  void import(/* @vite-ignore */ "https://chameleonjp-lab.github.io/chameleonjp_lab/play-start.js").then(module => module.recordPlayStart("uchikaeru")).catch(() => {});';
function runMethods(html) {
 const spans=[
   ['function startReady(){','function buildWave(w)'],
   ['function chooseCard(i){','\n']
 ];
 const method=spans.map(([a,b])=>{
   const pos=html.indexOf(a), end=html.indexOf(b,pos+1);
   assert.ok(pos>=0&&end>pos);
   return html.slice(pos,end);
 }).join('\n').replace(marker,'legacyCount();');
 const calls=[], timers=[], primary={id:'fixture-weapon',category:'rapid'};
 let oldCalls=0, player=0;
 const globals={
   state:{current:'HOME',playerName:''}, localStorage:{removeItem(){}}, RESULT_KEY:'retire',rankGeneration:0,
   newRun:()=>({clearWave:0,selectedWeapons:[],weaponLevels:{},choices:[]}),
   setTimeout:f=>timers.push(f), scoreQueue:{capture:n=>n?{id:uuid(++player),name:n}:null},
   changeState:s=>globals.state.current=s, requestAnimationFrame:()=>{}, resizeCanvas:()=>{},
   CLIENT_VERSION:'fixture',limitedBeep:()=>{},beep:()=>{},updateStatus:()=>{},statusMessage:s=>s,
   makeInitialChoices:()=>{globals.state.run.choices=[{weapon:primary}]},renderChoices:()=>{},
   cards:{classList:{remove(){}},innerHTML:''},sanitizeSelectedWeapons:()=>{},updateWeaponList:()=>{},
   buildWave:w=>[{w}],updateHud:()=>{},pushEffect:()=>{},
   window:{uchikaeruPlayStartHandoff:{record:id=>calls.push(id)}},
   legacyCount:()=>oldCalls++,
 };
 const ctx=vm.createContext(globals);
 new vm.Script(method).runInContext(ctx);
 return {ctx,calls,oldCalls:()=>oldCalls,tick:()=>timers.splice(0).forEach(f=>f())};
}
test('the actual countdown and first wave methods preserve scoring identity and never recount a wave',()=>{
 if(baseline){
   const o=runMethods(baseline);
   o.ctx.startReady();o.tick();
   assert.equal(o.ctx.state.current,'CHOOSING');
   assert.equal(o.oldCalls(),1,'old trigger fires before the first player choice');
   for(const label of ['function finish(victory){','function requestStart(){']){
     const l=baseline.split('\n').find(line=>line.startsWith(label));
     assert.ok(source.includes(l),'existing gameplay/result operation must remain unchanged');
   }
 }
 const c=runMethods(source), g=c.ctx;
 g.state.playerName='named';
 g.startReady(); c.tick();
 assert.equal(g.state.current,'CHOOSING');
 assert.deepEqual(c.calls,[]);
 g.chooseCard(50);
 assert.deepEqual(c.calls,[]);
 g.state.current='RESULT'; // retire before choosing
 assert.deepEqual(c.calls,[]);
 g.startReady(); c.tick(); g.chooseCard(0);
 assert.equal(g.state.current,'PLAYING');
 assert.deepEqual(c.calls,[g.state.run.play.id]);
 assert.deepEqual(g.state.run.spawnQueue.map(w=>w.w),[1]);
 g.startWave(1);g.startWave(2);g.state.speed=2;g.chooseCard(0);
 assert.equal(c.calls.length,1);
 g.state.playerName='';g.startReady(); c.tick();g.chooseCard(0);
 assert.deepEqual(c.calls,[uuid(2),undefined]);
 g.startReady();g.state.current='HOME';c.tick();
 assert.equal(c.calls.length,2);
});
const script=source.match(/<script id="play-start-handoff">\n([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
function factory(){
 const normalized=script.replace('Object.defineProperty(window,"uchikaeruPlayStartHandoff",{value:createPlayStartHandoff(window)});',
   'globalThis.factory=createPlayStartHandoff;');
 const ctx=vm.createContext({CustomEvent,JSON});
 new vm.Script(normalized).runInContext(ctx);
 return ctx.factory;
}
function relatedWindows(){
 const data=new Map();
 const storage={
  get length(){return data.size},key:i=>[...data.keys()][i]??null,
  getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),
 };
 return {data,window:()=>Object.assign(new EventTarget(),{navigator:{onLine:true},localStorage:storage,
  crypto:{randomUUID:()=>uuid(400)},setTimeout:()=>1,clearTimeout(){}})};
}
test('import failure and UUID-incompatible historical module retain the original timestamp',async()=>{
 const {data,window}=relatedWindows();
 let now=t, requests=0, legacyCalls=0;
 const x=factory()(window(),{enabled:true,now:()=>now,load:async attempt=>{
   requests++;
   if(attempt===0)throw new Error('offline');
   return {recordPlayStart(_slug){legacyCalls++;}};
 }});
 x.record();await x.flush();
 assert.equal(requests,1);
 now+=31_000;await x.flush();
 assert.equal(requests,2);
 assert.equal(legacyCalls,0);
 assert.deepEqual([...data.values()].map(JSON.parse),[{startedAt:t,legacyAttempted:false}]);
 const calls=[];
 const recovered=factory()(window(),{enabled:true,now:()=>now,load:async()=>({
   PLAY_START_DURABLE_HANDOFF:1,recordPlayStart(slug,opts){calls.push({slug,...opts});return true;}
 })});
 await recovered.flush();
 assert.deepEqual(calls,[{slug:'uchikaeru',mode:'default',id:uuid(400),startedAt:t}]);
 assert.equal(data.size,0);
});
test('a known UUID-compatible legacy call stays V1 across the durable handoff',async()=>{
 const {data,window}=relatedWindows();
 let now=t, calls=[];
 const x=factory()(window(),{enabled:true,now:()=>now,load:async()=>({
   recordPlayStart(slug,opts){calls.push({slug,...opts});}
 })});
 x.record(uuid(101));await x.flush();
 now+=31_000;await x.flush();
 assert.equal(calls.length,1);
 assert.deepEqual([...data.values()].map(JSON.parse),[{startedAt:t,legacyAttempted:true}]);
 const recovered=factory()(window(),{enabled:true,now:()=>now,load:async()=>({
   PLAY_START_DURABLE_HANDOFF:1,recordPlayStart(slug,opts){calls.push({slug,...opts});return true;}
 })});
 await recovered.flush();
 assert.deepEqual(calls,[{slug:'uchikaeru',mode:'default',id:uuid(101),startedAt:t},
   {slug:'uchikaeru',mode:'default',id:uuid(101),startedAt:t,legacyOwned:true}]);
 assert.equal(data.size,0);
});
