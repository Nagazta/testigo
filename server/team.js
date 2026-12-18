import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {HttpError,requireValue,str,choice,id} from './validation.js';

const timestamp=()=>new Date().toISOString();
const digest=token=>createHash('sha256').update(token).digest('hex');
const COOKIE='testigo_session';
const TTL=12*60*60*1000;
const roles=['lead','tester','viewer'];
const safeUser=u=>({id:u.id,username:u.username,display_name:u.display_name,owner:!!u.owner,active:!!u.active,must_change:!!u.must_change});
export function passwordHash(password){
  requireValue(typeof password==='string'&&password.length>=12&&password.length<=128,'Password must contain 12–128 characters.');
  const salt=randomBytes(16).toString('hex');
  return salt+':'+scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');
}
function verify(password,hash){
  if(typeof password!=='string'||password.length>128)return false;
  const [salt,key]=hash.split(':');
  const computed=scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  return timingSafeEqual(computed,Buffer.from(key,'hex'));
}
function username(value){
  const result=str(value,'Username',{max:40}).toLowerCase();
  requireValue(/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(result),'Username must be 3–40 letters, digits, dots, underscores or hyphens.');
  return result;
}
function cookie(req){
  const values=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
  const value=values.length===1?values[0].slice(COOKIE.length+1):'';
  return /^[a-f0-9]{64}$/.test(value)?value:null;
}

