import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,writeFile,utimes,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {automation,headerReferences} from '../server/validation.js';
import {resolveRequestHeaders} from '../server/request-headers.js';
import {runApi,runConcurrent} from '../server/api-check.js';
import {runWorkflow} from '../server/workflow-lab.js';
import {executeManifest} from '../scripts/run-plan.js';
import {validateManifest} from '../server/manifest.js';
import {openStore} from '../server/store.js';
import {createApp} from '../server/index.js';

const signal=()=>new AbortController().signal;
async function listen(server,t){server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});return 'http://127.0.0.1:'+server.address().port;}
const config={method:'GET',path:'/check',status:200,contains:'allowed',headers:[{name:'Authorization',ref:'QA_TESTTOKEN'},{name:'X-QA-Tag',ref:'QA_TESTTAG'}]};
const manual={title:'Synthetic check',suite:'Workflow',priority:'high',steps:'Verify expected synthetic behavior',expected:'Expected assertions pass'};
const secret='Bearer SYNTHETIC-ONLY-header-2291';
const state=(origin)=>({
 TESTIGO_HEADER_QA_TESTTOKEN:secret,TESTIGO_HEADER_QA_TESTTOKEN_ORIGIN:origin,TESTIGO_HEADER_QA_TESTTOKEN_NAME:'authorization',
 TESTIGO_HEADER_QA_TESTTAG:'QA synthetic tag',TESTIGO_HEADER_QA_TESTTAG_ORIGIN:origin,TESTIGO_HEADER_QA_TESTTAG_NAME:'x-qa-tag'
});
function bind(t,env){const before={};for(const [key,value] of Object.entries(env)){before[key]=process.env[key];process.env[key]=value;}t.after(()=>{for(const [key,value] of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});}
function client(base){return async(path,method='GET',body)=>{const response=await fetch(base+'/api'+path,{method,...(body!==undefined?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});const raw=await response.text();let value;try{value=JSON.parse(raw);}catch{value=raw;}return {status:response.status,value,raw};};}
async function terminal(req,project,id){for(let i=0;i<100;i++){const r=(await req('/projects/'+project+'/runs/'+id)).value;if(!['queued','running'].includes(r.status))return r;await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('Run not terminal');}

test('header configuration rejects literal values, dangerous names, duplicate names and invalid aliases',()=>{
  assert.deepEqual(headerReferences(config.headers),[{name:'authorization',ref:'QA_TESTTOKEN'},{name:'x-qa-tag',ref:'QA_TESTTAG'}]);
  for(const headers of [
    [{name:'authorization',ref:'A',value:secret}],
    [{name:'Cookie',ref:'A'}],[{name:'Host',ref:'A'}],[{name:'X-Forwarded-Host',ref:'A'}],[{name:'X-Original-URL',ref:'A'}],
    [{name:'Authorization',ref:'A'},{name:'authorization',ref:'B'}],
    [{name:'X-API-Key',ref:'lowercase'}],[{name:'X-API-Key',ref:'RESERVED_NAME'}],[{name:'X-API-Key',ref:'A\nB'}],[{name:'X-API-Key'}],
    Array.from({length:9},(_,i)=>({name:'x-a'+i,ref:'REF'}))
  ])assert.throws(()=>automation('api',{...config,headers}));
  assert.ok(!Object.hasOwn(automation('api',{method:'GET',path:'/health',status:200}),'headers'));
  const origin='http://127.0.0.1:12345';
  assert.equal(resolveRequestHeaders(config,origin,state(origin)).get('authorization'),secret);
  for(const env of [{},state('http://127.0.0.1:12346'),{...state(origin),TESTIGO_HEADER_QA_TESTTOKEN_NAME:'x-qa-tag'},{...state(origin),TESTIGO_HEADER_QA_TESTTOKEN:'a\r\nb'}])
    assert.throws(()=>resolveRequestHeaders(config,origin,env),error=>!error.message.includes(secret));
});

test('actual authenticated API and concurrent requests, redirect isolation, and no raw credential in evidence',async t=>{
  let received=0,redirectHits=0,good=0;
  const redirected=await listen(createServer((req,res)=>{redirectHits++;res.end('unexpected');}),t);
  const origin=await listen(createServer((req,res)=>{
    received++;
    if(req.url==='/redirect'){res.writeHead(302,{location:redirected+'/'});return res.end();}
    const authorized=req.headers.authorization===secret&&req.headers['x-qa-tag']==='QA synthetic tag';
    if(authorized)good++;
    res.writeHead(authorized?200:403);res.end(authorized?'allowed':'denied');
  }),t);
  bind(t,state(origin));
  const logs=[],metrics=[];
  const options={origin,signal:signal(),log:m=>logs.push(m),recordMetrics:m=>metrics.push(m)};
  await runApi({...options,config:automation('api',config)});
  await runConcurrent({...options,config:automation('concurrent',{...config,users:2,rounds:2})});
  assert.equal(good,5);
  assert.equal(metrics.at(-1).passed,4);
  await assert.rejects(runApi({...options,config:automation('api',{...config,path:'/redirect'})}),/Request failed/);
  assert.equal(redirectHits,0);
  const before=received;
  await assert.rejects(runApi({...options,origin:redirected,config:automation('api',config)}),/reference is missing/);
  assert.equal(received,before);assert.equal(redirectHits,0);
  assert.ok(!JSON.stringify({logs,metrics}).includes(secret));
});

test('API saves only references, pinned CLI execution resolves them, and DB evidence omits secret values',async t=>{
  const origin=await listen(createServer((req,res)=>{res.writeHead(req.headers.authorization===secret&&req.headers['x-qa-tag']==='QA synthetic tag'?200:401);res.end('allowed');}),t);
  bind(t,state(origin));
  const store=openStore(':memory:');t.after(()=>store.db.close());
  const app=createApp({store}),base=await listen(app,t),req=client(base);
  const project=(await req('/projects','POST',{name:'Header test'})).value.id,path='/projects/'+project;
  const env=(await req(path+'/environments','POST',{name:'Authorized fixture',origin,authorized:true})).value.id;
  const denied=await req(path+'/cases','POST',{...manual,kind:'api',automation:{...config,headers:[{name:'Authorization',ref:'QA_TESTTOKEN',value:secret}]}});
  assert.equal(denied.status,400);assert.ok(!denied.raw.includes(secret));
  const c=(await req(path+'/cases','POST',{...manual,kind:'api',automation:config})).value.id;
  const run=(await req('/cases/'+c+'/runs','POST',{authorized:true,environment_id:env})).value.id;
  const result=await terminal(req,project,run);assert.equal(result.status,'passed');
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.ok(!JSON.stringify((await req(path)).value).includes(secret));
  const plan=(await req(path+'/plans','POST',{title:'Bound plan',case_ids:[c],environment_id:env})).value.id;
  const manifest=validateManifest((await req(path+'/plans/'+plan+'/manifest')).value);
  assert.equal(manifest.cases[0].automation.headers[0].ref,'QA_TESTTOKEN');
  const outputDir=await mkdtemp(join(tmpdir(),'testigo-headers-'));t.after(()=>rm(outputDir,{recursive:true,force:true}));
  const report=await executeManifest(manifest,{signal:signal(),outputDir});
  assert.equal(report.results[0].status,'passed');
  assert.ok(!JSON.stringify({manifest,report}).includes(secret));
  const demoReport=await executeManifest(manifest,{signal:signal(),outputDir,mode:'demo'});
  assert.equal(demoReport.results[0].status,'failed');assert.match(demoReport.results[0].message,/disabled in demo mode/);
  // Legacy cases and manifests remain valid; a missing secret fails before fetch.
  delete process.env.TESTIGO_HEADER_QA_TESTTOKEN;
  const failed=(await req('/cases/'+c+'/runs','POST',{authorized:true,environment_id:env})).value.id;
  const missing=await terminal(req,project,failed);assert.equal(missing.status,'failed');
  assert.match(missing.notes,/Header reference is missing/);
});

test('workflow lab verifies real healthy CRUD, detects duplicate defect and cleans up after cancellation',async()=>{
  let metrics;
  const config=automation('workflow',{mode:'healthy',records:3});
  await runWorkflow({config,signal:signal(),log:()=>{},recordMetrics:m=>metrics=m});
  assert.equal(metrics.created,3);assert.equal(metrics.updated,3);assert.equal(metrics.duplicatesRejected,1);assert.equal(metrics.remaining,0);assert.equal(metrics.cleanup,'completed');
  assert.equal(metrics.steps.filter(s=>s.step==='Delete and verify absent'&&s.status===404&&s.passed).length,3);
  assert.ok(metrics.steps.every(s=>s.passed));
  await assert.rejects(runWorkflow({config:{...config,mode:'duplicate-demo'},signal:signal(),log:()=>{},recordMetrics:m=>metrics=m}),/Reject duplicate/);
  assert.equal(metrics.created,4);assert.equal(metrics.remaining,0);assert.equal(metrics.cleanup,'completed');
  assert.equal(metrics.steps.filter(s=>s.step==='Reject duplicate'&&!s.passed).length,1);
  const controller=new AbortController();
  await assert.rejects(runWorkflow({config,signal:controller.signal,log:m=>{if(m.startsWith('Create ·'))controller.abort(new Error('Cancelled'));},recordMetrics:m=>metrics=m}),/Cancelled/);
  assert.equal(metrics.created,1);assert.equal(metrics.remaining,0);assert.equal(metrics.cleanup,'completed');
  assert.equal(metrics.steps.at(-1).step,'Delete and verify absent');
});

test('workflow cases and release plans run without a user environment; CLI import remains separate',async t=>{
  const store=openStore(':memory:');t.after(()=>store.db.close());
  const base=await listen(createApp({store}),t),req=client(base);
  const project=(await req('/projects','POST',{name:'Lifecycle lab'})).value.id,path='/projects/'+project;
  const invalid=await req(path+'/cases','POST',{...manual,kind:'workflow',automation:{mode:'healthy',records:30}});assert.equal(invalid.status,400);
  const c=(await req(path+'/cases','POST',{...manual,kind:'workflow',automation:{mode:'healthy',records:2}})).value.id;
  assert.equal((await req('/cases/'+c+'/runs','POST',{authorized:true,environment_id:1})).status,400);
  const plan=(await req(path+'/plans','POST',{title:'Workflow plan',case_ids:[c],environment_id:null})).value.id;
  assert.equal((await req(path+'/plans/'+plan+'/execute','POST',{authorized:false})).status,400);
  const run=(await req(path+'/plans/'+plan+'/execute','POST',{authorized:true})).value.ids[0];
  const result=await terminal(req,project,run);assert.equal(result.status,'passed');assert.equal(result.metrics.cleanup,'completed');assert.equal(result.environment_id,null);
  const manifest=validateManifest((await req(path+'/plans/'+plan+'/manifest')).value);
  assert.equal(manifest.origin,null);assert.equal(manifest.cases[0].kind,'workflow');
  const outputDir=await mkdtemp(join(tmpdir(),'testigo-workflow-'));t.after(()=>rm(outputDir,{recursive:true,force:true}));
  const report=await executeManifest(manifest,{signal:signal(),outputDir});
  assert.equal(report.results[0].status,'passed');assert.equal(report.results[0].metrics.cleanup,'completed');
  const imported=await req(path+'/plans/'+plan+'/ci-imports','POST',{acknowledged:true,report});assert.equal(imported.status,201);
  assert.equal(store.get('SELECT count(*) n FROM runs').n,1);
});

test('evidence management is scoped, lists actual files, previews exact old files and preserves results',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'testigo-evidence-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=openStore(':memory:');t.after(()=>store.db.close());
  const base=await listen(createApp({store,runnerOptions:{evidenceDir:dir}}),t),req=client(base);
  const old=new Date(Date.now()-40*86400000),recent=new Date();
  const other=store.insert('INSERT INTO projects(name) VALUES(?)','Other project');
  const otherCase=store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected) VALUES(?,?,?,?,?,?,?)',other,'Other case','Smoke','high','browser','Open','OK');
  const makeRun=(caseId,status,date)=>store.insert('INSERT INTO runs(case_id,status,started_at,finished_at,notes,evidence) VALUES(?,?,?,?,?,?)',caseId,status,date.toISOString(),date.toISOString(),'Retained result','capture');
  const r=makeRun(2,'failed',old),young=makeRun(2,'passed',recent),active=makeRun(2,'running',old),foreign=makeRun(otherCase,'passed',old),absent=makeRun(2,'failed',old);
  for(const [id,ext,time] of [[r,'png',old],[r,'zip',old],[young,'zip',recent],[active,'zip',old],[foreign,'zip',old]]){
    const file=join(dir,id+'.'+ext);await writeFile(file,'synthetic file '+id+' '+ext);await utimes(file,time,time);
  }
  const target=join(dir,'unrelated.txt');await writeFile(target,'Unrelated!');if(process.platform!=='win32')await symlink(target,join(dir,absent+'.png'));
  const collection=(await req('/projects/1/evidence')).value;
  assert.deepEqual(collection.items.map(i=>[i.runId,i.kind]),[[young,'trace'],[r,'screenshot'],[r,'trace']]);
  assert.equal((await req('/runs/'+active+'/evidence/trace')).status,404);
  assert.equal((await req('/runs/'+absent+'/evidence/screenshot')).status,404);
  assert.equal((await req('/runs/'+r+'/evidence/screenshot')).raw,'synthetic file '+r+' png');
  assert.equal((await req('/runs/'+r+'/evidence/screenshot','DELETE',{confirm:false})).status,400);
  assert.equal((await req('/runs/'+active+'/evidence/trace','DELETE',{confirm:true})).status,409);
  const preview=(await req('/projects/1/evidence/prune','POST',{days:30})).value;
  assert.equal(preview.count,2);
  assert.equal((await req('/projects/'+other+'/evidence/prune','POST',{confirm:true,cutoff:preview.cutoff,token:preview.token})).status,409);
  await writeFile(join(dir,r+'.zip'),'changed trace');await utimes(join(dir,r+'.zip'),old,old);
  assert.equal((await req('/projects/1/evidence/prune','POST',{confirm:true,cutoff:preview.cutoff,token:preview.token})).status,409);
  const next=(await req('/projects/1/evidence/prune','POST',{days:30})).value;
  const result=(await req('/projects/1/evidence/prune','POST',{confirm:true,cutoff:next.cutoff,token:next.token})).value;
  assert.equal(result.removed.length,2);assert.deepEqual(result.errors,[]);
  assert.equal((await req('/runs/'+r+'/evidence/screenshot')).status,404);
  assert.equal(store.get('SELECT status,notes,evidence FROM runs WHERE id=?',r).status,'failed');
  assert.equal(store.get('SELECT notes FROM runs WHERE id=?',r).notes,'Retained result');
  assert.equal(store.get('SELECT evidence FROM runs WHERE id=?',r).evidence,null);
  assert.equal((await req('/projects/1/evidence')).value.removals.length,2);
  assert.equal(await readFile(join(dir,foreign+'.zip'),'utf8'),'synthetic file '+foreign+' zip');
  assert.equal(await readFile(join(dir,active+'.zip'),'utf8'),'synthetic file '+active+' zip');
  assert.equal(await readFile(target,'utf8'),'Unrelated!');
  assert.equal((await req('/runs/'+young+'/evidence/trace','DELETE',{confirm:true})).status,200);
  assert.equal((await req('/projects/1/evidence')).value.items.length,0);
});
