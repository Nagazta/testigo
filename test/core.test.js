import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openStore} from '../server/store.js';
import {createApp,createDemo} from '../server/index.js';
import {target,localOrigin,automation} from '../server/validation.js';
import {runApi} from '../server/runner.js';
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('validation rejects remote, credential-bearing and control-plane origins',()=>{
  assert.equal(localOrigin('http://127.0.0.1:3000/'),'http://127.0.0.1:3000');
  for(const url of ['https://example.com','http://localhost','http://x:y@localhost:3000','http://localhost:4317','http://localhost:3000/foo'])assert.throws(()=>localOrigin(url));
  for(const path of ['//example.com','/\\evil','https://example.com'])assert.throws(()=>target('http://localhost:3000',path));
  assert.throws(()=>automation('api',{path:'/',method:'DELETE',status:200}));
  assert.throws(()=>automation('browser',[{type:'click',selector:'button'}]));
});
test('SQLite persistence and project isolation',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'testigo-')),path=join(dir,'store.sqlite');
  try{
    let s=openStore(path);const pid=s.insert('INSERT INTO projects(name) VALUES(?)','Persist me');s.db.close();
    s=openStore(path);assert.equal(s.get('SELECT name FROM projects WHERE id=?',pid).name,'Persist me');assert.equal(s.all('SELECT * FROM cases WHERE project_id=?',pid).length,0);s.db.close();
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('real API assertions pass and fail against local fixture',async t=>{
  const demo=createDemo();const origin=await listen(demo);t.after(()=>demo.close());
  const logs=[];const signal=new AbortController().signal;
  await runApi({origin,config:{method:'GET',path:'/health',status:200,contains:'healthy'},signal,log:m=>logs.push(m)});
  assert.match(logs.at(-1),/passed/);
  await assert.rejects(runApi({origin,config:{method:'GET',path:'/missing',status:200,contains:''},signal,log:()=>{}}),/received 404/);
});
test('end-to-end project, manual result, bug, automated API run and authorization',async t=>{
  const store=openStore(':memory:');const app=createApp({store});const demo=createDemo();const base=await listen(app),origin=await listen(demo);t.after(()=>{app.close();demo.close();store.db.close();});
  async function req(path,method='GET',data,headers={}){const res=await fetch(base+'/api'+path,{method,headers:{...headers,...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});return [res.status,await res.json()];}
  const [status,p]=await req('/projects','POST',{name:'Integration fixture',description:'tests'});assert.equal(status,201);
  assert.equal((await req('/projects','POST',{name:'Integration fixture'}))[0],409);
  const [es,e]=await req('/projects/'+p.id+'/environments','POST',{name:'Local',origin,authorized:true});assert.equal(es,201);
  assert.equal((await req('/projects/'+p.id+'/environments','POST',{name:'Remote',origin:'https://example.com',authorized:true}))[0],400);
  const c={title:'Manual case',suite:'Smoke',kind:'manual',priority:'high',steps:'Click',expected:'Visible'};
  const [cs,mc]=await req('/projects/'+p.id+'/cases','POST',c);assert.equal(cs,201);
  assert.equal((await req('/cases/'+mc.id+'/runs','POST',{status:'failed',notes:''}))[0],400);
  const [rs,mr]=await req('/cases/'+mc.id+'/runs','POST',{status:'failed',notes:'Not visible'});assert.equal(rs,201);
  assert.equal((await req('/cases/'+mc.id,'PUT',c))[0],409);
  const [bs,bug]=await req('/projects/'+p.id+'/bugs','POST',{title:'Missing element',severity:'high',expected:'Visible',actual:'Missing',steps:'Click',run_id:mr.id});assert.equal(bs,201);
  assert.equal((await req('/bugs/'+bug.id,'PATCH',{status:'resolved'}))[0],200);
  const [,ac]=await req('/projects/'+p.id+'/cases','POST',{...c,title:'API health',kind:'api',automation:{method:'GET',path:'/health',status:200,contains:'healthy'}});
  assert.equal((await req('/cases/'+ac.id+'/runs','POST',{environment_id:e.id,authorized:false}))[0],400);
  assert.equal((await req('/cases/'+ac.id+'/runs','POST',{environment_id:1,authorized:true}))[0],403);
  const [as,ar]=await req('/cases/'+ac.id+'/runs','POST',{environment_id:e.id,authorized:true});assert.equal(as,202);
  let result;
  for(let i=0;i<50;i++){const [,d]=await req('/projects/'+p.id);result=d.runs.find(r=>r.id===ar.id);if(result.status==='passed')break;await wait(20);}
  assert.equal(result.status,'passed');assert.ok(result.logs.length>1);
  const [,snapshot]=await req('/projects/'+p.id);assert.equal(snapshot.bugs[0].status,'resolved');assert.equal(snapshot.cases.length,2);
  assert.equal((await req('/projects','POST',{name:'Exploit'},{origin:'https://untrusted.example'}))[0],403);
});
test('queued and running automation can be cancelled',async t=>{
  const store=openStore(':memory:');
  const api=({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const app=createApp({store,runnerOptions:{api}});const base=await listen(app);t.after(()=>{app.close();store.db.close()});
  async function post(path,data){const r=await fetch(base+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});return r.json();}
  const a=await post('/cases/1/runs',{environment_id:1,authorized:true});const b=await post('/cases/1/runs',{environment_id:1,authorized:true});
  await post('/runs/'+b.id+'/cancel',{});await post('/runs/'+a.id+'/cancel',{});
  await wait(50);
  assert.equal(store.get('SELECT status FROM runs WHERE id=?',a.id).status,'cancelled');
  assert.equal(store.get('SELECT status FROM runs WHERE id=?',b.id).status,'cancelled');
});
