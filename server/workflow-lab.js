import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';

// A private, disposable synthetic API, not an executor for arbitrary user URLs.
// Creation, reads, updates, duplicate rejection and cleanup are real HTTP calls.
export async function runWorkflow({config,signal,log,recordMetrics=()=>{}}){
  signal.throwIfAborted();
  const token=randomUUID(),records=new Map(),steps=[];
  let accepting=true,created=0,updated=0,duplicatesRejected=0,cleanup='pending',remaining=null,origin;
  function send(res,status,data){res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));}
  const server=createServer(async(req,res)=>{
    if(req.headers['x-fixture-key']!==token)return send(res,403,{error:'Denied'});
    try{
      if(req.method==='POST'&&req.url==='/records'){
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>1024)return send(res,413,{error:'Too large'});chunks.push(chunk);}
        if(!accepting)return send(res,409,{error:'Fixture closed for writes'});
        const input=JSON.parse(Buffer.concat(chunks).toString());
        if(typeof input.reference!=='string'||!/^TEST-[0-9]+$/.test(input.reference))return send(res,400,{error:'Invalid reference'});
        if(records.size>=config.records+1)return send(res,409,{error:'Fixture capacity'});
        if(config.mode==='healthy'&&[...records.values()].some(r=>r.reference===input.reference))return send(res,409,{error:'Duplicate reference'});
        const id=randomUUID(),record={id,reference:input.reference,state:'created'};records.set(id,record);return send(res,201,record);
      }
      const match=req.url.match(/^\/records\/([a-f0-9-]{36})$/),record=match&&records.get(match[1]);
      if(!record)return send(res,404,{error:'Not found'});
      if(req.method==='GET')return send(res,200,record);
      if(req.method==='PATCH'&&accepting){record.state='updated';return send(res,200,record);}
      if(req.method==='DELETE'){records.delete(record.id);return send(res,200,{deleted:true});}
      return send(res,405,{error:'Invalid method'});
    }catch{if(!res.headersSent)send(res,400,{error:'Invalid fixture request'});else res.end();}
  });
  async function request(method,path,body,requestSignal){
    const response=await fetch(origin+path,{method,redirect:'error',headers:{'x-fixture-key':token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.any([requestSignal,AbortSignal.timeout(3000)])});
    return {status:response.status,data:await response.json()};
  }
  function assertion(step,record,response,passed){
    steps.push({step,record,status:response?.status??null,passed:!!passed});
    log(step+' · '+record+': '+(passed?'passed':'failed'));
    if(!passed)throw new Error('Workflow assertion failed: '+step+'.');
  }
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
    signal.throwIfAborted();
    log('Opened disposable synthetic record API ('+config.mode+').');
    for(let i=1;i<=config.records;i++){
      signal.throwIfAborted();
      const reference='TEST-'+i;
      const add=await request('POST','/records',{reference},signal);
      if(add.status===201)created++;
      assertion('Create',reference,add,add.status===201&&add.data.reference===reference&&add.data.state==='created'&&typeof add.data.id==='string');
      const path='/records/'+add.data.id;
      const read=await request('GET',path,null,signal);
      assertion('Read',reference,read,read.status===200&&read.data.reference===reference&&read.data.state==='created');
      const change=await request('PATCH',path,null,signal);
      if(change.status===200)updated++;
      assertion('Update',reference,change,change.status===200&&change.data.state==='updated');
      const verify=await request('GET',path,null,signal);
      assertion('Verify update',reference,verify,verify.status===200&&verify.data.state==='updated');
    }
    const duplicate=await request('POST','/records',{reference:'TEST-1'},signal);
    if(duplicate.status===409)duplicatesRejected++;
    if(duplicate.status===201)created++;
    assertion('Reject duplicate','TEST-1',duplicate,duplicate.status===409&&records.size===config.records);
    signal.throwIfAborted();
  }finally{
    // Disable writes (including requests still reading a body) before collecting IDs.
    // Cleanup has its own bounded signal so cancellation does not skip it.
    accepting=false;
    const cleanupSignal=AbortSignal.timeout(10000);
    let verified=true;
    for(const [id,record] of [...records]){
      try{
        const deleted=await request('DELETE','/records/'+id,null,cleanupSignal);
        const read=await request('GET','/records/'+id,null,cleanupSignal);
        const passed=deleted.status===200&&deleted.data.deleted===true&&read.status===404;
        steps.push({step:'Delete and verify absent',record:record.reference,status:read.status,passed});
        if(!passed)verified=false;
      }catch{verified=false;steps.push({step:'Delete and verify absent',record:record.reference,status:null,passed:false});}
    }
    remaining=records.size;
    try{if(server.listening)await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});}catch{verified=false;}
    cleanup=verified&&remaining===0?'completed':'failed';
    // In-memory fixture is always disposed even if the HTTP cleanup was not verified.
    records.clear();
    recordMetrics({type:'workflow',mode:config.mode,planned:config.records,created,updated,duplicatesRejected,remaining,cleanup,steps});
    log(cleanup==='completed'?'Verified cleanup: no synthetic records remain.':'HTTP cleanup could not be fully verified; disposed isolated in-memory fixture.');
    if(cleanup!=='completed')throw new Error('Workflow cleanup could not be verified.');
  }
}
