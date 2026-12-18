import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';
import {createMockFixture} from '../server/mock-lab.js';
import {executeManifest,validateManifest} from '../scripts/run-plan.js';
import {manifestHash} from '../server/manifest.js';

async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
async function setup(t,options={}){
  const store=openStore(':memory:'),baseline=createMockFixture(),regression=createMockFixture({regression:true});
  const origins={baseline:await listen(baseline),regression:await listen(regression)};
  const app=createApp({store,mockOrigins:origins,...options}),base=await listen(app);
  t.after(async()=>{for(const s of [app,baseline,regression]){s.closeAllConnections();await new Promise(r=>s.close(r));}store.db.close();});
  let cookie='';
  async function call(path,method='GET',data,expected=200){
    const r=await fetch(base+'/api'+path,{method,headers:{...(cookie?{cookie}:{}),...(data!==undefined?{'content-type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
    if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
    const content=await r.json();assert.equal(r.status,expected,method+' '+path+': '+JSON.stringify(content).slice(0,500));return content;
  }
  return {store,origins,base,call};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test('mock fixtures are deterministic, read-only, and separate baseline from intentional regressions',async t=>{
  const {origins,call,store}=await setup(t);
  for(const [key,origin] of Object.entries(origins)){
    const healthy=key==='baseline';
    assert.equal((await (await fetch(origin+'/api/trips/mock-101')).json()).available,healthy?4:0);
    assert.equal((await (await fetch(origin+'/api/quote?seats=2')).json()).total,healthy?320:340);
    for(const path of ['/api/quote?seats=0','/api/quote?seats=5','/api/quote?seats=1&seats=2','/api/quote?seats=1.5'])
      assert.equal((await fetch(origin+path)).status,422);
    assert.equal((await fetch(origin+'/api/quote',{method:'POST',body:'{}'})).status,405);
  }
  const lab=await call('/mock/labs','POST',{},201);
  assert.equal(lab.cases,9);
  const project=await call('/projects/'+lab.id);
  assert.equal(project.project.mock_lab,1);assert.equal(project.environments.length,2);assert.equal(project.runs.length,0);assert.equal(project.bugs.length,0);
  const planning=await call('/projects/'+lab.id+'/planning');assert.equal(planning.requirements.length,6);assert.equal(planning.plans.length,2);
  const p1=await call('/projects/'+lab.id+'/plans/'+lab.baseline_plan_id),p2=await call('/projects/'+lab.id+'/plans/'+lab.regression_plan_id);
  assert.deepEqual(p1.cases.map(c=>c.id),p2.cases.map(c=>c.id));assert.equal(p1.summary.ready,false);
  const another=await call('/mock/labs','POST',{},201);assert.notEqual(another.id,lab.id);
  assert.equal(store.get('SELECT count(*) n FROM runs').n,0);
  await call('/projects/'+another.id+'/plans/'+lab.baseline_plan_id,'GET',undefined,404);
});

test('plan execution queues all automated cases atomically and excludes manual checks',async t=>{
  // Browser execution itself is covered by the real-Chromium mock e2e test.
  let releaseBrowser;
  const browser=({signal})=>new Promise((resolve,reject)=>{releaseBrowser=resolve;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});
  const {call,store}=await setup(t,{runnerOptions:{browser}});
  const lab=await call('/mock/labs','POST',{},201),scope='/projects/'+lab.id+'/plans/'+lab.baseline_plan_id;
  await call(scope+'/execute','POST',{authorized:false},400);
  const response=await call(scope+'/execute','POST',{authorized:true},202);
  assert.equal(response.ids.length,8);assert.equal(response.excludedManual,1);
  assert.equal(store.get('SELECT count(*) n FROM runs WHERE plan_id=?',lab.baseline_plan_id).n,8);
  await call(scope+'/execute','POST',{authorized:true},409);
  // Release the synthetic browser dependency and stop all active fixture runs.
  for(const rid of response.ids){const status=store.get('SELECT status FROM runs WHERE id=?',rid)?.status;if(['running','queued'].includes(status))await call('/runs/'+rid+'/cancel','POST',{}).catch(()=>{});}
  releaseBrowser?.();
  for(let i=0;i<100&&store.get("SELECT count(*) n FROM runs WHERE status IN ('queued','running')").n;i++)await wait(10);
  const detail=await call(scope);assert.equal(detail.cases.filter(c=>c.kind==='manual'&&c.status===null).length,1);
  assert.equal(detail.summary.ready,false);
  const manual=detail.cases.find(c=>c.kind==='manual');
  await call('/cases/'+manual.id+'/versions','POST',{title:'Keyboard review v2',kind:'manual',priority:'medium',suite:'Accessibility',steps:'Tab through form',expected:'Visible'},201);
  await call(scope+'/execute','POST',{authorized:true},409);
});

test('CI report imports bind to exact plan, target and revisions, reject replay and never create local runs',async t=>{
  const {call,store,origins}=await setup(t);
  const env=await call('/projects/1/environments','POST',{name:'Fixture for CI',origin:origins.baseline,authorized:true},201);
  const {id}=await call('/projects/1/plans','POST',{title:'CI smoke',case_ids:[1,3],environment_id:env.id},201);
  const other=await call('/projects/1/plans','POST',{title:'CI smoke',case_ids:[1,3],environment_id:env.id},201);
  const scope='/projects/1/plans/'+id,manifest=validateManifest(await call(scope+'/manifest'));
  const sameTitle=validateManifest(await call('/projects/1/plans/'+other.id+'/manifest'));
  assert.notEqual(manifestHash(manifest),manifestHash(sameTitle));
  const dir=await mkdtemp(join(tmpdir(),'testigo-import-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const report=await executeManifest(manifest,{origin:manifest.origin,signal:new AbortController().signal,outputDir:dir});
  // Sample health case targets /health, which intentionally does not exist on this booking fixture.
  assert.equal(report.results[0].status,'failed');
  const upload=(r,expected=201,path=scope)=>call(path+'/ci-imports','POST',{acknowledged:true,report:r},expected);
  await upload({...report,executionMode:'demo'},409);
  await upload({...report,executionOrigin:origins.regression},409);
  await upload({...report,manifestHash:'a'.repeat(64)},409);
  await upload({...report,results:[{...report.results[0],revision:42}]},409);
  await upload({...report,results:[]},400);
  await upload(report,409,'/projects/1/plans/'+other.id);
  await call(scope+'/ci-imports','POST',{acknowledged:false,report},400);
  await upload(report);await upload(report,409);
  const detail=await call(scope);assert.equal(detail.ciImports.length,1);assert.equal(detail.ciImports[0].results[0].status,'failed');assert.equal(detail.ciImports[0].results[0].metrics,undefined);
  assert.equal(store.get('SELECT count(*) n FROM runs').n,0);assert.equal(detail.summary.passed,0);assert.equal(detail.summary.ready,false);
});

test('team project role checks protect mock provision, plan automation and CI imports',async t=>{
  const token='test-only-token-for-mock-team-test-12345',password='Mock-Synthetic-123';
  const {call,base}=await setup(t,{teamMode:true,setupToken:token});
  await call('/mock/labs','POST',{},401);
  await call('/session/setup','POST',{token,username:'owner',display_name:'Owner',password},201);
  const lab=await call('/mock/labs','POST',{},201),scope='/projects/'+lab.id+'/plans/'+lab.baseline_plan_id;
  const user=await call('/team/users','POST',{username:'mock-tester',display_name:'Tester',password},201);
  await call('/projects/'+lab.id+'/members/'+user.id,'PUT',{role:'tester'});
  async function raw(path,method='GET',data,cookie=''){return fetch(base+'/api'+path,{method,headers:{'content-type':'application/json',cookie},...(data!==undefined?{body:JSON.stringify(data)}:{})});}
  const login=await raw('/session/login','POST',{username:'mock-tester',password});let cookie=login.headers.get('set-cookie').split(';')[0];
  const change=await raw('/session/password','POST',{current_password:password,password:'Mock-Replaced-123'},cookie);cookie=change.headers.get('set-cookie').split(';')[0];
  for(const [path,body] of [['/mock/labs',{}],[scope+'/execute',{authorized:true}],[scope+'/ci-imports',{acknowledged:true,report:{}}]])
    assert.equal((await raw(path,'POST',body,cookie)).status,403);
  assert.equal((await raw(scope,'GET',undefined,cookie)).status,200);
});
