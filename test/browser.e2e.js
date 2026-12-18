import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createApp,createDemo} from '../server/index.js';
import {openStore} from '../server/store.js';
import {runBrowser} from '../server/runner.js';
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
test('real Chromium browser runner with local fixture',async t=>{
  const demo=createDemo(),origin=await listen(demo),evidenceDir=await mkdtemp(join(tmpdir(),'testigo-browser-'));
  t.after(async()=>{demo.close();await rm(evidenceDir,{recursive:true,force:true});});
  const logs=[];
  await runBrowser({origin,config:[{type:'navigate',path:'/'},{type:'assertText',selector:'h1',value:'Testigo demo'},{type:'click',selector:'button'},{type:'assertText',selector:'button',value:'Clicked'}],signal:new AbortController().signal,log:m=>logs.push(m),evidenceDir,runId:1});
  assert.match(logs.at(-1),/passed/);
});
test('UI creates a project and records a manual failure',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);
  await page.goto(base);
  await page.getByRole('button',{name:'+ New project'}).click();
  await page.getByLabel('Project name').fill('UI acceptance');
  await page.getByRole('button',{name:'Create project'}).click();
  await page.locator('.crumb b').filter({hasText:'UI acceptance'}).waitFor();
  await page.getByRole('button',{name:'+ New test case'}).click();
  await page.getByLabel('Title').fill('Check required field');
  await page.getByLabel('Steps to reproduce').fill('Submit empty form.');
  await page.getByLabel('Expected result').fill('Validation shown.');
  await page.getByRole('button',{name:'Create test case'}).click();
  await page.getByRole('button',{name:'Test cases',exact:true}).click();
  await page.getByRole('button',{name:'Record',exact:true}).click();
  await page.getByLabel('Outcome').selectOption('failed');
  await page.getByLabel('Actual result / notes').fill('No validation appeared.');
  await page.getByRole('button',{name:'Save result'}).click();
  await page.getByText('No validation appeared.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Create bug from failure'}).click();
  await page.getByRole('button',{name:'Create bug',exact:true}).click();
  await page.getByRole('button',{name:'Bug reports'}).click();
  await page.getByRole('button',{name:'Failure: Check required field'}).waitFor();
  assert.equal(store.get("SELECT count(*) n FROM bugs WHERE title='Failure: Check required field'").n,1);
});

test('headless recorder captures actual click and fill actions without any typed values',async t=>{
  const {launchRecorder}=await import('../server/recorder.js');
  const demo=createDemo(),origin=await listen(demo);t.after(()=>demo.close());
  const controller=new AbortController();t.after(()=>controller.abort());
  const actions=[];
  let complete,reject;
  const interaction=new Promise((resolve,rej)=>{complete=resolve;reject=rej;});
  const launched=launchRecorder({origin,path:'/',signal:controller.signal,headless:true,
    onReady:page=>{void (async()=>{
      await page.getByLabel('Demo name').fill('synthetic secret');
      await page.getByRole('button',{name:'Try me'}).click();
      for(let i=0;i<50&&actions.length<2;i++)await new Promise(r=>setTimeout(r,20));
      complete();
    })().catch(reject).finally(()=>controller.abort());},
    onAction:action=>actions.push(action),onWarning:()=>{}
  });
  // Reject promptly if Chromium cannot start.
  await Promise.race([interaction,launched]);
  await launched.catch(error=>{if(!controller.signal.aborted)throw error;});
  assert.ok(actions.some(a=>a.type==='fill'&&a.selector==='#demo-name'));
  assert.ok(actions.some(a=>a.type==='click'));
  assert.ok(!JSON.stringify(actions).includes('synthetic secret'));
});

test('visual browser editor adds, reorders, removes, and persists steps',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'+ New test case'}).click();
  await page.getByLabel('Title').fill('Visual browser case');
  await page.getByLabel('Test type').selectOption('browser');
  await page.getByLabel('Steps to reproduce').fill('Open and inspect demo.');
  await page.getByLabel('Expected result').fill('Button and heading visible.');
  await page.getByLabel('New browser step type').selectOption('click');
  await page.getByRole('button',{name:'+ Add step'}).click();
  await page.getByLabel('Step 3 selector').fill('button');
  await page.getByRole('button',{name:'Move step 3 up'}).click();
  await page.getByLabel('New browser step type').selectOption('assertVisible');
  await page.getByRole('button',{name:'+ Add step'}).click();
  await page.getByLabel('Step 4 selector').fill('button');
  await page.getByRole('button',{name:'Remove step 3'}).click();
  await page.getByRole('button',{name:'Create test case'}).click();
  await page.getByText('Visual browser case',{exact:true}).waitFor();
  const saved=JSON.parse(store.get("SELECT automation FROM cases WHERE title='Visual browser case'").automation);
  assert.deepEqual(saved,[{type:'navigate',path:'/'},{type:'click',selector:'button'},{type:'assertVisible',selector:'button'}]);
});

