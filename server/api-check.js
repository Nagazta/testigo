import {performance} from 'node:perf_hooks';
import {target} from './validation.js';
import {resolveRequestHeaders} from './request-headers.js';

class AssertionFailure extends Error {}

async function readLimited(response){
  const reader=response.body?.getReader();
  if(!reader)throw new AssertionFailure('Expected a response body.');
  const decoder=new TextDecoder();let bytes=0,text='';
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      bytes+=value.byteLength;
      if(bytes>1024*1024)throw new AssertionFailure('Response exceeded 1 MiB limit.');
      text+=decoder.decode(value,{stream:true});
    }
    return text+decoder.decode();
  }finally{await reader.cancel().catch(()=>{});}
}
export function lookupJson(value,path){
  let current=value;
  for(const key of path.split('.')){
    if(current===null||typeof current!=='object'||!Object.hasOwn(current,key))return {found:false};
    current=current[key];
  }
  return {found:true,value:current};
}
/** Performs one real, bounded, read-only request without recording response bodies. */
export async function checkApi({origin,config,signal,headers}){
  const start=performance.now();
  let status=null;let response;
  try{
    const url=target(origin,config.path);
    response=await fetch(url,{method:config.method,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),headers:headers||resolveRequestHeaders(config,origin)});
    status=response.status;
    if(status!==config.status)throw new AssertionFailure(`Expected HTTP ${config.status}; received ${status}.`);
    if(config.contains||config.jsonAssertion){
      const text=await readLimited(response);
      if(config.contains&&!text.includes(config.contains))throw new AssertionFailure('Expected response text was not found.');
      if(config.jsonAssertion){
        let parsed;try{parsed=JSON.parse(text);}catch{throw new AssertionFailure('Response is not valid JSON.');}
        const {found,value}=lookupJson(parsed,config.jsonAssertion.path);
        if(!found||value!==config.jsonAssertion.expected)throw new AssertionFailure('JSON property assertion failed.');
      }
    }else await response.body?.cancel();
    const durationMs=Math.round(performance.now()-start);
    if(config.maxLatencyMs&&durationMs>config.maxLatencyMs)throw new AssertionFailure(`Response exceeded ${config.maxLatencyMs} ms latency budget.`);
    return {status,durationMs,passed:true,message:'All assertions passed.'};
  }catch(error){
    if(response?.body&&!response.body.locked)await response.body.cancel().catch(()=>{});
    if(signal.aborted)signal.throwIfAborted();
    const message=status===null?'Request failed or timed out.':error instanceof AssertionFailure?error.message:'Response could not be processed.';
    return {status,durationMs:Math.round(performance.now()-start),passed:false,message};
  }
}
export function summarizeRequests(results){
  const sorted=results.map(r=>r.durationMs).sort((a,b)=>a-b),count=results.length;
  const percentile=p=>count?sorted[Math.max(0,Math.ceil(count*p)-1)]:null;
  const passed=results.filter(r=>r.passed).length;
  return {count,passed,failed:count-passed,p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:count?sorted.at(-1):null,requests:results};
}
export async function runApi({origin,config,signal,log,recordMetrics=()=>{}}){
  const headers=resolveRequestHeaders(config,origin);
  log(config.method+' '+new URL(target(origin,config.path)).pathname);
  const result=await checkApi({origin,config,signal,headers});
  recordMetrics({type:'api',...summarizeRequests([result])});
  if(result.status!==null)log('HTTP '+result.status);
  log(result.message);
  if(!result.passed)throw new Error(result.message);
}
export async function runConcurrent({origin,config,signal,log,recordMetrics=()=>{}}){
  const headers=resolveRequestHeaders(config,origin);
  const results=[];
  log(`${config.users} users × ${config.rounds} rounds; GET/HEAD only.`);
  for(let round=1;round<=config.rounds;round++){
    signal.throwIfAborted();
    const batch=Array.from({length:config.users},(_,i)=>
      checkApi({origin,config,signal,headers}).then(result=>({round,user:i+1,...result})));
    // Await all clients even on cancellation so no background jobs continue.
    const settled=await Promise.allSettled(batch);
    for(const r of settled)if(r.status==='fulfilled')results.push(r.value);
    const metrics={type:'concurrent',planned:config.users*config.rounds,...summarizeRequests(results)};
    recordMetrics(metrics);
    log(`Round ${round}: ${settled.filter(r=>r.status==='fulfilled'&&r.value.passed).length}/${config.users} passed.`);
    signal.throwIfAborted();
    if(round<config.rounds)await new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},250);
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted)abort();
    });
  }
  if(results.some(r=>!r.passed))throw new Error(`${results.filter(r=>!r.passed).length}/${results.length} requests failed assertions.`);
  log('Every concurrent request passed its assertions.');
}
