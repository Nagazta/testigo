import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {parseArgs} from 'node:util';
import {performance} from 'node:perf_hooks';
import {createDemo} from '../server/index.js';
import {runApi,runBrowser,runConcurrent,runRace} from '../server/runner.js';
import {automation,localOrigin,requireValue,str,boundedInteger,choice} from '../server/validation.js';
const engines={api:runApi,browser:runBrowser,concurrent:runConcurrent,race:runRace};
const escapeXml=v=>String(v??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function validateManifest(input){
  requireValue(input&&input.schema===1&&Array.isArray(input.cases)&&input.cases.length>0&&input.cases.length<=20,'Manifest schema 1 requires 1–20 automated cases.');
  const seen=new Set();
  const cases=input.cases.map(c=>{
    const cid=boundedInteger(c.id,'Case ID',1,Number.MAX_SAFE_INTEGER);requireValue(!seen.has(cid),'Duplicate case ID.');seen.add(cid);
    const kind=choice(c.kind,Object.keys(engines),'automated test kind');
    return {id:cid,title:str(c.title,'Case title',{max:160}),revision:boundedInteger(c.revision,'Revision',1,Number.MAX_SAFE_INTEGER),kind,automation:automation(kind,c.automation)};
  });
  return {title:str(input.title,'Plan title',{max:160}),origin:input.origin==null?null:localOrigin(input.origin),excludedManual:boundedInteger(input.excludedManual??0,'Excluded manual count',0,20),cases};
}
export function toJUnit(report){
  return '<?xml version="1.0" encoding="UTF-8"?>\n'+`<testsuite name="${escapeXml(report.title)}" tests="${report.results.length}" failures="${report.results.filter(r=>r.status==='failed').length}" skipped="${report.results.filter(r=>r.status==='cancelled').length}" time="${(report.durationMs/1000).toFixed(3)}">${report.results.map(r=>`<testcase classname="testigo.${escapeXml(r.kind)}" name="${escapeXml(r.title+' v'+r.revision)}" time="${(r.durationMs/1000).toFixed(3)}">${r.status==='failed'?'<failure message="'+escapeXml(r.message)+'"/>':r.status==='cancelled'?'<skipped message="'+escapeXml(r.message)+'"/>':''}</testcase>`).join('')}</testsuite>\n`;
}
export async function executeManifest(manifest,{origin=manifest.origin,signal,outputDir,log=()=>{}}){
  const start=performance.now(),results=[];
  for(const c of manifest.cases){
    const timerStart=performance.now(),controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(new Error('Case exceeded 60 second deadline.')),60000);
    const combined=AbortSignal.any([signal,controller.signal]);let status='passed',message='All assertions passed.',metrics=null;
    try{combined.throwIfAborted();await engines[c.kind]({origin:c.kind==='race'?null:origin,config:c.automation,signal:combined,log:m=>log(c.id+': '+m),recordMetrics:m=>metrics=m,evidenceDir:join(outputDir,'evidence'),runId:c.id});combined.throwIfAborted();}
    catch(error){status=signal.aborted?'cancelled':'failed';message=String(error.message||'Execution error').split('\n')[0].slice(0,300);}
    finally{clearTimeout(timeout);}
    results.push({id:c.id,title:c.title,revision:c.revision,kind:c.kind,status,message,durationMs:Math.round(performance.now()-timerStart),metrics});
  }
  return {schema:1,title:manifest.title,excludedManual:manifest.excludedManual,generatedAt:new Date().toISOString(),durationMs:Math.round(performance.now()-start),results};
}
async function main(){
  const {values}=parseArgs({options:{manifest:{type:'string'},out:{type:'string',default:'data/ci'},authorized:{type:'boolean'},demo:{type:'boolean'}}});
  requireValue(values.manifest,'Supply --manifest <path>.');
  requireValue(values.demo||values.authorized,'Use --demo for the disposable demo or --authorized for an owned loopback target.');
  const bytes=await readFile(values.manifest);requireValue(bytes.length<=256000,'Manifest too large.');
  const manifest=validateManifest(JSON.parse(bytes.toString())),needsOrigin=manifest.cases.some(c=>c.kind!=='race');
  const controller=new AbortController();let demo,origin=manifest.origin;
  const stop=()=>controller.abort(new Error('Interrupted by operator.'));
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
  try{
    if(values.demo){demo=createDemo();demo.listen(0,'127.0.0.1');await once(demo,'listening');origin='http://127.0.0.1:'+demo.address().port;}
    else requireValue(!needsOrigin||origin,'A local origin is required for API/browser cases.');
    // A unique per-run output directory avoids overwriting previous reports or screenshots.
    await mkdir(values.out,{recursive:true});
    const dir=join(values.out,'run-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid);await mkdir(dir);
    const report=await executeManifest(manifest,{origin,signal:controller.signal,outputDir:dir,log:m=>console.log(m)});
    await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));await writeFile(join(dir,'junit.xml'),toJUnit(report));
    console.log(`Reports: ${dir}; ${report.results.filter(r=>r.status==='passed').length}/${report.results.length} passed; ${report.excludedManual} manual cases excluded.`);
    process.exitCode=report.results.every(r=>r.status==='passed')?0:1;
  }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);if(demo){demo.closeAllConnections();await new Promise(resolve=>demo.close(resolve));}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{console.error('Testigo plan:',String(error.message).split('\n')[0]);process.exitCode=2;});
