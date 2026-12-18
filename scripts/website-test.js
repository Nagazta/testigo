import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright';
const types={'/':'text/html','/style.css':'text/css','/assets/testigo-mark.png':'image/png','/assets/workspace.jpg':'image/jpeg','/assets/planning.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
  if(!Object.hasOwn(types,req.url)){res.writeHead(404);res.end();return;}
  try{const data=await readFile(join('website-dist',req.url==='/'?'index.html':req.url.slice(1)));res.writeHead(200,{'content-type':types[req.url]});res.end(data);}
  catch{res.writeHead(404);res.end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser;
try{
  browser=await chromium.launch();
  await mkdir('website-preview',{recursive:true});
  for(const [name,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    const failures=[];page.on('pageerror',e=>failures.push(e.message));
    page.on('response',res=>{if(res.status()>=400)failures.push(res.status()+' '+res.url());});
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.getByRole('heading',{name:'Evidence before assumptions.',exact:true}).waitFor();
    for(const image of await page.locator('img').all()){
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(el=>el.decode());
      assert.ok(await image.evaluate(el=>el.naturalWidth>0),'Broken image');
    }
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"]')].every(a=>document.querySelector(a.getAttribute('href')))),'Broken in-page link');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow on '+name);
    assert.equal(await page.getByRole('link',{name:'View release on GitHub'}).getAttribute('href'),'https://github.com/Nagazta/testigo/releases/tag/v1.0.0');
    await page.getByRole('link',{name:'Get Testigo',exact:false}).first().click();
    assert.match(page.url(),/#download$/);
    await page.locator('#top').scrollIntoViewIfNeeded();
    await page.screenshot({path:'website-preview/'+name+'.png',fullPage:true,animations:'disabled'});
    assert.deepEqual(failures,[]);
    await page.close();
    console.log(name+' homepage passed: imagery, navigation, download link and viewport.');
  }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
