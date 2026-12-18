import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const dir=await mkdtemp(join(tmpdir(),'testigo-startup-'));
let app;
try{
  await cp('dist',join(dir,'dist'),{recursive:true});
  app=spawn(process.execPath,[resolve('server/index.js')],{cwd:dir,stdio:['ignore','pipe','pipe']});
  const exited=once(app,'exit');let output='';
  app.stdout.on('data',b=>output+=b);app.stderr.on('data',b=>output+=b);
  for(let i=0;i<100&&!output.includes('Testigo API:');i++){
    if(app.exitCode!==null)throw new Error(output);
    await delay(100);
  }
  assert.ok(output.includes('Testigo API:'),output);
  const ui=await fetch('http://127.0.0.1:4317/');
  assert.equal(ui.status,200);assert.match(await ui.text(),/Testigo/);
  assert.equal((await fetch('http://127.0.0.1:4317/api/projects')).status,200);
  const second=spawn(process.execPath,[resolve('server/index.js')],{cwd:dir,stdio:'ignore'});
  assert.equal((await once(second,'exit'))[0],1);
  app.kill('SIGTERM');await exited;app=null;
  console.log('Bundled application, local API and duplicate-workspace lock smoke passed.');
}finally{
  if(app&&app.exitCode===null){const exited=once(app,'exit');app.kill('SIGTERM');await exited;}
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
