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
