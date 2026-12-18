import {openSync,closeSync,writeFileSync,readFileSync,unlinkSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

// Adjacent to data/ so a restore can swap the directory without losing the lock.
export function acquireWorkspaceLock(dataDir='data'){
  const file=resolve(dataDir)+'.testigo.lock';
  mkdirSync(dirname(file),{recursive:true});
  const token=JSON.stringify({pid:process.pid,id:randomUUID(),startedAt:new Date().toISOString()});
  let fd;
  try{fd=openSync(file,'wx',0o600);}
  catch(error){if(error.code==='EEXIST')throw new Error('Workspace is locked. Stop Testigo and other data commands first. If a crash left the lock, verify the recorded PID is no longer running before removing '+file+'.');throw error;}
  try{writeFileSync(fd,token); }catch(error){unlinkSync(file);throw error;}finally{closeSync(fd);}
  let released=false;
  return ()=>{
    if(released)return;
    released=true;
    try{if(readFileSync(file,'utf8')===token)unlinkSync(file);}catch(error){if(error.code!=='ENOENT')throw error;}
  };
}
