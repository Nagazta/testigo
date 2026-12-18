import {headerReferences,localOrigin} from './validation.js';

export function resolveRequestHeaders(config,origin,env=process.env){
  const headers=new Headers({accept:'*/*'});
  for(const {name,ref} of headerReferences(config.headers)){
    const prefix='TESTIGO_HEADER_'+ref;
    const value=env[prefix],binding=env[prefix+'_ORIGIN'],boundName=env[prefix+'_NAME'];
    // A reference is separately bound to the destination and header name by
    // the operator. Never forward a credential to a different target or header.
    let validOrigin=false;
    try{validOrigin=localOrigin(binding)===origin;}catch{}
    if(!validOrigin||typeof boundName!=='string'||boundName.toLowerCase()!==name||typeof value!=='string'||!value.trim()||value.length>4096||/[^\x20-\x7e]/.test(value)){
      throw new Error('Header reference is missing, invalid or not bound to this target and header.');
    }
    headers.set(name,value);
  }
  return headers;
}
