import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chromium,firefox,webkit} from 'playwright';
import {createApp} from '../server/index.js';
import {openStore} from '../server/store.js';

for(const [name,engine] of Object.entries({chromium,firefox,webkit})){
  test(name+' renders the workspace and records a real manual result',async t=>{
    const store=openStore(':memory:'),app=createApp({store});
    app.listen(0,'127.0.0.1');await once(app,'listening');
    t.after(async()=>{await new Promise(resolve=>app.close(resolve));store.db.close();});
    const browser=await engine.launch();t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:1280,height:800}});page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+app.address().port);
    await page.locator('.crumb b').filter({hasText:'Sample workspace'}).waitFor();
    await page.getByRole('button',{name:'Test cases',exact:true}).click();
    await page.getByRole('button',{name:'Record',exact:true}).click();
    await page.getByLabel('Outcome').selectOption('passed');
    await page.getByLabel('Actual result / notes').fill('Cross-browser synthetic manual result');
    await page.getByRole('button',{name:'Save result'}).click();
    await page.getByText('Cross-browser synthetic manual result',{exact:true}).waitFor();
    assert.equal(store.get("SELECT count(*) n FROM runs WHERE status='passed'").n,1);
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  });
}
