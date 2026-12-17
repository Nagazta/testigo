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
export function ApiEditor({config,onChange}){
  const update=(key,value)=>onChange({...config,[key]:value});
  return <section className="builder" aria-label="API assertions">
    <div className="builder-heading"><div><h3>Request and assertions</h3><small>Read-only local API check.</small></div></div>
    <div className="builder-body">
      <div className="request-row">
        <label className="field"><span>Method</span><select value={config.method} onChange={e=>update('method',e.target.value)}><option>GET</option><option>HEAD</option></select></label>
        <label className="field"><span>Relative path</span><input required maxLength={1000} value={config.path} onChange={e=>update('path',e.target.value)} placeholder="/health" className="code"/></label>
      </div>
      <div className="request-row">
        <label className="field"><span>Expected HTTP status</span><input type="number" required min={100} max={599} value={config.status} onChange={e=>update('status',e.target.value)}/></label>
        <label className="field"><span>Response contains (optional)</span><input maxLength={500} value={config.contains} onChange={e=>update('contains',e.target.value)} placeholder="healthy"/></label>
      </div>
      <small>Requests stay within the selected environment. No credentials or mutation methods.</small>
    </div>
  </section>;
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
