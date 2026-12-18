export class HttpError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
export function requireValue(condition,message,status=400){if(!condition)throw new HttpError(status,message);}
export function str(value,name,{max=3000,empty=false}={}) {
  requireValue(typeof value==='string' && value.length<=max && (empty||value.trim().length>0),`${name} must be ${empty?'a':'a non-empty'} string (max ${max} characters).`);
  return value.trim();
}
export function choice(value,values,name){requireValue(values.includes(value),`Invalid ${name}.`);return value;}
export function id(value){const n=Number(value);requireValue(Number.isSafeInteger(n)&&n>0,'Invalid ID.');return n;}
export function localOrigin(value){
  let url;try{url=new URL(value);}catch{throw new HttpError(400,'Enter a valid local URL.');}
  requireValue(['http:','https:'].includes(url.protocol)&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/'&&!!url.port,'Only explicit-port loopback origins are supported, e.g. http://127.0.0.1:3000.');
  requireValue(!['4317','5173'].includes(url.port),'The Testigo control server is not an allowed target.');
  return url.origin;
}
export function target(origin,path){
  requireValue(typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//')&&!path.includes('\\')&&path.length<=1000,'Use a relative path starting with /.');
  const url=new URL(path,origin);
  requireValue(url.origin===origin,'Target must stay in the authorized origin.');
  return url.href;
}
export const MAX_BROWSER_STEPS=15;
export const BROWSER_STEP_TYPES=['navigate','click','fill','assertText','assertVisible'];
export const TEST_KINDS=['manual','api','browser','concurrent','race','workflow'];
export const INTERNAL_KINDS=['race','workflow'];
// Only application headers can be customized. Transport, proxy, cookie and
// browser security metadata are deliberately unavailable.
const allowedName=/^(?:accept|accept-language|authorization|x-[a-z0-9][a-z0-9-]{0,63})$/;
const blocked=/^x-(?:forwarded(?:-|$)|real-ip$|http-method(?:-|$)|method-override$|original(?:-|$)|rewrite(?:-|$)|host$|proxy(?:-|$)|testigo(?:-|$))/;
const aliasPattern=/^[A-Z][A-Z0-9_]{0,39}$/;
export function headerReferences(value){
  if(value==null)return [];
  requireValue(Array.isArray(value)&&value.length<=8,'Use at most eight request header references.');
  const names=new Set();
  return value.map(item=>{
    requireValue(item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).every(k=>['name','ref'].includes(k)),'Headers accept names and references only, never literal credentials.');
    const name=typeof item.name==='string'?item.name.trim().toLowerCase():'';
    requireValue(allowedName.test(name)&&!blocked.test(name),'Unsupported request header. Use Authorization, Accept, Accept-Language or an application X- header.');
    requireValue(!names.has(name),'Duplicate header name.');names.add(name);
    requireValue(typeof item.ref==='string'&&aliasPattern.test(item.ref)&&!/(?:_ORIGIN|_NAME)$/.test(item.ref),'Header reference must use 1–40 uppercase letters, digits or underscores, starting with a letter; do not end in _ORIGIN or _NAME.');
    return {name,ref:item.ref};
  });
}


export function boundedInteger(value,name,min,max){
  requireValue(typeof value==='number'&&Number.isInteger(value)&&value>=min&&value<=max,`${name} must be an integer from ${min} to ${max}.`);
  return value;
}
function apiConfiguration(a){
  requireValue(a&&typeof a==='object'&&!Array.isArray(a),'API configuration must be an object.');
  const path=str(a.path,'Path',{max:1000});target('http://127.0.0.1:3000',path);
  const method=choice(a.method,['GET','HEAD'],'method');
  const status=boundedInteger(a.status,'Expected HTTP status',100,599);
  const contains=str(a.contains??'','Expected response text',{max:500,empty:true});
  let jsonAssertion=null;
  if(a.jsonAssertion!==undefined&&a.jsonAssertion!==null){
    const assertion=a.jsonAssertion;
    requireValue(assertion&&typeof assertion==='object'&&!Array.isArray(assertion),'Invalid JSON assertion.');
    const path=str(assertion.path,'JSON property path',{max:140});
    requireValue(/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/.test(path)&&path.split('.').length<=12,'JSON path must use dot-separated keys or array indices.');
    requireValue(!path.split('.').some(k=>['__proto__','constructor','prototype'].includes(k)),'Invalid JSON property path.');
    const expected=assertion.expected;
    requireValue(expected===null||typeof expected==='boolean'||(typeof expected==='number'&&Number.isFinite(expected))||(typeof expected==='string'&&expected.length<=500),'JSON expected value must be a string, number, boolean or null.');
    jsonAssertion={path,expected};
  }
  requireValue(method!=='HEAD'||(!contains&&!jsonAssertion),'HEAD requests cannot assert a response body.');
  const maxLatencyMs=a.maxLatencyMs===undefined||a.maxLatencyMs===null?null:boundedInteger(a.maxLatencyMs,'Maximum latency (ms)',10,10000);
  const headers=headerReferences(a.headers);
  return {path,method,status,contains,...(headers.length?{headers}:{}),...(jsonAssertion?{jsonAssertion}:{}),...(maxLatencyMs?{maxLatencyMs}:{})};
}
export function automation(kind,a){
  requireValue(TEST_KINDS.includes(kind),'Invalid test kind.');
  if(kind==='manual')return null;
  requireValue(a&&typeof a==='object','Automation configuration is required.');
  if(kind==='api'||kind==='concurrent'){
    const config=apiConfiguration(a);
    if(kind==='api')return config;
    return {...config,users:boundedInteger(a.users,'Concurrent users',2,10),rounds:boundedInteger(a.rounds,'Rounds',1,5)};
  }
  if(kind==='workflow'){
    requireValue(!Array.isArray(a),'Workflow configuration must be an object.');
    return {mode:choice(a.mode,['healthy','duplicate-demo'],'fixture mode'),records:boundedInteger(a.records,'Synthetic records',1,10)};
  }
  if(kind==='race'){
    requireValue(!Array.isArray(a),'Race configuration must be an object.');
    return {mode:choice(a.mode,['atomic','unsafe-demo'],'fixture mode'),participants:boundedInteger(a.participants,'Participants',2,10)};
  }
  requireValue(Array.isArray(a)&&a.length>0&&a.length<=MAX_BROWSER_STEPS,'Browser tests must have 1–15 steps.');
  requireValue(a[0]?.type==='navigate','The first browser step must navigate.');
  requireValue(a.some(s=>['assertText','assertVisible'].includes(s?.type)),'Add at least one assertion to verify the outcome.');
  return a.map(s=>{
    const type=choice(s?.type,BROWSER_STEP_TYPES,'browser step');
    if(type==='navigate'){const path=str(s.path,'Path',{max:1000});target('http://127.0.0.1:3000',path);return {type,path};}
    const selector=str(s.selector,'Selector',{max:250});
    return {type,selector,...(['fill','assertText'].includes(type)?{value:type==='fill'?fillValue(s.value):str(s.value,'Value',{max:500})}:{})};
  });
}

function fillValue(value){requireValue(typeof value==='string'&&value.length<=500,'Fill value must be a string (max 500 characters).');return value;}
