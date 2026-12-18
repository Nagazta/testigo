import {requireValue,str,id,localOrigin,automation} from './validation.js';
const now=()=>new Date().toISOString();
const targets=['api','browser','concurrent'];
export function event(store,projectId,action,entityId){store.insert('INSERT INTO planning_events(project_id,action,entity_id,created_at) VALUES(?,?,?,?)',projectId,action,entityId,now());}
function ids(value,max=20){
  requireValue(Array.isArray(value)&&value.length<=max,`Select up to ${max} cases.`);
  const list=value.map(id);
  requireValue(new Set(list).size===list.length,'Duplicate case selection.');
  return list;
}
function latestCase(store,projectId,caseId){
  const c=store.get('SELECT * FROM cases WHERE id=? AND project_id=? AND superseded_by IS NULL',caseId,projectId);
  requireValue(c,'Only current case revisions from this project can be selected.',400);return c;
}
export function requirements(store,projectId){
  return store.all('SELECT * FROM requirements WHERE project_id=? ORDER BY id DESC',projectId).map(r=>({...r,root_ids:store.all('SELECT root_id FROM requirement_cases WHERE requirement_id=? ORDER BY root_id',r.id).map(c=>c.root_id)}));
}
export function saveRequirement(store,projectId,input,existing=null){
  const title=str(input.title,'Requirement title',{max:160}),description=str(input.description,'Acceptance criteria'),required=input.required;
  requireValue(typeof required==='boolean','Specify whether the requirement is mandatory.');
  const roots=ids(input.case_ids??[],100).map(caseId=>{const c=latestCase(store,projectId,caseId);return c.root_id||c.id;});
  requireValue(new Set(roots).size===roots.length,'Duplicate case lineage.');
  return store.transaction(()=>{
    let rid=existing;
    if(rid){requireValue(store.get('SELECT id FROM requirements WHERE id=? AND project_id=?',rid,projectId),'Requirement not found in project.',404);store.run('UPDATE requirements SET title=?,description=?,required=? WHERE id=?',title,description,Number(required),rid);store.run('DELETE FROM requirement_cases WHERE requirement_id=?',rid);}
    else rid=store.insert('INSERT INTO requirements(project_id,title,description,required,created_at) VALUES(?,?,?,?,?)',projectId,title,description,Number(required),now());
    for(const root of roots)store.insert('INSERT INTO requirement_cases(requirement_id,root_id) VALUES(?,?)',rid,root);
    event(store,projectId,existing?'requirement_updated':'requirement_created',rid);return rid;
  });
}
export function createPlan(store,projectId,input,actualPort){
  const title=str(input.title,'Plan name',{max:160}),description=str(input.description??'','Plan scope',{empty:true}),caseIds=ids(input.case_ids);
  requireValue(caseIds.length>0,'Select at least one case.');
  const cases=caseIds.map(cid=>latestCase(store,projectId,cid));
  let envId=null;
  if(cases.some(c=>targets.includes(c.kind))){
    envId=id(input.environment_id);const env=store.get('SELECT * FROM environments WHERE id=? AND project_id=? AND authorized=1',envId,projectId);
    requireValue(env,'Select an authorized environment from this project.',403);
    requireValue(Number(new URL(localOrigin(env.origin)).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
  }else requireValue(input.environment_id==null,'Manual and internal-fixture-only plans do not need an environment.');
  return store.transaction(()=>{
    const planId=store.insert("INSERT INTO test_plans(project_id,title,description,environment_id,created_at,manifest_key) VALUES(?,?,?,?,?,lower(hex(randomblob(16))))",projectId,title,description,envId,now());
    for(const c of cases)store.insert('INSERT INTO plan_cases(plan_id,case_id) VALUES(?,?)',planId,c.id);
    event(store,projectId,'plan_created',planId);return planId;
  });
}
export function getPlan(store,projectId,planId){
  const plan=store.get('SELECT test_plans.*,environments.name AS environment,environments.origin FROM test_plans LEFT JOIN environments ON test_plans.environment_id=environments.id WHERE test_plans.id=? AND test_plans.project_id=?',planId,projectId);
  requireValue(plan,'Plan not found in project.',404);
  const cases=store.all(`SELECT cases.*, (SELECT id FROM runs WHERE plan_id=? AND case_id=cases.id ORDER BY id DESC LIMIT 1) AS run_id,
    (SELECT status FROM runs WHERE plan_id=? AND case_id=cases.id ORDER BY id DESC LIMIT 1) AS status
    FROM plan_cases JOIN cases ON cases.id=plan_cases.case_id WHERE plan_cases.plan_id=? ORDER BY cases.id`,planId,planId,planId).map(c=>({...c,automation:c.automation?JSON.parse(c.automation):null}));
  const roots=new Map(cases.filter(c=>!c.superseded_by).map(c=>[c.root_id||c.id,c]));
  const coverage=requirements(store,projectId).map(r=>({...r,planned:r.root_ids.filter(root=>roots.has(root)).length,passed:r.root_ids.filter(root=>roots.get(root)?.status==='passed').length}));
  const missing=coverage.filter(r=>r.required&&!r.planned).length;
  const blockers=store.all("SELECT id,title,severity,status FROM bugs WHERE project_id=? AND severity IN ('high','critical') AND status IN ('open','in_progress') ORDER BY id DESC",projectId);
  const passed=cases.filter(c=>c.status==='passed'&&!c.superseded_by).length,outdated=cases.filter(c=>c.superseded_by).length;
  return {plan,cases,coverage,blockers,summary:{total:cases.length,passed,outdated,uncoveredRequired:missing,blockingBugs:blockers.length,ready:cases.length>0&&passed===cases.length&&missing===0&&!blockers.length}};
}
export function planRunContext(store,testCase,planId,environmentId){
  if(planId==null)return null;
  const plan=store.get('SELECT test_plans.* FROM test_plans JOIN plan_cases ON test_plans.id=plan_cases.plan_id WHERE test_plans.id=? AND test_plans.project_id=? AND plan_cases.case_id=?',id(planId),testCase.project_id,testCase.id);
  requireValue(plan,'Case revision is not included in this project plan.',403);
  const expected=targets.includes(testCase.kind)?plan.environment_id:null;
  requireValue(expected!==undefined&&((environmentId==null&&expected===null)||Number(environmentId)===expected),'Use the environment fixed in the plan.',400);
  return plan;
}
export function planManifest(store,projectId,planId){
  const d=getPlan(store,projectId,planId);
  requireValue(!d.summary.outdated,'Plan contains superseded revisions; create a new plan.',409);
  const cases=d.cases.filter(c=>c.kind!=='manual').map(c=>({id:c.id,title:c.title,revision:c.revision,kind:c.kind,automation:automation(c.kind,c.automation)}));
  requireValue(cases.length>0,'This plan has no automated cases.');
  return {schema:1,binding:d.plan.manifest_key,title:d.plan.title,origin:d.plan.origin??null,excludedManual:d.cases.length-cases.length,cases};
}
export function issueUrl(value){
  if(value===null||value==='')return null;
  requireValue(typeof value==='string'&&value.length<=250&&/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/[1-9][0-9]*$/.test(value),'Use a GitHub issue URL, e.g. https://github.com/owner/repo/issues/123.');
  const parsed=new URL(value);requireValue(parsed.pathname===value.slice('https://github.com'.length),'Invalid GitHub issue path.');
  return value;
}
