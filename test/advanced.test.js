import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../server/store.js';
import {createApp,createDemo} from '../server/index.js';
import {automation} from '../server/validation.js';
import {checkApi,runConcurrent} from '../server/api-check.js';
import {runRace} from '../server/race-lab.js';
import {parseManualCases} from '../server/csv.js';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
const signal=()=>new AbortController().signal;
const baseConfig={method:'GET',path:'/health',status:200,jsonAssertion:{path:'status',expected:'healthy'}};
const manual={title:'Original',suite:'Regression',priority:'high',kind:'manual',steps:'Submit',expected:'Success'};

test('legacy SQLite database upgrades without losing cases or historical runs',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'testigo-upgrade-')),path=join(dir,'legacy.sqlite');
  try{
    const old=new DatabaseSync(path);
    old.exec(`
      CREATE TABLE projects(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,description TEXT NOT NULL DEFAULT '');
      CREATE TABLE cases(id INTEGER PRIMARY KEY,project_id INTEGER NOT NULL,title TEXT NOT NULL,suite TEXT NOT NULL,priority TEXT NOT NULL,kind TEXT NOT NULL,steps TEXT NOT NULL,expected TEXT NOT NULL,automation TEXT);
      CREATE TABLE runs(id INTEGER PRIMARY KEY,case_id INTEGER NOT NULL,environment_id INTEGER,status TEXT NOT NULL,started_at TEXT NOT NULL,finished_at TEXT,notes TEXT NOT NULL DEFAULT '',logs TEXT NOT NULL DEFAULT '[]',evidence TEXT);
      INSERT INTO projects VALUES(1,'Legacy','');
      INSERT INTO cases VALUES(1,1,'Original','Smoke','high','manual','Click','Visible',NULL);
      INSERT INTO runs(id,case_id,status,started_at,notes) VALUES(1,1,'passed','2026-01-01','Preserved evidence');
    `);old.close();
    const upgraded=openStore(path);
    assert.equal(upgraded.get('SELECT revision FROM cases WHERE id=1').revision,1);
    assert.equal(upgraded.get('SELECT notes FROM runs WHERE id=1').notes,'Preserved evidence');
    assert.equal(upgraded.get('SELECT metrics FROM runs WHERE id=1').metrics,null);
    upgraded.db.close();const reopened=openStore(path);reopened.db.close();
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('real concurrent requests overlap, enforce JSON assertions and report latency percentiles',async t=>{
  let active=0,peak=0;
  const server=createServer(async(req,res)=>{
    active++;peak=Math.max(peak,active);await pause(45);active--;
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({status:'healthy',secret:'not retained',nested:{count:3}}));
  });
  const origin=await listen(server);t.after(()=>server.close());
  const config=automation('concurrent',{...baseConfig,users:3,rounds:2});
  let metrics;
  await runConcurrent({origin,config,signal:signal(),log:()=>{},recordMetrics:m=>metrics=m});
  assert.ok(peak>=2);assert.equal(metrics.count,6);assert.equal(metrics.passed,6);
  assert.ok(metrics.p50Ms>=30&&metrics.p95Ms>=metrics.p50Ms&&metrics.maxMs>=metrics.p95Ms);
  assert.ok(!JSON.stringify(metrics).includes('not retained'));
  assert.equal((await checkApi({origin,config:{...baseConfig,jsonAssertion:{path:'nested.count',expected:3}},signal:signal()})).passed,true);
  assert.equal((await checkApi({origin,config:{...baseConfig,jsonAssertion:{path:'nested.count',expected:'3'}},signal:signal()})).passed,false);
  assert.match((await checkApi({origin,config:{...baseConfig,maxLatencyMs:10},signal:signal()})).message,/latency budget/);
  await assert.rejects(runConcurrent({origin,config:{...config,rounds:1,status:404},signal:signal(),log:()=>{}}),/3\/3 requests failed/);
  for(const invalid of [{users:11},{rounds:6},{method:'POST'},{method:'HEAD'}])assert.throws(()=>automation('concurrent',{...config,...invalid}));
  assert.throws(()=>automation('api',{...baseConfig,jsonAssertion:{path:'__proto__.x',expected:true}}));
});

test('disposable reservation fixture detects double booking and always reports cleanup',async()=>{
  let metrics;
  const opts={signal:signal(),log:()=>{},recordMetrics:m=>metrics=m};
  await runRace({...opts,config:automation('race',{mode:'atomic',participants:5})});
  assert.equal(metrics.reserved,1);assert.equal(metrics.conflicts,4);assert.equal(metrics.cleanup,'completed');assert.equal(metrics.invariant,true);
  await assert.rejects(runRace({...opts,config:{mode:'unsafe-demo',participants:5}}),/invariant violated/);
  assert.equal(metrics.reserved,5);assert.equal(metrics.invariant,false);assert.equal(metrics.cleanup,'completed');
  const controller=new AbortController();
  await assert.rejects(runRace({...opts,signal:controller.signal,config:{mode:'unsafe-demo',participants:5},log:m=>{if(m.startsWith('Created'))controller.abort();}}));
  assert.equal(metrics.cleanup,'completed');
});

