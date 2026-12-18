import React,{useEffect,useState} from 'react';
const MAX_STEPS=15;
const options=[
  ['navigate','Navigate','Open a relative page path'],
  ['click','Click','Click an element'],
  ['fill','Fill input','Enter synthetic test data'],
  ['assertVisible','Assert visible','Verify an element is visible'],
  ['assertText','Assert text','Verify an element contains text']
];
export const defaultApi={method:'GET',path:'/health',status:200,contains:'healthy'};
export const defaultBrowser=[{type:'navigate',path:'/'},{type:'assertText',selector:'h1',value:'Testigo demo'}];
const makeStep=type=>type==='navigate'?{type,path:'/'}:{type,selector:'',...(['fill','assertText'].includes(type)?{value:''}:{})};
export function ApiEditor({config,onChange,concurrent=false}){
  const update=(key,value)=>onChange({...config,[key]:value});
  const assertion=config.jsonAssertion;
  const kind=assertion?.expected===null?'null':typeof assertion?.expected;
  const options={string:'',number:0,boolean:true,null:null};
  const updateAssertion=(key,value)=>update('jsonAssertion',{...assertion,[key]:value});
  return <section className="builder" aria-label="API assertions">
    <div className="builder-heading"><div><h3>Request and assertions</h3><small>Read-only local API check.</small></div></div>
    <div className="builder-body">
      <div className="request-row">
        <label className="field"><span>Method</span><select aria-label="Method" value={config.method} onChange={e=>onChange({...config,method:e.target.value,...(e.target.value==='HEAD'?{contains:'',jsonAssertion:null}:{})})}><option>GET</option><option>HEAD</option></select></label>
        <label className="field"><span>Relative path</span><input required maxLength={1000} value={config.path} onChange={e=>update('path',e.target.value)} placeholder="/health" className="code"/></label>
      </div>
      <div className="request-row">
        <label className="field"><span>Expected HTTP status</span><input type="number" required min={100} max={599} value={config.status} onChange={e=>update('status',e.target.value)}/></label>
        <label className="field"><span>Response contains (optional)</span><input maxLength={500} value={config.contains||''} onChange={e=>update('contains',e.target.value)} disabled={config.method==='HEAD'} placeholder="healthy"/></label>
      </div>
      <label className="check"><input type="checkbox" disabled={config.method==='HEAD'} checked={!!assertion} onChange={e=>update('jsonAssertion',e.target.checked?{path:'status',expected:'healthy'}:null)}/>Assert exact JSON property value</label>
      {assertion&&<div className="step-card step-fields">
        <label className="field"><span>JSON property path</span><input required value={assertion.path} onChange={e=>updateAssertion('path',e.target.value)} placeholder="data.items.0.id" maxLength={140}/></label>
        <div className="request-row"><label className="field"><span>Value type</span><select value={kind} onChange={e=>updateAssertion('expected',options[e.target.value])}>{Object.keys(options).map(type=><option key={type}>{type}</option>)}</select></label>
        {kind==='null'?<small>Expected: null</small>:<label className="field"><span>Expected JSON value</span>{kind==='boolean'?<select value={String(assertion.expected)} onChange={e=>updateAssertion('expected',e.target.value==='true')}><option>true</option><option>false</option></select>:<input maxLength={500} type={kind==='number'?'number':'text'} step={kind==='number'?'any':undefined} value={assertion.expected} onChange={e=>updateAssertion('expected',kind==='number'?Number(e.target.value):e.target.value)}/>}</label>}</div>
      </div>}
      <label className="field"><span>Maximum response time in milliseconds (optional)</span><input type="number" min={10} max={10000} value={config.maxLatencyMs??''} onChange={e=>update('maxLatencyMs',e.target.value)} placeholder="e.g. 500"/><small>Fail a request if measured elapsed time exceeds the budget.</small></label>
      {concurrent&&<div className="concurrency-config">
        <h3>Concurrent workload</h3>
        <div className="form-grid"><label className="field"><span>Concurrent users</span><input required type="number" min={2} max={10} value={config.users} onChange={e=>update('users',e.target.value)}/></label>
        <label className="field"><span>Rounds</span><input required type="number" min={1} max={5} value={config.rounds} onChange={e=>update('rounds',e.target.value)}/></label></div>
        <small>Planned requests: {Number(config.users)*Number(config.rounds)||0} · up to 10 requests per wave, 50 per run, 250 ms between waves. Every request must pass.</small>
      </div>}
      <section className="header-editor" aria-label="Request header references"><div className="inline-actions"><h3>Request headers</h3><button type="button" className="secondary compact" disabled={(config.headers?.length??0)>=8} onClick={()=>update('headers',[...(config.headers||[]),{name:'authorization',ref:''}])}>+ Add header reference</button></div>
        <small>Header values are supplied by the local process, never entered or saved here. Each reference must be bound to the exact authorized origin and header name.</small>
        {(config.headers||[]).map((header,i)=><div className="step-card header-reference" key={i}><div className="form-grid">
          <label className="field"><span>Header {i+1} name</span><input required maxLength={65} value={header.name} onChange={e=>update('headers',config.headers.map((h,n)=>n===i?{...h,name:e.target.value}:h))} placeholder="Authorization or X-API-Key"/></label>
          <label className="field"><span>Header {i+1} reference</span><input required maxLength={40} pattern="[A-Z][A-Z0-9_]{0,39}" value={header.ref} onChange={e=>update('headers',config.headers.map((h,n)=>n===i?{...h,ref:e.target.value}:h))} placeholder="QA_TOKEN"/></label>
        </div><small className="code">{header.ref&&/^[A-Z][A-Z0-9_]{0,39}$/.test(header.ref)?'TESTIGO_HEADER_'+header.ref+' (+ _ORIGIN and _NAME)':'Configure the reference in the server environment.'}</small><button type="button" className="secondary compact" aria-label={'Remove header '+(i+1)} onClick={()=>update('headers',config.headers.filter((_,n)=>n!==i))}>Remove header</button></div>)}
      </section>
      <small>GET/HEAD only. Requests stay within the selected environment; redirects are rejected.</small>
    </div>
  </section>;
}
export function RaceEditor({config,onChange}){
  return <section className="builder" aria-label="Race lab configuration">
    <div className="builder-heading"><div><h3>Disposable reservation fixture</h3><small>One available seat, multiple synthetic actors.</small></div></div>
    <div className="builder-body">
      <label className="field"><span>Implementation mode</span><select value={config.mode} onChange={e=>onChange({...config,mode:e.target.value})}><option value="atomic">Atomic reservation (should pass)</option><option value="unsafe-demo">Intentionally racy demonstration (should fail)</option></select></label>
      <label className="field"><span>Concurrent participants</span><input required type="number" min={2} max={10} value={config.participants} onChange={e=>onChange({...config,participants:e.target.value})}/></label>
      <div className="callout"><b>Invariant: exactly one successful reservation</b><p>Every other actor must receive HTTP 409. Testigo creates a fresh, token-protected loopback fixture for each run and deletes its own data when finished. No application environment is required.</p></div>
      {config.mode==='unsafe-demo'&&<div className="inline-warning">The intentionally flawed fixture is expected to fail and demonstrate a double-booking defect.</div>}
    </div>
  </section>;
}
export function WorkflowEditor({config,onChange}){
  return <section className="builder" aria-label="Workflow lab configuration">
    <div className="builder-heading"><div><h3>Disposable record lifecycle</h3><small>Real HTTP operations on an isolated synthetic API.</small></div></div>
    <div className="builder-body">
      <label className="field"><span>Workflow fixture mode</span><select value={config.mode} onChange={e=>onChange({...config,mode:e.target.value})}><option value="healthy">Healthy duplicate protection (should pass)</option><option value="duplicate-demo">Intentionally allows duplicates (should fail)</option></select></label>
      <label className="field"><span>Synthetic record count</span><input type="number" required min={1} max={10} value={config.records} onChange={e=>onChange({...config,records:e.target.value})}/></label>
      <div className="callout"><b>Create → read → update → duplicate check → cleanup</b><p>Testigo checks actual HTTP results and verifies deletions. The temporary API is created for this run and disposed even after a failed assertion or cancellation. No external application is targeted.</p></div>
    </div>
  </section>;
}
function WorkflowMetrics({metrics}){
  return <div className="run-metrics"><h3>Workflow results</h3><div className="run-metric-grid">{[['Created',metrics.created],['Updated',metrics.updated],['Duplicates rejected',metrics.duplicatesRejected],['Records remaining',metrics.remaining??'Unknown'],['Cleanup',metrics.cleanup]].map(([label,value])=><div className="run-metric" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    <div className={metrics.cleanup==='completed'?'callout':'inline-warning'}><b>{metrics.cleanup==='completed'?'Verified cleanup':'Cleanup not verified'}</b><p>{metrics.cleanup==='completed'?'No synthetic records remained before the fixture was disposed.':'The isolated fixture was disposed, but HTTP cleanup could not be fully verified.'}</p></div>
    <div className="table-wrap" role="region" aria-label="Workflow assertions" tabIndex={0}><table><thead><tr><th>Operation</th><th>Record</th><th>HTTP</th><th>Outcome</th></tr></thead><tbody>{metrics.steps?.map((s,i)=><tr key={i}><td>{s.step}</td><td>{s.record}</td><td>{s.status??'—'}</td><td><span className={'badge '+(s.passed?'passed':'failed')}>{s.passed?'Passed':'Failed'}</span></td></tr>)}</tbody></table></div>
  </div>;
}
export function RunMetrics({metrics}){
  if(!metrics)return null;
  if(metrics.type==='workflow')return <WorkflowMetrics metrics={metrics}/>;
  const race=metrics.type==='race';
  const cards=race?[
    ['Participants',metrics.participants],['Accepted',metrics.reserved],['Conflicts',metrics.conflicts],['Cleanup',metrics.cleanup]
  ]:[['Requests',metrics.count+(metrics.planned?' / '+metrics.planned:'')],['Passed',metrics.passed],['Failed',metrics.failed],['p50',metrics.p50Ms==null?'—':metrics.p50Ms+' ms'],['p95',metrics.p95Ms==null?'—':metrics.p95Ms+' ms'],['Max',metrics.maxMs==null?'—':metrics.maxMs+' ms']];
  return <div className="run-metrics">
    <h3>{race?'Reservation results':'Request metrics'}</h3>
    <div className="run-metric-grid">{cards.map(([label,value])=><div className="run-metric" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    {race&&<div className={metrics.invariant?'callout':'inline-warning'}><b>{metrics.invariant?'Reservation invariant satisfied':'Reservation invariant not satisfied'}</b><p>Expected exactly one HTTP 201 and {metrics.participants-1} HTTP 409 responses.</p></div>}
    <div className="table-wrap"><table><thead><tr><th>{race?'Actor':'Request'}</th><th>HTTP status</th><th>Elapsed</th><th>Outcome</th></tr></thead><tbody>{metrics.requests?.map((r,i)=><tr key={i}><td>{race?r.actor:r.round?'Round '+r.round+' · User '+r.user:'#'+(i+1)}</td><td>{r.status??'—'}</td><td>{r.durationMs==null?'—':r.durationMs+' ms'}</td><td>{race?(r.status===201?'Accepted':r.status===409?'Conflict':'No response'):<><span className={'badge '+(r.passed?'passed':'failed')}>{r.passed?'Passed':'Failed'}</span>{!r.passed&&<small>{r.message}</small>}</>}</td></tr>)}</tbody></table></div>
  </div>;
}
export function BrowserEditor({steps,onChange}){
  const [newType,setNewType]=useState('assertVisible');
  const update=(i,value)=>onChange(steps.map((step,index)=>index===i?{...step,...value}:step));
  const move=(i,delta)=>{
    if(i===0||i+delta<1||i+delta>=steps.length)return;
    const next=[...steps];[next[i],next[i+delta]]=[next[i+delta],next[i]];onChange(next);
  };
  return <section className="builder" aria-label="Browser step editor">
    <div className="builder-heading"><div><h3>Browser steps</h3><small>Actions run from top to bottom. Add an assertion to verify the outcome.</small></div><span className="builder-count">{steps.length}/{MAX_STEPS}</span></div>
    <div className="builder-body">
      {steps.map((step,i)=><div className="step-card" key={i}>
        <div className="step-top">
          <span className="step-number">{i+1}</span>
          <select aria-label={'Step '+(i+1)+' action'} value={step.type} disabled={i===0} onChange={e=>onChange(steps.map((s,n)=>n===i?makeStep(e.target.value):s))}>{options.map(([type,label])=><option key={type} value={type}>{label}</option>)}</select>
          {i===0?<span className="step-fixed">Start</span>:<div className="step-controls"><button type="button" className="secondary compact" disabled={i<=1} onClick={()=>move(i,-1)} aria-label={'Move step '+(i+1)+' up'}>↑</button><button type="button" className="secondary compact" disabled={i===steps.length-1} onClick={()=>move(i,1)} aria-label={'Move step '+(i+1)+' down'}>↓</button><button type="button" className="secondary compact remove-step" aria-label={'Remove step '+(i+1)} onClick={()=>onChange(steps.filter((_,n)=>n!==i))}>×</button></div>}
        </div>
        <div className="step-fields">
          {step.type==='navigate'?<label className="field"><span>Relative path</span><input required maxLength={1000} aria-label={'Step '+(i+1)+' path'} value={step.path} onChange={e=>update(i,{path:e.target.value})} placeholder="/login" className="code"/></label>:<>
            <label className="field"><span>CSS selector</span><input required maxLength={250} aria-label={'Step '+(i+1)+' selector'} value={step.selector} onChange={e=>update(i,{selector:e.target.value})} placeholder="e.g. #submit or [data-testid=submit]" className="code"/></label>
            {['fill','assertText'].includes(step.type)&&<label className="field"><span>{step.type==='fill'?'Synthetic value':'Expected text'}</span><input required={step.type==='assertText'||!!step.needsValue} maxLength={500} aria-label={'Step '+(i+1)+' value'} value={step.value} onChange={e=>update(i,{value:e.target.value,needsValue:false})}/></label>}
            {step.needsValue&&<div className="step-review"><small>Recorded input values are intentionally empty.</small><button type="button" className="secondary compact" onClick={()=>update(i,{needsValue:false,value:''})}>Intentionally use empty value</button></div>}
          </>}
        </div>
      </div>)}
      <div className="add-step"><select aria-label="New browser step type" value={newType} onChange={e=>setNewType(e.target.value)}>{options.map(([type,label])=><option key={type} value={type}>{label}</option>)}</select><button type="button" className="secondary" disabled={steps.length>=MAX_STEPS} onClick={()=>onChange([...steps,makeStep(newType)])}>+ Add step</button></div>
      {!steps.some(s=>s.type==='assertText'||s.type==='assertVisible')&&<div className="inline-warning">Add at least one assertion before saving.</div>}
      <small>Uses CSS selectors and a fresh, local Chromium session. No arbitrary scripts or cross-origin requests.</small>
    </div>
  </section>;
}
const activeStatuses=['starting','recording','stopping'];
export function RecorderPage({projectId,environments,api,onReview}){
  const [recording,setRecording]=useState(null),[env,setEnv]=useState(''),[path,setPath]=useState('/'),
    [authorized,setAuthorized]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const endpoint='/projects/'+projectId+'/recorder';
  const active=activeStatuses.includes(recording?.status);
  useEffect(()=>{
    let alive=true;
    if(busy)return;
    const refresh=()=>api(endpoint).then(r=>{if(alive){setRecording(r.recording);setLoading(false);}}).catch(e=>{if(alive){setError(e.message);setLoading(false);}});
    void refresh();
    const timer=active?setInterval(refresh,850):null;
    return()=>{alive=false;if(timer)clearInterval(timer);};
  },[endpoint,api,active,busy]);
  async function start(event){
    event.preventDefault();setBusy(true);setError('');
    try{const r=await api(endpoint,'POST',{environment_id:Number(env),path,authorized});setRecording(r.recording);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function stop(){
    setBusy(true);setError('');
    try{const r=await api(endpoint+'/'+recording.id+'/stop','POST',{});setRecording(r.recording);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <>
    <div className="callout"><b>Record in a local browser</b><p>Testigo opens a fresh Chromium window on the computer running the API. Interact with your own application, return here, stop, and review the steps. Typed values are never captured.</p></div>
    <div className="recorder-grid">
      <section className="panel">
        <div className="panel-head"><div><h2>Recording target</h2><p>Local, authorized GET/HEAD requests only.</p></div></div>
        <form className="form" onSubmit={start}>
          <label className="field"><span>Environment</span><select aria-label="Environment" required value={env} onChange={e=>{setEnv(e.target.value);setAuthorized(false);}} disabled={active||busy}><option value="" disabled>Select an authorized target</option>{environments.filter(e=>e.authorized).map(e=><option key={e.id} value={e.id}>{e.name} · {e.origin}</option>)}</select></label>
          <label className="field"><span>Start path</span><input required maxLength={1000} value={path} onChange={e=>setPath(e.target.value)} placeholder="/" disabled={active||busy}/><small>No query strings or fragments.</small></label>
          <label className="check"><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)} required disabled={active||busy}/>I own or have permission to test this local application.</label>
          {active?<button type="button" className="primary" onClick={stop} disabled={busy||recording.status==='stopping'}>{recording.status==='stopping'?'Stopping…':'■ Stop recording'}</button>:<button className="primary" disabled={busy||loading||!env||!authorized||!environments.length}>{busy?'Launching…':'● Start recording'}</button>}
          <small>Sessions stop after five minutes or 14 captured steps. Close the browser or stop here when done. Address-bar navigation, pop-ups, iframes and unsupported gestures cannot be reliably recorded.</small>
        </form>
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2>Captured steps</h2><p>Recording is not a test result.</p></div>{recording&&<span className={'badge '+(active?'running':recording.status)}>{recording.status}</span>}</div>
        <div className="form recorder-results">
          {loading?<p role="status">Checking recording status…</p>:recording?<><div className="recording-status" role="status">{recording.message}<small>{recording.origin}</small></div>
          <ol className="captured-list">{recording.steps.map((step,i)=><li key={i}><span className="step-number">{i+1}</span><div><b>{options.find(([id])=>id===step.type)?.[1]||step.type}</b><code>{step.path||step.selector}</code>{step.needsValue&&<small>Value omitted — review required</small>}</div></li>)}</ol>
          {recording.warnings.map(w=><div className="inline-warning" key={w}>{w}</div>)}
          {!active&&recording.steps.length>1&&<button className="primary" onClick={()=>onReview(recording.steps)}>Review in visual editor →</button>}
          {!active&&recording.steps.length<=1&&<small>No interactions captured. Start a new recording and click or type in the test page.</small>}
          </>:<div className="empty"><div className="empty-mark">◎</div><h3>No recording yet</h3><p>Choose an environment and start recording.</p></div>}
          {error&&<div className="error" role="alert">{error}</div>}
        </div>
      </section>
    </div>
  </>;
}
