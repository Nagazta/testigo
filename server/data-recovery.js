import {DatabaseSync,backup} from 'node:sqlite';
import {mkdirSync,lstatSync,existsSync,readdirSync,readFileSync,writeFileSync,copyFileSync,rmSync,mkdtempSync,renameSync,createReadStream,chmodSync} from 'node:fs';
import {resolve,join,dirname,relative,isAbsolute,sep} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {SCHEMA_VERSION} from './store.js';
import {acquireWorkspaceLock} from './workspace-lock.js';

const DB='testigo.sqlite', MANIFEST='manifest.json';
const validPath=p=>typeof p==='string'&&(p===DB||/^evidence\/[1-9]\d*\.(?:png|zip)$/.test(p));
function insist(ok,message){if(!ok)throw new Error(message);}
function within(parent,child){const r=relative(parent,child);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));}
function distinct(data,other){insist(!within(data,other)&&!within(other,data),'Backup and live data directories must not overlap.');}
function plain(path,dir=false){const s=lstatSync(path);insist(!s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()),'Expected a regular '+(dir?'directory':'file')+': '+path);return s;}
async function digest(path){
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of createReadStream(path)){hash.update(chunk);bytes+=chunk.length;}
  return {bytes,sha256:hash.digest('hex')};
}
function checkDB(path){
  plain(path);
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    const result=db.prepare('PRAGMA integrity_check').all();
    insist(result.length===1&&result[0].integrity_check==='ok','SQLite integrity check failed.');
    insist(db.prepare('PRAGMA foreign_key_check').all().length===0,'SQLite contains invalid foreign key references.');
    const version=db.prepare('PRAGMA user_version').get().user_version;
    insist(version>=0&&version<=SCHEMA_VERSION,'Unsupported database schema version.');
    for(const name of ['projects','environments','cases','runs','bugs']){
      insist(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name),'Not a Testigo database: missing '+name+'.');
    }
    return version;
  }finally{db.close();}
}
export async function verifyBackup(input){
  const folder=resolve(input);plain(folder,true);
  const manifestPath=join(folder,MANIFEST);insist(plain(manifestPath).size<=16*1024*1024,'Backup manifest is too large.');
  const m=JSON.parse(readFileSync(manifestPath,'utf8'));
  insist(m&&m.format==='testigo-backup-v1'&&Array.isArray(m.files)&&m.files.length>0,'Invalid backup manifest.');
  const entries=new Set();
  for(const f of m.files){
    insist(f&&validPath(f.path)&&!entries.has(f.path)&&Number.isSafeInteger(f.bytes)&&f.bytes>=0&&/^[a-f0-9]{64}$/.test(f.sha256),'Invalid backup file entry.');
    entries.add(f.path);
    if(f.path.startsWith('evidence/'))plain(join(folder,'evidence'),true);
    const path=join(folder,f.path);plain(path);
    const actual=await digest(path);
    insist(actual.bytes===f.bytes&&actual.sha256===f.sha256,'Backup integrity mismatch: '+f.path);
  }
  insist(entries.has(DB),'Backup is missing its database.');
  // A manifest must cover all files. Reject sidecar WAL/JOURNAL files and extras.
  for(const name of readdirSync(folder)){
    insist([DB,MANIFEST,'evidence'].includes(name),'Unexpected backup entry: '+name);
    if(name==='evidence'){
      plain(join(folder,name),true);
      for(const evidence of readdirSync(join(folder,name)))insist(entries.has('evidence/'+evidence),'Unlisted evidence: '+evidence);
    }
  }
  insist(checkDB(join(folder,DB))===m.schemaVersion,'Database schema does not match backup manifest.');
  return m;
}
export async function backupWorkspace(dataDir,outDir){
  const data=resolve(dataDir),out=resolve(outDir);distinct(data,out);
  const release=acquireWorkspaceLock(data);
  let created=false;
  try{
    plain(data,true);plain(join(data,DB));
    const version=checkDB(join(data,DB));
    mkdirSync(dirname(out),{recursive:true});mkdirSync(out,{mode:0o700});created=true;
    const source=new DatabaseSync(join(data,DB),{readOnly:true});
    try{await backup(source,join(out,DB));}finally{source.close();}
    chmodSync(join(out,DB),0o600);
    const paths=[DB];
    if(existsSync(join(data,'evidence'))){
      plain(join(data,'evidence'),true);mkdirSync(join(out,'evidence'),{mode:0o700});
      for(const name of readdirSync(join(data,'evidence')).sort()){
        const path='evidence/'+name;insist(validPath(path),'Unexpected live evidence entry: '+name);
        plain(join(data,path));copyFileSync(join(data,path),join(out,path));chmodSync(join(out,path),0o600);
        paths.push(path);
      }
    }
    const files=[];for(const path of paths)files.push({path,...await digest(join(out,path))});
    const manifest={format:'testigo-backup-v1',schemaVersion:version,createdAt:new Date().toISOString(),files};
    writeFileSync(join(out,MANIFEST),JSON.stringify(manifest,null,2)+'\n',{mode:0o600,flag:'wx'});
    await verifyBackup(out);
    return {directory:out,files:files.length,schemaVersion:version};
  }catch(error){if(created)rmSync(out,{recursive:true,force:true});throw error;}finally{release();}
}
export async function restoreWorkspace(dataDir,sourceDir,{confirm=false}={}){
  insist(confirm,'Restore requires --confirm. The previous live directory will be preserved.');
  const data=resolve(dataDir),source=resolve(sourceDir);distinct(data,source);
  const release=acquireWorkspaceLock(data);
  let stage,previous=null;
  try{
    if(existsSync(data))plain(data,true);
    const manifest=await verifyBackup(source);
    stage=mkdtempSync(data+'.restore-');
    // Verify the staged copy independently before touching live data.
    for(const f of manifest.files){
      const dest=join(stage,f.path);mkdirSync(dirname(dest),{recursive:true,mode:0o700});
      copyFileSync(join(source,f.path),dest);chmodSync(dest,0o600);
    }
    copyFileSync(join(source,MANIFEST),join(stage,MANIFEST));
    await verifyBackup(stage);
    rmSync(join(stage,MANIFEST));
    // A restored historical session must never silently become valid again.
    const db=new DatabaseSync(join(stage,DB));
    try{if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sessions'").get())db.exec('DELETE FROM sessions');}
    finally{db.close();}
    checkDB(join(stage,DB));
    if(existsSync(data)){
      previous=data+'.pre-restore-'+randomUUID();renameSync(data,previous);
    }
    try{renameSync(stage,data);stage=null;}
    catch(error){if(previous){renameSync(previous,data);previous=null;}throw error;}
    return {directory:data,previous,files:manifest.files.length,sessionsRevoked:true};
  }finally{if(stage)rmSync(stage,{recursive:true,force:true});release();}
}
