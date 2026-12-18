import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';

const token='test-only-setup-token-not-a-real-secret-12345';
const password='Synthetic-Initial-123';
const replacement='Synthetic-Replaced-456';
const manual={title:'Review form',suite:'Smoke',priority:'medium',kind:'manual',steps:'Open the form',expected:'Visible'};
async function fixture(t,{teamMode=true,setupToken=token,store=openStore(':memory:')}={}){
  const app=createApp({store,teamMode,setupToken});app.listen(0,'127.0.0.1');await once(app,'listening');
  const base='http://127.0.0.1:'+app.address().port;
  t.after(async()=>{await new Promise(resolve=>app.close(resolve));store.db.close();});
  function client(){
    let cookie='';
    const call=async(path,method='GET',body,expected=200,headers={})=>{
      const response=await fetch(base+'/api'+path,{method,headers:{...(cookie?{cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
      const setCookie=response.headers.get('set-cookie');
      if(setCookie)cookie=setCookie.split(';')[0];
      const content=await response.text();
      let value;try{value=JSON.parse(content);}catch{value=content;}
      assert.equal(response.status,expected,`${method} ${path}: ${content.slice(0,500)}`);
      return {value,cookie: setCookie};
    };
    return {call,get cookie(){return cookie;}};
  }
  const owner=client(),anonymous=client();
  async function bootstrap(){
    const r=await owner.call('/session/setup','POST',{token,username:'owner',display_name:'Workspace Owner',password},201);
    return r;
  }
  async function createMember(name,project,role){
    const {value:{id}}=await owner.call('/team/users','POST',{username:name,display_name:name,password},201);
    if(project)await owner.call('/projects/'+project+'/members/'+id,'PUT',{role});
    const member=client();
    const r=await member.call('/session/login','POST',{username:name,password});
    assert.equal(r.value.user.must_change,true);
    await member.call('/projects','GET',undefined,403);
    await member.call('/session/password','POST',{current_password:password,password:replacement});
    return {id,member};
  }
  return {store,owner,anonymous,client,bootstrap,createMember};
}
test('team bootstrap, cookie properties, hash storage, authentication and no downgrade',async t=>{
  const {store,owner,anonymous,bootstrap,client}=await fixture(t);
  assert.deepEqual((await anonymous.call('/session')).value,{mode:'team',setup:true,user:null});
  await anonymous.call('/projects','GET',undefined,401);
  await anonymous.call('/projects/1/cases.csv','GET',undefined,401);
  await anonymous.call('/session/setup','POST',{token:'wrong',username:'fake',display_name:'Fake',password},403);
  const r=await bootstrap();assert.ok(r.cookie.includes('HttpOnly'));assert.ok(r.cookie.includes('SameSite=Strict'));
  assert.ok(!r.value.user.password_hash);
  assert.notEqual(store.get('SELECT password_hash FROM users').password_hash,password);
  assert.notEqual(store.get('SELECT token_hash FROM sessions').token_hash,owner.cookie.split('=')[1]);
  await anonymous.call('/session/setup','POST',{token,username:'other',display_name:'Other',password},409);
  await anonymous.call('/session/login','POST',{username:'missing',password},401);
  await anonymous.call('/session/login','POST',{username:'owner',password:'wrong'},401);
  await owner.call('/projects','GET');
  await owner.call('/projects','POST',{name:'Cross-origin forbidden'},403,{origin:'https://evil.example'});
  const other=client();await other.call('/session/login','POST',{username:'owner',password});
  await owner.call('/session/password','POST',{current_password:password,password:replacement});
  await other.call('/projects','GET',undefined,401);
  await owner.call('/projects');
  // Test stored team lock even if the environment flag is removed.
  const restarted=createApp({store,teamMode:false,setupToken:undefined});restarted.listen(0,'127.0.0.1');await once(restarted,'listening');
  try{const res=await fetch('http://127.0.0.1:'+restarted.address().port+'/api/projects');assert.equal(res.status,401);}finally{await new Promise(r=>restarted.close(r));}
  await owner.call('/session/logout','POST',{});await owner.call('/projects','GET',undefined,401);
  const events=store.all('SELECT * FROM audit_events');assert.ok(events.some(e=>e.action==='signed_out'));assert.ok(!JSON.stringify(events).includes(password));
});
test('scoped project roles, assignments, revisions and audit attribution',async t=>{
  const {store,owner,bootstrap,createMember}=await fixture(t);await bootstrap();
  const {value:{id:project}}=await owner.call('/projects','POST',{name:'Team project'},201);
  const {value:{id:privateProject}}=await owner.call('/projects','POST',{name:'Private project'},201);
  const {value:{id:privateCase}}=await owner.call('/projects/'+privateProject+'/cases','POST',manual,201);
  const {value:{id:privateRun}}=await owner.call('/cases/'+privateCase+'/runs','POST',{status:'passed'},201);
  const {value:{id:privateBug}}=await owner.call('/projects/'+privateProject+'/bugs','POST',{title:'Private bug',steps:'Open',expected:'Good',actual:'Bad',severity:'high'},201);
  const lead=await createMember('lead',project,'lead'),tester=await createMember('tester',project,'tester'),viewer=await createMember('viewer',project,'viewer');
  assert.deepEqual((await tester.member.call('/projects')).value.map(p=>p.id),[project]);
  for(const path of ['/projects/'+privateProject,'/projects/'+privateProject+'/github','/bugs/'+privateBug+'/github','/projects/'+privateProject+'/evidence','/runs/'+privateRun+'/evidence','/projects/'+privateProject+'/planning','/projects/'+privateProject+'/report.html','/projects/'+privateProject+'/cases.csv','/runs/'+privateRun+'/evidence/trace','/projects/'+privateProject+'/runs/'+privateRun])
    await tester.member.call(path,'GET',undefined,404);
  await tester.member.call('/cases/'+privateCase+'/runs','POST',{status:'passed'},404);
  await tester.member.call('/bugs/'+privateBug,'PATCH',{status:'closed'},404);
  await tester.member.call('/runs/'+privateRun+'/cancel','POST',{},404);
  await tester.member.call('/team/users','GET',undefined,403);
  await tester.member.call('/projects/'+project+'/evidence','GET');
  await viewer.member.call('/projects/'+project+'/evidence','GET');
  for(const participant of [lead,tester,viewer]){
    await participant.member.call('/projects/'+project+'/evidence/prune','POST',{days:30},403);
  }
  await tester.member.call('/runs/'+privateRun+'/evidence/trace','DELETE',{confirm:true},404);
  await owner.call('/projects/'+project+'/evidence/prune','POST',{days:30});
  await tester.member.call('/projects','POST',{name:'Forbidden'},403);
  await lead.member.call('/projects/'+project+'/members/'+viewer.id,'PUT',{role:'lead'},403);
  const {value:{id:caseId}}=await lead.member.call('/projects/'+project+'/cases','POST',manual,201);
  await tester.member.call('/projects/'+project+'/cases','POST',manual,403);
  await viewer.member.call('/cases/'+caseId+'/runs','POST',{status:'passed'},403);
  await viewer.member.call('/projects/'+project+'/team');
  await lead.member.call('/projects/'+project+'/assignments/'+caseId,'PUT',{user_id:viewer.id},400);
  await lead.member.call('/projects/'+project+'/assignments/'+caseId,'PUT',{user_id:tester.id});
  const detail=(await tester.member.call('/projects/'+project)).value;
  assert.equal(detail.cases.find(c=>c.id===caseId).assignee,'tester');
  const {value:{id:runId}}=await tester.member.call('/cases/'+caseId+'/runs','POST',{status:'passed'},201);
  const run=(await lead.member.call('/projects/'+project+'/runs/'+runId)).value;assert.equal(run.actor_id,tester.id);assert.equal(run.actor_name,'tester');
  const {value:{id:next}}=await lead.member.call('/cases/'+caseId+'/versions','POST',{...manual,title:'Updated check'},201);
  assert.equal(store.get('SELECT case_id FROM assignments').case_id,next);
  const {value:team}=await lead.member.call('/projects/'+project+'/team');
  assert.ok(team.events.some(e=>e.actor_id===tester.id&&e.resource.includes('/runs')));
  assert.ok(team.events.some(e=>e.actor_id===lead.id&&e.resource.includes('/assignments/')));
  assert.equal((await tester.member.call('/projects/'+project+'/team')).value.events.length,0);
  await tester.member.call('/projects/'+project+'/bugs','POST',{title:'Issue',steps:'Open',expected:'Good',actual:'Bad',severity:'high',run_id:privateRun},404);
  const bug=(await tester.member.call('/projects/'+project+'/bugs','POST',{title:'Issue',steps:'Open',expected:'Good',actual:'Bad',severity:'high',run_id:runId},201)).value;
  await viewer.member.call('/bugs/'+bug.id+'/issue','PATCH',{issue_url:'https://github.com/owner/repo/issues/1'},403);
  await owner.call('/projects/'+project+'/github','PUT',{enabled:true,repository:'qa-owner/qa-repo',reference:'QA_REPO'});
  for(const participant of [lead,tester,viewer]){
    await participant.member.call('/projects/'+project+'/github','GET',undefined,403);
    await participant.member.call('/projects/'+project+'/github','PUT',{enabled:false},403);
    await participant.member.call('/bugs/'+bug.id+'/github','GET',undefined,403);
    for(const operation of ['create','refresh','sync','reset'])await participant.member.call('/bugs/'+bug.id+'/github/'+operation,'POST',{},403);
    await participant.member.call('/projects/'+project+'/ci-demo.yml');
  }
  await owner.call('/bugs/'+bug.id+'/github','GET');

  await tester.member.call('/bugs/'+bug.id,'PATCH',{status:'resolved'});
  await owner.call('/projects/'+project+'/members/'+tester.id,'PUT',{role:'viewer'});
  assert.equal(store.get('SELECT count(*) n FROM assignments').n,0);
  await tester.member.call('/cases/'+next+'/runs','POST',{status:'passed'},403);
  await owner.call('/projects/'+project+'/members/'+tester.id,'PUT',{role:null});
  await tester.member.call('/projects/'+project,'GET',undefined,404);
  await owner.call('/team/users/'+lead.id+'/active','PATCH',{active:false});
  await lead.member.call('/projects','GET',undefined,401);
});
test('automation and recorder remain owner-only; password reset revokes sessions',async t=>{
  const {owner,bootstrap,createMember,client,store}=await fixture(t);await bootstrap();
  const lead=await createMember('lead',1,'lead');
  await lead.member.call('/projects/1/environments','POST',{name:'Local target',origin:'http://127.0.0.1:9000',authorized:true},403);
  await lead.member.call('/projects/1/recorder','GET',undefined,403);
  await lead.member.call('/projects/1/recorder','POST',{environment_id:1,authorized:true,path:'/'},403);
  await lead.member.call('/cases/1/runs','POST',{environment_id:1,authorized:true},403);
  await owner.call('/team/users/'+lead.id+'/password','PATCH',{password});
  await lead.member.call('/projects','GET',undefined,401);
  const again=client();assert.equal((await again.call('/session/login','POST',{username:'lead',password})).value.user.must_change,true);
  await again.call('/projects','GET',undefined,403);
  store.run('UPDATE sessions SET expires_at=0 WHERE user_id=?',lead.id);
  await again.call('/projects','GET',undefined,401);
});
test('unconfigured team server fails closed before locking an existing local database',()=>{
  const store=openStore(':memory:');
  assert.throws(()=>createApp({store,teamMode:true,setupToken:'too short'}),/SETUP_TOKEN/);
  assert.equal(store.get("SELECT value FROM settings WHERE key='team_mode'"),undefined);
  assert.equal(store.get('SELECT count(*) n FROM cases').n,3);
  store.db.close();
});
