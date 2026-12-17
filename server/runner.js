import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {localOrigin,target} from './validation.js';
export async function runApi({origin,config,signal,log}){
  const timeout = AbortSignal.any([signal,AbortSignal.timeout(10000)]);
  const url = target(origin,config.path);
  log(config.method+' '+url);
  const res=await fetch(url,{method:config.method,redirect:'error',signal:timeout,headers:{accept:'*/*'}});
  log('HTTP '+res.status);
  if(res.status!==config.status){await res.body?.cancel();throw new Error(`Expected HTTP ${config.status}; received ${res.status}.`);}
  if(config.contains){
    const reader=res.body?.getReader();
    if(!reader)throw new Error('Expected a response body.');
    let bytes=0,body=''; const decoder=new TextDecoder();
    try{
      while(true){
        const {value,done}=await reader.read();if(done)break;
        bytes+=value.byteLength;if(bytes>1024*1024)throw new Error('Response exceeded 1 MiB limit.');
        body+=decoder.decode(value,{stream:true});
      }
      body+=decoder.decode();
    }finally{await reader.cancel().catch(()=>{});}
    if(!body.includes(config.contains))throw new Error('Expected response text was not found.');
    log('Response text matched.');
  }else await res.body?.cancel();
  log('All assertions passed.');
}
export async function runBrowser({origin,config,signal,log,evidenceDir,runId}){
  const { chromium }=await import('playwright');
  let browser,context,page;
  const cancel=()=>{context?.close().catch(()=>{});browser?.close().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    signal.throwIfAborted();
    browser=await chromium.launch({headless:true,timeout:15000});
    signal.throwIfAborted();
    context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
    context.setDefaultTimeout(5000);
    context.setDefaultNavigationTimeout(10000);
    await context.route('**/*',route=>{
      let allowed=false;
      try{const url=new URL(route.request().url());allowed=url.origin===origin&&['GET','HEAD'].includes(route.request().method());}catch{}
      return allowed?route.continue():route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*',ws=>ws.close());
    page=await context.newPage();
    page.on('popup',popup=>popup.close().catch(()=>{}));
    await context.tracing.start({screenshots:true,snapshots:true,sources:false});
    for(const [i,step] of config.entries()){
      signal.throwIfAborted();
      log(`Step ${i+1}: ${step.type}${step.selector?' '+step.selector:''}`);
      if(step.type==='navigate')await page.goto(target(origin,step.path),{waitUntil:'domcontentloaded'});
      else if(step.type==='click')await page.locator(step.selector).click();
      else if(step.type==='fill')await page.locator(step.selector).fill(step.value);
      else if(step.type==='assertVisible')await page.locator(step.selector).waitFor({state:'visible'});
      else if(step.type==='assertText'){
        await page.locator(step.selector).waitFor({state:'visible'});
        const actual=await page.locator(step.selector).innerText();
        if(!actual.includes(step.value))throw new Error('Expected text was not found in '+step.selector);
      }
      if(page.url()!=='about:blank'&&new URL(page.url()).origin!==origin)throw new Error('Navigation left the authorized origin.');
    }
    log('All browser assertions passed.');
  }catch(error){
    if(page&&!signal.aborted){
      try{await mkdir(evidenceDir,{recursive:true});await page.screenshot({path:join(evidenceDir,`${runId}.png`),timeout:3000});error.evidence=`${runId}.png`;}catch{}
    }
    if(String(error.message).includes('Executable doesn\'t exist'))throw new Error('Chromium is not installed. Run npm run setup:browsers and retry.');
    throw error;
  }finally{
    signal.removeEventListener('abort',cancel);
    if(context&&!signal.aborted){try{await mkdir(evidenceDir,{recursive:true});await context.tracing.stop({path:join(evidenceDir,`${runId}.zip`)});}catch{}}
    await browser?.close().catch(()=>{});
  }
}
export function createRunner(store,{evidenceDir='data/evidence',api=runApi,browser=runBrowser}={}){
  let active=null;const queue=[];
  const now=()=>new Date().toISOString();
  function finish(id,status,notes='',evidence=null){store.run('UPDATE runs SET status=?,notes=?,finished_at=?,evidence=? WHERE id=?',status,notes,now(),evidence,id);}
  async function drain(){
    if(active||!queue.length)return;
    const job=queue.shift();const controller=new AbortController();active={id:job.id,controller};
    const logs=[];const log=message=>{logs.push({at:now(),message:String(message).slice(0,500)});store.run('UPDATE runs SET logs=? WHERE id=?',JSON.stringify(logs),job.id);};
    store.run("UPDATE runs SET status='running' WHERE id=?",job.id);
    const deadline=setTimeout(()=>controller.abort(new Error('Run exceeded 60 second limit.')),60000);
    try{
      const config=JSON.parse(job.case.automation);
      const origin=localOrigin(job.env.origin);
      log('Running '+job.case.kind+' test in '+job.env.name);
      await (job.case.kind==='api'?api:browser)({origin,config,signal:controller.signal,log,evidenceDir,runId:job.id});
      controller.signal.throwIfAborted();
      finish(job.id,'passed','All assertions passed.');
    }catch(error){
      const message=controller.signal.aborted?String(controller.signal.reason?.message||'Cancelled'):String(error.message||'Execution failed').split('\n')[0].slice(0,500);
      log(message);
      finish(job.id,controller.signal.aborted?'cancelled':'failed',message,error.evidence||null);
    }finally{clearTimeout(deadline);active=null;void drain();}
  }
  return {
    enqueue(testCase,env){
      if(queue.length>=20)throw new Error('Queue is full; wait for existing runs.');
      const id=store.insert('INSERT INTO runs(case_id,environment_id,status,started_at) VALUES(?,?,?,?)',testCase.id,env.id,'queued',now());
      queue.push({id,case:testCase,env});void drain();return id;
    },
    cancel(id){
      if(active?.id===id){active.controller.abort(new Error('Cancelled by user.'));return true;}
      const index=queue.findIndex(j=>j.id===id);
      if(index<0)return false;
      queue.splice(index,1);finish(id,'cancelled','Cancelled before execution.');return true;
    }
  };
}
