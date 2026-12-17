import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openStore} from '../server/store.js';
import {createApp} from '../server/index.js';
import {analyzeHistory,projectInsights} from '../server/insights.js';
import {generateData,generateDrafts} from '../server/test-data.js';
import {renderReport} from '../server/report.js';

test('history detects regressions and flaky candidates without mixing environments or revisions',()=>{
  const record=(id,status,case_id=1,environment_id=1,kind='api',p95Ms=id)=>({id,status,case_id,environment_id,title:'Service',revision:case_id,kind,environment:'Fixture',metrics:{p95Ms}});
  const groups=analyzeHistory([record(1,'passed'),record(2,'failed'),record(3,'passed'),record(4,'failed'),record(5,'cancelled'),record(6,'passed',1,2),record(7,'failed',2,1),record(8,'failed',3,1,'manual'),record(9,'passed',3,1,'manual'),record(10,'failed',3,1,'manual'),record(11,'passed',3,1,'manual')]);
  const g=groups.find(g=>g.caseId===1&&g.environmentId===1);
  assert.equal(g.change,'regression');assert.equal(g.flakyCandidate,true);assert.equal(g.sample,4);assert.equal(g.flips,3);assert.equal(g.p95DeltaMs,1);
  assert.equal(groups.find(g=>g.caseId===1&&g.environmentId===2).change,'no baseline');
  assert.equal(groups.find(g=>g.caseId===2).flakyCandidate,false);
  assert.equal(groups.find(g=>g.caseId===3).flakyCandidate,false);
  assert.equal(groups.find(g=>g.caseId===3).change,'recovery');
});
test('synthetic data is deterministic, bounded and contains only non-routable example emails',()=>{
  const input={kind:'accounts',seed:'test',count:20};
  const a=generateData(input),b=generateData(input);
  assert.deepEqual(a,b);assert.equal(new Set(a.map(r=>r.email)).size,20);assert.ok(a.every(r=>r.email.endsWith('@example.invalid')&&!Object.hasOwn(r,'password')));
  assert.notDeepEqual(a,generateData({...input,seed:'other'}));
  assert.throws(()=>generateData({...input,count:101}));
  const numbers=generateData({kind:'numbers',min:0,max:1});
  assert.deepEqual(numbers.map(r=>r.value),[-1,0,1,2]);assert.equal(numbers[0].expected,'out of range');
  assert.throws(()=>generateData({kind:'numbers',min:2,max:1}));
  const text=generateData({kind:'text',maxLength:3});assert.deepEqual(text.map(r=>r.length),[0,1,2,3,4]);assert.equal(text.at(-1).value.length,4);
  assert.throws(()=>generateData({kind:'text',maxLength:1001}));
  assert.ok(generateDrafts({feature:'Booking'}).every(c=>c.kind==='manual'&&c.title.startsWith('Booking:')&&!Object.hasOwn(c,'status')));
});
test('project insights include historical verdicts outside the recent runs window and isolate other projects',()=>{
  const s=openStore(':memory:');try{
    const run=(caseId,env,status)=>s.insert("INSERT INTO runs(case_id,environment_id,status,started_at,finished_at) VALUES(?,?,?,'2026-01-01','2026-01-01')",caseId,env,status);
    run(1,1,'passed');run(1,1,'failed');run(1,1,'cancelled');
    for(let i=0;i<205;i++)run(2,1,'passed');
    const other=s.insert("INSERT INTO projects(name) VALUES('Other')");
    const otherCase=s.insert("INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected) VALUES(?,'Other case','Smoke','high','manual','Click','Visible')",other);run(otherCase,null,'failed');
    const insights=projectInsights(s,1),group=insights.groups.find(g=>g.caseId===1);
    assert.equal(group.change,'regression');assert.equal(group.sample,2);assert.equal(insights.groups.find(g=>g.caseId===2).sample,10);assert.equal(insights.summary.cases,3);
    assert.equal(insights.summary.passed,1);assert.equal(insights.summary.other,2);
    assert.ok(!insights.groups.some(g=>g.caseId===otherCase));
    s.run('UPDATE cases SET superseded_by=2 WHERE id=1');
    assert.ok(!projectInsights(s,1).groups.some(g=>g.caseId===1));
  }finally{s.db.close();}
});
test('HTML export escapes project content, excludes sensitive logs and limits report rows',()=>{
  const sample={summary:{cases:101,passed:0,failed:0,other:101,passRate:null,unresolvedBugs:0,regressions:0,recoveries:0,flakyCandidates:0},groups:[],cases:Array.from({length:101},(_,i)=>({title:i===100?'Excluded row':'<script>alert(1)</script>',suite:'Smoke',kind:'api',revision:1,logs:'secret evidence'})),bugCounts:[]};
  const report=renderReport({name:'<img src=x onerror=alert(1)>'},sample);
  assert.ok(report.includes('&lt;img'));assert.ok(report.includes('&lt;script&gt;'));
  assert.ok(!report.includes('<script>'));assert.ok(!report.includes('secret evidence'));
  assert.ok(report.includes('Showing 100 of 101'));assert.ok(!report.includes('Excluded row'));
});
test('insights, reports and generator endpoints enforce project and input boundaries',async t=>{
  const store=openStore(':memory:'),app=createApp({store});app.listen(0,'127.0.0.1');await once(app,'listening');t.after(()=>{app.close();store.db.close();});
  const base='http://127.0.0.1:'+app.address().port+'/api';
  const [rs]=[store.insert("INSERT INTO runs(case_id,status,started_at) VALUES(3,'passed','2026-01-01')")];
  const other=store.insert("INSERT INTO projects(name) VALUES('Other')");
  assert.equal((await fetch(base+'/projects/'+other+'/runs/'+rs)).status,404);
  const detail=await (await fetch(base+'/projects/1/runs/'+rs)).json();assert.equal(detail.status,'passed');
  const insights=await (await fetch(base+'/projects/1/insights')).json();assert.equal(insights.summary.passed,1);
  const report=await fetch(base+'/projects/1/report.html');assert.equal(report.status,200);assert.match(report.headers.get('content-disposition'),/\.html/);assert.match(await report.text(),/Quality report/);
  assert.equal((await fetch(base+'/projects/999/report.html')).status,404);
  const data=await fetch(base+'/tools/data',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'accounts',seed:'x',count:2})});assert.equal((await data.json()).rows.length,2);
  const bad=await fetch(base+'/tools/drafts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'x'.repeat(101)})});assert.equal(bad.status,400);
});
