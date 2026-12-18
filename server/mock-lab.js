import {createServer} from 'node:http';
import {automation,localOrigin,requireValue} from './validation.js';
import {event} from './planning.js';

const money=seats=>seats*150+20;
const available=regression=>regression?0:4;
const total=(seats,regression)=>money(seats)+(regression?20:0);
const api=(path,status,jsonAssertion)=>({method:'GET',path,status,jsonAssertion});
const browser=(...steps)=>[{type:'navigate',path:'/'},...steps];
const assertion=(selector,value)=>({type:'assertText',selector,value});
const fill=(selector,value)=>({type:'fill',selector,value});
const click=selector=>({type:'click',selector});
const checks=[
  {title:'Booking service health',suite:'Smoke',kind:'api',priority:'high',steps:'GET /api/health',expected:'HTTP 200 with status healthy.',automation:api('/api/health',200,{path:'status',expected:'healthy'})},
  {title:'Available seats match inventory',suite:'Inventory',kind:'api',priority:'high',steps:'GET /api/trips/mock-101',expected:'Four seats are available.',automation:api('/api/trips/mock-101',200,{path:'available',expected:4})},
  {title:'Two-seat quote includes one fee',suite:'Pricing',kind:'api',priority:'critical',steps:'GET /api/quote?seats=2',expected:'Total is PHP 320 (2 × 150 + 20).',automation:api('/api/quote?seats=2',200,{path:'total',expected:320})},
  {title:'Invalid seat quantity is rejected',suite:'Validation',kind:'api',priority:'high',steps:'GET /api/quote?seats=0',expected:'HTTP 422 with code INVALID_SEATS.',automation:api('/api/quote?seats=0',422,{path:'code',expected:'INVALID_SEATS'})},
  {title:'Concurrent inventory stays consistent',suite:'Inventory',kind:'concurrent',priority:'high',steps:'Read trip inventory as four synthetic clients, two rounds.',expected:'Every request returns four seats.',automation:{...api('/api/trips/mock-101',200,{path:'available',expected:4}),users:4,rounds:2}},
  {title:'Booking preview calculates correct fare',suite:'Browser',kind:'browser',priority:'critical',steps:'Enter Demo Passenger and quantity 2; click Preview booking.',expected:'Preview total PHP 320. No booking is created.',automation:browser(fill('#passenger','Demo Passenger'),fill('#seats','2'),click('#preview'),assertion('#total','PHP 320'))},
  {title:'Empty passenger name displays validation',suite:'Browser',kind:'browser',priority:'high',steps:'Leave passenger name blank and click Preview booking.',expected:'Passenger name is required.',automation:browser(click('#preview'),assertion('#message','Passenger name is required.'))},
  {title:'Last-seat reservation is atomic',suite:'Concurrency',kind:'race',priority:'critical',steps:'Run the disposable atomic fixture with six synthetic participants competing for one seat.',expected:'Exactly one accepted reservation; fixture cleaned up.',automation:{mode:'atomic',participants:6}},
  {title:'Keyboard navigation through booking form',suite:'Accessibility',kind:'manual',priority:'medium',steps:'Open the selected plan environment. Press Tab through passenger name, seat count and Preview booking. Press Enter on the button. Inspect focus visibility and feedback.',expected:'Visible focus, logical order, keyboard-activated preview.',automation:null}
];
const requirementSpecs=[
  ['Service availability','The service must respond to health checks.',[0]],
  ['Inventory integrity','Inventory is correct and stable across concurrent reads.',[1,4]],
  ['Accurate pricing','API and browser preview use the same fare + single service fee.',[2,5]],
  ['Input validation','Invalid seat quantity and missing passenger name must be rejected.',[3,6]],
  ['Reservation integrity','Exactly one acceptance when synthetic actors compete for the last seat.',[7]],
  ['Keyboard accessibility','A user can operate the mock preview form using a keyboard.',[8]]
];