test('recording review UI converts captured steps into a test case',async t=>{
  const store=openStore(':memory:');
  const launch=async({onReady,onAction,signal})=>{
    onReady();onAction({type:'fill',selector:'#demo-name'});onAction({type:'click',selector:'button'});
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  };
  const app=createApp({store,recorderOptions:{launch}}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'Recorder',exact:true}).click();
  await page.getByLabel('Environment',{exact:true}).selectOption('1');
  await page.getByRole('checkbox',{name:'I own or have permission to test this local application.'}).check();
  await page.getByRole('button',{name:'● Start recording'}).click();
  await page.getByText('#demo-name',{exact:true}).waitFor();
  await page.getByRole('button',{name:'■ Stop recording'}).click();
  await page.getByRole('button',{name:'Review in visual editor →'}).click();
  await page.getByLabel('Title').fill('From recorder');
  await page.getByLabel('Expected result').fill('Button appears');
  await page.getByLabel('Step 2 value').fill('Synthetic name');
  await page.getByLabel('New browser step type').selectOption('assertVisible');
  await page.getByRole('button',{name:'+ Add step'}).click();
  await page.getByLabel('Step 4 selector').fill('button');
  await page.getByRole('button',{name:'Create test case'}).click();
  await page.getByText('From recorder',{exact:true}).waitFor();
  const saved=JSON.parse(store.get("SELECT automation FROM cases WHERE title='From recorder'").automation);
  assert.equal(saved[1].value,'Synthetic name');
  assert.equal(saved.at(-1).type,'assertVisible');
});

test('CSV import and revision history work in the UI',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'Test cases',exact:true}).click();
  await page.getByRole('button',{name:'Import CSV',exact:true}).click();
  await page.getByLabel('CSV file').setInputFiles({name:'cases.csv',mimeType:'text/csv',buffer:Buffer.from('title,suite,priority,steps,expected\nImported example,Smoke,high,Click,Success')});
  await page.getByRole('button',{name:'Import manual cases',exact:true}).click();
  await page.getByText('Imported example',{exact:true}).waitFor();
  const row=label=>page.getByRole('row').filter({hasText:label});
  await row('Imported example').getByRole('button',{name:'Record',exact:true}).click();
  await page.getByRole('button',{name:'Save result'}).click();
  await page.getByRole('button',{name:'Test cases',exact:true}).click();
  await row('Imported example').getByRole('button',{name:'View',exact:true}).click();
  await page.getByRole('button',{name:'New revision',exact:true}).click();
  await page.getByLabel('Title').fill('Updated example');
  await page.getByRole('button',{name:'Create revision',exact:true}).click();
  await row('Updated example').waitFor();
  assert.equal(await row('Imported example').count(),0);
  await row('Updated example').getByRole('button',{name:'View',exact:true}).click();
  await page.getByRole('button',{name:'v1 · Imported example (historical)',exact:true}).click();
  await page.getByText('v1 · Historical',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
});

test('race lab UI configures and runs the atomic fixture with persisted results',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'+ New test case'}).click();
  await page.getByLabel('Title').fill('Seat contention example');
  await page.getByLabel('Test type').selectOption('race');
  await page.getByLabel('Steps to reproduce').fill('Attempt four reservations concurrently.');
  await page.getByLabel('Expected result').fill('One reservation succeeds.');
  await page.getByRole('button',{name:'Create test case'}).click();
  await page.getByRole('row').filter({hasText:'Seat contention example'}).getByRole('button',{name:'Run',exact:true}).click();
  await page.getByRole('checkbox',{name:'Confirm this disposable race fixture run.'}).check();
  await page.getByRole('button',{name:'Start run',exact:true}).click();
  await page.getByText('Reservation invariant satisfied',{exact:true}).waitFor();
  const run=store.get("SELECT runs.* FROM runs JOIN cases ON cases.id=runs.case_id WHERE cases.title='Seat contention example'");
  assert.equal(run.status,'passed');assert.equal(JSON.parse(run.metrics).cleanup,'completed');
});

