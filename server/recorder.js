import {randomUUID} from 'node:crypto';
import {HttpError,requireValue,localOrigin,target,MAX_BROWSER_STEPS} from './validation.js';
import {restrictedContext} from './browser-safety.js';

const activeStatuses=new Set(['starting','recording','stopping']);
const maxDuration=5*60*1000;
const recordingStepLimit=MAX_BROWSER_STEPS-1; // Leave room for an assertion in editor.

/** Runs in the target page. Never reads field values, page text, cookies, or credentials. */
export function installCapture(){
  if(window.top!==window)return;
  const unique=selector=>{try{return document.querySelectorAll(selector).length===1;}catch{return false;}};
  function selectorFor(el){
    const tag=el.localName;
    const testId=el.getAttribute('data-testid');
    if(testId&&testId.length<=80){const s='[data-testid="'+CSS.escape(testId)+'"]';if(unique(s))return s;}
    const identifier=el.id;
    if(identifier&&identifier.length<=80){const s='#'+CSS.escape(identifier);if(unique(s))return s;}
    const name=el.getAttribute('name');
    if(name&&name.length<=80){const s=tag+'[name="'+CSS.escape(name)+'"]';if(unique(s))return s;}
    const parts=[];
    for(let node=el;node&&node.nodeType===1;node=node.parentElement){
      let s=node.localName;
      if(node.parentElement){
        const siblings=Array.from(node.parentElement.children).filter(x=>x.localName===node.localName);
        if(siblings.length>1)s+=':nth-of-type('+(siblings.indexOf(node)+1)+')';
      }
      parts.unshift(s);
      const candidate=parts.join(' > ');
      if(candidate.length>250)return null;
      if(unique(candidate))return candidate;
    }
    return null;
  }
  function emit(type,el){
    const selector=selectorFor(el);
    if(selector)void window.__testigoCapture({type,selector}).catch(()=>{});
  }
  const isTextField=el=>el.matches('textarea,input:not([type]),input[type=text],input[type=email],input[type=password],input[type=tel],input[type=search],input[type=url],input[type=number]');
  document.addEventListener('click',event=>{
    if(!event.isTrusted||!(event.target instanceof Element))return;
    const el=event.target.closest('button,a,input,textarea,select,[role=button],[contenteditable=true]')||event.target;
    if(isTextField(el)||el.matches('select,[contenteditable=true],input[type=file]'))return;
    emit('click',el);
  },true);
  document.addEventListener('input',event=>{
    if(!event.isTrusted||!(event.target instanceof Element))return;
    if(isTextField(event.target))emit('fill',event.target);
  },true);
}

/** Captures a real browser session; production calls use a visible browser. */
export async function launchRecorder({origin,path,signal,onReady,onAction,onWarning,headless=false}){
  const {chromium}=await import('playwright');
  let browser,context,page;
  const abort=()=>{void browser?.close().catch(()=>{});};
  signal.addEventListener('abort',abort,{once:true});
  try{
    signal.throwIfAborted();
    browser=await chromium.launch({headless,timeout:15000});
    signal.throwIfAborted();
    context=await restrictedContext(browser,origin);
    // Never pass target-provided values or page text through the binding.
    await context.exposeBinding('__testigoCapture',({page:sourcePage,frame},action)=>{
      if(sourcePage!==page||frame!==page.mainFrame()||signal.aborted)return;
      try{if(new URL(frame.url()).origin!==origin)return;}catch{return;}
      if(action?.type==='click'||action?.type==='fill')onAction({type:action.type,selector:action.selector});
    });
    await context.addInitScript(installCapture);
    page=await context.newPage();
    const closed=new Promise(resolve=>{
      page.once('close',resolve);
      browser.once('disconnected',resolve);
      signal.addEventListener('abort',resolve,{once:true});
      if(signal.aborted||page.isClosed())resolve();
    });
    page.on('popup',popup=>{onWarning('Pop-up windows are not recorded.');void popup.close().catch(()=>{});});
    page.on('framenavigated',frame=>{
      if(frame!==page.mainFrame()||frame.url()==='about:blank')return;
      try{
        if(new URL(frame.url()).origin!==origin){onWarning('Navigation outside the authorized target was interrupted.');void page.close().catch(()=>{});}
      }catch{void page.close().catch(()=>{});}
    });
    await page.goto(target(origin,path),{waitUntil:'domcontentloaded'});
    signal.throwIfAborted();
    onReady(page);
    await closed;
  }catch(error){
    const message=String(error.message||'');
    if(message.includes("Executable doesn't exist"))throw new Error('Chromium is not installed. Run npm run setup:browsers and retry.');
    if(message.includes('Missing X server')||message.includes('headed browser'))throw new Error('A desktop session is required for interactive recording. Use the visual editor on a headless server.');
    throw error;
  }finally{
    signal.removeEventListener('abort',abort);
    await browser?.close().catch(()=>{});
  }
}

