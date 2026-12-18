import {createServer} from 'node:http';
import {readFile,stat,realpath} from 'node:fs/promises';
import {resolve,extname,join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {projectEvidence,evidenceForRun,openEvidence,deleteRunEvidence,pruneEvidence} from './evidence.js';
import {createMockFixture,createMockLab} from './mock-lab.js';
import {ciReports,importCIReport} from './ci-evidence.js';
import {releaseSummary,releaseMarkdown} from './release-summary.js';
import {demoPreset,planPreset} from './ci-presets.js';
import {openStore,statuses} from './store.js';
import {acquireWorkspaceLock} from './workspace-lock.js';
import {createRunner} from './runner.js';
import {createRecorder} from './recorder.js';
import {HttpError,requireValue,str,choice,id,localOrigin,automation,TEST_KINDS,INTERNAL_KINDS} from './validation.js';
import {parseManualCases,exportCases} from './csv.js';
import {projectInsights} from './insights.js';
import {generateData,generateDrafts} from './test-data.js';
import {renderReport,renderPdf} from './report.js';
import {createTeam} from './team.js';
import {createGithubIntegration} from './github-integration.js';
import {event,requirements,saveRequirement,createPlan,getPlan,planRunContext,planManifest,issueUrl} from './planning.js';
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.zip':'application/zip'};
const now=()=>new Date().toISOString();
const bodies=new WeakMap();
async function body(req){
  if(bodies.has(req))return bodies.get(req);
  requireValue(req.headers['content-type']?.split(';')[0]==='application/json','Send application/json.',415);
  const chunks=[];let size=0;
  const limit=/^\/api\/projects\/\d+\/plans\/\d+\/ci-imports$/.test(req.url)?512000:64000;
  for await(const chunk of req){size+=chunk.length;requireValue(size<=limit,'Request body too large.',413);chunks.push(chunk);}
  try{const data=JSON.parse(Buffer.concat(chunks).toString());requireValue(data&&typeof data==='object'&&!Array.isArray(data),'Expected an object.');bodies.set(req,data);return data;}catch{throw new HttpError(400,'Invalid JSON object.');}
}
function json(res,status,data){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));}
export function createApp({store=openStore(),runnerOptions={},recorderOptions={},githubOptions={},dist='dist',port=4317,teamMode=process.env.TESTIGO_TEAM_MODE==='1',setupToken=process.env.TESTIGO_SETUP_TOKEN,mockOrigins=null}={}){
  const team=createTeam(store,{enabled:teamMode,setupToken});
  const runner=createRunner(store,runnerOptions);
  const recorder=createRecorder(recorderOptions);
  const github=createGithubIntegration(store,githubOptions);

  const asCase=(b)=>{const kind=choice(b.kind,TEST_KINDS,'test kind');return [str(b.title,'Title',{max:160}),str(b.suite||'General','Suite',{max:100}),choice(b.priority,['low','medium','high','critical'],'priority'),kind,str(b.steps,'Steps'),str(b.expected,'Expected result'),JSON.stringify(automation(kind,b.automation))];};
  const server=createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    res.setHeader('x-frame-options','DENY');
    res.setHeader('permissions-policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('cross-origin-resource-policy','same-origin');
    try{
      const actualPort=server.address()?.port||port;
      const validHosts=[`127.0.0.1:${actualPort}`,`localhost:${actualPort}`,'127.0.0.1:5173','localhost:5173'];
      requireValue(validHosts.includes(req.headers.host),'Invalid host.',403);
      requireValue(req.headers['sec-fetch-site']!=='cross-site','Cross-site request denied.',403);
      if(req.headers.origin)requireValue(validHosts.some(h=>'http://'+h===req.headers.origin),'Cross-origin request denied.',403);
      const url=new URL(req.url,'http://localhost');
      const p=url.pathname,m=req.method;
      if(!p.startsWith('/api/')){
        requireValue(m==='GET'||m==='HEAD','Method not allowed.',405);
        res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        let root;
        try{root=await realpath(resolve(dist));}catch{throw new HttpError(404,'Build the UI first: npm run build.');}
        let decoded;
        try{decoded=decodeURIComponent(p==='/'?'/index.html':p);}catch{throw new HttpError(400,'Invalid encoded path.');}
        requireValue(!decoded.includes('\\')&&!decoded.includes('\0'),'Invalid path.',400);
        const file=resolve(root,'.'+decoded);
        requireValue(file.startsWith(root+sep),'Invalid path.',403);
        let actual;
        try{actual=await realpath(file);}catch{throw new HttpError(404,'Static asset not found.');}
        requireValue(actual.startsWith(root+sep),'Invalid path.',403);
        requireValue((await stat(actual)).isFile()&&Object.hasOwn(mime,extname(actual)),'Static asset not found.',404);
        const content=await readFile(actual);res.writeHead(200,{'content-type':mime[extname(actual)],'cache-control':'no-cache'});res.end(m==='HEAD'?undefined:content);
        return;
      }
      // Parse mutations before authorization so a slow request cannot retain a stale membership.
      const mutation=!['GET','HEAD'].includes(m);
      if(team.mode&&mutation)await body(req);
      const actor=team.session(req);
      if(m==='GET'&&p==='/api/session')return json(res,200,{mode:team.mode?'team':'local',setup:team.mode&&!team.hasOwner(),user:actor?team.safeUser(actor):null,...(mockOrigins?{mockLab:true}:{})});
      if(m==='POST'&&p==='/api/session/setup')return json(res,201,{user:team.setup(req,res,await body(req))});
      if(m==='POST'&&p==='/api/session/login')return json(res,200,{user:team.login(req,res,await body(req))});
      if(team.mode)requireValue(actor,'Sign in to continue.',401);
      if(m==='POST'&&p==='/api/session/logout'){team.logout(req,res);team.audit(actor,null,'signed_out','workspace');return json(res,200,{ok:true});}
      if(m==='POST'&&p==='/api/session/password'){requireValue(team.mode,'Team mode is disabled.',409);return json(res,200,{user:team.changePassword(req,res,actor,await body(req))});}
      if(team.mode)requireValue(!actor.must_change,'Change your temporary password before continuing.',403);

      const rawExists=(table,raw)=>{const row=store.get(`SELECT * FROM ${table} WHERE id=?`,id(raw));requireValue(row,'Record not found.',404);return row;};
      const projectOf=(table,row)=>table==='projects'?row.id:table==='runs'?rawExists('cases',row.case_id).project_id:row.project_id;
      const exists=(table,raw)=>{const row=rawExists(table,raw);if(team.mode)team.access(actor,projectOf(table,row));return row;};
      let projectScope=null,projectRole='owner';
      const scoped=p.match(/^\/api\/(projects|cases|runs|bugs)\/(\d+)(?:\/|$)/);
      if(scoped){
        projectScope=projectOf(scoped[1],exists(scoped[1],scoped[2]));
        projectRole=team.access(actor,projectScope);
      }
      // Every project mutation is denied unless explicitly permitted for the current role.
      if(team.mode&&mutation&&projectScope!==null){
        let allowed=['owner'];
        if(/^\/api\/projects\/\d+\/(cases(?:\/import)?|requirements(?:\/\d+)?|plans)$/.test(p)||/^\/api\/cases\/\d+(?:\/versions)?$/.test(p))allowed=['owner','lead'];
        if(/^\/api\/projects\/\d+\/bugs$/.test(p)||/^\/api\/bugs\/\d+(?:\/issue)?$/.test(p))allowed=['owner','lead','tester'];
        if(/^\/api\/cases\/\d+\/runs$/.test(p)&&rawExists('cases',scoped[2]).kind==='manual')allowed=['owner','lead','tester'];
        if(/^\/api\/projects\/\d+\/assignments\/\d+$/.test(p)||/^\/api\/projects\/\d+\/plans\/\d+\/ci-imports$/.test(p))allowed=['owner','lead'];
        team.access(actor,projectScope,allowed);
      }
      if(team.mode&&scoped&&/\/(?:recorder|github)(?:\/|$)/.test(p))team.access(actor,projectScope,['owner']);
      // Log completed API mutations with actor and resource, never request contents.
      const respond=(status,result)=>{
        if(team.mode&&mutation&&status>=200&&status<300){
          const scope=['/api/projects','/api/mock/labs'].includes(p)?result.id:projectScope;
          team.audit(actor,scope,m,p+(result.id?':'+result.id:''));
        }
        return json(res,status,result);
      };
      if(/^\/api\/projects\/\d+\/github$/.test(p)){
        if(m==='GET')return respond(200,github.info(projectScope));
        if(m==='PUT')return respond(200,github.settings(projectScope,await body(req)));
      }
      const githubRoute=p.match(/^\/api\/bugs\/(\d+)\/github(?:\/(create|refresh|sync|reset))?$/);
      if(githubRoute){
        const bug=exists('bugs',githubRoute[1]);
        if(m==='GET'&&!githubRoute[2])return respond(200,github.detail(bug.id));
        if(m==='POST'&&githubRoute[2]){
          const b=await body(req),method=githubRoute[2];
          const result=method==='create'?await github.create(bug.id,b):method==='refresh'?await github.refresh(bug.id):method==='sync'?await github.sync(bug.id,b):github.resetCreation(bug.id,b);
          return respond(method==='create'?201:200,result);
        }
      }
      if(m==='GET'&&p==='/api/projects')return respond(200,team.listProjects(actor));
      if(m==='POST'&&p==='/api/mock/labs'){
        if(team.mode)team.mustOwner(actor);
        await body(req);
        return respond(201,createMockLab(store,mockOrigins,actualPort));
      }
      if(p.startsWith('/api/team/')){
        requireValue(team.mode,'Team mode is disabled.',409);team.mustOwner(actor);
        if(m==='GET'&&p==='/api/team/users')return respond(200,team.users());
        if(m==='GET'&&p==='/api/team/audit')return respond(200,team.events(null));
        if(m==='POST'&&p==='/api/team/users')return respond(201,{id:team.addUser(await body(req))});
        const account=p.match(/^\/api\/team\/users\/(\d+)\/(active|password)$/);
        if(m==='PATCH'&&account){const b=await body(req),uid=id(account[1]);if(account[2]==='active')team.setActive(uid,b.active);else team.resetPassword(uid,b.password);return respond(200,{id:uid});}
      }
      if(m==='GET'&&/^\/api\/projects\/\d+\/team$/.test(p)){
        requireValue(team.mode,'Team mode is disabled.',409);
        return respond(200,{role:projectRole,members:team.listMembers(projectScope),assignments:team.assignments(projectScope),events:['owner','lead'].includes(projectRole)?team.events(projectScope):[]});
      }
      let teamMatch;
      if(m==='PUT'&&(teamMatch=p.match(/^\/api\/projects\/(\d+)\/members\/(\d+)$/))){
        requireValue(team.mode,'Team mode is disabled.',409);team.mustOwner(actor);
        team.member(projectScope,id(teamMatch[2]),(await body(req)).role);
        return respond(200,{id:id(teamMatch[2])});
      }
      if(m==='PUT'&&(teamMatch=p.match(/^\/api\/projects\/(\d+)\/assignments\/(\d+)$/))){
        requireValue(team.mode,'Team mode is disabled.',409);
        team.assign(projectScope,id(teamMatch[2]),(await body(req)).user_id,actor);
        return respond(200,{id:id(teamMatch[2])});
      }
      if(m==='POST'&&p==='/api/projects'){
        if(team.mode)team.mustOwner(actor);
        const b=await body(req),name=str(b.name,'Name',{max:100}),description=str(b.description??'','Description',{empty:true});
        requireValue(!store.get('SELECT id FROM projects WHERE name=?',name),'Project name already exists.',409);
        return respond(201,{id:store.insert('INSERT INTO projects(name,description) VALUES(?,?)',name,description)});
      }
      let match;
      if((match=p.match(/^\/api\/projects\/(\d+)\/planning$/))&&m==='GET'){
        const project=exists('projects',match[1]);
        return respond(200,{requirements:requirements(store,project.id),plans:store.all('SELECT * FROM test_plans WHERE project_id=? ORDER BY id DESC',project.id),events:store.all('SELECT * FROM planning_events WHERE project_id=? ORDER BY id DESC LIMIT 100',project.id)});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/requirements$/))){
        const project=exists('projects',match[1]);return respond(201,{id:saveRequirement(store,project.id,await body(req))});
      }
      if(m==='PUT'&&(match=p.match(/^\/api\/projects\/(\d+)\/requirements\/(\d+)$/))){
        const project=exists('projects',match[1]);return respond(200,{id:saveRequirement(store,project.id,await body(req),id(match[2]))});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans$/))){
        const project=exists('projects',match[1]);return respond(201,{id:createPlan(store,project.id,await body(req),actualPort)});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans\/(\d+)\/execute$/))){
        const project=exists('projects',match[1]),planId=id(match[2]),b=await body(req);
        requireValue(b.authorized===true,'Confirm the pinned target and automated plan cases.');
        const detail=getPlan(store,project.id,planId),automated=detail.cases.filter(c=>c.kind!=='manual');
        requireValue(automated.length>0,'This plan has no automated cases.');
        requireValue(!detail.summary.outdated,'Plan contains superseded revisions; create a new plan.',409);
        requireValue(!store.get("SELECT id FROM runs WHERE plan_id=? AND status IN ('queued','running')",planId),'This plan already has active executions.',409);
        requireValue(store.get("SELECT count(*) AS n FROM runs WHERE status IN ('queued','running')").n+automated.length<=20,'Execution queue is full.',409);
        const entries=automated.map(c=>{
          const testCase=exists('cases',c.id);automation(c.kind,c.automation);
          let env=null;
          if(!INTERNAL_KINDS.includes(c.kind)){
            env=exists('environments',detail.plan.environment_id);
            requireValue(env.project_id===project.id&&env.authorized===1,'Plan environment is not authorized.',403);
            requireValue(Number(new URL(localOrigin(env.origin)).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
          }
          planRunContext(store,testCase,planId,env?.id??null);
          return {testCase,env};
        });
        return respond(202,{ids:runner.enqueueMany(entries,planId,actor?.id??null),excludedManual:detail.cases.length-automated.length});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans\/(\d+)\/ci-imports$/))){
        const project=exists('projects',match[1]),planId=id(match[2]),b=await body(req);
        requireValue(b.acknowledged===true,'Confirm that you reviewed this externally generated report.');
        return respond(201,{id:importCIReport(store,project.id,planId,b.report,actor?.id??null)});
      }
      function attachment(name,type,content){
        res.writeHead(200,{'content-type':type,'content-disposition':`attachment; filename="${name}"`,'cache-control':'no-store'});res.end(content);
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/ci-demo\.yml$/))){
        exists('projects',match[1]);return attachment('testigo-demo.yml','text/yaml; charset=utf-8',demoPreset());
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans\/(\d+)\/(ci-preset\.yml|release\.(?:md|json))$/))){
        const project=exists('projects',match[1]),planId=id(match[2]),format=match[3];
        if(format==='ci-preset.yml')return attachment('testigo-plan-'+planId+'.yml','text/yaml; charset=utf-8',planPreset(planId,planManifest(store,project.id,planId)));
        const report=releaseSummary(store,project.id,planId);
        return format==='release.md'?attachment('testigo-release-'+planId+'.md','text/markdown; charset=utf-8',releaseMarkdown(report)):attachment('testigo-release-'+planId+'.json','application/json; charset=utf-8',JSON.stringify(report,null,2));
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans\/(\d+)(\/manifest)?$/))){
        const project=exists('projects',match[1]),planId=id(match[2]);
        if(match[3]){
          const manifest=planManifest(store,project.id,planId);
          res.setHeader('content-disposition',`attachment; filename="testigo-plan-${planId}.json"`);
          return respond(200,manifest);
        }
        const detail=getPlan(store,project.id,planId),reports=ciReports(store,planId);
        return respond(200,{...detail,ciImports:reports,release:releaseSummary(store,project.id,planId,detail)});
      }
      if(m==='PATCH'&&(match=p.match(/^\/api\/bugs\/(\d+)\/issue$/))){
        const bug=exists('bugs',match[1]),b=await body(req),url=issueUrl(b.issue_url);
        github.manualLink(bug.id,url);
        return respond(200,{id:bug.id,issue_url:url});
      }
      if(m==='POST'&&p==='/api/tools/data')return respond(200,{rows:generateData(await body(req))});
      if(m==='POST'&&p==='/api/tools/drafts')return respond(200,{drafts:generateDrafts(await body(req))});
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/runs\/(\d+)$/))){
        const project=exists('projects',match[1]),runId=id(match[2]);
        const r=store.get('SELECT runs.*,cases.title,cases.kind,cases.revision,environments.name AS environment,(SELECT display_name FROM users WHERE id=runs.actor_id) AS actor_name FROM runs JOIN cases ON cases.id=runs.case_id LEFT JOIN environments ON environments.id=runs.environment_id WHERE runs.id=? AND cases.project_id=?',runId,project.id);
        requireValue(r,'Run not found in project.',404);
        return respond(200,{...r,logs:JSON.parse(r.logs),metrics:r.metrics?JSON.parse(r.metrics):null});
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/insights$/))){
        const project=exists('projects',match[1]);
        return respond(200,projectInsights(store,project.id));
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/report\.(html|pdf)$/))){
        const project=exists('projects',match[1]),format=match[2];
        const report=renderReport(project,projectInsights(store,project.id));
        const content=format==='pdf'?await renderPdf(report):report;
        res.writeHead(200,{'content-type':format==='pdf'?'application/pdf':'text/html; charset=utf-8','content-disposition':`attachment; filename="testigo-project-${project.id}-report.${format}"`,'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'",'cache-control':'no-store'});
        res.end(content);return;
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)$/))){
        const project=exists('projects',match[1]);
        return respond(200,{project:{...project,role:projectRole},environments:store.all('SELECT * FROM environments WHERE project_id=? ORDER BY id',project.id),cases:store.all('SELECT cases.*, (SELECT users.display_name FROM assignments JOIN users ON users.id=assignments.user_id WHERE assignments.case_id=cases.id) AS assignee, (SELECT status FROM runs WHERE case_id=cases.id ORDER BY id DESC LIMIT 1) AS latest_status, EXISTS(SELECT 1 FROM runs WHERE case_id=cases.id) AS has_runs, EXISTS(SELECT 1 FROM plan_cases WHERE case_id=cases.id) AS is_planned FROM cases WHERE project_id=? ORDER BY id DESC',project.id).map(c=>({...c,automation:c.automation?JSON.parse(c.automation):null})),runs:store.all('SELECT runs.*,cases.title,cases.kind,cases.revision,environments.name AS environment,(SELECT display_name FROM users WHERE id=runs.actor_id) AS actor_name FROM runs JOIN cases ON cases.id=runs.case_id LEFT JOIN environments ON environments.id=runs.environment_id WHERE cases.project_id=? ORDER BY runs.id DESC LIMIT 200',project.id).map(r=>({...r,logs:JSON.parse(r.logs),metrics:r.metrics?JSON.parse(r.metrics):null})),bugs:store.all('SELECT * FROM bugs WHERE project_id=? ORDER BY id DESC',project.id)});
      }
      if((match=p.match(/^\/api\/projects\/(\d+)\/recorder$/))){
        const project=exists('projects',match[1]);
        if(m==='GET')return respond(200,{recording:recorder.current(project.id)});
        if(m==='POST'){
          const b=await body(req),env=exists('environments',b.environment_id);
          requireValue(env.project_id===project.id&&env.authorized===1,'Environment is not authorized for this project.',403);
          requireValue(b.authorized===true,'Confirm the target for this recording.');
          requireValue(Number(new URL(localOrigin(env.origin)).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
          return respond(202,{recording:recorder.start({projectId:project.id,environmentId:env.id,origin:env.origin,path:str(b.path,'Start path',{max:1000})})});
        }
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/recorder\/([a-f0-9-]{36})\/stop$/))){
        const project=exists('projects',match[1]);await body(req);
        return respond(200,{recording:recorder.stop(project.id,match[2])});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/environments$/))){
        const project=exists('projects',match[1]),b=await body(req),name=str(b.name,'Name',{max:100}),origin=localOrigin(b.origin);
        requireValue(b.authorized===true,'Confirm you are authorized to test this local application.');
        requireValue(!store.get('SELECT id FROM environments WHERE project_id=? AND name=?',project.id,name),'Environment name already exists.',409);
        return respond(201,{id:store.insert('INSERT INTO environments(project_id,name,origin,authorized) VALUES(?,?,?,1)',project.id,name,origin)});
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/cases\.csv$/))){
        const project=exists('projects',match[1]);
        const csv=exportCases(store.all('SELECT * FROM cases WHERE project_id=? ORDER BY id',project.id));
        res.writeHead(200,{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="testigo-project-${project.id}-cases.csv"`,'cache-control':'no-store'});
        res.end(csv);return;
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/cases\/import$/))){
        const project=exists('projects',match[1]),b=await body(req);
        const rows=parseManualCases(b.csv).map((row,index)=>{
          try{return asCase(row);}catch(error){throw new HttpError(400,`CSV case ${index+1}: ${error.message}`);}
        });
        const ids=store.transaction(()=>rows.map(row=>store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',project.id,...row)));
        return respond(201,{imported:ids.length,ids});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/cases$/))){
        const project=exists('projects',match[1]),b=await body(req);
        return respond(201,{id:store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',project.id,...asCase(b))});
      }
      if(m==='PUT'&&(match=p.match(/^\/api\/cases\/(\d+)$/))){
        const b=await body(req),c=exists('cases',match[1]);
        // Preserve revisions and historical execution evidence.
        requireValue(!c.superseded_by&&!store.get('SELECT id FROM runs WHERE case_id=?',c.id)&&!store.get('SELECT plan_id FROM plan_cases WHERE case_id=?',c.id),'Executed, planned or superseded cases are immutable; create a new revision.',409);
        store.run('UPDATE cases SET title=?,suite=?,priority=?,kind=?,steps=?,expected=?,automation=? WHERE id=?',...asCase(b),c.id);
        return respond(200,{id:c.id});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/cases\/(\d+)\/versions$/))){
        const c=exists('cases',match[1]),b=await body(req),fields=asCase(b);
        const newId=store.transaction(()=>{
          const current=exists('cases',c.id);
          requireValue(!current.superseded_by,'Create a revision from the latest version only.',409);
          const next=store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation,root_id,revision) VALUES(?,?,?,?,?,?,?,?,?,?)',current.project_id,...fields,current.root_id||current.id,current.revision+1);
          store.run('UPDATE cases SET superseded_by=? WHERE id=?',next,current.id);
          store.run('UPDATE assignments SET case_id=? WHERE case_id=?',next,current.id);
          return next;
        });
        return respond(201,{id:newId,revision:c.revision+1});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/cases\/(\d+)\/runs$/))){
        const b=await body(req),c=exists('cases',match[1]);
        requireValue(!c.superseded_by,'Run the latest version of this case.',409);
        const plan=planRunContext(store,c,b.plan_id,b.environment_id);
        if(plan)requireValue(!store.get("SELECT id FROM runs WHERE plan_id=? AND case_id=? AND status IN ('queued','running')",plan.id,c.id),'This planned execution is already active.',409);
        if(c.kind==='manual'){
          const result=choice(b.status,statuses,'status'),notes=str(b.notes??'','Notes',{empty:result!=='failed'});
          const runId=store.insert('INSERT INTO runs(case_id,status,started_at,finished_at,notes,plan_id,actor_id) VALUES(?,?,?,?,?,?,?)',c.id,result,now(),now(),notes,plan?.id??null,actor?.id??null);
          return respond(201,{id:runId});
        }
        requireValue(b.authorized===true,'Confirm the target for this run.');
        let env=null;
        if(INTERNAL_KINDS.includes(c.kind)){
          requireValue(b.environment_id===undefined||b.environment_id===null,'Internal lab runs only against its disposable fixture.');
        }else{
          env=exists('environments',b.environment_id);
          requireValue(env.project_id===c.project_id&&env.authorized===1,'Environment is not authorized for this project.',403);
          const origin=localOrigin(env.origin);
          requireValue(Number(new URL(origin).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
        }
        automation(c.kind,JSON.parse(c.automation));
        requireValue(store.get("SELECT count(*) AS n FROM runs WHERE status IN ('queued','running')").n<20,'Execution queue is full.',409);
        return respond(202,{id:runner.enqueue(c,env,plan?.id??null,actor?.id??null)});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/runs\/(\d+)\/cancel$/))){
        await body(req);requireValue(runner.cancel(id(match[1])),'Run is not active.',409);return respond(200,{ok:true});
      }
      const evidenceDir=runnerOptions.evidenceDir||'data/evidence';
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/evidence$/))){
        const project=exists('projects',match[1]);return respond(200,projectEvidence(store,evidenceDir,project.id));
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/evidence\/prune$/))){
        const project=exists('projects',match[1]);return respond(200,pruneEvidence(store,evidenceDir,project.id,await body(req),actor?.id??null));
      }
      if(m==='GET'&&(match=p.match(/^\/api\/runs\/(\d+)\/evidence$/))){
        const run=exists('runs',match[1]);return respond(200,{items:evidenceForRun(evidenceDir,run)});
      }
      if((match=p.match(/^\/api\/runs\/(\d+)\/evidence\/(screenshot|trace)$/))){
        const run=exists('runs',match[1]),kind=match[2];
        if(m==='DELETE'){
          const b=await body(req);requireValue(b.confirm===true,'Confirm permanent removal of this evidence file.');
          return respond(200,{removed:deleteRunEvidence(store,evidenceDir,run,kind,actor?.id??null)});
        }
        if(m==='GET'){
          const {stream,bytes,ext}=openEvidence(evidenceDir,run,kind);
          res.writeHead(200,{'content-type':mime['.'+ext],'content-length':bytes,'content-disposition':`attachment; filename="run-${run.id}.${ext}"`,'cache-control':'no-store'});
          await pipeline(stream,res).catch(()=>{});return;
        }
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/bugs$/))){
        const project=exists('projects',match[1]),b=await body(req);
        let runId=null;
        if(b.run_id){const r=exists('runs',b.run_id),c=exists('cases',r.case_id);requireValue(c.project_id===project.id,'Run belongs to another project.',403);runId=r.id;}
        const bugId=store.insert('INSERT INTO bugs(project_id,run_id,title,severity,expected,actual,steps,created_at) VALUES(?,?,?,?,?,?,?,?)',project.id,runId,str(b.title,'Title',{max:160}),choice(b.severity,['low','medium','high','critical'],'severity'),str(b.expected,'Expected result'),str(b.actual,'Actual result'),str(b.steps,'Steps'),now());
        return respond(201,{id:bugId});
      }
      if(m==='PATCH'&&(match=p.match(/^\/api\/bugs\/(\d+)$/))){
        const bug=exists('bugs',match[1]),b=await body(req);github.idle(bug.id);store.run('UPDATE bugs SET status=? WHERE id=?',choice(b.status,['open','in_progress','resolved','closed'],'status'),bug.id);return respond(200,{id:bug.id});
      }
      throw new HttpError(404,'Endpoint not found.');
    }catch(error){if(!res.headersSent){if(!error.status)console.error('Unexpected local server error:',error.name);json(res,error.status||500,{error:error.status?error.message:'Unexpected local server error.'});}else res.end();}
  });
  server.requestTimeout=30000;
  server.headersTimeout=10000;
  server.keepAliveTimeout=5000;
  server.maxHeadersCount=80;
  server.maxRequestsPerSocket=1000;
  server.once('close',()=>{recorder.shutdown();runner.shutdown();});
  return server;
}
export function createDemo(){
  return createServer((req,res)=>{
    if(req.url==='/health'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({status:'healthy'}));}
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><html lang="en"><title>Testigo demo</title><h1>Testigo demo</h1><label for="demo-name">Demo name</label><input id="demo-name" type="text"><button onclick="this.textContent=\'Clicked\'">Try me</button></html>');}
    res.writeHead(404);res.end('Not found');
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const servers=[];
  let unlock;
  const stop=()=>{for(const server of servers){server.close();server.closeIdleConnections();}};
  try{
    unlock=acquireWorkspaceLock('data');
    process.once('exit',unlock);
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
    for(const [server,port,label] of [[createDemo(),4318,'Demo target'],[createMockFixture(),4319,'Mock baseline'],[createMockFixture({regression:true}),4320,'Mock regression']]){
      servers.push(server);server.listen(port,'127.0.0.1');await once(server,'listening');console.log(label+': http://127.0.0.1:'+port);
    }
    const app=createApp({mockOrigins:{baseline:'http://127.0.0.1:4319',regression:'http://127.0.0.1:4320'}});
    servers.push(app);app.listen(4317,'127.0.0.1');await once(app,'listening');console.log('Testigo API: http://127.0.0.1:4317');
  }catch(error){
    console.error('Testigo startup failed:',error.message);
    for(const server of servers){server.closeAllConnections();server.close();}
    process.exitCode=1;
  }
}