test('QA tools generate synthetic data and review AI drafts without automatic persistence',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'QA tools',exact:true}).click();
  await page.getByLabel('Account count').fill('3');
  await page.getByRole('button',{name:'Generate data'}).click();
  await page.getByText('3 rows',{exact:true}).waitFor();
  assert.match(await page.locator('.data-preview').innerText(),/@example\.invalid/);
  await page.getByRole('button',{name:'Test templates',exact:true}).click();
  await page.getByLabel('Feature name').fill('Synthetic booking');
  await page.getByRole('button',{name:'Draft test cases'}).click();
  await page.getByText('Synthetic booking: Happy path',{exact:true}).waitFor();
  assert.equal(store.get("SELECT count(*) n FROM cases").n,3);
  await page.getByRole('button',{name:'AI draft handoff',exact:true}).click();
  await page.getByLabel('Paste AI JSON output').fill(JSON.stringify([{title:'Reviewed AI draft',suite:'Drafts',priority:'medium',steps:'Use a synthetic input.',expected:'Visible'}]));
  await page.getByRole('button',{name:'Review imported drafts'}).click();
  await page.getByText('Reviewed AI draft',{exact:true}).waitFor();
  assert.equal(store.get("SELECT count(*) n FROM cases").n,3);
  await page.getByRole('button',{name:'Open editable test case'}).click();
  await page.getByRole('dialog',{name:'New test case'}).getByRole('textbox',{name:'Title',exact:true}).fill('Reviewed and edited');
  await page.getByRole('button',{name:'Create test case'}).click();
  await page.getByText('Reviewed and edited',{exact:true}).waitFor();
  assert.equal(store.get("SELECT count(*) n FROM cases").n,4);
});

test('insights screen opens archived run evidence and generates a real PDF',async t=>{
  const store=openStore(':memory:');
  const run=(caseId,status)=>store.insert("INSERT INTO runs(case_id,environment_id,status,started_at,finished_at,notes) VALUES(?,1,?,'2026-01-01','2026-01-01','Evidence')",caseId,status);
  run(1,'passed');run(1,'failed');run(1,'passed');const archived=run(1,'failed');
  for(let i=0;i<205;i++)run(2,'passed');
  const app=createApp({store}),base=await listen(app);t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'Insights',exact:true}).click();
  await page.getByText('Flaky candidate · 3 changes',{exact:true}).waitFor();
  await page.getByLabel('Insight filter').selectOption('regression');
  await page.getByRole('row').filter({hasText:'Check service health'}).getByRole('button',{name:'Latest run',exact:true}).click();
  const label='RUN-'+String(archived).padStart(4,'0')+' · Check service health';
  await page.getByRole('heading',{name:label,exact:true}).waitFor();
  const pdf=await fetch(base+'/api/projects/1/report.pdf');
  assert.equal(pdf.status,200);
  assert.equal(pdf.headers.get('content-type'),'application/pdf');
  const buf=Buffer.from(await pdf.arrayBuffer());assert.equal(buf.subarray(0,5).toString(),'%PDF-');assert.ok(buf.length>1000);
});

test('planning UI links a mandatory requirement, pins a manual case and records plan-specific evidence',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);t.after(()=>{app.close();store.db.close()});
  const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'Planning',exact:true}).click();
  await page.getByRole('button',{name:'+ New requirement',exact:true}).click();
  await page.getByLabel('Requirement title').fill('Keyboard access');
  await page.getByLabel('Acceptance criteria').fill('Focus must be visible.');
  await page.getByRole('checkbox',{name:/Verify keyboard focus/}).check();
  await page.getByRole('button',{name:'Create requirement',exact:true}).click();
  await page.getByText('Keyboard access',{exact:true}).waitFor();
  await page.getByRole('button',{name:'+ New plan',exact:true}).click();
  await page.getByLabel('Plan name').fill('Accessibility release');
  await page.getByRole('checkbox',{name:/Verify keyboard focus/}).check();
  await page.getByRole('button',{name:'Create plan',exact:true}).click();
  await page.getByText('Not ready',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Record plan result',exact:true}).click();
  await page.getByRole('button',{name:'Save result',exact:true}).click();
  await page.getByText('Ready for review',{exact:true}).waitFor();
  const r=store.get('SELECT * FROM runs WHERE plan_id IS NOT NULL');assert.equal(r.status,'passed');assert.equal(r.case_id,3);
});

