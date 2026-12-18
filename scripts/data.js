import {resolve} from 'node:path';
import {backupWorkspace,restoreWorkspace,verifyBackup} from '../server/data-recovery.js';
const [command,...args]=process.argv.slice(2);
const usage='Usage: npm run data:backup -- [--out DIRECTORY] | npm run data:verify -- --from DIRECTORY | npm run data:restore -- --from DIRECTORY --confirm';
try{
  const opts={};
  for(let i=0;i<args.length;i++){
    const key=args[i];
    if(key==='--confirm'){if(opts.confirm)throw new Error(usage);opts.confirm=true;}
    else if(['--out','--from'].includes(key)&&args[i+1]&&!args[i+1].startsWith('--')&&!opts[key])opts[key]=args[++i];
    else throw new Error(usage);
  }
  const data=resolve('data');
  if(command==='backup'&&!opts['--from']&&!opts.confirm){
    const out=opts['--out']||'backups/testigo-'+new Date().toISOString().replace(/[:.]/g,'-');
    console.log(JSON.stringify(await backupWorkspace(data,out),null,2));
  }else if(command==='verify'&&opts['--from']&&!opts['--out']&&!opts.confirm){
    const m=await verifyBackup(opts['--from']);console.log(JSON.stringify({verified:true,files:m.files.length,schemaVersion:m.schemaVersion},null,2));
  }else if(command==='restore'&&opts['--from']&&!opts['--out']&&opts.confirm){
    console.log(JSON.stringify(await restoreWorkspace(data,opts['--from'],{confirm:true}),null,2));
  }else throw new Error(usage);
}catch(error){console.error('Testigo data command failed:',error.message);process.exitCode=1;}