export function createMockFixture({regression=false}={}){
  const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Harborline mock booking</title><style>
    *{box-sizing:border-box}body{margin:0;background:#f1f5f3;color:#183529;font:16px system-ui,sans-serif}main{max-width:650px;margin:48px auto;padding:24px}article{padding:24px;background:white;border:1px solid #c6d9cc;border-radius:12px}h1{font-size:32px;letter-spacing:-1px;margin:0 0 8px}h2{font-size:21px}p{line-height:1.5}label{display:grid;gap:6px;margin:16px 0;font-weight:600}input,button{font:inherit;padding:12px;border:1px solid #91aa98;border-radius:6px;width:100%}button{background:#245b40;color:white;font-weight:700;cursor:pointer}input:focus-visible,button:focus-visible{outline:3px solid #bd7e21;outline-offset:3px}#message{min-height:24px;color:#993d36}#total{font-size:23px;font-weight:700}.tag{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#536e5d}
  </style></head><body><main><p class="tag">Synthetic QA fixture · ${regression?'Regression build':'Healthy baseline'}</p><h1>Harborline</h1><p>Mock ferry booking preview. No real passenger, payment or reservation is created.</p><article><h2>Harbor A → Harbor B</h2><p>Trip MOCK-101 · PHP 150 per seat + PHP 20 service fee</p><p id="inventory">Available seats: ${available(regression)}</p><form id="booking" novalidate><label for="passenger">Passenger name<input id="passenger" autocomplete="off" maxlength="80"></label><label for="seats">Number of seats<input id="seats" type="number" min="1" max="4" value="1"></label><button id="preview" type="submit">Preview booking</button></form><p id="message" role="status" aria-live="polite"></p><p id="total" aria-live="polite"></p></article></main><script>
    document.getElementById('booking').addEventListener('submit',event=>{event.preventDefault();const name=document.getElementById('passenger').value.trim(),seats=Number(document.getElementById('seats').value),message=document.getElementById('message'),total=document.getElementById('total');total.textContent='';if(!name){message.textContent='Passenger name is required.';return}if(!Number.isInteger(seats)||seats<1||seats>4){message.textContent='Choose 1–4 seats.';return}message.textContent='Booking preview ready.';total.textContent='PHP '+(seats*150+20+${regression?20:0});});
  </script></body></html>`;
  return createServer((req,res)=>{
    res.setHeader('cache-control','no-store');res.setHeader('x-content-type-options','nosniff');
    const send=(status,type,data)=>{res.writeHead(status,{'content-type':type});res.end(req.method==='HEAD'?undefined:data);};
    const json=(status,data)=>send(status,'application/json; charset=utf-8',JSON.stringify(data));
    if(!['GET','HEAD'].includes(req.method))return json(405,{code:'READ_ONLY_FIXTURE'});
    let url;try{url=new URL(req.url,'http://localhost');}catch{return json(400,{code:'INVALID_URL'});}
    if(url.pathname==='/')return send(200,'text/html; charset=utf-8',page);
    if(url.pathname==='/api/health')return json(200,{status:'healthy',fixture:regression?'regression':'baseline'});
    if(url.pathname==='/api/trips/mock-101')return json(200,{id:'MOCK-101',available:available(regression),currency:'PHP',fare:150});
    if(url.pathname==='/api/quote'){
      const values=url.searchParams.getAll('seats'),seats=Number(values[0]);
      if(values.length!==1||!/^\d+$/.test(values[0])||!Number.isInteger(seats)||seats<1||seats>4)return json(422,{code:'INVALID_SEATS'});
      return json(200,{seats,currency:'PHP',fare:150,fee:20,total:total(seats,regression)});
    }
    return json(404,{code:'NOT_FOUND'});
  });
}
export function createMockLab(store,origins,controlPort){
  requireValue(origins,'Mock fixtures are not enabled on this instance.',409);
  const baseline=localOrigin(origins.baseline),regression=localOrigin(origins.regression);
  requireValue(baseline!==regression&&![baseline,regression].some(o=>Number(new URL(o).port)===controlPort),'Mock fixture origins must be distinct from each other and the control server.',409);
  return store.transaction(()=>{
    let n=store.get('SELECT coalesce(max(id),0)+1 AS n FROM projects').n;
    while(store.get('SELECT id FROM projects WHERE name=?','Mock QA Lab '+n))n++;
    const pid=store.insert('INSERT INTO projects(name,description,mock_lab) VALUES(?,?,1)','Mock QA Lab '+n,'Synthetic Harborline booking system. Compare healthy and deliberately defective builds using identical tests.');
    const envs=[['Healthy baseline',baseline],['Regression build',regression]].map(([name,origin])=>store.insert('INSERT INTO environments(project_id,name,origin,authorized) VALUES(?,?,?,1)',pid,name,origin));
    const caseIds=checks.map(c=>store.insert('INSERT INTO cases(project_id,title,suite,priority,kind,steps,expected,automation) VALUES(?,?,?,?,?,?,?,?)',pid,c.title,c.suite,c.priority,c.kind,c.steps,c.expected,JSON.stringify(automation(c.kind,c.automation))));
    const now=new Date().toISOString();
    for(const [title,criteria,indices] of requirementSpecs){
      const rid=store.insert('INSERT INTO requirements(project_id,title,description,required,created_at) VALUES(?,?,?,?,?)',pid,title,criteria,1,now);
      for(const i of indices)store.run('INSERT INTO requirement_cases(requirement_id,root_id) VALUES(?,?)',rid,caseIds[i]);
      event(store,pid,'requirement_created',rid);
    }
    const planIds=envs.map((env,i)=>{
      const planId=store.insert("INSERT INTO test_plans(project_id,title,description,environment_id,created_at,manifest_key) VALUES(?,?,?,?,?,lower(hex(randomblob(16))))",pid,i?'Regression build plan':'Healthy baseline plan',i?'Intentional inventory and pricing defects. Record actual results and file a defect.':'All automated assertions should pass; keyboard verification is manual.',env,now);
      for(const cid of caseIds)store.run('INSERT INTO plan_cases(plan_id,case_id) VALUES(?,?)',planId,cid);
      event(store,pid,'plan_created',planId);return planId;
    });
    return {id:pid,baseline_plan_id:planIds[0],regression_plan_id:planIds[1],cases:caseIds.length};
  });
}