test('CSV parser handles multiline cells and rejects malformed input',()=>{
  const header='title,suite,priority,steps,expected\r\n';
  const result=parseManualCases('\uFEFF'+header+'"Check, form",Smoke,high,"Line one\nLine ""two""",Visible\r\n');
  assert.equal(result[0].title,'Check, form');assert.equal(result[0].steps,'Line one\nLine "two"');
  assert.throws(()=>parseManualCases(header+'"unclosed'));
  assert.throws(()=>parseManualCases(header+'A,Smoke,high,Step'));
  assert.throws(()=>parseManualCases(header+Array(101).fill('A,Smoke,high,Step,Visible').join('\n')));
});

test('revision history, CSV import/export and actual runner metrics persist through the API',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),demo=createDemo();
  const base=await listen(app),origin=await listen(demo);
  t.after(()=>{app.close();demo.close();store.db.close();});
  async function req(path,method='GET',data){
    const r=await fetch(base+'/api'+path,{method,...(data?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});
    return [r.status,await r.json()];
  }
  const [,project]=await req('/projects','POST',{name:'Advanced fixture'});
  const path='/projects/'+project.id;
  const [,other]=await req('/projects','POST',{name:'Other'});
  const [,env]=await req(path+'/environments','POST',{name:'Local',origin,authorized:true});
  const [,otherEnv]=await req('/projects/'+other.id+'/environments','POST',{name:'Other local',origin,authorized:true});
  const [,old]=await req(path+'/cases','POST',manual);
  assert.equal((await req('/cases/'+old.id+'/runs','POST',{status:'passed'}))[0],201);
  const [vStatus,next]=await req('/cases/'+old.id+'/versions','POST',{...manual,title:'Updated'});
  assert.equal(vStatus,201);assert.equal(next.revision,2);
  assert.equal((await req('/cases/'+old.id,'PUT',manual))[0],409);
  assert.equal((await req('/cases/'+old.id+'/versions','POST',manual))[0],409);
  assert.equal((await req('/cases/'+old.id+'/runs','POST',{status:'passed'}))[0],409);
  let [,snapshot]=await req(path);
  assert.equal(snapshot.cases.find(c=>c.id===old.id).superseded_by,next.id);
  assert.equal(snapshot.cases.find(c=>c.id===next.id).latest_status,null);
  assert.equal(snapshot.runs[0].title,'Original');assert.equal(snapshot.runs[0].revision,1);
  assert.equal((await req('/cases/'+next.id+'/runs','POST',{status:'passed'}))[0],201);
  const h='title,suite,priority,steps,expected\n';
  assert.equal((await req(path+'/cases/import','POST',{csv:h+'Valid,Smoke,high,Step,Visible\nInvalid,Smoke,invalid,Step,Visible'}))[0],400);
  assert.equal((await req(path))[1].cases.length,2);
  assert.equal((await req(path+'/cases/import','POST',{csv:h+'=2+2,Smoke,high,"Step\nTwo",Visible'}))[0],201);
  const csv=await (await fetch(base+'/api'+path+'/cases.csv')).text();
  assert.ok(csv.includes('"\'=2+2"'));assert.ok(csv.includes('Updated'));assert.ok(csv.includes('Original'));
  assert.equal((await req('/projects/'+other.id))[1].cases.length,0);
  const [,con]=await req(path+'/cases','POST',{...manual,title:'Concurrent',kind:'concurrent',automation:{...baseConfig,users:3,rounds:1}});
  const [,race]=await req(path+'/cases','POST',{...manual,title:'Race',kind:'race',automation:{mode:'unsafe-demo',participants:3}});
  assert.equal((await req('/cases/'+con.id+'/runs','POST',{environment_id:otherEnv.id,authorized:true}))[0],403);
  assert.equal((await req('/cases/'+race.id+'/runs','POST',{environment_id:env.id,authorized:true}))[0],400);
  assert.equal((await req('/cases/'+race.id+'/runs','POST',{authorized:false}))[0],400);
  const [cs,cr]=await req('/cases/'+con.id+'/runs','POST',{environment_id:env.id,authorized:true});
  const [rs,rr]=await req('/cases/'+race.id+'/runs','POST',{authorized:true});
  assert.equal(cs,202);assert.equal(rs,202);
  for(let i=0;i<100;i++){
    [,snapshot]=await req(path);
    if([cr,rr].every(run=>['passed','failed'].includes(snapshot.runs.find(r=>r.id===run.id)?.status)))break;
    await pause(20);
  }
  const concurrent=snapshot.runs.find(r=>r.id===cr.id),lab=snapshot.runs.find(r=>r.id===rr.id);
  assert.equal(concurrent.status,'passed');assert.equal(concurrent.metrics.passed,3);
  assert.equal(lab.status,'failed');assert.equal(lab.metrics.reserved,3);assert.equal(lab.metrics.cleanup,'completed');
});