export function createTeam(store,{enabled=false,setupToken=process.env.TESTIGO_SETUP_TOKEN}={}){
  const locked=store.get("SELECT value FROM settings WHERE key='team_mode'")?.value==='1';
  const mode=enabled||locked||!!store.get('SELECT id FROM users LIMIT 1');
  const hasOwner=()=>!!store.get('SELECT id FROM users WHERE owner=1');
  // No unauthenticated takeover if a migrated team database has no bootstrap token.
  if(mode&&!hasOwner()&&!(typeof setupToken==='string'&&setupToken.length>=32&&setupToken.length<=256))
    throw new Error('Team mode setup requires TESTIGO_SETUP_TOKEN (32–256 characters).');
  if(mode)store.run("INSERT OR REPLACE INTO settings(key,value) VALUES('team_mode','1')");
  const dummy=mode?passwordHash(randomBytes(24).toString('hex')):null;
  let attempts=[];
  const throttle=()=>{
    const now=Date.now();attempts=attempts.filter(at=>now-at<60000);
    requireValue(attempts.length<12,'Too many authentication attempts. Try again in one minute.',429);
    attempts.push(now);
  };
  function session(req){
    if(!mode)return null;
    const raw=cookie(req);if(!raw)return null;
    return store.get('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>? AND active=1',digest(raw),Date.now())||null;
  }
  function issueSession(res,user){
    const raw=randomBytes(32).toString('hex');
    store.run('DELETE FROM sessions WHERE expires_at<=?',Date.now());
    // Cap concurrent sessions per account; oldest tokens are revoked.
    store.run('DELETE FROM sessions WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY expires_at DESC LIMIT 9)',user.id,user.id);
    store.run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',digest(raw),user.id,Date.now()+TTL);
    res.setHeader('Set-Cookie',COOKIE+'='+raw+'; HttpOnly; SameSite=Strict; Path=/api; Max-Age='+TTL/1000);
  }
  function logout(req,res){
    const raw=cookie(req);if(raw)store.run('DELETE FROM sessions WHERE token_hash=?',digest(raw));
    res.setHeader('Set-Cookie',COOKIE+'=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0');
  }
  function audit(user,projectId,action,resource){
    if(mode&&user)store.run('INSERT INTO audit_events(project_id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)',projectId??null,user.id,action,resource,timestamp());
  }
  function addUser(b,owner=false){
    const login=username(b.username),display=str(b.display_name,'Display name',{max:100}),hash=passwordHash(b.password);
    requireValue(!store.get('SELECT id FROM users WHERE username=?',login),'Username already exists.',409);
    return store.insert('INSERT INTO users(username,display_name,password_hash,owner,must_change,created_at) VALUES(?,?,?,?,?,?)',login,display,hash,owner?1:0,owner?0:1,timestamp());
  }
  function setup(req,res,b){
    requireValue(mode&&!hasOwner(),'Setup is unavailable.',409);throttle();
    requireValue(typeof b.token==='string'&&b.token.length<=256&&timingSafeEqual(Buffer.from(digest(b.token),'hex'),Buffer.from(digest(setupToken),'hex')),'Invalid setup token.',403);
    const uid=store.transaction(()=>addUser(b,true));
    const user=store.get('SELECT * FROM users WHERE id=?',uid);issueSession(res,user);audit(user,null,'owner_created','workspace');return safeUser(user);
  }
  function login(req,res,b){
    requireValue(mode,'Team mode is disabled.',409);throttle();
    const login=typeof b.username==='string'&&b.username.length<=40?b.username.toLowerCase().trim():'';
    const user=store.get('SELECT * FROM users WHERE username=?',login);
    const matches=verify(b.password,user?.password_hash||dummy);
    requireValue(matches&&user?.active,'Invalid username or password.',401);
    const previous=cookie(req);if(previous)store.run('DELETE FROM sessions WHERE token_hash=?',digest(previous));
    issueSession(res,user);audit(user,null,'signed_in','workspace');return safeUser(user);
  }
  function mustOwner(user){requireValue(user?.owner,'Workspace owner permission required.',403);}
  function changePassword(req,res,user,b){
    throttle();
    requireValue(verify(b.current_password,user.password_hash),'Current password is incorrect.',403);
    requireValue(b.password!==b.current_password,'Choose a different password.');
    const hash=passwordHash(b.password);
    store.transaction(()=>{store.run('UPDATE users SET password_hash=?,must_change=0 WHERE id=?',hash,user.id);store.run('DELETE FROM sessions WHERE user_id=?',user.id);});
    issueSession(res,user);audit(user,null,'password_changed','workspace');return safeUser({...user,must_change:0});
  }
  function role(user,projectId){
    if(!mode||user?.owner)return 'owner';
    return store.get('SELECT role FROM project_members WHERE project_id=? AND user_id=?',projectId,user?.id??-1)?.role||null;
  }
  function access(user,projectId,allowed=['owner','lead','tester','viewer']){
    const current=role(user,projectId);
    requireValue(current,'Project not found.',404);
    requireValue(allowed.includes(current),'Your project role does not permit this action.',403);
    return current;
  }
  const listProjects=user=>!mode||user?.owner?store.all('SELECT * FROM projects ORDER BY id').map(p=>({...p,role:'owner'})):store.all('SELECT projects.*,project_members.role FROM projects JOIN project_members ON projects.id=project_members.project_id WHERE user_id=? ORDER BY projects.id',user.id);
  function listMembers(projectId){
    return store.all("SELECT users.id,users.username,users.display_name,users.active,CASE WHEN users.owner=1 THEN 'owner' ELSE project_members.role END AS role FROM users LEFT JOIN project_members ON users.id=project_members.user_id AND project_members.project_id=? WHERE users.owner=1 OR project_members.user_id IS NOT NULL ORDER BY users.display_name",projectId);
  }
  function member(projectId,uid,memberRole){
    requireValue(mode,'Team mode is disabled.',409);
    const user=store.get('SELECT id,owner,active FROM users WHERE id=?',uid);
    requireValue(user&&!user.owner,'Choose a non-owner account.',400);
    store.transaction(()=>{
      if(memberRole===null){
        store.run('DELETE FROM assignments WHERE user_id=? AND case_id IN (SELECT id FROM cases WHERE project_id=?)',uid,projectId);
        store.run('DELETE FROM project_members WHERE project_id=? AND user_id=?',projectId,uid);
      }else{
        requireValue(user.active,'Account is inactive.',409);
        choice(memberRole,roles,'project role');
        store.run('INSERT INTO project_members(project_id,user_id,role) VALUES(?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role',projectId,uid,memberRole);
        if(memberRole==='viewer')store.run('DELETE FROM assignments WHERE user_id=? AND case_id IN (SELECT id FROM cases WHERE project_id=?)',uid,projectId);
      }
    });
  }
  function setActive(uid,active){
    requireValue(typeof active==='boolean','Expected active boolean.');
    const user=store.get('SELECT id,owner FROM users WHERE id=?',uid);
    requireValue(user&&!user.owner,'Choose a non-owner account.',400);
    store.transaction(()=>{
      store.run('UPDATE users SET active=? WHERE id=?',active?1:0,uid);
      if(!active){store.run('DELETE FROM sessions WHERE user_id=?',uid);store.run('DELETE FROM assignments WHERE user_id=?',uid);}
    });
  }
  function resetPassword(uid,password){
    const user=store.get('SELECT id,owner FROM users WHERE id=?',uid);
    requireValue(user&&!user.owner,'Choose a non-owner account.',400);
    const hash=passwordHash(password);
    store.transaction(()=>{store.run('UPDATE users SET password_hash=?,must_change=1 WHERE id=?',hash,uid);store.run('DELETE FROM sessions WHERE user_id=?',uid);});
  }
  function assign(projectId,caseId,uid,actor){
    requireValue(mode,'Team mode is disabled.',409);
    const c=store.get('SELECT id,superseded_by FROM cases WHERE id=? AND project_id=?',caseId,projectId);
    requireValue(c&&!c.superseded_by,'Latest test case not found in project.',404);
    if(uid===null){store.run('DELETE FROM assignments WHERE case_id=?',caseId);return;}
    const user=store.get('SELECT * FROM users WHERE id=? AND active=1',id(uid));
    requireValue(user&&['owner','lead','tester'].includes(role(user,projectId)),'Choose an active project tester or lead.');
    store.run('INSERT INTO assignments(case_id,user_id,assigned_by,assigned_at) VALUES(?,?,?,?) ON CONFLICT(case_id) DO UPDATE SET user_id=excluded.user_id,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at',caseId,user.id,actor.id,timestamp());
  }
  const assignments=projectId=>store.all('SELECT assignments.*,users.display_name,cases.title,cases.kind,cases.revision FROM assignments JOIN users ON users.id=assignments.user_id JOIN cases ON cases.id=assignments.case_id WHERE cases.project_id=? AND cases.superseded_by IS NULL ORDER BY cases.id DESC',projectId);
  const events=(projectId)=>store.all('SELECT audit_events.*,users.display_name,users.username FROM audit_events JOIN users ON users.id=audit_events.actor_id WHERE project_id IS ? ORDER BY audit_events.id DESC LIMIT 200',projectId??null);
  return {mode,hasOwner,session,setup,login,logout,changePassword,audit,mustOwner,addUser,role,access,listProjects,listMembers,member,setActive,resetPassword,assign,assignments,events,users:()=>store.all('SELECT * FROM users ORDER BY id').map(safeUser),safeUser};
}
