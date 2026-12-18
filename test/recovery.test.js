import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore,SCHEMA_VERSION} from '../server/store.js';
import {backupWorkspace,verifyBackup,restoreWorkspace} from '../server/data-recovery.js';
import {acquireWorkspaceLock} from '../server/workspace-lock.js';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'testigo-recovery-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const data=join(root,'data'),out=join(root,'backup'),store=openStore(join(data,'testigo.sqlite'));
  store.run("UPDATE projects SET name='Original workspace' WHERE id=1");
  store.db.close();
  await mkdir(join(data,'evidence'));await writeFile(join(data,'evidence','1.png'),'synthetic evidence');
  return {root,data,out};
}
test('verified backup restores SQLite and evidence, preserving previous live data',async t=>{
  const {data,out}=await fixture(t);
  const result=await backupWorkspace(data,out);assert.equal(result.files,2);
  assert.equal((await verifyBackup(out)).schemaVersion,SCHEMA_VERSION);
  const live=openStore(join(data,'testigo.sqlite'));live.run("UPDATE projects SET name='New workspace' WHERE id=1");live.db.close();
  await writeFile(join(data,'evidence','1.png'),'new evidence');
  await assert.rejects(restoreWorkspace(data,out),/confirm/);
  const restored=await restoreWorkspace(data,out,{confirm:true});
  const check=openStore(join(data,'testigo.sqlite'));assert.equal(check.get('SELECT name FROM projects WHERE id=1').name,'Original workspace');check.db.close();
  assert.equal(await readFile(join(data,'evidence','1.png'),'utf8'),'synthetic evidence');
  assert.equal(await readFile(join(restored.previous,'evidence','1.png'),'utf8'),'new evidence');
});
test('tampered, extra and path-traversing backup entries fail before live data changes',async t=>{
  const {data,out}=await fixture(t);await backupWorkspace(data,out);
  const path=join(out,'evidence','1.png');await writeFile(path,'corrupt');
  await assert.rejects(restoreWorkspace(data,out,{confirm:true}),/integrity mismatch/);
  assert.equal(await readFile(join(data,'evidence','1.png'),'utf8'),'synthetic evidence');
  await writeFile(path,'synthetic evidence');await writeFile(join(out,'testigo.sqlite-wal'),'unexpected');
  await assert.rejects(verifyBackup(out),/Unexpected backup entry/);await rm(join(out,'testigo.sqlite-wal'));
  const m=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));m.files[1].path='../outside.png';
  await writeFile(join(out,'manifest.json'),JSON.stringify(m));
  await assert.rejects(verifyBackup(out),/Invalid backup file/);
});
test('exclusive workspace lock blocks operations and never overwrites an existing backup',async t=>{
  const {data,out}=await fixture(t),release=acquireWorkspaceLock(data);
  try{assert.throws(()=>acquireWorkspaceLock(data),/locked/);await assert.rejects(backupWorkspace(data,out),/locked/);}
  finally{release();}
  await backupWorkspace(data,out);await assert.rejects(backupWorkspace(data,out),/EEXIST/);
  assert.equal((await verifyBackup(out)).files.length,2);
});
test('schema migration preserves data and rejects more recent schema without rewriting it',async t=>{
  const {data}=await fixture(t),path=join(data,'testigo.sqlite');
  const db=new DatabaseSync(path);db.exec('PRAGMA user_version=0');db.close();
  const migrated=openStore(path);
  assert.equal(migrated.get('PRAGMA user_version').user_version,SCHEMA_VERSION);
  assert.equal(migrated.get('SELECT name FROM projects').name,'Original workspace');
  migrated.db.exec('PRAGMA user_version=999');migrated.db.close();
  assert.throws(()=>openStore(path),/newer Testigo/);
  const untouched=new DatabaseSync(path);assert.equal(untouched.prepare('PRAGMA user_version').get().user_version,999);untouched.close();
});
test('backup does not follow linked evidence files', {skip:process.platform==='win32'?'Symlink creation may require developer mode on Windows':false}, async t=>{
  const {data,out,root}=await fixture(t);
  await writeFile(join(root,'external'), 'private synthetic fixture');
  await symlink(join(root,'external'),join(data,'evidence','2.zip'));
  await assert.rejects(backupWorkspace(data,out),/regular file/);
  assert.ok(!(await readdir(root)).includes('backup'));
});
test('restoring a backup revokes historical sessions',async t=>{
  const {data,out}=await fixture(t);const db=new DatabaseSync(join(data,'testigo.sqlite'));
  db.exec("INSERT INTO users(username,display_name,password_hash,created_at) VALUES('synthetic','Synthetic','not-a-real-hash','2026-01-01'); INSERT INTO sessions VALUES('old-session',1,9999999999999)");db.close();
  await backupWorkspace(data,out);await restoreWorkspace(data,out,{confirm:true});
  const store=openStore(join(data,'testigo.sqlite'));assert.equal(store.get('SELECT count(*) n FROM sessions').n,0);store.db.close();
});
