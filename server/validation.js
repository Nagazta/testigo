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
export function automation(kind,a){
  if(kind==='manual')return null;
  requireValue(a&&typeof a==='object','Automation configuration is required.');
  if(kind==='api'){
    requireValue(!Array.isArray(a),'API configuration must be an object.');
    const path=str(a.path,'Path',{max:1000});target('http://127.0.0.1:3000',path);
    const method=choice(a.method,['GET','HEAD'],'method');
    const status=Number(a.status);requireValue(Number.isInteger(status)&&status>=100&&status<=599,'Invalid expected HTTP status.');
    return {path,method,status,contains:str(a.contains??'','Expected response text',{max:500,empty:true})};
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
