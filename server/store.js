import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export const statuses = ['passed','failed','blocked','skipped'];
export function openStore(path = 'data/testigo.sqlite') {
  if(path !== ':memory:') mkdirSync(dirname(path), {recursive:true});
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS environments(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, origin TEXT NOT NULL, authorized INTEGER NOT NULL DEFAULT 0, UNIQUE(project_id,name));
    CREATE TABLE IF NOT EXISTS cases(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, title TEXT NOT NULL, suite TEXT NOT NULL, priority TEXT NOT NULL, kind TEXT NOT NULL, steps TEXT NOT NULL, expected TEXT NOT NULL, automation TEXT);
    CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id), environment_id INTEGER REFERENCES environments(id), status TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, notes TEXT NOT NULL DEFAULT '', logs TEXT NOT NULL DEFAULT '[]', evidence TEXT);
    CREATE TABLE IF NOT EXISTS bugs(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), run_id INTEGER REFERENCES runs(id), title TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', expected TEXT NOT NULL, actual TEXT NOT NULL, steps TEXT NOT NULL, created_at TEXT NOT NULL);
    UPDATE runs SET status='cancelled',finished_at=datetime('now'),notes='Interrupted by server restart' WHERE status IN ('queued','running');
  `);
  // Additive, transactional migration for existing v0.1/v0.2 databases.
  db.exec('BEGIN IMMEDIATE');
  try {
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
    db.exec('CREATE INDEX IF NOT EXISTS plan_run_lookup ON runs(plan_id,case_id,id); COMMIT');
  }catch(error){db.exec('ROLLBACK');db.close();throw error;}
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
