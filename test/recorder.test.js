import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRecorder} from '../server/recorder.js';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';
import {automation} from '../server/validation.js';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(read,predicate){for(let i=0;i<100;i++){const value=await read();if(predicate(value))return value;await pause(10);}throw new Error('Timed out waiting for state');}
const config={projectId:1,environmentId:1,origin:'http://127.0.0.1:4318',path:'/'};
function driver(){
  let hooks;
  return {
    launch:async args=>{hooks=args;args.onReady();await new Promise(resolve=>{if(args.signal.aborted)resolve();else args.signal.addEventListener('abort',resolve,{once:true});});},
    emit:action=>hooks.onAction(action),
    warn:message=>hooks.onWarning(message),
    aborted:()=>hooks.signal.aborted
  };
}
test('recorder sanitizes captured actions, deduplicates input, and stops',async()=>{
  const fake=driver(),manager=createRecorder({launch:fake.launch});
  const session=manager.start(config);
  assert.equal(session.status,'recording');
  fake.emit({type:'fill',selector:'#email',value:'do-not-capture-secret'});
  fake.emit({type:'fill',selector:'#email',value:'do-not-capture-more'});
  fake.emit({type:'click',selector:'#submit'});
  fake.emit({type:'navigate',path:'https://example.com'});
  fake.emit({type:'click',selector:'x'.repeat(251)});
  const captured=manager.current(1);
  assert.deepEqual(captured.steps,[{type:'navigate',path:'/'},{type:'fill',selector:'#email',value:'',needsValue:true},{type:'click',selector:'#submit'}]);
  assert.ok(!JSON.stringify(captured).includes('do-not-capture'));
  assert.equal(manager.current(2),null);
  assert.throws(()=>manager.stop(2,session.id),/not found/i);
  assert.throws(()=>manager.start({...config,projectId:2}),/already active/);
  manager.stop(1,session.id);
  const stopped=await until(()=>manager.current(1),s=>s.status==='stopped');
  assert.equal(fake.aborted(),true);
  assert.equal(stopped.steps.length,3);
  fake.emit({type:'click',selector:'#late'});
  assert.equal(manager.current(1).steps.length,3);
});
test('recording automatically stops before the browser step limit, leaving space for an assertion',async()=>{
  const fake=driver(),manager=createRecorder({launch:fake.launch});
  manager.start(config);
  for(let i=0;i<30;i++)fake.emit({type:'click',selector:'#element'+i});
  const stopped=await until(()=>manager.current(1),s=>s.status==='stopped');
  assert.equal(stopped.steps.length,14);
  assert.match(stopped.message,/limit/);
  const steps=automation('browser',[...stopped.steps,{type:'assertVisible',selector:'h1'}]);
  assert.equal(steps.length,15);
});
test('recording timeout terminates the driver and a new session can start',async()=>{
  const fake=driver(),manager=createRecorder({launch:fake.launch,durationMs:20});
  const first=manager.start(config);
  const stopped=await until(()=>manager.current(1),s=>s.status==='stopped');
  assert.match(stopped.message,/timed out/);assert.equal(fake.aborted(),true);
  const next=manager.start(config);assert.notEqual(next.id,first.id);
  manager.stop(1,next.id);await until(()=>manager.current(1),s=>s.status==='stopped');
});
test('launch failure is exposed without exposing raw browser error details',async()=>{
  const manager=createRecorder({launch:async()=>{throw new Error('private detail that must not leak');}});
  manager.start(config);
  const failed=await until(()=>manager.current(1),s=>s.status==='failed');
  assert.match(failed.message,/could not continue/);assert.ok(!failed.message.includes('private detail'));
});
test('recording rejects unauthorized paths and browser cases require meaningful assertions',()=>{
  const manager=createRecorder({launch:async()=>{throw new Error('must not launch');}});
  for(const path of ['//example.com','/\\evil','/login?token=secret','/#secret'])assert.throws(()=>manager.start({...config,path}));
  assert.throws(()=>manager.start({...config,origin:'https://example.com'}));
  assert.throws(()=>automation('browser',[{type:'navigate',path:'/'}]),/assertion/);
  const steps=automation('browser',[{type:'navigate',path:'/'},{type:'fill',selector:'#name',value:' a '},{type:'assertText',selector:'p',value:'a'}]);
  assert.equal(steps[1].value,' a ');
});
test('recorder API enforces project, origin, and explicit authorization and returns reviewable actions',async t=>{
  const store=openStore(':memory:'),fake=driver();
  const app=createApp({store,recorderOptions:{launch:fake.launch}});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  const base='http://127.0.0.1:'+app.address().port;
  t.after(()=>{app.close();store.db.close();});
  const other=store.insert('INSERT INTO projects(name) VALUES(?)','Other project');
  async function req(path,method='GET',data,headers={}){const r=await fetch(base+'/api'+path,{method,headers:{...headers,...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});return [r.status,await r.json()];}
  const p='/projects/1/recorder';
  assert.equal((await req(p,'POST',{environment_id:1,path:'/',authorized:false}))[0],400);
  assert.equal((await req('/projects/'+other+'/recorder','POST',{environment_id:1,path:'/',authorized:true}))[0],403);
  assert.equal((await req(p,'POST',{environment_id:1,path:'//other.com',authorized:true}))[0],400);
  assert.equal((await req(p,'POST',{environment_id:1,path:'/',authorized:true},{origin:'https://example.com'}))[0],403);
  const [status,result]=await req(p,'POST',{environment_id:1,path:'/',authorized:true});
  assert.equal(status,202);assert.ok(result.recording.id);
  fake.emit({type:'click',selector:'button'});
  assert.equal((await req(p))[1].recording.steps.length,2);
  assert.equal((await req('/projects/'+other+'/recorder'))[1].recording,null);
  assert.equal((await req('/projects/'+other+'/recorder/'+result.recording.id+'/stop','POST',{}))[0],404);
  assert.equal((await req(p+'/'+result.recording.id+'/stop','POST',{}))[0],200);
  const final=await until(async()=> (await req(p))[1].recording,s=>s.status==='stopped');
  const browserCase={title:'Recorded',suite:'Smoke',priority:'high',kind:'browser',steps:'Click',expected:'Visible',automation:final.steps};
  assert.equal((await req('/projects/1/cases','POST',browserCase))[0],400);
  browserCase.automation.push({type:'assertVisible',selector:'h1'});
  assert.equal((await req('/projects/1/cases','POST',browserCase))[0],201);
});
