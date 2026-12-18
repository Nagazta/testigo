import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';
import {repositoryName,credentialRef,createGithubIntegration} from '../server/github-integration.js';
import {validateManifest} from '../server/manifest.js';
import {executeManifest} from '../scripts/run-plan.js';
import {compareCI} from '../server/release-summary.js';
import {demoPreset,planPreset} from '../server/ci-presets.js';
const token='SYNTHETIC-ONLY-GITHUB-NOT-A-REAL-TOKEN';
const repo='qa-owner/qa-repo';
const env={TESTIGO_GITHUB_QA_REPO_TOKEN:token,TESTIGO_GITHUB_QA_REPO_REPOSITORY:repo};
const settings={enabled:true,repository:repo,reference:'QA_REPO'};
const bugInput={title:'Synthetic defect',steps:'Open synthetic fixture',expected:'Visible',actual:'Missing',severity:'high'};
const reviewed={confirmed:true,repository:repo,title:'Reviewed synthetic issue',body:'Reviewed synthetic details only'};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function remoteFixture(){
  let next=1,clock=0,fault=null,pause=null;const calls=[],issues=new Map();
  const stamp=()=>new Date(Date.UTC(2026,0,1,0,0,clock++)).toISOString();
  const issue=(id,state='open')=>({number:id,html_url:'https://github.com/'+repo+'/issues/'+id,state,updated_at:stamp()});
  async function fetchImpl(url,options){
    assert.equal(options.redirect,'error');assert.equal(options.headers.authorization,'Bearer '+token);
    assert.equal(options.headers['x-github-api-version'],'2022-11-28');assert.ok(options.signal);
    const m=url.match(/^https:\/\/api\.github\.com\/repos\/qa-owner\/qa-repo\/issues(?:\/(\d+))?$/);assert.ok(m,'Only the fixed GitHub endpoint is used');
    const payload=options.body&&JSON.parse(options.body);calls.push({method:options.method,url,payload});
    if(pause){const waiting=pause;pause=null;await waiting;}
    if(fault==='reject'){fault=null;return response({message:'Must not expose '+token},422);}
    if(options.method==='POST'){
      const row=issue(next++);issues.set(row.number,row);
      if(fault==='ambiguous'){fault=null;throw new Error('Transport failure containing '+token);}
      if(fault==='spoof'){fault=null;return response({...row,html_url:'https://github.com/other/repo/issues/'+row.number},201);}
      return response(row,201);
    }
    const id=Number(m[1]),row=issues.get(id);if(!row)return response({message:'Not found'},404);
    if(options.method==='GET')return response(row);
    assert.deepEqual(Object.keys(payload),['state']);const updated={...row,state:payload.state,updated_at:stamp()};issues.set(id,updated);return response(updated);
  }
  return {calls,issues,fetchImpl,issue,setFault:v=>fault=v,setPause:p=>pause=p,change(id,state){const row=issues.get(id);issues.set(id,{...row,state,updated_at:stamp()});}};
}
async function listen(server,t){server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});return 'http://127.0.0.1:'+server.address().port;}
function client(base){return async(path,method='GET',data)=>{const r=await fetch(base+'/api'+path,{method,...(data!==undefined?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});const raw=await r.text();let value;try{value=JSON.parse(raw);}catch{value=raw;}return {status:r.status,value,raw,headers:r.headers};};}
function syncInput(detail,direction){return {confirmed:true,direction,expectedLocalStatus:detail.localStatus,expectedRemoteState:detail.remote.state,expectedRemoteUpdatedAt:detail.remote.updatedAt};}

test('GitHub configuration validates repository and alias; no outbound request until an explicit reviewed action',async t=>{
  for(const bad of ['https://github.com/a/b','owner/../repo','owner/.','owner/..','owner/repo.git','owner/repo?x','owner/repo#x','owner/repo/other','owner/repo\\other'])assert.throws(()=>repositoryName(bad));
  assert.equal(repositoryName('QA-Owner/QA-Repo'),repo);
  for(const bad of ['raw token','LOWER_TOKEN','lowercase','QA_REPOSITORY','QA\r\nREF'])assert.throws(()=>credentialRef(bad));
  const fixture=remoteFixture(),store=openStore(':memory:');t.after(()=>store.db.close());
  const req=client(await listen(createApp({store,githubOptions:{env,fetchImpl:fixture.fetchImpl}}),t));
  assert.deepEqual((await req('/projects/1/github')).value,{enabled:false,repository:null,reference:null,ready:false});
  const id=(await req('/projects/1/bugs','POST',bugInput)).value.id,path='/bugs/'+id+'/github';
  assert.equal((await req(path+'/create','POST',reviewed)).status,409);
  const configured=await req('/projects/1/github','PUT',settings);assert.equal(configured.value.ready,true);
  assert.ok(!configured.raw.includes(token));
  assert.equal((await req(path+'/create','POST',{...reviewed,confirmed:false})).status,400);
  assert.equal((await req(path+'/create','POST',{...reviewed,repository:'other/repo'})).status,409);
  const secretBody=await req(path+'/create','POST',{...reviewed,body:token});assert.equal(secretBody.status,400);assert.ok(!secretBody.raw.includes(token));
  const state=(await req(path)).value;assert.ok(state.integration.ready);assert.equal(fixture.calls.length,0);
  const created=await req(path+'/create','POST',reviewed);
  assert.equal(created.status,201);assert.equal(created.value.issueUrl,'https://github.com/'+repo+'/issues/1');
  assert.equal(created.value.remote.state,'open');assert.equal(fixture.calls.length,1);
  assert.equal(fixture.calls[0].payload.title,reviewed.title);
  assert.match(fixture.calls[0].payload.body,/^Reviewed synthetic details only\n\n<!-- Testigo creation [a-f0-9-]+ -->$/);
  assert.ok(!JSON.stringify(fixture.calls).includes(bugInput.actual));
  assert.equal((await req(path+'/create','POST',reviewed)).status,409);assert.equal(fixture.calls.length,1);
  assert.ok(!JSON.stringify(store.all('SELECT * FROM github_integrations')).includes(token));
  assert.ok(!JSON.stringify(store.all('SELECT * FROM github_issue_state')).includes(token));
  assert.ok(!JSON.stringify((await req('/projects/1')).value).includes(token));
  // A different repository cannot resolve this credential or send to GitHub.
  assert.equal((await req('/projects/1/github','PUT',{...settings,repository:'other/repo'})).value.ready,false);
  assert.equal((await req(path+'/refresh','POST',{})).status,409);assert.equal(fixture.calls.length,1);
  assert.equal((await req('/projects/1/github','PUT',{enabled:false})).value.enabled,false);
  assert.equal(store.get('SELECT issue_url FROM bugs WHERE id=?',id).issue_url,'https://github.com/'+repo+'/issues/1');
});

test('GitHub sync checks fresh remote state and local status, and changes only the selected direction',async t=>{
  const fixture=remoteFixture(),store=openStore(':memory:');t.after(()=>store.db.close());
  const req=client(await listen(createApp({store,githubOptions:{env,fetchImpl:fixture.fetchImpl}}),t));
  await req('/projects/1/github','PUT',settings);
  const id=(await req('/projects/1/bugs','POST',bugInput)).value.id,path='/bugs/'+id+'/github';
  let state=(await req(path+'/create','POST',reviewed)).value;
  fixture.change(1,'closed');
  // The local state and remote snapshot are checked again immediately before syncing.
  assert.equal((await req(path+'/sync','POST',syncInput(state,'pull'))).status,409);
  assert.equal(store.get('SELECT status FROM bugs WHERE id=?',id).status,'open');
  state=(await req(path+'/refresh','POST',{})).value;assert.equal(state.remote.state,'closed');
  assert.equal((await req(path+'/sync','POST',{...syncInput(state,'pull'),confirmed:false})).status,400);
  state=(await req(path+'/sync','POST',syncInput(state,'pull'))).value;
  assert.equal(state.localStatus,'resolved');assert.equal(fixture.calls.filter(c=>c.method==='PATCH').length,0);
  await req('/bugs/'+id,'PATCH',{status:'open'});
  assert.equal((await req(path+'/sync','POST',syncInput(state,'push'))).status,409);
  state=(await req(path)).value;
  state=(await req(path+'/sync','POST',syncInput(state,'push'))).value;
  assert.equal(state.remote.state,'open');assert.equal(state.localStatus,'open');
  assert.deepEqual(fixture.calls.filter(c=>c.method==='PATCH').map(c=>c.payload),[{state:'open'}]);
  await req('/bugs/'+id,'PATCH',{status:'in_progress'});
  state=(await req(path+'/refresh','POST',{})).value;
  state=(await req(path+'/sync','POST',syncInput(state,'pull'))).value;assert.equal(state.localStatus,'in_progress');
  await req('/bugs/'+id+'/issue','PATCH',{issue_url:'https://github.com/other/repo/issues/1'});
  assert.equal((await req(path)).value.remote,null);
  const count=fixture.calls.length;
  assert.equal((await req(path+'/refresh','POST',{})).status,409);assert.equal(fixture.calls.length,count);
});

test('uncertain creation is durable, no duplicate retry, manual reconciliation and explicit lock clearing',async()=>{
  const fixture=remoteFixture(),store=openStore(':memory:');
  try{
    let service=createGithubIntegration(store,{env,fetchImpl:fixture.fetchImpl});service.settings(1,settings);
    const id=store.insert('INSERT INTO bugs(project_id,title,severity,expected,actual,steps,created_at) VALUES(?,?,?,?,?,?,?)',1,'Synthetic','high','Good','Bad','Try','2026-01-01');
    fixture.setFault('ambiguous');
    await assert.rejects(service.create(id,reviewed),error=>error.status===502&&!error.message.includes(token));
    const attempt=service.detail(id).creation.attempt;assert.equal(service.detail(id).creation.status,'uncertain');
    // New service instance models a process restart; the lock is persisted.
    service=createGithubIntegration(store,{env,fetchImpl:fixture.fetchImpl});
    await assert.rejects(service.create(id,reviewed),error=>error.status===409);
    assert.equal(fixture.calls.length,1);
    service.manualLink(id,'https://github.com/'+repo+'/issues/1');
    assert.equal(service.detail(id).creation.status,'linked');
    assert.equal((await service.refresh(id)).remote.state,'open');
    service.manualLink(id,null);
    await assert.rejects(service.create(id,reviewed),error=>error.status===409);
    assert.throws(()=>service.resetCreation(id,{attempt,confirmed:false}));
    assert.throws(()=>service.resetCreation(id,{attempt:'wrong',confirmed:true}));
    service.resetCreation(id,{attempt,confirmed:true});
    fixture.setFault('reject');await assert.rejects(service.create(id,reviewed),error=>error.status===502&&!error.message.includes(token));
    assert.equal(service.detail(id).creation.status,'rejected');
    fixture.setFault('spoof');await assert.rejects(service.create(id,reviewed),error=>error.status===502);
    assert.equal(service.detail(id).creation.status,'uncertain');
    assert.equal(service.detail(id).issueUrl,null);
  }finally{store.db.close();}
});

test('in-flight GitHub operation blocks concurrent creation and conflicting local mutations',async t=>{
  const fixture=remoteFixture(),store=openStore(':memory:');t.after(()=>store.db.close());
  const req=client(await listen(createApp({store,githubOptions:{env,fetchImpl:fixture.fetchImpl}}),t));
  await req('/projects/1/github','PUT',settings);
  const id=(await req('/projects/1/bugs','POST',bugInput)).value.id,path='/bugs/'+id+'/github';
  let resume;fixture.setPause(new Promise(r=>resume=r));
  const first=req(path+'/create','POST',reviewed);
  try{
    for(let i=0;i<100&&!fixture.calls.length;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(fixture.calls.length,1);
    assert.equal((await req(path+'/create','POST',reviewed)).status,409);
    assert.equal((await req('/bugs/'+id,'PATCH',{status:'resolved'})).status,409);
    assert.equal((await req('/bugs/'+id+'/issue','PATCH',{issue_url:'https://github.com/'+repo+'/issues/99'})).status,409);
    assert.equal((await req('/projects/1/github','PUT',{enabled:false})).status,409);
  }finally{resume();}
  assert.equal((await first).status,201);
  assert.equal(fixture.calls.length,1);
});

test('workflow presets contain manual dispatch, fixed paths, explicit secret references and no secret values',()=>{
  const demo=demoPreset();
  assert.match(demo,/workflow_dispatch:/);assert.match(demo,/ubuntu-latest/);assert.match(demo,/--demo --manifest examples\/demo-plan.json/);
  const manifest={origin:'http://127.0.0.1:3000',cases:[{automation:{headers:[{name:'authorization',ref:'QA_TOKEN'}]}}]};
  const plan=planPreset(27,manifest);
  assert.match(plan,/\[self-hosted, testigo-qa\]/);assert.match(plan,/--authorized --manifest qa\/testigo-plan-27.json/);
  assert.match(plan,/TESTIGO_HEADER_QA_TOKEN: \$\{\{ secrets.TESTIGO_HEADER_QA_TOKEN \}\}/);
  assert.match(plan,/TESTIGO_HEADER_QA_TOKEN_ORIGIN: "http:\/\/127.0.0.1:3000"/);
  assert.match(plan,/github.run_id/);assert.match(plan,/github.run_attempt/);assert.match(plan,/persist-credentials: false/);
  assert.doesNotMatch(plan,/pull_request:|push:|screenshots|\.zip|Bearer /);
  assert.match(plan,/report.json/);assert.match(plan,/junit.xml/);
  assert.throws(()=>planPreset(1,{...manifest,cases:[...manifest.cases,{automation:{headers:[{name:'x-api-key',ref:'QA_TOKEN'}]}}]}));
  assert.throws(()=>planPreset('1; rm -rf /',manifest));
});

test('release reports compare real CLI imports but preserve local readiness, and download scoped presets',async t=>{
  let healthy=true;
  const origin=await listen(createServer((req,res)=>{res.writeHead(healthy?200:500);res.end('synthetic');}),t);
  const store=openStore(':memory:');t.after(()=>store.db.close());
  const req=client(await listen(createApp({store}),t));
  const project=(await req('/projects','POST',{name:'Release | <review>'})).value.id,path='/projects/'+project;
  const other=(await req('/projects','POST',{name:'Other'})).value.id;
  const e=(await req(path+'/environments','POST',{name:'Synthetic target',origin,authorized:true})).value.id;
  const c=(await req(path+'/cases','POST',{title:'Health | <script>',suite:'Smoke',priority:'high',kind:'api',steps:'Check health',expected:'200',automation:{method:'GET',path:'/',status:200}})).value.id;
  const p=(await req(path+'/plans','POST',{title:'Release review',case_ids:[c],environment_id:e})).value.id,planPath=path+'/plans/'+p;
  await req(path+'/requirements','POST',{title:'Health requirement',description:'Service healthy',required:true,case_ids:[c]});
  const manifest=validateManifest((await req(planPath+'/manifest')).value),out=await mkdtemp(join(tmpdir(),'testigo-ci-compare-'));t.after(()=>rm(out,{recursive:true,force:true}));
  const first=await executeManifest(manifest,{signal:new AbortController().signal,outputDir:out});assert.equal(first.results[0].status,'passed');first.generatedAt='2026-01-01T00:00:00.000Z';
  healthy=false;
  const second=await executeManifest(manifest,{signal:new AbortController().signal,outputDir:out});assert.equal(second.results[0].status,'failed');second.generatedAt='2026-01-02T00:00:00.000Z';
  // Import out of order: generation time is the comparison basis, not upload order.
  assert.equal((await req(planPath+'/ci-imports','POST',{acknowledged:true,report:second})).status,201);
  assert.equal((await req(planPath+'/ci-imports','POST',{acknowledged:true,report:first})).status,201);
  const detail=(await req(planPath)).value;
  assert.equal(detail.summary.ready,false);assert.equal(detail.release.localOutcomes.not_run,1);
  assert.equal(detail.release.externalCI.regressions.length,1);assert.equal(detail.release.externalCI.latest.reportId,second.reportId);
  assert.equal(detail.release.externalCI.unverified,true);assert.equal(store.get('SELECT count(*) n FROM runs').n,0);
  const md=await req(planPath+'/release.md');assert.equal(md.status,200);assert.match(md.headers.get('content-disposition'),/testigo-release-/);assert.match(md.raw,/External CI evidence \(unverified\)/);assert.doesNotMatch(md.raw,/<script>/);
  const json=await req(planPath+'/release.json');assert.equal(json.value.readiness.ready,false);assert.equal(json.value.externalCI.regressions.length,1);
  assert.equal((await req('/projects/'+other+'/plans/'+p+'/release.md')).status,404);
  assert.equal((await req('/projects/'+other+'/plans/'+p+'/ci-preset.yml')).status,404);
  assert.match((await req(planPath+'/ci-preset.yml')).raw,/workflow_dispatch/);
  assert.match((await req(path+'/ci-demo.yml')).raw,/--demo/);
  healthy=true;
  const run=(await req(planPath+'/execute','POST',{authorized:true})).value.ids[0];
  for(let n=0;n<100;n++){if(store.get('SELECT status FROM runs WHERE id=?',run).status==='passed')break;await new Promise(r=>setTimeout(r,20));}
  const after=(await req(planPath+'/release.json')).value;assert.equal(after.readiness.ready,true);assert.equal(after.externalCI.regressions.length,1);
});
test('CI comparison excludes cancelled results and different hashes, requires distinct generation times',()=>{
  const first={id:1,manifest_hash:'a',generated_at:'2026-01-01T00:00:00.000Z',results:[{id:1,revision:1,title:'A',status:'failed'},{id:2,revision:1,title:'B',status:'passed'}]};
  const second={id:2,manifest_hash:'a',generated_at:'2026-01-02T00:00:00.000Z',results:[{id:1,revision:1,title:'A',status:'passed'},{id:2,revision:1,title:'B',status:'cancelled'}]};
  const r=compareCI([first,second,{...second,id:3,manifest_hash:'b'}],'a');
  assert.equal(r.recoveries.length,1);assert.equal(r.regressions.length,0);assert.equal(r.incomparable,1);
  assert.equal(compareCI([second,{...second,id:4}],'a').previous,null);
});
