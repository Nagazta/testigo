import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {openStore} from '../server/store.js';
import {createApp} from '../server/index.js';
import {createMockFixture} from '../server/mock-lab.js';
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;}
const store=openStore(':memory:'),dir=await mkdtemp(join(tmpdir(),'testigo-website-'));
const baseline=createMockFixture(),regression=createMockFixture({regression:true});
let app,browser;
try{
  const origins={baseline:await listen(baseline),regression:await listen(regression)};
  app=createApp({store,mockOrigins:origins,runnerOptions:{evidenceDir:dir}});
  const base=await listen(app);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,colorScheme:'light'});
  page.setDefaultTimeout(30000);
  await page.goto(base);
  await page.locator('.crumb b').filter({hasText:'Sample workspace'}).waitFor();
  await page.getByRole('button',{name:'+ Create mock workspace'}).click();
  await page.locator('.crumb b').filter({hasText:'Mock QA Lab'}).waitFor();
  const project=store.get('SELECT id FROM projects WHERE mock_lab=1');
  const plans=store.all('SELECT id FROM test_plans WHERE project_id=? ORDER BY id',project.id);
  for(const [index,plan] of plans.entries()){
    const response=await fetch(base+'/api/projects/'+project.id+'/plans/'+plan.id+'/execute',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({authorized:true})});
    assert.equal(response.status,202,await response.clone().text());
    for(let i=0;i<600;i++){
      if(!store.get("SELECT count(*) n FROM runs WHERE plan_id=? AND status IN ('queued','running')",plan.id).n)break;
      await delay(150);
    }
    assert.equal(store.get("SELECT count(*) n FROM runs WHERE plan_id=? AND status='passed'",plan.id).n,index===0?8:4);
    assert.equal(store.get("SELECT count(*) n FROM runs WHERE plan_id=? AND status='failed'",plan.id).n,index===0?0:4);
  }
  await mkdir('website/assets',{recursive:true});
  // Reload from the database; the API execution above did not mutate React state.
  await page.reload();
  await page.locator('.crumb b').filter({hasText:'Sample workspace'}).waitFor();
  await page.getByLabel('Project',{exact:true}).selectOption(String(project.id));
  await page.locator('.crumb b').filter({hasText:'Mock QA Lab'}).waitFor();
  await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
  await page.locator('.metrics').getByText('50%',{exact:true}).waitFor();
  const {version}=JSON.parse(await readFile('package.json','utf8'));
  await page.getByText('v'+version+' · Community',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'Recent runs',exact:true}).waitFor();
  await page.screenshot({path:'website/assets/workspace.jpg',type:'jpeg',quality:88,animations:'disabled'});
  await page.getByRole('button',{name:'Planning',exact:true}).click();
  await page.getByRole('heading',{name:'Release planning'}).waitFor();
  await page.getByRole('row').filter({hasText:'Regression build plan'}).getByRole('button',{name:'Open plan'}).click();
  await page.locator('.plan-detail').getByText('4/9',{exact:true}).waitFor();
  await page.screenshot({path:'website/assets/planning.jpg',type:'jpeg',quality:88,animations:'disabled'});
  console.log('Captured real synthetic baseline/regression evidence: 8 and 4 automated passes, 4 genuine failures.');
}finally{
  await browser?.close();
  for(const server of [app,baseline,regression])if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  store.db.close();await rm(dir,{recursive:true,force:true});
}
