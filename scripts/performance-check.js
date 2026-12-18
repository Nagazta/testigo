import assert from 'node:assert/strict';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {openStore} from '../server/store.js';
import {createApp} from '../server/index.js';

// A bounded synthetic regression guard, not a production load or SLA claim.
const store=openStore(':memory:');
const cases=1000,runs=2000;
store.transaction(()=>{
  for(let i=0;i<cases;i++){
    const id=store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected) VALUES(?,?,?,?,?,?,?)',1,'Synthetic case '+i,'Volume','medium','manual','Review','Pass');
    for(let j=0;j<2;j++)store.insert('INSERT INTO runs(case_id,status,started_at,finished_at) VALUES(?,?,?,?)',id,j?'passed':'failed','2026-01-01','2026-01-01');
  }
});
const app=createApp({store});app.listen(0,'127.0.0.1');await once(app,'listening');
try{
  const base='http://127.0.0.1:'+app.address().port;
  const results=[];
  for(const [path,validate] of [
    ['/api/projects/1',value=>assert.equal(value.cases.length,cases+3)],
    ['/api/projects/1/insights',value=>assert.ok(value)]
  ]){
    const times=[];let bytes=0;
    for(let i=0;i<8;i++){
      const start=performance.now(),res=await fetch(base+path);assert.equal(res.status,200);
      const body=await res.text();validate(JSON.parse(body));bytes=Buffer.byteLength(body);
      if(i)times.push(performance.now()-start);
    }
    times.sort((a,b)=>a-b);
    const p95=times[Math.ceil(times.length*.95)-1];
    results.push({endpoint:path,medianMs:Math.round(times[Math.floor(times.length/2)]),p95Ms:Math.round(p95),bytes,budgetMs:2000});
    assert.ok(p95<2000,path+' exceeded synthetic regression budget');
  }
  console.log(JSON.stringify({synthetic:true,cases:cases+3,runs,results},null,2));
}finally{await new Promise(resolve=>app.close(resolve));store.db.close();}