/** One bounded, ephemeral recording at a time. A recording is not an executed test. */
export function createRecorder({launch=launchRecorder,durationMs=maxDuration}={}){
  let session=null;
  const snapshot=s=>s?{
    id:s.id,projectId:s.projectId,environmentId:s.environmentId,origin:s.origin,
    status:s.status,steps:s.steps.map(step=>({...step})),warnings:[...s.warnings],
    startedAt:s.startedAt,finishedAt:s.finishedAt,message:s.message,
    expiresAt:s.expiresAt
  }:null;
  function warn(s,message){if(!s.warnings.includes(message)&&s.warnings.length<8)s.warnings.push(message);}
  function stopSession(s,message){
    if(!activeStatuses.has(s.status)||s.status==='stopping')return;
    s.status='stopping';s.message=message;s.controller.abort();
  }
  function capture(s,action){
    if(s!==session||s.status!=='recording')return;
    if(!['click','fill'].includes(action?.type)||typeof action.selector!=='string'||!action.selector.trim()||action.selector.length>250)return;
    // Consecutive input events represent one fill action; input content is never retained.
    const last=s.steps.at(-1);
    if(action.type==='fill'&&last?.type==='fill'&&last.selector===action.selector)return;
    if(s.steps.length>=recordingStepLimit){stopSession(s,'Step limit reached. Review the captured steps.');return;}
    s.steps.push({type:action.type,selector:action.selector,...(action.type==='fill'?{value:'',needsValue:true}:{})});
    if(action.type==='fill')warn(s,'Typed values were not captured. Review every fill step and enter synthetic test data.');
    if(s.steps.length===MAX_BROWSER_STEPS)stopSession(s,'Step limit reached. Review the captured steps.');
  }
  async function run(s){
    const timer=setTimeout(()=>stopSession(s,'Recording timed out. Review the captured steps.'),durationMs);
    timer.unref?.();
    try{
      await launch({
        origin:s.origin,path:s.steps[0].path,signal:s.controller.signal,
        onReady:()=>{if(s.status==='starting'){s.status='recording';s.message='Browser is ready. Interact with the authorized application.';}},
        onAction:action=>capture(s,action),
        onWarning:message=>warn(s,String(message).slice(0,200))
      });
      s.status='stopped';
      if(!s.controller.signal.aborted)s.message='Browser closed. Review the captured steps.';
    }catch(error){
      if(s.controller.signal.aborted){s.status='stopped';}
      else{
        s.status='failed';
        const msg=String(error.message||'Recording failed.');
        s.message=(msg.startsWith('Chromium is not installed.')||msg.startsWith('A desktop session is required'))?msg:'Recording could not continue. Check the local target and Chromium installation.';
      }
    }finally{
      clearTimeout(timer);
      s.finishedAt=new Date().toISOString();
    }
  }
  return {
    current(projectId){return session?.projectId===projectId?snapshot(session):null;},
    start({projectId,environmentId,origin,path}){
      if(session&&activeStatuses.has(session.status))throw new HttpError(409,'A recording is already active. Stop it first.');
      const safeOrigin=localOrigin(origin);
      const url=new URL(target(safeOrigin,path));
      requireValue(!url.search&&!url.hash,'Recorder start path must not contain a query or fragment.');
      session={
        id:randomUUID(),projectId,environmentId,origin:safeOrigin,status:'starting',
        steps:[{type:'navigate',path:url.pathname}],warnings:[],startedAt:new Date().toISOString(),
        finishedAt:null,expiresAt:new Date(Date.now()+durationMs).toISOString(),
        message:'Launching a fresh local browser…',controller:new AbortController()
      };
      void run(session);
      return snapshot(session);
    },
    stop(projectId,recordingId){
      requireValue(session?.projectId===projectId&&session.id===recordingId,'Recording not found.',404);
      stopSession(session,'Recording stopped. Review the captured steps.');
      return snapshot(session);
    },
    shutdown(){if(session)stopSession(session,'Server stopped.');}
  };
}
