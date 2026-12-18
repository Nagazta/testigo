import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {localOrigin,target,automation,INTERNAL_KINDS} from './validation.js';
import {restrictedContext} from './browser-safety.js';
import {runApi,runConcurrent} from './api-check.js';
import {runRace} from './race-lab.js';
import {runWorkflow} from './workflow-lab.js';
export {runApi,runConcurrent,runRace,runWorkflow};
export async function runBrowser({origin,config,signal,log,evidenceDir,runId}){
  const { chromium }=await import('playwright');
  let browser,context,page;
  const cancel=()=>{context?.close().catch(()=>{});browser?.close().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    signal.throwIfAborted();
    browser=await chromium.launch({headless:true,timeout:15000});
    signal.throwIfAborted();
    context=await restrictedContext(browser,origin);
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
export function createRunner(store,{evidenceDir='data/evidence',api=runApi,browser=runBrowser,concurrent=runConcurrent,race=runRace,workflow=runWorkflow}={}){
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
      const config=automation(job.case.kind,JSON.parse(job.case.automation));
      const origin=INTERNAL_KINDS.includes(job.case.kind)?null:localOrigin(job.env.origin);
      const recordMetrics=metrics=>store.run('UPDATE runs SET metrics=? WHERE id=?',JSON.stringify(metrics),job.id);
      log('Running '+job.case.kind+' test in '+(job.env?.name||'disposable internal fixture'));
      const engine={api,browser,concurrent,race,workflow}[job.case.kind];
      if(!engine)throw new Error('Unsupported test engine.');
      await engine({origin,config,signal:controller.signal,log,evidenceDir,runId:job.id,recordMetrics});
      controller.signal.throwIfAborted();
      finish(job.id,'passed','All assertions passed.');
    }catch(error){
      const message=controller.signal.aborted?String(controller.signal.reason?.message||'Cancelled'):String(error.message||'Execution failed').split('\n')[0].slice(0,500);
      log(message);
      finish(job.id,controller.signal.aborted?'cancelled':'failed',message,error.evidence||null);
    }finally{clearTimeout(deadline);active=null;void drain();}
  }
  function enqueueMany(entries,planId=null,actorId=null){
    if(!entries.length||entries.length+queue.length+(active?1:0)>20)throw new Error('Queue is full; wait for existing runs.');
    const jobs=store.transaction(()=>entries.map(({testCase,env})=>{
      const id=store.insert('INSERT INTO runs(case_id,environment_id,status,started_at,plan_id,actor_id) VALUES(?,?,?,?,?,?)',testCase.id,env?.id??null,'queued',now(),planId,actorId);
      return {id,case:testCase,env};
    }));
    queue.push(...jobs);void drain();return jobs.map(j=>j.id);
  }
  return {
    enqueue(testCase,env,planId=null,actorId=null){return enqueueMany([{testCase,env}],planId,actorId)[0];},
    enqueueMany,
    shutdown(){
      for(const job of queue.splice(0))finish(job.id,'cancelled','Server stopped before execution.');
      active?.controller.abort(new Error('Server stopped.'));
    },
    cancel(id){
      if(active?.id===id){active.controller.abort(new Error('Cancelled by user.'));return true;}
      const index=queue.findIndex(j=>j.id===id);
      if(index<0)return false;
      queue.splice(index,1);finish(id,'cancelled','Cancelled before execution.');return true;
    }
  };
}
