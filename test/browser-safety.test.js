import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRestrictedRoute} from '../server/browser-safety.js';
function fakeRoute({url='http://127.0.0.1:3000/',method='GET',status=200,fail=false}={}){
  const actions=[];
  const response={status:()=>status};
  return {actions, request:()=>({url:()=>url,method:()=>method}),
    fetch:async options=>{actions.push(['fetch',options]);if(fail)throw new Error('failed');return response;},
    abort:async reason=>actions.push(['abort',reason]),
    fulfill:async options=>actions.push(['fulfill',options.response.status()])};
}
test('browser network policy allows only same-origin read-only requests and disallows redirect following',async()=>{
  const origin='http://127.0.0.1:3000';
  let route=fakeRoute();await handleRestrictedRoute(route,origin);
  assert.deepEqual(route.actions,[['fetch',{maxRedirects:0,maxRetries:0,timeout:10000}],['fulfill',200]]);
  for(const options of [{method:'POST'},{url:'http://127.0.0.1:3001/'},{url:'https://example.com'},{url:'file:///etc/passwd'}]){
    route=fakeRoute(options);await handleRestrictedRoute(route,origin);assert.deepEqual(route.actions,[['abort','blockedbyclient']]);
  }
  for(const status of [301,302,303,307,308]){
    route=fakeRoute({status});await handleRestrictedRoute(route,origin);
    assert.equal(route.actions[0][1].maxRedirects,0);
    assert.deepEqual(route.actions.at(-1),['abort','blockedbyclient']);
  }
  route=fakeRoute({fail:true});await handleRestrictedRoute(route,origin);assert.deepEqual(route.actions.at(-1),['abort','blockedbyclient']);
});
