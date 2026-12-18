import React,{useEffect,useState} from 'react';
function Field({name,children}){return <label className="field"><span>{name}</span>{children}</label>}
function feedback(error,notice){return <>{error&&<div className="error" role="alert">{error}</div>}{notice&&<div className="notice" role="status">{notice}</div>}</>;}
export function IntegrationsPage({projectId,api,onPlanning}){
  const [config,setConfig]=useState(null),[repository,setRepository]=useState(''),[reference,setReference]=useState('QA_REPO'),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  function apply(c){setConfig(c);setRepository(c.repository||'');setReference(c.reference||'QA_REPO');setEnabled(c.enabled);}
  useEffect(()=>{let live=true;api('/projects/'+projectId+'/github').then(c=>{if(live)apply(c);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[projectId,api]);
  async function submit(e){e.preventDefault();setBusy(true);setError('');setNotice('');try{const result=await api('/projects/'+projectId+'/github','PUT',{enabled,repository,reference});apply(result);setNotice(enabled?'GitHub integration settings saved. No network request was sent.':'GitHub integration disabled. Existing issue links were retained.');}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <>
    {feedback(error,notice)}
    <section className="panel"><div className="panel-head"><div><h2>GitHub issues</h2><p>Opt-in connection for one repository in this project.</p></div>{config&&<span className={'badge '+(config.ready?'passed':'')}>{config.ready?'Credential available':config.enabled?'Credential unavailable':'Disabled'}</span>}</div>
      <form className="form" onSubmit={submit}>
        <label className="check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Enable GitHub integration</label>
        {enabled&&<><div className="form-grid"><Field name="GitHub repository"><input required value={repository} maxLength={140} onChange={e=>setRepository(e.target.value)} placeholder="owner/repository"/></Field><Field name="GitHub credential reference"><input required value={reference} maxLength={40} pattern="[A-Z][A-Z0-9_]{0,39}" onChange={e=>setReference(e.target.value)} placeholder="QA_REPO"/></Field></div>
          <div className="callout"><b>Configure the credential on the local server</b><p>Use a fine-grained GitHub token with repository-specific Issues read/write access. Set the two environment variables before starting Testigo. Never paste the token here.</p><pre className="console integration-vars" aria-label="GitHub credential variable names">{'TESTIGO_GITHUB_'+reference+'_TOKEN\nTESTIGO_GITHUB_'+reference+'_REPOSITORY='+repository}</pre><small>Availability validates local configuration only; remote permissions are checked when you deliberately use the integration.</small></div></>}
        <div className="inline-actions"><button className="primary" disabled={busy||!config}>Save GitHub settings</button></div>
      </form>
    </section>
    <section className="panel"><div className="panel-head"><div><h2>CI/CD presets</h2><p>Download a reviewed GitHub Actions workflow. Testigo does not commit or enable workflows for you.</p></div></div>
      <div className="integration-presets"><div className="step-card"><h3>Synthetic demo</h3><p>Manual dispatch on a GitHub-hosted Linux runner. Runs the included demo without an application or credential.</p><a className="secondary" href={'/api/projects/'+projectId+'/ci-demo.yml'}>Download demo workflow</a></div><div className="step-card"><h3>Pinned release plan</h3><p>Manual default-branch dispatch on an isolated self-hosted runner labeled testigo-qa, with the pinned authorized application already running. Download the workflow and manifest from Planning.</p><button className="secondary" onClick={onPlanning}>Open release planning</button></div></div>
    </section>
    <div className="callout"><b>Local-first safeguards</b><p>Only the owner can configure the connection, send reviewed defects, or synchronize status. Nothing is sent on page load. The token is used only for GitHub authentication, never included in the issue text. No screenshot or trace is attached. Remote writes are explicitly confirmed.</p></div>
  </>;
}
function draft(bug){return ['Severity: '+bug.severity,'','## Steps to reproduce',bug.steps,'','## Expected result',bug.expected,'','## Actual result',bug.actual,'','Testigo bug #'+bug.id].join('\n');}
const pullTarget=(remote,local)=>remote==='closed'?(local==='closed'?'closed':'resolved'):(['open','in_progress'].includes(local)?local:'open');
const pushTarget=local=>['resolved','closed'].includes(local)?'closed':'open';
export function GitHubIssuePanel({bug,api,onUpdate,onConfigure}){
  const [data,setData]=useState(null),[title,setTitle]=useState(bug.title),[body,setBody]=useState(draft(bug)),[confirmCreate,setConfirmCreate]=useState(false),[confirmSync,setConfirmSync]=useState(false),[confirmReset,setConfirmReset]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const path='/bugs/'+bug.id+'/github';
  useEffect(()=>{let live=true;api(path).then(r=>{if(live)setData(r);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[bug.id,bug.issue_url,bug.status,api]);
  async function action(suffix,input,message,update=false){
    setBusy(true);setError('');setNotice('');setConfirmSync(false);setConfirmCreate(false);setConfirmReset(false);
    try{const result=await api(path+'/'+suffix,'POST',input);setData(result);setNotice(message);if(update)await onUpdate();}
    catch(e){setError(e.message);try{setData(await api(path));}catch{}}
    finally{setBusy(false);}
  }
  if(!data)return <section className="builder"><div className="builder-heading"><h3>GitHub integration</h3></div><div className="builder-body">{error?<div className="error" role="alert">{error}</div>:<small>Loading local integration settings…</small>}</div></section>;
  const config=data.integration,remote=data.remote,creation=data.creation;
  const locked=creation&&['pending','uncertain','linked'].includes(creation.status)&&!data.issueUrl;
  const sync=(direction)=>action('sync',{direction,confirmed:confirmSync,expectedLocalStatus:data.localStatus,expectedRemoteState:remote.state,expectedRemoteUpdatedAt:remote.updatedAt},direction==='pull'?'Local defect status synchronized.':'GitHub issue state synchronized.',direction==='pull');
  return <section className="builder github-issue-panel"><div className="builder-heading"><div><h3>GitHub integration</h3><small>{config.repository||'No repository configured'}</small></div><span className={'badge '+(config.ready?'passed':'')}>{config.ready?'Available':config.enabled?'Credential unavailable':'Disabled'}</span></div><div className="builder-body">
    {feedback(error,notice)}
    {!config.ready&&<><p>Configure the repository-bound local credential before sending or synchronizing issues.</p><button className="secondary" type="button" onClick={onConfigure}>Configure GitHub integration</button></>}
    {locked&&<div className="inline-warning"><b>Review previous issue creation before retrying</b><p>GitHub may already contain an issue in {creation.repository}. Creation attempt: {creation.attempt}. Find and link the existing issue using the manual issue URL above.</p><label className="check"><input type="checkbox" checked={confirmReset} onChange={e=>setConfirmReset(e.target.checked)}/>I checked the repository and confirm a new attempt will not create an unintended duplicate.</label><button className="secondary" disabled={busy||!confirmReset} onClick={()=>action('reset',{confirmed:confirmReset,attempt:creation.attempt},'Creation recovery lock cleared.')}>Clear creation recovery lock</button></div>}
    {config.ready&&!data.issueUrl&&!locked&&<div className="github-create"><b>Create a new issue</b><small>Review and redact the title and body. Only these fields and a non-sensitive attempt marker are sent to {config.repository}.</small>
      <Field name="GitHub issue title"><input value={title} onChange={e=>{setTitle(e.target.value);setConfirmCreate(false);}} maxLength={160}/></Field><Field name="GitHub issue body"><textarea rows={6} value={body} maxLength={10000} onChange={e=>{setBody(e.target.value);setConfirmCreate(false);}}/></Field>
      <label className="check"><input type="checkbox" checked={confirmCreate} onChange={e=>setConfirmCreate(e.target.checked)}/>I reviewed this issue and authorize creating it in {config.repository}.</label><button className="primary" disabled={busy||!confirmCreate||!title.trim()||!body.trim()} onClick={()=>action('create',{confirmed:confirmCreate,repository:config.repository,title,body},'GitHub issue created and linked.',true)}>Create GitHub issue</button>
    </div>}
    {data.issueUrl&&<> <a href={data.issueUrl} target="_blank" rel="noopener noreferrer">Open GitHub issue</a>{!data.linkedToRepository&&config.ready&&<small>The linked issue is not in the configured repository. Direct synchronization is unavailable.</small>}</>}
    {config.ready&&data.linkedToRepository&&<div className="github-sync"><div className="inline-actions"><button className="secondary" disabled={busy} onClick={()=>action('refresh',{},'GitHub issue status refreshed.')}>Refresh GitHub status</button></div>
      {remote?<><div className="form-grid"><div className="run-metric"><small>Local defect</small><strong>{data.localStatus.replaceAll('_',' ')}</strong></div><div className="run-metric"><small>GitHub issue</small><strong>{remote.state}</strong></div></div><small>Last checked: {new Date(remote.checkedAt).toLocaleString()} · Remote updated: {new Date(remote.updatedAt).toLocaleString()}</small><p>Pull maps GitHub {remote.state} to local <b>{pullTarget(remote.state,data.localStatus).replaceAll('_',' ')}</b>. Push maps local status to GitHub <b>{pushTarget(data.localStatus)}</b>. The remote title and body are not changed.</p><label className="check"><input type="checkbox" checked={confirmSync} onChange={e=>setConfirmSync(e.target.checked)}/>I reviewed both states and confirm the selected synchronization direction.</label><div className="inline-actions"><button className="secondary" disabled={busy||!confirmSync} onClick={()=>sync('pull')}>Apply GitHub status locally</button><button className="primary" disabled={busy||!confirmSync} onClick={()=>sync('push')}>Push local status to GitHub</button></div></>:<small>Refresh the linked issue before selecting a synchronization direction.</small>}
    </div>}
  </div></section>;
}
export function ReleaseReview({detail,projectId}){
  const report=detail.release;if(!report)return null;
  const ci=report.externalCI,base='/api/projects/'+projectId+'/plans/'+detail.plan.id;
  const automated=detail.cases.some(c=>c.kind!=='manual');
  return <section className="panel release-review"><div className="panel-head"><div><h2>Release review summary</h2><p>Local readiness and separately labeled imported CI regression signals.</p></div><div className="inline-actions"><a className="secondary compact" href={base+'/release.md'}>Download Markdown</a><a className="secondary compact" href={base+'/release.json'}>Download JSON</a></div></div>
    <div className="plan-metrics">{[['Local passes',report.readiness.passed+'/'+report.readiness.total],['Latest CI passes',ci.latest?ci.latest.counts.passed+'/'+ci.latest.total:'—'],['CI regressions',ci.previous?ci.regressions.length:'—'],['CI recoveries',ci.previous?ci.recoveries.length:'—']].map(([label,value])=><div key={label} className="run-metric"><small>{label}</small><strong>{value}</strong></div>)}</div>
    <div className="planning-note"><h3>CI comparison (unverified)</h3><p>{ci.previous?'Comparing the two latest distinct reported generation dates for this exact manifest. Cancelled results are not treated as passes or failures.':'Two comparable imported reports are needed to show regressions and recoveries.'}</p>
      {ci.latest&&<small>Latest reported generation: {new Date(ci.latest.generatedAt).toLocaleString()}{ci.previous?' · Previous: '+new Date(ci.previous.generatedAt).toLocaleString():''}</small>}
      {ci.previous&&<><small>{ci.incomparable} incomparable · {ci.unchanged} unchanged</small>{[...ci.regressions.map(c=>({...c,change:'Regression'})),...ci.recoveries.map(c=>({...c,change:'Recovery'}))].map(c=><div key={c.id} className="coverage-row"><span>{c.title} · v{c.revision}</span><span className={'badge '+(c.change==='Regression'?'failed':'passed')}>{c.change}: {c.previous} → {c.current}</span></div>)}</>}
      <small>Imported reports never change local readiness.</small>
    </div>
    {automated&&!detail.summary.outdated&&<div className="planning-note"><h3>GitHub Actions preset</h3><p>Manual dispatch on a trusted, isolated self-hosted runner labeled testigo-qa. Save the exported manifest at qa/testigo-plan-{detail.plan.id}.json and review it before committing.</p><div className="inline-actions"><a className="secondary" href={base+'/ci-preset.yml'}>Download plan workflow</a><a className="secondary" href={base+'/manifest'} download={'testigo-plan-'+detail.plan.id+'.json'}>Export pinned manifest</a></div></div>}
  </section>;
}
