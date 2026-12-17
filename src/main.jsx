import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {ApiEditor,BrowserEditor,RecorderPage,defaultApi,defaultBrowser} from './automation.jsx';
const nav=[['Overview','◫'],['Test cases','☷'],['Recorder','◉'],['Runs','▷'],['Bug reports','◇'],['Environments','◉']];
const statusLabel=s=>s.replaceAll('_',' ');
const stamp=s=>s?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(s)):'—';
const titleId=(type,id)=>type+'-'+String(id).padStart(4,'0');
async function api(path,method='GET',data){
  const res=await fetch('/api'+path,{method,...(data!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  const json=await res.json();if(!res.ok)throw new Error(json.error||'Request failed.');return json;
}
function Badge({value}){return <span className={'badge '+value}>{statusLabel(value)}</span>}
function Empty({title,description,action}){return <div className="empty"><div className="empty-mark">◎</div><h3>{title}</h3><p>{description}</p>{action}</div>}
function Modal({title,children,onClose,wide=false}){const ref=useRef();useEffect(()=>{ref.current.showModal();},[]);return <dialog ref={ref} onCancel={onClose} className={wide?'wide-dialog':undefined}><div className="dialog-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close dialog">×</button></div>{children}</dialog>}
function Field({name,children}){return <label className="field"><span>{name}</span>{children}</label>}
function Form({children,onSave,onClose,label='Save'}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e){e.preventDefault();setBusy(true);setError('');try{await onSave(Object.fromEntries(new FormData(e.currentTarget)));onClose();}catch(err){setError(err.message);setBusy(false);}}
  return <form onSubmit={submit} className="form">{children}{error&&<div role="alert" className="error">{error}</div>}<div className="form-foot"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button disabled={busy} className="primary">{busy?'Working…':label}</button></div></form>
}
function CaseForm({initial,onSave,onClose}){
  const [kind,setKind]=useState(initial?.kind||'manual');
  const [apiConfig,setApiConfig]=useState(initial?.kind==='api'?initial.automation:defaultApi);
  const [browserSteps,setBrowserSteps]=useState(initial?.kind==='browser'?initial.automation:defaultBrowser);
  return <Form onClose={onClose} label={initial?.id?'Update case':'Create test case'} onSave={async data=>{
    if(kind==='browser'){
      if(!browserSteps.some(s=>s.type==='assertText'||s.type==='assertVisible'))throw new Error('Add at least one assertion to verify the outcome.');
      if(browserSteps.some(s=>s.needsValue))throw new Error('Review all recorded input values before saving.');
    }
    const automation=kind==='api'?{...apiConfig,status:Number(apiConfig.status)}:kind==='browser'?browserSteps.map(({needsValue,...step})=>step):null;
    await onSave({...data,kind,automation});
  }}>
    <Field name="Title"><input name="title" required maxLength={160} defaultValue={initial?.title} placeholder="Verify account registration"/></Field>
    <div className="form-grid"><Field name="Suite"><input name="suite" required defaultValue={initial?.suite||'General'}/></Field><Field name="Priority"><select name="priority" defaultValue={initial?.priority||'medium'}>{['low','medium','high','critical'].map(x=><option key={x}>{x}</option>)}</select></Field></div>
    <Field name="Test type"><select value={kind} onChange={e=>setKind(e.target.value)}><option value="manual">Manual</option><option value="api">API assertion</option><option value="browser">Browser steps</option></select></Field>
    <Field name="Steps to reproduce"><textarea name="steps" required defaultValue={initial?.steps} rows={3} placeholder="Describe the steps in order"/></Field>
    <Field name="Expected result"><textarea name="expected" required rows={2} defaultValue={initial?.expected}/></Field>
    {kind==='api'&&<ApiEditor config={apiConfig} onChange={setApiConfig}/>}
    {kind==='browser'&&<BrowserEditor steps={browserSteps} onChange={setBrowserSteps}/>}
  </Form>
}
function App(){
  const [projects,setProjects]=useState([]),[projectId,setProjectId]=useState(null),[data,setData]=useState(null),[page,setPage]=useState('Overview'),[modal,setModal]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[selectedRun,setSelectedRun]=useState(null),[loading,setLoading]=useState(true);
  const projectRef=useRef(null);
  function switchProject(pid){
    if(projectRef.current===pid)return;
    projectRef.current=pid;setData(null);setSelectedRun(null);setModal(null);setProjectId(pid);
  }
  async function loadProjects(){const list=await api('/projects');setProjects(list);return list;}
  async function refresh(pid=projectRef.current){if(!pid)return;const next=await api('/projects/'+pid);if(Number(projectRef.current)===Number(pid)){setData(next);setError('');}return next;}
  useEffect(()=>{loadProjects().then(list=>switchProject(list[0]?.id||null)).catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
  useEffect(()=>{if(!projectId)return;refresh(projectId).catch(e=>{if(projectRef.current===projectId)setError(e.message);});},[projectId]);
  const active=(data?.runs||[]).some(x=>['queued','running'].includes(x.status));
  useEffect(()=>{if(!projectId||!active)return;const timer=setInterval(()=>refresh(projectId).catch(e=>setError(e.message)),900);return()=>clearInterval(timer);},[projectId,active]);
  useEffect(()=>{setSearch('');setFilter('all');},[page]);
  const close=()=>setModal(null);
  const execute=async(path,method,body,message)=>{const result=await api(path,method,body);await refresh();setNotice(message);return result;};
  const go=p=>{setPage(p);setSelectedRun(null);setNotice('');};
  const runCase=c=>setModal({type:'run',case:c});
  const createBug=r=>{const c=data.cases.find(x=>x.id===r.case_id);setModal({type:'bug',run:r,case:c});};
  const {cases=[],runs=[],bugs=[],environments=[]}=data||{};
  const last=new Map();for(const r of runs)if(!last.has(r.case_id))last.set(r.case_id,r);
  const passed=cases.filter(c=>last.get(c.id)?.status==='passed').length,failed=cases.filter(c=>last.get(c.id)?.status==='failed').length,completed=cases.filter(c=>['passed','failed'].includes(last.get(c.id)?.status)).length,passRate=completed?Math.round(passed/completed*100):null;
  const filteredCases=cases.filter(c=>(filter==='all'||c.kind===filter)&&[c.title,c.suite,c.kind,c.priority].some(v=>v.toLowerCase().includes(search.toLowerCase())));
  const filteredRuns=runs.filter(r=>(filter==='all'||r.status===filter)&&r.title.toLowerCase().includes(search.toLowerCase()));
  const filteredBugs=bugs.filter(b=>(filter==='all'||b.status===filter)&&b.title.toLowerCase().includes(search.toLowerCase()));
  const exportData=()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='testigo-project-'+projectId+'.json';a.click();URL.revokeObjectURL(url);};
  const openRun=r=>{setPage('Runs');setSelectedRun(r.id);};
  const runRows=items=><div className="table-wrap"><table><thead><tr><th>Run / test case</th><th>Type</th><th>Status</th><th>Started</th><th>Actions</th></tr></thead><tbody>{items.map(r=><tr key={r.id}><td><button className="linkbtn" onClick={()=>openRun(r)}>{r.title}</button><small>{titleId('RUN',r.id)}</small></td><td>{r.kind}</td><td><Badge value={r.status}/></td><td className="muted">{stamp(r.started_at)}</td><td><button className="secondary compact" onClick={()=>openRun(r)}>Details</button>{['queued','running'].includes(r.status)&&<button className="secondary compact" onClick={()=>execute('/runs/'+r.id+'/cancel','POST',{},'Cancellation requested.').catch(e=>setError(e.message))}>Stop</button>}</td></tr>)}</tbody></table></div>;
  const header={
    'Overview':['Overview','Track the actual quality signals across this project.'],
    'Test cases':['Test cases','Organize manual and automated checks into suites.'],
    'Recorder':['Browser recorder','Capture local browser actions and turn them into reviewable test steps.'],
    'Runs':['Execution history','Inspect recorded outcomes and automation logs.'],
    'Bug reports':['Bug reports','Track defects with reproducible evidence.'],
    'Environments':['Environments','Manage the authorized local targets used by automated tests.']
  }[page];
  const actions={'Overview':()=>setModal({type:'case'}),'Test cases':()=>setModal({type:'case'}),'Recorder':()=>go('Environments'),'Runs':()=>go('Test cases'),'Bug reports':()=>setModal({type:'bug'}),'Environments':()=>setModal({type:'env'})};
  const actionText={'Overview':'+ New test case','Test cases':'+ New test case','Recorder':'Manage environments','Runs':'Run a test','Bug reports':'+ Report bug','Environments':'+ Add environment'};
  const searchbar=(placeholder,options)=><div className="toolbar"><label className="search"><span aria-hidden="true">⌕</span><input aria-label={placeholder} placeholder={placeholder} value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Filter results" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All</option>{options.map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></div>;
  const detailRun=runs.find(x=>x.id===selectedRun);
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark" aria-hidden="true">T.</span><div><strong>testigo<span className="brand-dot">.</span></strong><small>QUALITY ENGINEERING</small></div></div>
      <div className="project-select"><label htmlFor="project">Project</label><select id="project" value={projectId||''} onChange={e=>switchProject(Number(e.target.value))}>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><button onClick={()=>setModal({type:'project'})}>+ New project</button></div>
      <div className="nav-label">WORKSPACE</div><nav aria-label="Workspace">{nav.map(([p,icon])=><button key={p} aria-current={page===p?'page':undefined} onClick={()=>go(p)}><span aria-hidden="true" className="navicon">{icon}</span>{p}{p==='Bug reports'&&bugs.filter(b=>b.status==='open').length>0&&<span className="navcount">{bugs.filter(b=>b.status==='open').length}</span>}</button>)}</nav>
      <div className="side-bottom"><div className="local"><i/>Local workspace</div><small>Data stored on this computer</small><small>v0.2.0 · Community</small></div>
    </aside>
    <main><div className="topbar"><div className="crumb">Workspace <span>/</span> <b>{data?.project.name||'Project'}</b></div><button className="secondary compact" disabled={!data} onClick={exportData}>Export JSON ↓</button></div>
      <section className="content">
        <div className="page-head"><div><h1>{header[0]}</h1><p>{header[1]}</p></div><button className="primary" disabled={!data} onClick={actions[page]}>{actionText[page]}</button></div>
        {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss notification">×</button></div>}
        {error&&<div className="error" role="alert">{error} <button className="secondary compact" onClick={()=>refresh().catch(e=>setError(e.message))}>Retry</button></div>}
        {(!data&&!error)&&<p role="status">{loading?'Loading workspace…':'Loading project…'}</p>}
        {data&&page==='Overview'&&<>
          <div className="metrics">{[['Test cases',cases.length,'Configured checks'],['Passed',passed,'Latest result per case'],['Failed',failed,'Latest result per case'],['Pass rate',passRate===null?'—':passRate+'%','Passed / passed + failed']].map(([label,value,desc])=><div className="metric" key={label}><span>{label}</span><strong className={label==='Failed'?'red':label==='Passed'?'green':''}>{value}</strong><small>{desc}</small></div>)}</div>
          <div className="overview-grid"><section className="panel"><div className="panel-head"><div><h2>Case outcomes</h2><p>Latest recorded result for each case</p></div></div><div className="outcome"><div className="progress-ring" style={{'--pct':cases.length?passed/cases.length*100:0,'--failed':cases.length?(passed+failed)/cases.length*100:0}}><div><strong>{passed}</strong><small>passed</small></div></div><div className="legend">{[['passed','Passed',passed],['failed','Failed',failed],['blocked','Other / not run',cases.length-passed-failed]].map(([s,l,v])=><div key={s}><i className={s}/>{l}<b>{v}</b></div>)}</div></div></section>
          <section className="panel"><div className="panel-head"><div><h2>Getting started</h2><p>Run the included local demo safely.</p></div></div><div className="task-list">{[['01','Add a test case','Organize a manual, browser or API check.','Test cases'],['02','Run against a local target','Use the authorized demo or add your own.','Environments'],['03','Inspect the evidence','Review actual outcomes, logs and defects.','Runs']].map(([n,t,d,p])=><button key={n} onClick={()=>go(p)}><span className="tasknum">{n}</span><span><b>{t}</b><small>{d}</small></span><span>→</span></button>)}</div></section></div>
          <section className="panel"><div className="panel-head"><div><h2>Recent runs</h2><p>Actual execution results, not sample statistics.</p></div><button className="secondary compact" onClick={()=>go('Runs')}>View all →</button></div>{runs.length?runRows(runs.slice(0,5)):<Empty title="No runs yet" description="Execute a sample check to see the results here." action={<button className="primary" onClick={()=>go('Test cases')}>Open test cases</button>}/>}</section>
        </>}
        {data&&page==='Test cases'&&<section className="panel">{searchbar('Search test cases',['manual','api','browser'])}{filteredCases.length?<div className="table-wrap"><table><thead><tr><th>Test case</th><th>Suite</th><th>Type</th><th>Priority</th><th>Latest result</th><th>Actions</th></tr></thead><tbody>{filteredCases.map(c=><tr key={c.id}><td><b>{c.title}</b><small>{titleId('TC',c.id)}</small></td><td>{c.suite}</td><td><Badge value={c.kind}/></td><td><Badge value={c.priority}/></td><td><Badge value={last.get(c.id)?.status||'not_run'}/></td><td><div className="inline-actions"><button className="secondary compact" onClick={()=>setModal({type:'caseDetail',case:c})}>View</button><button className="primary compact" onClick={()=>runCase(c)}>{c.kind==='manual'?'Record':'Run'}</button></div></td></tr>)}</tbody></table></div>:<Empty title="No matching test cases" description="Create a case or change your filters."/>}</section>}
        {data&&page==='Recorder'&&<RecorderPage key={projectId} projectId={projectId} environments={environments} api={api} onReview={steps=>setModal({type:'case',draft:{kind:'browser',suite:'Recorded',priority:'medium',title:'Recorded browser check',steps:'Review captured interactions and add an assertion.',expected:'',automation:steps}})}/>}
        {data&&page==='Runs'&&<><section className="panel">{searchbar('Search executions',['queued','running','passed','failed','blocked','skipped','cancelled'])}{filteredRuns.length?runRows(filteredRuns):<Empty title="No matching executions" description="Run an automated check or record a manual result."/>}</section>{detailRun&&<section className="panel detail"><div className="panel-head"><div><h2>{titleId('RUN',detailRun.id)} · {detailRun.title}</h2><p>{stamp(detailRun.started_at)} · {detailRun.environment||'Manual execution'}</p></div><Badge value={detailRun.status}/></div><p>{detailRun.notes||'Awaiting result…'}</p><pre className="console" aria-label="Execution logs">{detailRun.logs.length?detailRun.logs.map(l=>'['+new Date(l.at).toLocaleTimeString()+'] '+l.message).join('\n'):'No automation logs.'}</pre><div className="inline-actions">{detailRun.evidence&&<a className="secondary compact" href={'/api/runs/'+detailRun.id+'/evidence/screenshot'}>Download screenshot</a>}{detailRun.kind==='browser'&&['passed','failed'].includes(detailRun.status)&&<a className="secondary compact" href={'/api/runs/'+detailRun.id+'/evidence/trace'}>Download trace (if captured)</a>}{detailRun.status==='failed'&&<button className="primary" onClick={()=>createBug(detailRun)}>Create bug from failure</button>}</div></section>}</>}
        {data&&page==='Bug reports'&&<section className="panel">{searchbar('Search bug reports',['open','in_progress','resolved','closed'])}{filteredBugs.length?<div className="table-wrap"><table><thead><tr><th>Bug</th><th>Severity</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{filteredBugs.map(b=><tr key={b.id}><td><button className="linkbtn" onClick={()=>setModal({type:'bugDetail',bug:b})}>{b.title}</button><small>{titleId('BUG',b.id)}</small></td><td><Badge value={b.severity}/></td><td><Badge value={b.status}/></td><td>{stamp(b.created_at)}</td><td><select aria-label={'Status of '+b.title} value={b.status} onChange={e=>execute('/bugs/'+b.id,'PATCH',{status:e.target.value},'Bug status updated.').catch(e=>setError(e.message))}>{['open','in_progress','resolved','closed'].map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></td></tr>)}</tbody></table></div>:<Empty title="No matching bugs" description="Report a defect manually or create one from a failed run."/>}</section>}
        {data&&page==='Environments'&&<><div className="callout"><b>Local-only execution</b><p>Testigo accepts loopback targets with explicit ports. Production and remote systems are not supported.</p></div><section className="panel"><div className="table-wrap"><table><thead><tr><th>Name</th><th>Origin</th><th>Authorization</th></tr></thead><tbody>{environments.map(e=><tr key={e.id}><td><b>{e.name}</b></td><td className="code">{e.origin}</td><td><Badge value={e.authorized?'authorized':'blocked'}/></td></tr>)}</tbody></table></div>{!environments.length&&<Empty title="No environments" description="Add an authorized local target to execute automated tests."/>}</section></>}
      </section>
    </main>
    {modal&&<Modal title={{project:'New project',case:modal.case?'Edit test case':'New test case',env:'Add environment',run:modal.case?.kind==='manual'?'Record manual result':'Run automated test',bug:'Report bug',caseDetail:'Test case details',bugDetail:'Bug details'}[modal.type]} onClose={close} wide={modal.type==='case'}>
      {modal.type==='project'&&<Form onClose={close} label="Create project" onSave={async b=>{const r=await api('/projects','POST',b);await loadProjects();switchProject(r.id);setPage('Overview');setNotice('Project created.');}}><Field name="Project name"><input name="name" required maxLength={100}/></Field><Field name="Description"><textarea name="description" rows={3}/></Field></Form>}
      {modal.type==='case'&&<CaseForm initial={modal.case||modal.draft} onClose={close} onSave={async b=>{await execute(modal.case?'/cases/'+modal.case.id:'/projects/'+projectId+'/cases',modal.case?'PUT':'POST',b,'Test case saved.');setPage('Test cases');}}/>}
      {modal.type==='env'&&<Form onClose={close} label="Add environment" onSave={b=>execute('/projects/'+projectId+'/environments','POST',{...b,authorized:b.authorized==='on'},'Environment added.')}><Field name="Environment name"><input name="name" required/></Field><Field name="Local origin"><input name="origin" placeholder="http://127.0.0.1:3000" required/></Field><label className="check"><input type="checkbox" name="authorized" required/>I own or have permission to test this local application.</label></Form>}
      {modal.type==='run'&&<Form onClose={close} label={modal.case.kind==='manual'?'Save result':'Start run'} onSave={async b=>{const r=await execute('/cases/'+modal.case.id+'/runs','POST',{...b,environment_id:Number(b.environment_id),authorized:b.authorized==='on'},'Execution recorded.');setPage('Runs');setSelectedRun(r.id);}}><h3>{modal.case.title}</h3><Field name="Steps"><div className="preserve">{modal.case.steps}</div></Field><Field name="Expected"><div className="preserve">{modal.case.expected}</div></Field>{modal.case.kind==='manual'?<><Field name="Outcome"><select name="status">{['passed','failed','blocked','skipped'].map(s=><option key={s}>{s}</option>)}</select></Field><Field name="Actual result / notes"><textarea name="notes" rows={3} placeholder="Required if failed"/></Field></>:<><Field name="Target environment"><select name="environment_id" required defaultValue=""><option value="" disabled>Select target</option>{environments.map(e=><option key={e.id} value={e.id}>{e.name} · {e.origin}</option>)}</select></Field><label className="check"><input type="checkbox" name="authorized" required/>Confirm that this target is authorized for testing.</label></>}</Form>}
      {modal.type==='bug'&&<Form onClose={close} label="Create bug" onSave={b=>execute('/projects/'+projectId+'/bugs','POST',{...b,run_id:modal.run?.id},'Bug report created.')}><Field name="Title"><input name="title" required defaultValue={modal.run?'Failure: '+modal.run.title:''}/></Field><Field name="Severity"><select name="severity" defaultValue="medium">{['low','medium','high','critical'].map(s=><option key={s}>{s}</option>)}</select></Field><Field name="Steps"><textarea name="steps" rows={3} required defaultValue={modal.case?.steps}/></Field><Field name="Expected result"><textarea name="expected" required defaultValue={modal.case?.expected}/></Field><Field name="Actual result"><textarea name="actual" required defaultValue={modal.run?.notes}/></Field></Form>}
      {modal.type==='caseDetail'&&<div className="form"><h3>{modal.case.title}</h3><div className="inline-actions"><Badge value={modal.case.kind}/><Badge value={modal.case.priority}/></div><Field name="Steps"><div className="preserve">{modal.case.steps}</div></Field><Field name="Expected result"><div className="preserve">{modal.case.expected}</div></Field>{modal.case.automation&&<pre className="console">{JSON.stringify(modal.case.automation,null,2)}</pre>}<div className="form-foot">{!last.has(modal.case.id)&&<button className="secondary" onClick={()=>setModal({type:'case',case:modal.case})}>Edit</button>}<button className="primary" onClick={()=>runCase(modal.case)}>{modal.case.kind==='manual'?'Record result':'Run test'}</button></div></div>}
      {modal.type==='bugDetail'&&<div className="form"><h3>{modal.bug.title}</h3><div className="inline-actions"><Badge value={modal.bug.severity}/><Badge value={modal.bug.status}/></div>{[['Steps',modal.bug.steps],['Expected result',modal.bug.expected],['Actual result',modal.bug.actual]].map(([l,v])=><Field name={l} key={l}><div className="preserve">{v}</div></Field>)}{modal.bug.run_id&&<button className="secondary" onClick={()=>{close();openRun({id:modal.bug.run_id})}}>View linked execution</button>}</div>}
    </Modal>}
  </div>
}
createRoot(document.getElementById('root')).render(<App/>);
