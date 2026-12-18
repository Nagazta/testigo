import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export const SCHEMA_VERSION=1;
export const statuses = ['passed','failed','blocked','skipped'];
export function openStore(path = 'data/testigo.sqlite') {
  if(path !== ':memory:') mkdirSync(dirname(path), {recursive:true});
  const db = new DatabaseSync(path);
  try{
    db.exec('PRAGMA foreign_keys=ON');
    const {user_version}=db.prepare('PRAGMA user_version').get();
    if(user_version>SCHEMA_VERSION)throw new Error('Database belongs to a newer Testigo version. Upgrade Testigo before opening it.');
    db.exec('BEGIN IMMEDIATE');
    db.exec(`
    CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS environments(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, origin TEXT NOT NULL, authorized INTEGER NOT NULL DEFAULT 0, UNIQUE(project_id,name));
    CREATE TABLE IF NOT EXISTS cases(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, title TEXT NOT NULL, suite TEXT NOT NULL, priority TEXT NOT NULL, kind TEXT NOT NULL, steps TEXT NOT NULL, expected TEXT NOT NULL, automation TEXT);
    CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id), environment_id INTEGER REFERENCES environments(id), status TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, notes TEXT NOT NULL DEFAULT '', logs TEXT NOT NULL DEFAULT '[]', evidence TEXT);
    CREATE TABLE IF NOT EXISTS bugs(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), run_id INTEGER REFERENCES runs(id), title TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', expected TEXT NOT NULL, actual TEXT NOT NULL, steps TEXT NOT NULL, created_at TEXT NOT NULL);
    UPDATE runs SET status='cancelled',finished_at=datetime('now'),notes='Interrupted by server restart' WHERE status IN ('queued','running');
  `);
    // Additive, transactional migration for existing unversioned databases.
    const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name));
    const caseColumns=columns('cases'),runColumns=columns('runs');
    if(!caseColumns.has('root_id'))db.exec('ALTER TABLE cases ADD COLUMN root_id INTEGER REFERENCES cases(id)');
    if(!caseColumns.has('revision'))db.exec('ALTER TABLE cases ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
    if(!caseColumns.has('superseded_by'))db.exec('ALTER TABLE cases ADD COLUMN superseded_by INTEGER REFERENCES cases(id)');
    if(!runColumns.has('metrics'))db.exec('ALTER TABLE runs ADD COLUMN metrics TEXT');
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS case_revision ON cases(root_id,revision) WHERE root_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS requirements(id INTEGER PRIMARY KEY,project_id INTEGER NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,required INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requirement_cases(requirement_id INTEGER NOT NULL REFERENCES requirements(id),root_id INTEGER NOT NULL REFERENCES cases(id),PRIMARY KEY(requirement_id,root_id));
      CREATE TABLE IF NOT EXISTS test_plans(id INTEGER PRIMARY KEY,project_id INTEGER NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,environment_id INTEGER REFERENCES environments(id),created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS plan_cases(plan_id INTEGER NOT NULL REFERENCES test_plans(id),case_id INTEGER NOT NULL REFERENCES cases(id),PRIMARY KEY(plan_id,case_id));
      CREATE TABLE IF NOT EXISTS planning_events(id INTEGER PRIMARY KEY,project_id INTEGER NOT NULL REFERENCES projects(id),action TEXT NOT NULL,entity_id INTEGER NOT NULL,created_at TEXT NOT NULL);
    `);
    if(!runColumns.has('plan_id'))db.exec('ALTER TABLE runs ADD COLUMN plan_id INTEGER REFERENCES test_plans(id)');
    if(!columns('bugs').has('issue_url'))db.exec('ALTER TABLE bugs ADD COLUMN issue_url TEXT');
    db.exec(`
      CREATE INDEX IF NOT EXISTS cases_project_lookup ON cases(project_id,id);
      CREATE INDEX IF NOT EXISTS runs_case_lookup ON runs(case_id,id);
      CREATE INDEX IF NOT EXISTS bugs_project_lookup ON bugs(project_id,id);
      CREATE INDEX IF NOT EXISTS plan_cases_case_lookup ON plan_cases(case_id);
      CREATE INDEX IF NOT EXISTS plan_run_lookup ON runs(plan_id,case_id,id);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,password_hash TEXT NOT NULL,owner INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1,must_change INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS workspace_owner ON users(owner) WHERE owner=1;
      CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS project_members(project_id INTEGER NOT NULL REFERENCES projects(id),user_id INTEGER NOT NULL REFERENCES users(id),role TEXT NOT NULL CHECK(role IN ('lead','tester','viewer')),PRIMARY KEY(project_id,user_id));
      CREATE TABLE IF NOT EXISTS assignments(case_id INTEGER PRIMARY KEY REFERENCES cases(id),user_id INTEGER NOT NULL REFERENCES users(id),assigned_by INTEGER NOT NULL REFERENCES users(id),assigned_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit_events(id INTEGER PRIMARY KEY,project_id INTEGER REFERENCES projects(id),actor_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL,resource TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS audit_project ON audit_events(project_id,id);
      CREATE TABLE IF NOT EXISTS evidence_deletions(id INTEGER PRIMARY KEY,run_id INTEGER NOT NULL REFERENCES runs(id),kind TEXT NOT NULL CHECK(kind IN ('screenshot','trace')),bytes INTEGER NOT NULL,deleted_at TEXT NOT NULL,actor_id INTEGER REFERENCES users(id));
      CREATE INDEX IF NOT EXISTS evidence_deletions_run ON evidence_deletions(run_id,id);
      CREATE TABLE IF NOT EXISTS github_integrations(project_id INTEGER PRIMARY KEY REFERENCES projects(id),repository TEXT NOT NULL,credential_ref TEXT NOT NULL,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS github_issue_state(bug_id INTEGER PRIMARY KEY REFERENCES bugs(id),issue_url TEXT,remote_state TEXT,remote_updated_at TEXT,checked_at TEXT,create_attempt TEXT,create_repo TEXT,create_state TEXT);
    `);
    if(!runColumns.has('actor_id'))db.exec('ALTER TABLE runs ADD COLUMN actor_id INTEGER REFERENCES users(id)');
    if(!columns('projects').has('mock_lab'))db.exec('ALTER TABLE projects ADD COLUMN mock_lab INTEGER NOT NULL DEFAULT 0');
    if(!columns('test_plans').has('manifest_key'))db.exec('ALTER TABLE test_plans ADD COLUMN manifest_key TEXT');
    db.exec(`
      UPDATE test_plans SET manifest_key=lower(hex(randomblob(16))) WHERE manifest_key IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS plan_manifest_key ON test_plans(manifest_key);
      CREATE TABLE IF NOT EXISTS ci_imports(id INTEGER PRIMARY KEY,plan_id INTEGER NOT NULL REFERENCES test_plans(id),report_id TEXT NOT NULL,manifest_hash TEXT NOT NULL,generated_at TEXT NOT NULL,imported_at TEXT NOT NULL,actor_id INTEGER REFERENCES users(id),results TEXT NOT NULL,UNIQUE(plan_id,report_id));
      CREATE INDEX IF NOT EXISTS ci_import_comparison ON ci_imports(plan_id,manifest_hash,generated_at DESC,id DESC);
    `);
    db.exec('PRAGMA user_version='+SCHEMA_VERSION);
    db.exec('COMMIT');
  }catch(error){if(db.isTransaction)db.exec('ROLLBACK');db.close();throw error;}
  const q = sql => db.prepare(sql);
  const all = (sql,...params) => q(sql).all(...params);
  const get = (sql,...params) => q(sql).get(...params);
  const insert = (sql,...params) => Number(q(sql).run(...params).lastInsertRowid);
  const run = (sql,...params) => q(sql).run(...params);
  if(!get('SELECT id FROM projects LIMIT 1')) {
    const id = insert('INSERT INTO projects(name,description) VALUES(?,?)','Sample workspace','Built-in local demo; safe to experiment with.');
    insert('INSERT INTO environments(project_id,name,origin,authorized) VALUES(?,?,?,?)',id,'Local demo','http://127.0.0.1:4318',1);
    insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',id,'Check service health','Smoke','high','api','GET /health','HTTP 200; body includes healthy',JSON.stringify({path:'/health',method:'GET',status:200,contains:'healthy'}));
    insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',id,'Open demo page','Smoke','high','browser','Navigate to /; verify heading','Heading says Testigo demo',JSON.stringify([{type:'navigate',path:'/'},{type:'assertText',selector:'h1',value:'Testigo demo'}]));
    insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected) VALUES(?,?,?,?,?,?,?)',id,'Verify keyboard focus','Accessibility','medium','manual','Open the demo page. Press Tab. Check the button focus.','Keyboard focus is visible.');
  }
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {db,all,get,insert,run,transaction};
}
