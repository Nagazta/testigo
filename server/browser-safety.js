/**
 * Route browser requests through a bounded, redirect-free fetch. A continued
 * request could follow a redirect without invoking our route handler again.
 * This intentionally trades redirect compatibility for a stricter local-only
 * policy. It is not a general-purpose browser sandbox.
 */
export async function handleRestrictedRoute(route,origin){
  try{
    const request=route.request();
    if(new URL(request.url()).origin!==origin||!['GET','HEAD'].includes(request.method())){
      await route.abort('blockedbyclient');return;
    }
    const response=await route.fetch({maxRedirects:0,maxRetries:0,timeout:10000});
    try{
      // Never give Chromium a Location header that could initiate a redirect.
      if(response.status()>=300&&response.status()<400&&response.status()!==304){
        await route.abort('blockedbyclient');return;
      }
      await route.fulfill({response});
    }finally{await response.dispose?.().catch(()=>{});}
  }catch{
    await route.abort('blockedbyclient').catch(()=>{});
  }
}
export async function restrictedContext(browser, origin) {
  const context = await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
  try {
    context.setDefaultTimeout(5000);
    context.setDefaultNavigationTimeout(10000);
    await context.route('**/*', route=>handleRestrictedRoute(route,origin));
    await context.routeWebSocket('**/*', ws => ws.close());
    return context;
  } catch(error) {
    await context.close().catch(()=>{});
    throw error;
  }
}
