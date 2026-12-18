import {createHash} from 'node:crypto';
import {automation,localOrigin,requireValue,str,boundedInteger,choice} from './validation.js';

export function validateManifest(input){
  requireValue(input&&input.schema===1&&Array.isArray(input.cases)&&input.cases.length>0&&input.cases.length<=20,'Manifest schema 1 requires 1–20 automated cases.');
  requireValue(input.binding==null||(typeof input.binding==='string'&&/^[a-f0-9]{32}$/.test(input.binding)),'Invalid manifest binding.');
  const seen=new Set();
  const cases=input.cases.map(c=>{
    requireValue(c&&typeof c==='object','Invalid manifest case.');
    const cid=boundedInteger(c.id,'Case ID',1,Number.MAX_SAFE_INTEGER);requireValue(!seen.has(cid),'Duplicate case ID.');seen.add(cid);
    const kind=choice(c.kind,['api','browser','concurrent','race','workflow'],'automated test kind');
    return {id:cid,title:str(c.title,'Case title',{max:160}),revision:boundedInteger(c.revision,'Revision',1,Number.MAX_SAFE_INTEGER),kind,automation:automation(kind,c.automation)};
  });
  return {schema:1,binding:input.binding??null,title:str(input.title,'Plan title',{max:160}),origin:input.origin==null?null:localOrigin(input.origin),excludedManual:boundedInteger(input.excludedManual??0,'Excluded manual count',0,20),cases};
}
// Hash normalized configuration and unique plan binding, not the original JSON formatting.
export function manifestHash(manifest){return createHash('sha256').update(JSON.stringify(validateManifest(manifest))).digest('hex');}
