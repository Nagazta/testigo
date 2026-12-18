import React,{useEffect,useState} from 'react';

const roles=['lead','tester','viewer'];
function Field({name,children}){return <label className="field"><span>{name}</span>{children}</label>}
function ErrorBox({error}){return error?<div className="error" role="alert">{error}</div>:null;}
function Password({name='password',current=false}){return <input type="password" name={name} required minLength={current?undefined:12} maxLength={128} autoComplete={current?'current-password':'new-password'}/>}
export function AuthScreen({session,api,onSession,onCancel,onLogout}){
  const changing=!!session.user,setup=session.setup;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e){
    e.preventDefault();setBusy(true);setError('');
    try{const result=await api('/session/'+(changing?'password':setup?'setup':'login'),'POST',Object.fromEntries(new FormData(e.currentTarget)));onSession({...session,setup:false,user:result.user});}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <div className="auth-shell"><section className="auth-card panel">
    <div className="brand auth-brand"><span className="brand-mark" aria-hidden="true">T.</span><div><strong>testigo<span className="brand-dot">.</span></strong><small>QUALITY ENGINEERING</small></div></div>
    <div className="panel-head"><div><h1>{changing?'Change password':setup?'Set up workspace':'Sign in'}</h1><p>{changing?(session.user.must_change?'Replace your temporary password before accessing projects.':'Changing your password revokes existing sessions.'):setup?'Create the workspace owner using your server setup token.':'Enter your team account credentials.'}</p></div></div>
    <form className="form" onSubmit={submit}>
      {!changing&&<Field name="Username"><input name="username" autoComplete="username" required maxLength={40}/></Field>}
      {setup&&<><Field name="Display name"><input name="display_name" required maxLength={100}/></Field><Field name="Setup token"><input type="password" name="token" autoComplete="off" required maxLength={256}/></Field></>}
      {changing&&<Field name="Current password"><Password name="current_password" current/></Field>}
      <Field name={changing?'New password':'Password'}>{setup||changing?<Password/>:<input type="password" name="password" autoComplete="current-password" required maxLength={128}/>}</Field>
      {(changing||setup)&&<small>Use at least 12 characters and a unique password.</small>}
      <ErrorBox error={error}/>
      <button className="primary" disabled={busy}>{busy?'Working…':changing?'Update password':setup?'Create owner':'Sign in'}</button>
      {changing&&onCancel&&!session.user.must_change&&<button type="button" className="secondary" onClick={onCancel}>Cancel</button>}
      {changing&&<button type="button" className="secondary" onClick={()=>onLogout().catch(e=>setError(e.message))}>Sign out</button>}
    </form>
  </section></div>;
}
function ActionForm({children,action,label,onDone}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e){
    e.preventDefault();const form=e.currentTarget;setBusy(true);setError('');
    try{await action(Object.fromEntries(new FormData(form)));form.reset();onDone();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <form className="form" onSubmit={submit}>{children}<ErrorBox error={error}/><button className="primary" disabled={busy}>{busy?'Working…':label}</button></form>;
}
function AuditTable({events}){
  return events.length?<div className="table-wrap"><table><thead><tr><th>Actor</th><th>Action</th><th>Resource</th><th>Time</th></tr></thead><tbody>{events.map(e=><tr key={e.id}><td><b>{e.display_name}</b><small>{e.username}</small></td><td>{e.action.replaceAll('_',' ')}</td><td className="wrap-cell code">{e.resource}</td><td>{new Date(e.created_at).toLocaleString()}</td></tr>)}</tbody></table></div>:<div className="empty"><p>No authenticated activity recorded.</p></div>;
}
export function TeamPage({projectId,api,session,cases,onRefresh}){
  const [team,setTeam]=useState(null),[accounts,setAccounts]=useState([]),[globalEvents,setGlobalEvents]=useState([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0);
  const owner=session.user.owner,role=team?.role,canAssign=['owner','lead'].includes(role);
  const scope='/projects/'+projectId;
  useEffect(()=>{let live=true;setError('');Promise.all([api(scope+'/team'),...(owner?[api('/team/users'),api('/team/audit')]:[])]).then(([t,a,g])=>{if(live){setTeam(t);setAccounts(a||[]);setGlobalEvents(g||[]);}}).catch(e=>{if(live)setError(e.message)});return()=>{live=false;};},[projectId,reload,owner]);
  const done=message=>{setNotice(message);setError('');setReload(n=>n+1);onRefresh();};
  async function mutate(path,method,data,message){try{await api(path,method,data);done(message);}catch(e){setError(e.message);}}
  const members=team?.members||[],assignments=team?.assignments||[],eligible=members.filter(m=>m.active&&m.role!=='viewer');
  return <>
    <div className="inline-actions"><span className="badge manual">{role||'Loading'} access</span><button className="secondary" onClick={()=>{setReload(n=>n+1);onRefresh();}}>Refresh team</button></div>
    <ErrorBox error={error}/>{notice&&<div className="notice" role="status">{notice}</div>}
    {owner&&<section className="panel"><div className="panel-head"><div><h2>Workspace accounts</h2><p>Accounts start without access to any project. Temporary passwords must be replaced on first sign-in.</p></div></div>
      <ActionForm action={b=>api('/team/users','POST',b)} label="Create account" onDone={()=>done('Account created. Grant project access below.')}>
        <div className="form-grid"><Field name="New username"><input name="username" required maxLength={40} autoComplete="off"/></Field><Field name="Account display name"><input name="display_name" required maxLength={100}/></Field></div>
        <Field name="Temporary password"><Password/></Field>
      </ActionForm>
      <div className="table-wrap"><table><thead><tr><th>Account</th><th>Status</th><th>Actions</th></tr></thead><tbody>{accounts.map(a=><tr key={a.id}><td><b>{a.display_name}</b><small>{a.username}{a.owner?' · Owner':''}</small></td><td><span className={'badge '+(a.active?'passed':'failed')}>{a.active?(a.must_change?'Password change required':'Active'):'Disabled'}</span></td><td>{!a.owner&&<button className="secondary compact" onClick={()=>mutate('/team/users/'+a.id+'/active','PATCH',{active:!a.active},a.active?'Account disabled and sessions revoked.':'Account enabled.')}>{a.active?'Disable':'Enable'}</button>}</td></tr>)}</tbody></table></div>
      {accounts.some(a=>!a.owner)&&<ActionForm action={b=>api('/team/users/'+b.user_id+'/password','PATCH',{password:b.password})} label="Reset account password" onDone={()=>done('Password reset; previous sessions revoked.')}><div className="form-grid"><Field name="Account to reset"><select name="user_id" required defaultValue=""><option value="">Select account</option>{accounts.filter(a=>!a.owner).map(a=><option key={a.id} value={a.id}>{a.display_name}</option>)}</select></Field><Field name="Replacement temporary password"><Password/></Field></div></ActionForm>}
    </section>}
    <section className="panel"><div className="panel-head"><div><h2>Project members</h2><p>Owner manages access; leads manage tests and assignments; testers record manual results and defects; viewers can read project evidence.</p></div></div>
      {owner&&<ActionForm action={b=>api(scope+'/members/'+b.user_id,'PUT',{role:b.role})} label="Save project access" onDone={()=>done('Project membership updated.')}><div className="form-grid"><Field name="Project account"><select name="user_id" required defaultValue=""><option value="">Select active account</option>{accounts.filter(a=>a.active&&!a.owner).map(a=><option key={a.id} value={a.id}>{a.display_name}</option>)}</select></Field><Field name="Project role"><select name="role">{roles.map(r=><option key={r}>{r}</option>)}</select></Field></div></ActionForm>}
      {members.length>0&&<div className="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Account</th>{owner&&<th>Actions</th>}</tr></thead><tbody>{members.map(m=><tr key={m.id}><td><b>{m.display_name}</b><small>{m.username}</small></td><td>{m.role}</td><td>{m.active?'Active':'Disabled'}</td>{owner&&<td>{m.role!=='owner'&&<button className="secondary compact" onClick={()=>mutate(scope+'/members/'+m.id,'PUT',{role:null},'Project access removed.')}>Remove access</button>}</td>}</tr>)}</tbody></table></div>}
    </section>
    <section className="panel"><div className="panel-head"><div><h2>Test assignments</h2><p>Assign current test revisions to project members. Assignments follow new revisions; they are workload tracking, not execution locks.</p></div></div>
      {canAssign&&<ActionForm action={b=>api(scope+'/assignments/'+b.case_id,'PUT',{user_id:Number(b.user_id)})} label="Assign test case" onDone={()=>done('Test case assigned.')}><div className="form-grid"><Field name="Case to assign"><select name="case_id" required defaultValue=""><option value="">Select case</option>{cases.filter(c=>!c.superseded_by).map(c=><option key={c.id} value={c.id}>{c.title} · v{c.revision}</option>)}</select></Field><Field name="Assigned tester"><select name="user_id" required defaultValue=""><option value="">Select member</option>{eligible.map(a=><option key={a.id} value={a.id}>{a.display_name}</option>)}</select></Field></div></ActionForm>}
      {assignments.length?<div className="table-wrap"><table><thead><tr><th>Case</th><th>Assignee</th><th>Assigned at</th>{canAssign&&<th>Actions</th>}</tr></thead><tbody>{assignments.map(a=><tr key={a.case_id}><td><b>{a.title}</b><small>v{a.revision} · {a.kind}</small></td><td>{a.display_name}{a.user_id===session.user.id?' (you)':''}</td><td>{new Date(a.assigned_at).toLocaleString()}</td>{canAssign&&<td><button className="secondary compact" onClick={()=>mutate(scope+'/assignments/'+a.case_id,'PUT',{user_id:null},'Assignment cleared.')}>Unassign</button></td>}</tr>)}</tbody></table></div>:<div className="empty"><p>No test assignments yet.</p></div>}
    </section>
    {canAssign&&<section className="panel"><div className="panel-head"><div><h2>Project audit history</h2><p>Latest 200 successful authenticated API changes. Stored locally, not tamper-proof.</p></div></div><AuditTable events={team?.events||[]}/></section>}
    {owner&&<section className="panel"><div className="panel-head"><div><h2>Workspace audit history</h2><p>Account and session activity; no passwords or session tokens.</p></div></div><AuditTable events={globalEvents}/></section>}
  </>;
}