test('bug issue handoff stores only a reviewed GitHub link, not a remote issue',async t=>{
  const store=openStore(':memory:'),app=createApp({store}),base=await listen(app);t.after(()=>{app.close();store.db.close()});
  store.insert("INSERT INTO bugs(project_id,title,severity,expected,actual,steps,created_at) VALUES(1,'Example defect','medium','Visible','Missing','Click','2026-01-01')");
  const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(base);
  await page.getByRole('button',{name:'Bug reports'}).click();
  await page.getByRole('button',{name:'Example defect',exact:true}).click();
  assert.match(await page.getByLabel('Issue Markdown draft').inputValue(),/## Expected result/);
  await page.getByLabel('GitHub issue URL').fill('https://github.com/example/repo/issues/7');
  await page.getByRole('button',{name:'Save issue link'}).click();
  await page.getByRole('link',{name:'Open linked GitHub issue'}).waitFor();
  assert.equal(store.get("SELECT issue_url FROM bugs WHERE title='Example defect'").issue_url,'https://github.com/example/repo/issues/7');
});

test('team UI sets up owner, grants tester access, assigns a case and records authenticated evidence',async t=>{
  const store=openStore(':memory:'),setupToken='browser-fixture-setup-token-1234567890',app=createApp({store,teamMode:true,setupToken}),base=await listen(app);
  t.after(()=>{app.close();store.db.close();});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const owner=await browser.newPage();owner.setDefaultTimeout(15000);
  await owner.goto(base);
  await owner.getByLabel('Username',{exact:true}).fill('owner');
  await owner.getByLabel('Display name',{exact:true}).fill('Workspace Owner');
  await owner.getByLabel('Setup token').fill(setupToken);
  await owner.getByLabel('Password',{exact:true}).fill('Owner-Synthetic-456');
  await owner.getByRole('button',{name:'Create owner'}).click();
  await owner.getByRole('button',{name:'Team',exact:true}).click();
  await owner.getByLabel('New username').fill('tester');
  await owner.getByLabel('Account display name').fill('Team Tester');
  await owner.getByLabel('Temporary password',{exact:true}).fill('Tester-Synthetic-456');
  await owner.getByRole('button',{name:'Create account'}).click();
  await owner.getByLabel('Project account').selectOption({label:'Team Tester'});
  await owner.getByLabel('Project role').selectOption('tester');
  await owner.getByRole('button',{name:'Save project access'}).click();
  await owner.getByLabel('Case to assign').selectOption({label:'Verify keyboard focus · v1'});
  await owner.getByLabel('Assigned tester').selectOption({label:'Team Tester'});
  await owner.getByRole('button',{name:'Assign test case'}).click();
  await owner.getByText('Test case assigned.',{exact:true}).waitFor();
  const member=await browser.newPage();member.setDefaultTimeout(15000);await member.goto(base);
  await member.getByLabel('Username',{exact:true}).fill('tester');
  await member.getByLabel('Password',{exact:true}).fill('Tester-Synthetic-456');
  await member.getByRole('button',{name:'Sign in',exact:true}).click();
  await member.getByLabel('Current password').fill('Tester-Synthetic-456');
  await member.getByLabel('New password').fill('Tester-Replaced-789');
  await member.getByRole('button',{name:'Update password'}).click();
  await member.getByRole('button',{name:'Team',exact:true}).click();
  await member.getByText('Team Tester (you)',{exact:true}).waitFor();
  assert.equal(await member.getByRole('button',{name:'Create account'}).count(),0);
  await member.getByRole('button',{name:'Test cases',exact:true}).click();
  assert.equal(await member.getByRole('button',{name:'+ New test case'}).count(),0);
  assert.equal(await member.getByRole('button',{name:'Run',exact:true}).count(),0);
  await member.getByRole('button',{name:'Record',exact:true}).click();
  await member.getByLabel('Outcome').selectOption('passed');
  await member.getByRole('button',{name:'Save result'}).click();
  await member.getByText('Team Tester',{exact:false}).first().waitFor();
  assert.equal(store.get('SELECT actor_id FROM runs').actor_id,store.get("SELECT id FROM users WHERE username='tester'").id);
  await owner.getByRole('button',{name:'Refresh team'}).click();
  await owner.getByText('/api/cases/3/runs:1',{exact:true}).waitFor();
  await member.getByRole('button',{name:'Sign out',exact:true}).click();
  await member.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
});
