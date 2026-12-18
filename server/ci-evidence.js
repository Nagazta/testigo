import {planManifest,event} from './planning.js';
import {validateManifest,manifestHash} from './manifest.js';
import {requireValue,boundedInteger,choice,str} from './validation.js';
const now=()=>new Date().toISOString();

export function importCIReport(store,projectId,planId,report,actorId=null){
  const manifest=validateManifest(planManifest(store,projectId,planId));
  const expectedHash=manifestHash(manifest);
  requireValue(report&&report.schema===1&&report.manifestHash===expectedHash,'Report does not match this exact current plan manifest.',409);
  requireValue(typeof report.reportId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(report.reportId),'Missing or invalid CLI report ID.');
  requireValue(report.executionMode==='authorized'&&report.executionOrigin===manifest.origin,'Only reports executed against the pinned local origin can be imported; a demo run cannot satisfy this binding.',409);
  requireValue(report.title===manifest.title&&report.excludedManual===manifest.excludedManual,'Report does not match the plan scope.',409);
  requireValue(typeof report.generatedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(report.generatedAt)&&Number.isFinite(Date.parse(report.generatedAt)),'Invalid report timestamp.');
  requireValue(Array.isArray(report.results)&&report.results.length===manifest.cases.length,'Report must contain one result for every automated case.');
  const expected=new Map(manifest.cases.map(c=>[c.id,c]));
  const seen=new Set();
  const results=report.results.map(result=>{
    requireValue(result&&typeof result==='object','Invalid result.');
    const c=expected.get(result.id);
    requireValue(c&&!seen.has(c.id)&&result.title===c.title&&result.revision===c.revision&&result.kind===c.kind,'Report contains unknown, duplicate or mismatched case revisions.',409);
    seen.add(c.id);
    return {id:c.id,title:c.title,revision:c.revision,kind:c.kind,status:choice(result.status,['passed','failed','cancelled'],'CI result status'),durationMs:boundedInteger(result.durationMs,'Duration',0,360000),message:str(result.message??'','Result message',{max:300,empty:true})};
  });
  requireValue(!store.get('SELECT id FROM ci_imports WHERE plan_id=? AND report_id=?',planId,report.reportId),'This report was already imported.',409);
  return store.transaction(()=>{
    const id=store.insert('INSERT INTO ci_imports(plan_id,report_id,manifest_hash,generated_at,imported_at,actor_id,results) VALUES(?,?,?,?,?,?,?)',planId,report.reportId,expectedHash,report.generatedAt,now(),actorId,JSON.stringify(results));
    event(store,projectId,'ci_report_imported',id);return id;
  });
}
export function ciReports(store,planId){
  return store.all('SELECT ci_imports.*,users.display_name AS actor_name FROM ci_imports LEFT JOIN users ON users.id=ci_imports.actor_id WHERE plan_id=? ORDER BY ci_imports.id DESC LIMIT 20',planId).map(row=>({...row,results:JSON.parse(row.results)}));
}
