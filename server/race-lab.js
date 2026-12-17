import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';

/**
 * Disposable, in-process synthetic fixture. No requests to user applications,
 * credentials, arbitrary mutation URLs, or cleanup of external data.
 */
export async function runRace({config,signal,log,recordMetrics=()=>{}}){
  signal.throwIfAborted();
  const fixtureId=randomUUID(),key=randomUUID();
  const actors=new Set(Array.from({length:config.participants},(_,i)=>'actor-'+(i+1)));
  const attempted=new Set(),accepted=new Set();
  let releaseGate;const gate=new Promise(resolve=>{releaseGate=resolve;});
  let closed=false,results=[];
  const server=createServer(async(req,res)=>{
    const actor=req.headers['x-fixture-actor'];
    if(req.method!=='POST'||req.url!==('/reserve/'+fixtureId)||req.headers['x-fixture-key']!==key||!actors.has(actor)||attempted.has(actor)){
      res.writeHead(403);res.end();return;
    }
    attempted.add(actor);
    // The unsafe demo intentionally yields between reading the seat and writing it.
    // All contenders in the fixture wait at the same barrier to demonstrate the race.
    const available=accepted.size===0;
    if(config.mode==='unsafe-demo'){
      if(attempted.size===actors.size)releaseGate();
      await gate;
    }
    if(closed||signal.aborted){res.destroy();return;}
    const success=config.mode==='atomic'?accepted.size===0:available;
    if(success)accepted.add(actor);
    res.writeHead(success?201:409,{'content-type':'application/json'});
    res.end(JSON.stringify({reserved:success}));
  });
  const abort=()=>{closed=true;releaseGate();server.closeAllConnections();};
  signal.addEventListener('abort',abort,{once:true});
  let cleanup='pending';
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    signal.throwIfAborted();
    const url='http://127.0.0.1:'+server.address().port+'/reserve/'+fixtureId;
    log(`Created disposable seat fixture and ${actors.size} synthetic actors (${config.mode}).`);
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
    const responses=await Promise.allSettled([...actors].map(async actor=>{
      const start=performance.now();
      // Only this ephemeral, token-protected fixture can receive mutation requests.
      const response=await fetch(url,{method:'POST',headers:{'x-fixture-key':key,'x-fixture-actor':actor},redirect:'error',signal:timeout});
      await response.body?.cancel();
      return {actor,status:response.status,durationMs:Math.round(performance.now()-start)};
    }));
    results=responses.map((r,i)=>r.status==='fulfilled'?r.value:{actor:[...actors][i],status:null,durationMs:null});
    signal.throwIfAborted();
    const reserved=results.filter(r=>r.status===201).length,conflicts=results.filter(r=>r.status===409).length;
    log(`Reservation outcomes: ${reserved} accepted, ${conflicts} rejected. Expected exactly one acceptance.`);
    if(reserved!==1||conflicts!==actors.size-1||accepted.size!==1)throw new Error('Reservation invariant violated: exactly one actor must reserve the seat.');
  }finally{
    const reserved=results.filter(r=>r.status===201).length,conflicts=results.filter(r=>r.status===409).length;
    closed=true;releaseGate();signal.removeEventListener('abort',abort);
    // Drop only data created by this run; no unrelated records exist in the fixture.
    accepted.clear();attempted.clear();actors.clear();
    try{
      if(server.listening)await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});
      cleanup='completed';log('Disposable fixture removed.');
    }catch{cleanup='failed';}
    recordMetrics({type:'race',mode:config.mode,participants:config.participants,reserved,conflicts,invariant:reserved===1&&conflicts===config.participants-1,cleanup,requests:results});
    if(cleanup!=='completed')throw new Error('Disposable fixture cleanup could not be verified.');
  }
}
