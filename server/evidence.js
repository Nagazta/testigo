import {lstatSync,openSync,fstatSync,closeSync,unlinkSync,constants,createReadStream} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {boundedInteger,choice,requireValue} from './validation.js';
const types={screenshot:'png',trace:'zip'};
const terminal=['passed','failed','blocked','skipped','cancelled'];
const day=86400000;
function filePath(dir,runId,kind){
  requireValue(Number.isSafeInteger(runId)&&runId>0,'Invalid run ID.');
  return join(dir,runId+'.'+types[choice(kind,Object.keys(types),'evidence type')]);
}
function fileInfo(dir,run,kind){
  if(!terminal.includes(run.status))return null;
  const file=filePath(dir,run.id,kind);
  try{
    const info=lstatSync(file);
    if(!info.isFile()||info.isSymbolicLink())return null;
    return {runId:run.id,title:run.title??'',revision:run.revision??null,status:run.status,finishedAt:run.finished_at,kind,bytes:info.size,modifiedAt:info.mtime.toISOString(),fingerprint:[info.dev,info.ino,info.size,info.mtimeMs,info.ctimeMs]};
  }catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')return null;throw error;}
}
const publicInfo=({fingerprint,...item})=>item;
function projectFiles(store,dir,projectId){
  const runs=store.all("SELECT runs.id,runs.status,runs.finished_at,cases.title,cases.revision FROM runs JOIN cases ON cases.id=runs.case_id WHERE cases.project_id=? AND runs.status NOT IN ('queued','running') ORDER BY runs.id DESC",projectId);
  return runs.flatMap(run=>Object.keys(types).map(kind=>fileInfo(dir,run,kind)).filter(Boolean));
}
export function evidenceForRun(dir,run){return Object.keys(types).map(kind=>fileInfo(dir,run,kind)).filter(Boolean).map(publicInfo);}
export function projectEvidence(store,dir,projectId){
  const items=projectFiles(store,dir,projectId).map(publicInfo);
  const removals=store.all('SELECT evidence_deletions.*,cases.title FROM evidence_deletions JOIN runs ON runs.id=evidence_deletions.run_id JOIN cases ON cases.id=runs.case_id WHERE cases.project_id=? ORDER BY evidence_deletions.id DESC LIMIT 100',projectId);
  return {items,bytes:items.reduce((n,item)=>n+item.bytes,0),removals};
}
export function openEvidence(dir,run,kind){
  const item=fileInfo(dir,run,kind);requireValue(item,'Evidence not available for this run.',404);
  const path=filePath(dir,run.id,kind);
  let fd;
  try{
    fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    const actual=fstatSync(fd);
    requireValue(actual.isFile()&&actual.dev===item.fingerprint[0]&&actual.ino===item.fingerprint[1]&&actual.size===item.bytes&&actual.mtimeMs===item.fingerprint[3]&&actual.ctimeMs===item.fingerprint[4],'Evidence changed; refresh and retry.',409);
    const stream=createReadStream(path,{fd,autoClose:true});fd=undefined;
    return {stream,bytes:item.bytes,ext:types[kind]};
  }catch(error){if(fd!==undefined)closeSync(fd);if(error.status)throw error;throw new Error('Evidence file could not be opened.');}
}
function removeItem(store,dir,item,actorId){
  // Refuse replaced files, symlinks and non-terminal executions; actual file
  // deletion occurs before recording it, never the other way around.
  const run=store.get('SELECT * FROM runs WHERE id=?',item.runId);
  const current=run&&fileInfo(dir,run,item.kind);
  requireValue(current&&JSON.stringify(current.fingerprint)===JSON.stringify(item.fingerprint),'Evidence changed; refresh and retry.',409);
  unlinkSync(filePath(dir,item.runId,item.kind));
  store.transaction(()=>{
    if(item.kind==='screenshot')store.run('UPDATE runs SET evidence=NULL WHERE id=?',item.runId);
    store.insert('INSERT INTO evidence_deletions(run_id,kind,bytes,deleted_at,actor_id) VALUES(?,?,?,?,?)',item.runId,item.kind,item.bytes,new Date().toISOString(),actorId);
  });
  return publicInfo(item);
}
export function deleteRunEvidence(store,dir,run,kind,actorId=null){
  requireValue(terminal.includes(run.status),'Wait for the execution to finish before removing evidence.',409);
  const item=fileInfo(dir,run,kind);requireValue(item,'Evidence not available for this run.',404);
  return removeItem(store,dir,item,actorId);
}
function candidates(store,dir,projectId,cutoff){
  const items=projectFiles(store,dir,projectId).filter(item=>Number.isFinite(Date.parse(item.finishedAt))&&Date.parse(item.finishedAt)<=Date.parse(cutoff)&&Date.parse(item.modifiedAt)<=Date.parse(cutoff));
  const token=createHash('sha256').update(JSON.stringify([projectId,cutoff,items.map(i=>[i.runId,i.kind,i.fingerprint])])).digest('hex');
  return {items,token,bytes:items.reduce((n,i)=>n+i.bytes,0)};
}
export function pruneEvidence(store,dir,projectId,input,actorId=null){
  if(input.confirm!==true){
    const days=boundedInteger(input.days,'Retention days',1,3650),cutoff=new Date(Date.now()-days*day).toISOString();
    const {items,token,bytes}=candidates(store,dir,projectId,cutoff);
    return {preview:true,cutoff,token,count:items.length,bytes,items:items.map(publicInfo)};
  }
  const cutoff=input.cutoff,when=Date.parse(cutoff);
  requireValue(typeof cutoff==='string'&&Number.isFinite(when)&&cutoff===new Date(when).toISOString()&&when<=Date.now()-day&&when>=Date.now()-3651*day,'Invalid retention preview; preview again.');
  const {items,token,bytes}=candidates(store,dir,projectId,cutoff);
  requireValue(typeof input.token==='string'&&input.token===token,'Evidence changed since preview; preview again.',409);
  const removed=[],errors=[];
  for(const item of items){
    try{removed.push(removeItem(store,dir,item,actorId));}catch{errors.push({runId:item.runId,kind:item.kind,message:'Removal could not be fully verified. Refresh to check the current files.'});}
  }
  return {preview:false,removed,errors,bytes:removed.reduce((n,i)=>n+i.bytes,0),plannedBytes:bytes};
}
