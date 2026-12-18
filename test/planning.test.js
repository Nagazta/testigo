import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {openStore} from '../server/store.js';
import {createApp,createDemo} from '../server/index.js';
import {validateManifest,toJUnit} from '../scripts/run-plan.js';
import {issueUrl} from '../server/planning.js';
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const manual={title:'Plan manual',suite:'Release',priority:'high',kind:'manual',steps:'Click',expected:'Visible'};
test('requirements trace current lineages, plan revisions are immutable and unplanned results cannot satisfy release gate',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);t.after(()=>{app.close();store.db.close()});
  async function req(path,method='GET',data){const res=await fetch(base+'/api'+path,{method,...(data?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});return [res.status,await res.json()];}
  const [,project]=await req('/projects','POST',{name:'Release'}),path='/projects/'+project.id;
  const [,other]=await req('/projects','POST',{name:'Other'});
  const [,c]=await req(path+'/cases','POST',manual);
  assert.equal((await req(path+'/requirements','POST',{title:'Coverage',description:'Accept',required:true,case_ids:[1]}))[0],400);
  const [,r]=await req(path+'/requirements','POST',{title:'Coverage',description:'Accept',required:true,case_ids:[c.id]});
  const [,p]=await req(path+'/plans','POST',{title:'Release candidate',case_ids:[c.id],environment_id:null});
  const planPath=path+'/plans/'+p.id;
  assert.equal((await req('/projects/'+other.id+'/plans/'+p.id))[0],404);
  assert.equal((await req('/cases/'+c.id,'PUT',manual))[0],409);
  await req('/cases/'+c.id+'/runs','POST',{status:'passed'});
  let [,detail]=await req(planPath);assert.equal(detail.summary.passed,0);assert.equal(detail.summary.ready,false);
  assert.equal((await req('/cases/3/runs','POST',{status:'passed',plan_id:p.id}))[0],403);
  const [,run]=await req('/cases/'+c.id+'/runs','POST',{status:'passed',plan_id:p.id,environment_id:null});
  [,detail]=await req(planPath);assert.equal(detail.cases[0].run_id,run.id);assert.equal(detail.summary.ready,true);
  const [,bug]=await req(path+'/bugs','POST',{title:'Release blocker',severity:'critical',steps:'Click',expected:'Visible',actual:'Missing'});
  assert.equal((await req(planPath))[1].summary.blockingBugs,1);assert.equal((await req(planPath))[1].summary.ready,false);
  await req('/bugs/'+bug.id,'PATCH',{status:'resolved'});assert.equal((await req(planPath))[1].summary.ready,true);
  const [,rev]=await req('/cases/'+c.id+'/versions','POST',{...manual,title:'Updated plan case'});
  [,detail]=await req(planPath);assert.equal(detail.summary.outdated,1);assert.equal(detail.summary.ready,false);assert.equal(detail.coverage[0].planned,0);
  const [,planning]=await req(path+'/planning');assert.deepEqual(planning.requirements[0].root_ids,[c.id]);assert.equal(planning.events.length,2);
  const [,next]=await req(path+'/plans','POST',{title:'Updated plan',case_ids:[rev.id],environment_id:null});
  assert.equal((await req(path+'/plans/'+next.id))[1].coverage[0].planned,1);
  assert.equal((await req(path+'/requirements/'+r.id,'PUT',{title:'Updated',description:'Accept',required:false,case_ids:[rev.id]}))[0],200);
  assert.equal((await req('/projects/'+other.id+'/requirements/'+r.id,'PUT',{title:'Invalid',description:'Accept',required:false,case_ids:[]}))[0],404);
  assert.equal((await req('/bugs/'+bug.id+'/issue','PATCH',{issue_url:'https://evil.example/owner/repo/issues/1'}))[0],400);
  assert.equal((await req('/bugs/'+bug.id+'/issue','PATCH',{issue_url:'https://github.com/owner/repo/issues/123'}))[0],200);
  assert.equal((await req(path))[1].bugs[0].issue_url,'https://github.com/owner/repo/issues/123');
  assert.equal((await req('/bugs/'+bug.id+'/issue','PATCH',{issue_url:''}))[0],200);
  assert.equal((await req(path))[1].bugs[0].issue_url,null);
});
test('automated plan pins authorized environment and exports only real automation',async t=>{
  const store=openStore(':memory:'),demo=createDemo(),origin=await listen(demo),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();demo.close();store.db.close();});
  async function req(path,method='GET',data){const res=await fetch(base+'/api'+path,{method,...(data?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});return [res.status,await res.json()];}
  const [,env]=await req('/projects/1/environments','POST',{name:'Fixture',origin,authorized:true});
  assert.equal((await req('/projects/1/plans','POST',{title:'Wrong',case_ids:[1],environment_id:null}))[0],400);
  const [,plan]=await req('/projects/1/plans','POST',{title:'Automated',case_ids:[1,3],environment_id:env.id});
  const path='/projects/1/plans/'+plan.id;
  const [ms,m]=await req(path+'/manifest');assert.equal(ms,200);assert.equal(m.excludedManual,1);assert.equal(m.cases.length,1);assert.equal(m.origin,origin);
  assert.equal((await req('/cases/1/runs','POST',{plan_id:plan.id,environment_id:1,authorized:true}))[0],400);
  assert.equal((await req('/cases/1/runs','POST',{plan_id:plan.id,environment_id:env.id,authorized:false}))[0],400);
  const [status,run]=await req('/cases/1/runs','POST',{plan_id:plan.id,environment_id:env.id,authorized:true});assert.equal(status,202);
  let result;for(let i=0;i<50;i++){[,result]=await req(path);if(result.cases[0].status==='passed')break;await wait(20);}
  assert.equal(result.cases[0].run_id,run.id);assert.equal(result.cases[0].status,'passed');assert.equal(result.summary.ready,false);
});
test('CI manifest rejects remote or unsupported targets, ambiguous IDs and invalid GitHub links',()=>{
  const manifest={schema:1,title:'Fixture',origin:'http://localhost:3000',cases:[{id:1,title:'Health',revision:1,kind:'api',automation:{method:'GET',path:'/health',status:200}}]};
  assert.equal(validateManifest(manifest).cases.length,1);
  assert.throws(()=>validateManifest({...manifest,origin:'https://remote.example'}));
  assert.throws(()=>validateManifest({...manifest,cases:[manifest.cases[0],manifest.cases[0]]}));
  assert.throws(()=>validateManifest({...manifest,cases:[{...manifest.cases[0],kind:'manual'}]}));
  for(const bad of ['https://github.com/a/b/issues/0','https://github.com/a/../issues/1','https://github.com/a/b/issues/1?x=y','http://github.com/a/b/issues/1'])assert.throws(()=>issueUrl(bad));
  assert.match(toJUnit({title:'<plan>',durationMs:10,results:[{title:'A & B',revision:1,kind:'api',status:'failed',durationMs:1,message:'<failure>'}]}),/A &amp; B/);
});
test('CLI runs the real demo and writes JSON/JUnit, returning failure when assertions fail',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'testigo-cli-'));
  async function invoke(args){const child=spawn(process.execPath,['scripts/run-plan.js',...args],{stdio:'ignore'});return (await once(child,'exit'))[0];}
  try{
    assert.equal(await invoke(['--manifest','examples/demo-plan.json','--out',dir]),2);
    assert.equal(await invoke(['--demo','--manifest','examples/demo-plan.json','--out',dir]),0);
    const runs=await readdir(dir);assert.equal(runs.length,1);
    const report=JSON.parse(await readFile(join(dir,runs[0],'report.json'),'utf8'));assert.equal(report.results.length,4);assert.ok(report.results.every(r=>r.status==='passed'));
    const junit=await readFile(join(dir,runs[0],'junit.xml'),'utf8');assert.match(junit,/failures="0"/);
    const manifest=JSON.parse(await readFile('examples/demo-plan.json','utf8'));manifest.cases[0].automation.status=404;
    const input=join(dir,'failed.json');await writeFile(input,JSON.stringify(manifest));
    assert.equal(await invoke(['--demo','--manifest',input,'--out',dir]),1);
  }finally{await rm(dir,{recursive:true,force:true});}
});
