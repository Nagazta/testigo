import {randomUUID} from 'node:crypto';
import {HttpError,requireValue,str,choice} from './validation.js';
import {event,issueUrl} from './planning.js';

const now=()=>new Date().toISOString();
export function repositoryName(value){
  requireValue(typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(value),'Use an exact GitHub owner/repository name.');
  const [,repo]=value.split('/');
  requireValue(!['.','..'].includes(repo)&&!repo.toLowerCase().endsWith('.git'),'Use a GitHub repository name without .git.');
  return value.toLowerCase();
}
export function credentialRef(value){
  requireValue(typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,39}$/.test(value)&&!/(?:_TOKEN|_REPOSITORY)$/.test(value),'Use an uppercase credential reference, not a token value.');
  return value;
}
function tokenFor(config,env){
  if(!config)return null;
  const prefix='TESTIGO_GITHUB_'+config.credential_ref;
  const token=env[prefix+'_TOKEN'],binding=env[prefix+'_REPOSITORY'];
  try{
    if(repositoryName(binding)!==config.repository)return null;
    return typeof token==='string'&&token.length>=1&&token.length<=4096&&!/[^\x21-\x7e]/.test(token)?token:null;
  }catch{return null;}
}
function linkedIssue(url,repo){
  if(!url)return null;
  try{
    const valid=issueUrl(url);
    const match=valid.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/([1-9][0-9]*)$/);
    if(!match||repositoryName(match[1])!==repo)return null;
    const number=Number(match[2]);return Number.isSafeInteger(number)?number:null;
  }catch{return null;}
}
function canonicalIssue(data,repo,expectedNumber=null){
  requireValue(data&&Number.isSafeInteger(data.number)&&data.number>0&&(!expectedNumber||data.number===expectedNumber)&&!data.pull_request&&['open','closed'].includes(data.state),'GitHub did not return a valid issue.',502);
  requireValue(typeof data.updated_at==='string'&&data.updated_at.length<=40&&Number.isFinite(Date.parse(data.updated_at)),'GitHub did not return a valid issue update time.',502);
  requireValue(linkedIssue(data.html_url,repo)===data.number,'GitHub returned an issue outside the configured repository.',502);
  return {number:data.number,url:'https://github.com/'+repo+'/issues/'+data.number,state:data.state,updatedAt:data.updated_at};
}
class RemoteFailure extends HttpError{
  constructor(message,status=502,ambiguous=true){super(status,message);this.ambiguous=ambiguous;}
}
async function limitedJson(response){
  const reader=response.body?.getReader();if(!reader)throw new Error('Missing response body');
  const chunks=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>512000)throw new Error('Response too large');chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString());}
  finally{await reader.cancel().catch(()=>{});}
}
async function githubRequest({fetchImpl,config,token,method,number=null,input}){
  // This destination is fixed by the application, never supplied as a URL.
  const [owner,repo]=config.repository.split('/');
  const url='https://api.github.com/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repo)+'/issues'+(number?'/'+number:'');
  try{
    const response=await fetchImpl(url,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28','user-agent':'Testigo-QA',...(input?{'content-type':'application/json'}:{})},...(input?{body:JSON.stringify(input)}:{})});
    if(response.status!==(method==='POST'?201:200)){
      await response.body?.cancel().catch(()=>{});
      const status=response.status;
      if([401,403,404,410,422,429].includes(status))throw new RemoteFailure('GitHub rejected the request (HTTP '+status+'). Check repository access, Issues permissions and rate limits.',status===429?429:502,false);
      throw new RemoteFailure('GitHub did not confirm the request (HTTP '+status+'). Review the repository before retrying.');
    }
    return canonicalIssue(await limitedJson(response),config.repository,number);
  }catch(error){
    if(error instanceof RemoteFailure)throw error;
    // Never reflect upstream bodies, credential values, URLs or raw error text.
    throw new RemoteFailure('GitHub did not return a usable response. Review the repository before retrying.');
  }
}
const localToRemote=status=>['resolved','closed'].includes(status)?'closed':'open';
const remoteToLocal=(state,status)=>state==='closed'?(status==='closed'?'closed':'resolved'):(['open','in_progress'].includes(status)?status:'open');

export function createGithubIntegration(store,{env=process.env,fetchImpl=globalThis.fetch}={}){
  const active=new Map();
  const configuration=project=>store.get('SELECT * FROM github_integrations WHERE project_id=?',project)||null;
  const bugRow=id=>{const b=store.get('SELECT * FROM bugs WHERE id=?',id);requireValue(b,'Bug not found.',404);return b;};
  const stateRow=id=>store.get('SELECT * FROM github_issue_state WHERE bug_id=?',id)||null;
  const idle=id=>requireValue(!active.has(id),'A GitHub operation is already in progress for this bug.',409);
  function stateRecord(id){store.run('INSERT OR IGNORE INTO github_issue_state(bug_id) VALUES(?)',id);}
  function clearSnapshot(id){stateRecord(id);store.run('UPDATE github_issue_state SET issue_url=NULL,remote_state=NULL,remote_updated_at=NULL,checked_at=NULL WHERE bug_id=?',id);}
  function recordSnapshot(id,issue){
    stateRecord(id);store.run('UPDATE github_issue_state SET issue_url=?,remote_state=?,remote_updated_at=?,checked_at=? WHERE bug_id=?',issue.url,issue.state,issue.updatedAt,now(),id);
  }
  function info(project){const config=configuration(project);return config?{enabled:true,repository:config.repository,reference:config.credential_ref,ready:!!tokenFor(config,env)}:{enabled:false,repository:null,reference:null,ready:false};}
  function settings(project,input){
    requireValue(![...active.values()].includes(project),'Wait for active GitHub operations before changing integration settings.',409);
    requireValue(typeof input.enabled==='boolean','Specify whether the integration is enabled.');
    if(input.enabled){
      const repo=repositoryName(input.repository),ref=credentialRef(input.reference);
      store.run('INSERT INTO github_integrations(project_id,repository,credential_ref,updated_at) VALUES(?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET repository=excluded.repository,credential_ref=excluded.credential_ref,updated_at=excluded.updated_at',project,repo,ref,now());
      event(store,project,'github_integration_configured',project);
    }else{store.run('DELETE FROM github_integrations WHERE project_id=?',project);event(store,project,'github_integration_disabled',project);}
    return info(project);
  }
  function detail(id){
    const bug=bugRow(id),config=info(bug.project_id),s=stateRow(id);
    const number=linkedIssue(bug.issue_url,config.repository);
    const snapshot=number&&s?.issue_url&&linkedIssue(s.issue_url,config.repository)===number?{state:s.remote_state,updatedAt:s.remote_updated_at,checkedAt:s.checked_at}:null;
    const valid=snapshot&&snapshot.state&&snapshot.updatedAt&&snapshot.checkedAt?snapshot:null;
    return {integration:config,bugId:id,localStatus:bug.status,issueUrl:bug.issue_url,linkedToRepository:!!number,remote:valid,creation:s?.create_state?{status:s.create_state==='pending'&&!active.has(id)?'uncertain':s.create_state,attempt:s.create_attempt,repository:s.create_repo}:null};
  }
  function manualLink(id,url){
    idle(id);
    const bug=bugRow(id);
    store.transaction(()=>{
      store.run('UPDATE bugs SET issue_url=? WHERE id=?',url,id);
      clearSnapshot(id);
      const s=stateRow(id);
      if(url&&s?.create_repo&&linkedIssue(url,s.create_repo)&&['pending','uncertain','linked'].includes(s.create_state))store.run("UPDATE github_issue_state SET create_state='linked' WHERE bug_id=?",id);
      event(store,bug.project_id,url?'issue_linked':'issue_unlinked',id);
    });
  }
  function binding(bug){
    const config=configuration(bug.project_id),token=tokenFor(config,env);
    requireValue(config&&token,'Enable the project GitHub integration and set its repository-bound credential before continuing.',409);
    return {config,token};
  }
  function connection(bug){const b=binding(bug),number=linkedIssue(bug.issue_url,b.config.repository);requireValue(number,'Link an issue in the configured repository first.',409);return {...b,number};}
  async function locked(bug,fn){idle(bug.id);active.set(bug.id,bug.project_id);try{return await fn();}finally{active.delete(bug.id);}}
  async function create(id,input){
    const bug=bugRow(id);
    requireValue(input.confirmed===true,'Review and confirm the issue title and body before sending to GitHub.');
    requireValue(!bug.issue_url,'This defect already has an issue link.',409);
    const title=str(input.title,'Issue title',{max:160}),body=str(input.body,'Issue body',{max:10000,empty:false});
    const b=binding(bug),s=stateRow(id);
    requireValue(!title.includes(b.token)&&!body.includes(b.token),'The issue text appears to contain the configured credential. Redact it before continuing.');
    requireValue(input.repository===b.config.repository,'The configured repository changed; review again.',409);
    requireValue(!s?.create_state||['rejected','cleared'].includes(s.create_state),'A previous creation may already have created an issue. Review and link it, or explicitly clear the recovery lock.',409);
    return locked(bug,async()=>{
      const attempt=randomUUID();
      stateRecord(id);store.run("UPDATE github_issue_state SET create_attempt=?,create_repo=?,create_state='pending' WHERE bug_id=?",attempt,b.config.repository,id);
      let issue;
      try{
        issue=await githubRequest({fetchImpl,...b,method:'POST',input:{title,body:body+'\n\n<!-- Testigo creation '+attempt+' -->'}});
        store.transaction(()=>{
          store.run('UPDATE bugs SET issue_url=? WHERE id=?',issue.url,id);
          recordSnapshot(id,issue);store.run("UPDATE github_issue_state SET create_state='linked' WHERE bug_id=?",id);
          event(store,bug.project_id,'github_issue_created',id);
        });
      }catch(error){
        store.run('UPDATE github_issue_state SET create_state=? WHERE bug_id=?',error instanceof RemoteFailure&&!error.ambiguous?'rejected':'uncertain',id);
        if(error instanceof RemoteFailure)throw error;
        throw new HttpError(502,'Issue creation could not be confirmed locally. Review GitHub and link the existing issue before retrying.');
      }
      return detail(id);
    });
  }
  function resetCreation(id,input){
    idle(id);const bug=bugRow(id),s=stateRow(id);
    requireValue(!bug.issue_url&&s?.create_state&&['pending','uncertain','linked'].includes(s.create_state),'No unresolved creation lock to clear.',409);
    requireValue(input.confirmed===true&&input.attempt===s.create_attempt,'Confirm after checking GitHub that retrying will not create a duplicate.');
    store.run("UPDATE github_issue_state SET create_state='cleared' WHERE bug_id=?",id);
    event(store,bug.project_id,'github_creation_lock_cleared',id);return detail(id);
  }
  async function refresh(id){
    const bug=bugRow(id),b=connection(bug);
    return locked(bug,async()=>{const issue=await githubRequest({fetchImpl,...b,method:'GET'});recordSnapshot(id,issue);event(store,bug.project_id,'github_status_refreshed',id);return detail(id);});
  }
  async function sync(id,input){
    const direction=choice(input.direction,['pull','push'],'sync direction'),bug=bugRow(id),b=connection(bug),s=detail(id).remote;
    requireValue(input.confirmed===true,'Confirm the status synchronization.');
    requireValue(s&&input.expectedLocalStatus===bug.status&&input.expectedRemoteState===s.state&&input.expectedRemoteUpdatedAt===s.updatedAt,'Status changed or not refreshed. Refresh the GitHub issue and review again.',409);
    return locked(bug,async()=>{
      const current=await githubRequest({fetchImpl,...b,method:'GET'});
      if(current.state!==s.state||current.updatedAt!==s.updatedAt){recordSnapshot(id,current);throw new HttpError(409,'GitHub issue changed since the review. Refresh and confirm again.');}
      if(direction==='pull'){
        store.transaction(()=>{store.run('UPDATE bugs SET status=? WHERE id=?',remoteToLocal(current.state,bug.status),id);recordSnapshot(id,current);event(store,bug.project_id,'github_status_pulled',id);});
      }else{
        const desired=localToRemote(bug.status);
        let result=current;
        if(current.state!==desired){
          try{result=await githubRequest({fetchImpl,...b,method:'PATCH',input:{state:desired}});}
          catch(error){clearSnapshot(id);throw error;}
          if(result.state!==desired){recordSnapshot(id,result);throw new HttpError(502,'GitHub did not confirm the requested state. Refresh before retrying.');}
        }
        store.transaction(()=>{recordSnapshot(id,result);event(store,bug.project_id,'github_status_pushed',id);});
      }
      return detail(id);
    });
  }
  return {info,settings,detail,manualLink,idle,create,resetCreation,refresh,sync};
}
