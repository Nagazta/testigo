import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openStore,statuses} from './store.js';
import {createRunner} from './runner.js';
import {createRecorder} from './recorder.js';
import {HttpError,requireValue,str,choice,id,localOrigin,automation,TEST_KINDS} from './validation.js';
import {parseManualCases,exportCases} from './csv.js';
import {projectInsights} from './insights.js';
import {generateData,generateDrafts} from './test-data.js';
import {renderReport,renderPdf} from './report.js';
import {event,requirements,saveRequirement,createPlan,getPlan,planRunContext,planManifest,issueUrl} from './planning.js';
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.zip':'application/zip'};
const now=()=>new Date().toISOString();
async function body(req){
  requireValue(req.headers['content-type']?.split(';')[0]==='application/json','Send application/json.',415);
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;requireValue(size<=64000,'Request body too large.',413);chunks.push(chunk);}
  try{const data=JSON.parse(Buffer.concat(chunks).toString());requireValue(data&&typeof data==='object'&&!Array.isArray(data),'Expected an object.');return data;}catch{throw new HttpError(400,'Invalid JSON object.');}
}
function json(res,status,data){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));}
export function createApp({store=openStore(),runnerOptions={},recorderOptions={},dist='dist',port=4317}={}){
  const runner=createRunner(store,runnerOptions);
  const recorder=createRecorder(recorderOptions);
  const exists=(table,raw)=>{const row=store.get(`SELECT * FROM ${table} WHERE id=?`,id(raw));requireValue(row,'Record not found.',404);return row;};
  const asCase=(b)=>{const kind=choice(b.kind,TEST_KINDS,'test kind');return [str(b.title,'Title',{max:160}),str(b.suite||'General','Suite',{max:100}),choice(b.priority,['low','medium','high','critical'],'priority'),kind,str(b.steps,'Steps'),str(b.expected,'Expected result'),JSON.stringify(automation(kind,b.automation))];};
  const server=createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    res.setHeader('x-frame-options','DENY');
    try{
      const actualPort=server.address()?.port||port;
      const validHosts=[`127.0.0.1:${actualPort}`,`localhost:${actualPort}`,'127.0.0.1:5173','localhost:5173'];
      requireValue(validHosts.includes(req.headers.host),'Invalid host.',403);
      if(req.headers.origin)requireValue(validHosts.some(h=>'http://'+h===req.headers.origin),'Cross-origin request denied.',403);
      const url=new URL(req.url,'http://localhost');
      const p=url.pathname,m=req.method;
      if(!p.startsWith('/api/')){
        requireValue(m==='GET'||m==='HEAD','Method not allowed.',405);
        res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        const root=resolve(dist);let file=resolve(root,'.'+decodeURIComponent(p==='/'?'/index.html':p));
        requireValue(file.startsWith(root+sep),'Invalid path.',403);
        try{if(!(await stat(file)).isFile())throw new Error();}catch{file=join(root,'index.html');}
        try{const content=await readFile(file);res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream','cache-control':'no-cache'});res.end(m==='HEAD'?undefined:content);}catch{throw new HttpError(404,'Build the UI first: npm run build.');}
        return;
      }
      if(m==='GET'&&p==='/api/projects')return json(res,200,store.all('SELECT * FROM projects ORDER BY id'));
      if(m==='POST'&&p==='/api/projects'){
        const b=await body(req),name=str(b.name,'Name',{max:100}),description=str(b.description??'','Description',{empty:true});
        requireValue(!store.get('SELECT id FROM projects WHERE name=?',name),'Project name already exists.',409);
        return json(res,201,{id:store.insert('INSERT INTO projects(name,description) VALUES(?,?)',name,description)});
      }
      let match;
      if((match=p.match(/^\/api\/projects\/(\d+)\/planning$/))&&m==='GET'){
        const project=exists('projects',match[1]);
        return json(res,200,{requirements:requirements(store,project.id),plans:store.all('SELECT * FROM test_plans WHERE project_id=? ORDER BY id DESC',project.id),events:store.all('SELECT * FROM planning_events WHERE project_id=? ORDER BY id DESC LIMIT 100',project.id)});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/requirements$/))){
        const project=exists('projects',match[1]);return json(res,201,{id:saveRequirement(store,project.id,await body(req))});
      }
      if(m==='PUT'&&(match=p.match(/^\/api\/projects\/(\d+)\/requirements\/(\d+)$/))){
        const project=exists('projects',match[1]);return json(res,200,{id:saveRequirement(store,project.id,await body(req),id(match[2]))});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans$/))){
        const project=exists('projects',match[1]);return json(res,201,{id:createPlan(store,project.id,await body(req),actualPort)});
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/plans\/(\d+)(\/manifest)?$/))){
        const project=exists('projects',match[1]),planId=id(match[2]);
        if(match[3]){
          const manifest=planManifest(store,project.id,planId);
          res.setHeader('content-disposition',`attachment; filename="testigo-plan-${planId}.json"`);
          return json(res,200,manifest);
        }
        return json(res,200,getPlan(store,project.id,planId));
      }
      if(m==='PATCH'&&(match=p.match(/^\/api\/bugs\/(\d+)\/issue$/))){
        const bug=exists('bugs',match[1]),b=await body(req),url=issueUrl(b.issue_url);
        store.transaction(()=>{store.run('UPDATE bugs SET issue_url=? WHERE id=?',url,bug.id);event(store,bug.project_id,url?'issue_linked':'issue_unlinked',bug.id);});
        return json(res,200,{id:bug.id,issue_url:url});
      }
      if(m==='POST'&&p==='/api/tools/data')return json(res,200,{rows:generateData(await body(req))});
      if(m==='POST'&&p==='/api/tools/drafts')return json(res,200,{drafts:generateDrafts(await body(req))});
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/runs\/(\d+)$/))){
        const project=exists('projects',match[1]),runId=id(match[2]);
        const r=store.get('SELECT runs.*,cases.title,cases.kind,cases.revision,environments.name AS environment FROM runs JOIN cases ON cases.id=runs.case_id LEFT JOIN environments ON environments.id=runs.environment_id WHERE runs.id=? AND cases.project_id=?',runId,project.id);
        requireValue(r,'Run not found in project.',404);
        return json(res,200,{...r,logs:JSON.parse(r.logs),metrics:r.metrics?JSON.parse(r.metrics):null});
      }
      if(m==='GET'&&(match=p.match(/^\/api\/projects\/(\d+)\/insights$/))){
        const project=exists('projects',match[1]);
        return json(res,200,projectInsights(store,project.id));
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
        return json(res,200,{project,environments:store.all('SELECT * FROM environments WHERE project_id=? ORDER BY id',project.id),cases:store.all('SELECT cases.*, (SELECT status FROM runs WHERE case_id=cases.id ORDER BY id DESC LIMIT 1) AS latest_status, EXISTS(SELECT 1 FROM runs WHERE case_id=cases.id) AS has_runs, EXISTS(SELECT 1 FROM plan_cases WHERE case_id=cases.id) AS is_planned FROM cases WHERE project_id=? ORDER BY id DESC',project.id).map(c=>({...c,automation:c.automation?JSON.parse(c.automation):null})),runs:store.all('SELECT runs.*,cases.title,cases.kind,cases.revision,environments.name AS environment FROM runs JOIN cases ON cases.id=runs.case_id LEFT JOIN environments ON environments.id=runs.environment_id WHERE cases.project_id=? ORDER BY runs.id DESC LIMIT 200',project.id).map(r=>({...r,logs:JSON.parse(r.logs),metrics:r.metrics?JSON.parse(r.metrics):null})),bugs:store.all('SELECT * FROM bugs WHERE project_id=? ORDER BY id DESC',project.id)});
      }
      if((match=p.match(/^\/api\/projects\/(\d+)\/recorder$/))){
        const project=exists('projects',match[1]);
        if(m==='GET')return json(res,200,{recording:recorder.current(project.id)});
        if(m==='POST'){
          const b=await body(req),env=exists('environments',b.environment_id);
          requireValue(env.project_id===project.id&&env.authorized===1,'Environment is not authorized for this project.',403);
          requireValue(b.authorized===true,'Confirm the target for this recording.');
          requireValue(Number(new URL(localOrigin(env.origin)).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
          return json(res,202,{recording:recorder.start({projectId:project.id,environmentId:env.id,origin:env.origin,path:str(b.path,'Start path',{max:1000})})});
        }
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/recorder\/([a-f0-9-]{36})\/stop$/))){
        const project=exists('projects',match[1]);await body(req);
        return json(res,200,{recording:recorder.stop(project.id,match[2])});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/environments$/))){
        const project=exists('projects',match[1]),b=await body(req),name=str(b.name,'Name',{max:100}),origin=localOrigin(b.origin);
        requireValue(b.authorized===true,'Confirm you are authorized to test this local application.');
        requireValue(!store.get('SELECT id FROM environments WHERE project_id=? AND name=?',project.id,name),'Environment name already exists.',409);
        return json(res,201,{id:store.insert('INSERT INTO environments(project_id,name,origin,authorized) VALUES(?,?,?,1)',project.id,name,origin)});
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
        return json(res,201,{imported:ids.length,ids});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/cases$/))){
        const project=exists('projects',match[1]),b=await body(req);
        return json(res,201,{id:store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',project.id,...asCase(b))});
      }
      if(m==='PUT'&&(match=p.match(/^\/api\/cases\/(\d+)$/))){
        const b=await body(req),c=exists('cases',match[1]);
        // Preserve revisions and historical execution evidence.
        requireValue(!c.superseded_by&&!store.get('SELECT id FROM runs WHERE case_id=?',c.id)&&!store.get('SELECT plan_id FROM plan_cases WHERE case_id=?',c.id),'Executed, planned or superseded cases are immutable; create a new revision.',409);
        store.run('UPDATE cases SET title=?,suite=?,priority=?,kind=?,steps=?,expected=?,automation=? WHERE id=?',...asCase(b),c.id);
        return json(res,200,{id:c.id});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/cases\/(\d+)\/versions$/))){
        const c=exists('cases',match[1]),b=await body(req),fields=asCase(b);
        const newId=store.transaction(()=>{
          const current=exists('cases',c.id);
          requireValue(!current.superseded_by,'Create a revision from the latest version only.',409);
          const next=store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation,root_id,revision) VALUES(?,?,?,?,?,?,?,?,?,?)',current.project_id,...fields,current.root_id||current.id,current.revision+1);
          store.run('UPDATE cases SET superseded_by=? WHERE id=?',next,current.id);
          return next;
        });
        return json(res,201,{id:newId,revision:c.revision+1});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/cases\/(\d+)\/runs$/))){
        const b=await body(req),c=exists('cases',match[1]);
        requireValue(!c.superseded_by,'Run the latest version of this case.',409);
        const plan=planRunContext(store,c,b.plan_id,b.environment_id);
        if(plan)requireValue(!store.get("SELECT id FROM runs WHERE plan_id=? AND case_id=? AND status IN ('queued','running')",plan.id,c.id),'This planned execution is already active.',409);
        if(c.kind==='manual'){
          const result=choice(b.status,statuses,'status'),notes=str(b.notes??'','Notes',{empty:result!=='failed'});
          const runId=store.insert('INSERT INTO runs(case_id,status,started_at,finished_at,notes,plan_id) VALUES(?,?,?,?,?,?)',c.id,result,now(),now(),notes,plan?.id??null);
          return json(res,201,{id:runId});
        }
        requireValue(b.authorized===true,'Confirm the target for this run.');
        let env=null;
        if(c.kind==='race'){
          requireValue(b.environment_id===undefined||b.environment_id===null,'Race lab runs only against its disposable internal fixture.');
        }else{
          env=exists('environments',b.environment_id);
          requireValue(env.project_id===c.project_id&&env.authorized===1,'Environment is not authorized for this project.',403);
          const origin=localOrigin(env.origin);
          requireValue(Number(new URL(origin).port)!==actualPort,'The Testigo control server is not an allowed target.',403);
        }
        automation(c.kind,JSON.parse(c.automation));
        requireValue(store.get("SELECT count(*) AS n FROM runs WHERE status IN ('queued','running')").n<20,'Execution queue is full.',409);
        return json(res,202,{id:runner.enqueue(c,env,plan?.id??null)});
      }
      if(m==='POST'&&(match=p.match(/^\/api\/runs\/(\d+)\/cancel$/))){
        await body(req);requireValue(runner.cancel(id(match[1])),'Run is not active.',409);return json(res,200,{ok:true});
      }
      if(m==='GET'&&(match=p.match(/^\/api\/runs\/(\d+)\/evidence\/(screenshot|trace)$/))){
        const run=exists('runs',match[1]);const ext=match[2]==='screenshot'?'png':'zip';
        const file=join(runnerOptions.evidenceDir||'data/evidence',run.id+'.'+ext);
        try{const data=await readFile(file);res.writeHead(200,{'content-type':mime['.'+ext],'content-disposition':`attachment; filename="run-${run.id}.${ext}"`});res.end(data);}catch{throw new HttpError(404,'Evidence not available for this run.');}return;
      }
      if(m==='POST'&&(match=p.match(/^\/api\/projects\/(\d+)\/bugs$/))){
        const project=exists('projects',match[1]),b=await body(req);
        let runId=null;
        if(b.run_id){const r=exists('runs',b.run_id),c=exists('cases',r.case_id);requireValue(c.project_id===project.id,'Run belongs to another project.',403);runId=r.id;}
        const bugId=store.insert('INSERT INTO bugs(project_id,run_id,title,severity,expected,actual,steps,created_at) VALUES(?,?,?,?,?,?,?,?)',project.id,runId,str(b.title,'Title',{max:160}),choice(b.severity,['low','medium','high','critical'],'severity'),str(b.expected,'Expected result'),str(b.actual,'Actual result'),str(b.steps,'Steps'),now());
        return json(res,201,{id:bugId});
      }
      if(m==='PATCH'&&(match=p.match(/^\/api\/bugs\/(\d+)$/))){
        const bug=exists('bugs',match[1]),b=await body(req);store.run('UPDATE bugs SET status=? WHERE id=?',choice(b.status,['open','in_progress','resolved','closed'],'status'),bug.id);return json(res,200,{id:bug.id});
      }
      throw new HttpError(404,'Endpoint not found.');
    }catch(error){if(!res.headersSent){if(!error.status)console.error(error);json(res,error.status||500,{error:error.status?error.message:'Unexpected local server error.'});}else res.end();}
  });
  server.once('close',()=>recorder.shutdown());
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
  const server=createApp(); const demo=createDemo();
  server.listen(4317,'127.0.0.1',()=>console.log('Testigo API: http://127.0.0.1:4317'));
  demo.listen(4318,'127.0.0.1',()=>console.log('Demo target: http://127.0.0.1:4318'));
}
