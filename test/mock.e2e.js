import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';
import {createMockFixture} from '../server/mock-lab.js';
import {executeManifest,validateManifest} from '../scripts/run-plan.js';
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}

test('mock QA acceptance: baseline passes, regression detects four defects, evidence and CI import are genuine',async t=>{
  const store=openStore(':memory:'),baseline=createMockFixture(),regression=createMockFixture({regression:true});
  const origins={baseline:await listen(baseline),regression:await listen(regression)},dir=await mkdtemp(join(tmpdir(),'testigo-mock-'));
  const app=createApp({store,mockOrigins:origins,runnerOptions:{evidenceDir:dir}}),base=await listen(app);
  t.after(async()=>{for(const s of [app,baseline,regression]){s.closeAllConnections();await new Promise(r=>s.close(r));}store.db.close();await rm(dir,{recursive:true,force:true});});
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(30000);await page.goto(base);
  await page.locator('.crumb b').filter({hasText:'Sample workspace'}).waitFor();
  await page.getByRole('button',{name:'+ Create mock workspace'}).click();
  await page.locator('.crumb b').filter({hasText:'Mock QA Lab'}).waitFor();
  await page.getByRole('heading',{name:'Release planning',exact:true}).waitFor();
  await page.getByText('Synthetic booking lab',{exact:true}).waitFor();
  const pid=store.get('SELECT id FROM projects WHERE mock_lab=1').id;
  const plans=store.all('SELECT * FROM test_plans WHERE project_id=? ORDER BY id',pid);
  await page.getByRole('row').filter({hasText:'Healthy baseline plan'}).getByRole('button',{name:'Open plan'}).click();
  const confirm=page.getByLabel('I confirm this local target is authorized for testing.');
  await confirm.check();await page.getByRole('button',{name:'Run automated plan'}).click();
  await page.getByText('8/9',{exact:true}).waitFor({timeout:90000});
  const detail=()=>page.locator('.plan-detail');
  assert.equal(store.get("SELECT count(*) n FROM runs WHERE plan_id=? AND status='passed'",plans[0].id).n,8);
  assert.equal(await detail().getByText('Not ready',{exact:true}).count(),1);
  // Independently verify the manual keyboard check before recording a result.
  const fixture=await browser.newPage();await fixture.goto(origins.baseline);
  for(const selector of ['#passenger','#seats','#preview']){
    await fixture.keyboard.press('Tab');assert.equal(await fixture.locator(selector).evaluate(e=>document.activeElement===e),true);
    assert.equal(await fixture.locator(selector).evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
  }
  await fixture.keyboard.press('Enter');assert.equal(await fixture.locator('#message').innerText(),'Passenger name is required.');
  await fixture.close();
  await detail().getByRole('button',{name:'Record plan result'}).click();
  await page.getByLabel('Outcome').selectOption('passed');
  await page.getByLabel('Actual result / notes').fill('Verified logical tab order, visible focus and keyboard preview feedback in mock browser.');
  await page.getByRole('button',{name:'Save result'}).click();
  await detail().getByText('Ready for review',{exact:true}).waitFor();

  // Execute the real exported CI manifest and import via the UI.
  const manifest=validateManifest(await (await fetch(base+'/api/projects/'+pid+'/plans/'+plans[0].id+'/manifest')).json());
  const report=await executeManifest(manifest,{origin:manifest.origin,signal:new AbortController().signal,outputDir:dir});
  assert.equal(report.results.filter(r=>r.status==='passed').length,8);
  await page.getByLabel('CI report JSON').setInputFiles({name:'report.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});
  await page.getByLabel('I reviewed the report and understand it is an externally supplied record.').check();
  await page.getByRole('button',{name:'Import CI report'}).click();
  await page.getByText('CI report imported as separate evidence.',{exact:true}).waitFor();
  assert.equal(store.get('SELECT count(*) n FROM ci_imports').n,1);
  assert.equal(store.get('SELECT count(*) n FROM runs WHERE plan_id=?',plans[0].id).n,9);

  // The regression is tested with the same cases pinned to the other environment.
  await page.getByRole('row').filter({hasText:'Regression build plan'}).getByRole('button',{name:'Open plan'}).click();
  await confirm.check();await page.getByRole('button',{name:'Run automated plan'}).click();
  await page.getByText('4/9',{exact:true}).waitFor({timeout:90000});
  // 4/9 may briefly appear before completion; wait for no queued/running entries.
  await page.waitForFunction(()=>!document.querySelector('.plan-detail .badge.queued,.plan-detail .badge.running'),{},{timeout:90000});
  const failed=store.all("SELECT runs.*,cases.title FROM runs JOIN cases ON cases.id=runs.case_id WHERE plan_id=? AND status='failed' ORDER BY cases.id",plans[1].id);
  assert.deepEqual(failed.map(r=>r.title),['Available seats match inventory','Two-seat quote includes one fee','Concurrent inventory stays consistent','Booking preview calculates correct fare']);
  const screenshot=await fetch(base+'/api/runs/'+failed[3].id+'/evidence/screenshot');assert.equal(screenshot.status,200);assert.equal(screenshot.headers.get('content-type'),'image/png');
  await detail().getByRole('row').filter({hasText:'Booking preview calculates correct fare'}).getByRole('button',{name:'Evidence'}).click();
  await page.getByRole('button',{name:'Create bug from failure'}).click();
  await page.getByLabel('Severity').selectOption('critical');
  await page.getByRole('button',{name:'Create bug',exact:true}).click();
  await page.getByRole('button',{name:'Bug reports'}).click();
  await page.getByRole('button',{name:'Failure: Booking preview calculates correct fare'}).waitFor();
  const bug=store.get('SELECT * FROM bugs WHERE project_id=?',pid);assert.equal(bug.run_id,failed[3].id);assert.equal(bug.severity,'critical');
  const regressionDetail=await (await fetch(base+'/api/projects/'+pid+'/plans/'+plans[1].id)).json();assert.equal(regressionDetail.summary.ready,false);assert.equal(regressionDetail.summary.blockingBugs,1);
});
