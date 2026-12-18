import {getPlan,planManifest} from './planning.js';
import {manifestHash} from './manifest.js';

const stamp=()=>new Date().toISOString();
const counts=(rows,statusOf)=>Object.fromEntries(['passed','failed','blocked','skipped','queued','running','cancelled','not_run'].map(s=>[s,rows.filter(r=>statusOf(r)===s).length]));
export function compareCI(reports,currentHash){
  // Uploaded timestamps are unverified. We compare reported generation dates,
  // not the order in which files happen to be imported.
  const current=reports.filter(r=>r.manifest_hash===currentHash).sort((a,b)=>Date.parse(b.generated_at)-Date.parse(a.generated_at)||b.id-a.id);
  const snapshot=r=>r?{id:r.id,reportId:r.report_id,generatedAt:r.generated_at,counts:counts(r.results,x=>x.status),total:r.results.length}:null;
  const latest=current[0]||null,previous=latest&&(current.find(r=>Date.parse(r.generated_at)<Date.parse(latest.generated_at))||null);
  const result={unverified:true,latest:snapshot(latest),previous:snapshot(previous),regressions:[],recoveries:[],incomparable:0,unchanged:0};
  if(!latest||!previous)return result;
  const earlier=new Map(previous.results.map(r=>[r.id+':'+r.revision,r]));
  for(const r of latest.results){
    const p=earlier.get(r.id+':'+r.revision);
    if(!p||!['passed','failed'].includes(p.status)||!['passed','failed'].includes(r.status)){result.incomparable++;continue;}
    const change={id:r.id,title:r.title,revision:r.revision,previous:p.status,current:r.status};
    if(p.status==='passed'&&r.status==='failed')result.regressions.push(change);
    else if(p.status==='failed'&&r.status==='passed')result.recoveries.push(change);
    else result.unchanged++;
  }
  return result;
}
export function releaseSummary(store,projectId,planId,detail=getPlan(store,projectId,planId)){
  const {plan,cases,summary,coverage,blockers}=detail;
  // An outdated plan is reported faithfully but cannot claim a current CI
  // comparison or emit a new executable manifest.
  const currentHash=!summary.outdated&&cases.some(c=>c.kind!=='manual')?manifestHash(planManifest(store,projectId,planId)):null;
  const latest=currentHash&&store.get('SELECT * FROM ci_imports WHERE plan_id=? AND manifest_hash=? ORDER BY generated_at DESC,id DESC LIMIT 1',planId,currentHash);
  const previous=latest&&store.get('SELECT * FROM ci_imports WHERE plan_id=? AND manifest_hash=? AND generated_at<? ORDER BY generated_at DESC,id DESC LIMIT 1',planId,currentHash,latest.generated_at);
  const reports=[latest,previous].filter(Boolean).map(row=>({...row,results:JSON.parse(row.results)}));

  return {
    schema:1,generatedAt:stamp(),project:{id:projectId,name:store.get('SELECT name FROM projects WHERE id=?',projectId).name},
    plan:{id:plan.id,title:plan.title,environment:plan.environment??null,origin:plan.origin??null},
    readiness:{...summary,label:summary.ready?'Ready for review':'Not ready',basis:'Local plan-specific results only; not deployment approval.'},
    localOutcomes:counts(cases,c=>c.status||'not_run'),
    cases:cases.map(c=>({id:c.id,title:c.title,revision:c.revision,kind:c.kind,status:c.status||'not_run',outdated:!!c.superseded_by,runId:c.run_id??null})),
    requirements:coverage.map(r=>({id:r.id,title:r.title,required:!!r.required,planned:r.planned,passed:r.passed})),
    blockers:blockers.map(b=>({id:b.id,title:b.title,severity:b.severity,status:b.status})),
    externalCI:{...compareCI(reports,currentHash),importedReports:store.get('SELECT count(*) n FROM ci_imports WHERE plan_id=?',planId).n,manifestHash:currentHash,note:'External reports are unverified, and never change local readiness. Comparison uses distinct reported generation times for the same manifest.'}
  };
}
const md=value=>String(value??'—').replace(/[\r\n\t]+/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\`*_{}\[\]()#+.!|~]/g,'\\$&').replace(/@/g,'&#64;');
export function releaseMarkdown(report){
  const r=report.readiness,ci=report.externalCI;
  const lines=['# Release review — '+md(report.plan.title),'','Project: '+md(report.project.name),'Generated: '+report.generatedAt,'Target: '+md(report.plan.origin||'No application target'),'','## Local readiness','', '**'+r.label+'** — '+r.passed+'/'+r.total+' current plan cases passed.','',r.outdated+' outdated · '+r.uncoveredRequired+' uncovered mandatory requirements · '+r.blockingBugs+' blocking defects.','',r.basis,'','| Case / revision | Kind | Result | Local run |','|---|---|---|---|'];
  for(const c of report.cases)lines.push('| '+md(c.title)+' · v'+c.revision+' | '+md(c.kind)+' | '+md(c.outdated?'Outdated ('+c.status+')':c.status)+' | '+(c.runId?'RUN-'+c.runId:'—')+' |');
  lines.push('','## Requirement coverage','','| Requirement | Mandatory | Passed / planned |','|---|---|---|');
  for(const q of report.requirements)lines.push('| '+md(q.title)+' | '+(q.required?'Yes':'No')+' | '+q.passed+'/'+q.planned+' |');
  if(!report.requirements.length)lines.push('| No requirements defined | — | — |');
  lines.push('','## Blocking defects','');
  if(!report.blockers.length)lines.push('No unresolved high/critical defects in this project.');
  for(const b of report.blockers)lines.push('- BUG-'+b.id+' · '+md(b.title)+' — '+md(b.severity)+', '+md(b.status));
  lines.push('','## External CI evidence (unverified)','',ci.note,'');
  if(ci.latest)lines.push('Latest reported generation: '+ci.latest.generatedAt+' · '+ci.latest.counts.passed+'/'+ci.latest.total+' passed.');
  if(ci.previous)lines.push('Previous reported generation: '+ci.previous.generatedAt+' · '+ci.previous.counts.passed+'/'+ci.previous.total+' passed.','','Regressions: '+ci.regressions.length+' · Recoveries: '+ci.recoveries.length+' · Incomparable: '+ci.incomparable+'.');
  else lines.push('Two comparable reports are not available.');
  for(const c of ci.regressions)lines.push('- Regression: '+md(c.title)+' v'+c.revision);
  for(const c of ci.recoveries)lines.push('- Recovery: '+md(c.title)+' v'+c.revision);
  return lines.join('\n')+'\n';
}
