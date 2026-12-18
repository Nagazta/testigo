/** Comparisons only within the same case revision and environment, never cross-target. */
export const HISTORY_LIMIT=10;
export function analyzeHistory(rows){
  const grouped=new Map();
  for(const row of rows){
    if(!['passed','failed'].includes(row.status))continue;
    const key=row.case_id+':'+(row.environment_id??'none');
    if(!grouped.has(key))grouped.set(key,[]);
    grouped.get(key).push(row);
  }
  return [...grouped.values()].map(group=>{
    const history=group.sort((a,b)=>b.id-a.id).slice(0,HISTORY_LIMIT);
    const latest=history[0],previous=history[1];
    const passes=history.filter(r=>r.status==='passed').length;
    const flips=history.slice(1).filter((r,i)=>r.status!==history[i].status).length;
    const change=!previous?'no baseline':latest.status===previous.status?'unchanged':latest.status==='failed'?'regression':'recovery';
    const getP95=r=>{try{const m=typeof r?.metrics==='string'?JSON.parse(r.metrics):r?.metrics;return Number.isFinite(m?.p95Ms)?m.p95Ms:null;}catch{return null;}};
    const latestP95=getP95(latest),previousP95=getP95(previous);
    return {caseId:latest.case_id,title:latest.title,revision:latest.revision,kind:latest.kind,environment:latest.environment||(latest.kind==='race'?'Disposable race lab':latest.kind==='workflow'?'Disposable workflow lab':'Manual'),environmentId:latest.environment_id??null,
      sample:history.length,passes,failures:history.length-passes,flips,
      flakyCandidate:latest.kind!=='manual'&&history.length>=4&&passes>0&&passes<history.length&&flips>=2,
      change,latest:{id:latest.id,status:latest.status,p95Ms:latestP95},previous:previous?{id:previous.id,status:previous.status,p95Ms:previousP95}:null,
      p95DeltaMs:latestP95!==null&&previousP95!==null?latestP95-previousP95:null,
      history:history.map(({id,status,finished_at})=>({id,status,finished_at}))};
  }).sort((a,b)=>Number(b.change==='regression')-Number(a.change==='regression')||Number(b.flakyCandidate)-Number(a.flakyCandidate)||b.latest.id-a.latest.id);
}
export function projectInsights(store,projectId){
  const cases=store.all(`SELECT cases.id,cases.title,cases.revision,cases.kind,cases.suite,
    (SELECT status FROM runs WHERE case_id=cases.id ORDER BY id DESC LIMIT 1) AS status
    FROM cases WHERE project_id=? AND superseded_by IS NULL ORDER BY id DESC`,projectId);
  const history=store.all(`WITH ranked AS (
    SELECT runs.id,runs.case_id,runs.environment_id,runs.status,runs.finished_at,runs.metrics,cases.title,cases.revision,cases.kind,environments.name AS environment,
    ROW_NUMBER() OVER(PARTITION BY runs.case_id,runs.environment_id ORDER BY runs.id DESC) AS rank
    FROM runs JOIN cases ON cases.id=runs.case_id LEFT JOIN environments ON environments.id=runs.environment_id
    WHERE cases.project_id=? AND cases.superseded_by IS NULL AND runs.status IN ('passed','failed')
  ) SELECT * FROM ranked WHERE rank<=?`,projectId,HISTORY_LIMIT);
  const groups=analyzeHistory(history),passed=cases.filter(c=>c.status==='passed').length,failed=cases.filter(c=>c.status==='failed').length;
  const bugCounts=store.all('SELECT status,count(*) AS count FROM bugs WHERE project_id=? GROUP BY status',projectId);
  return {summary:{cases:cases.length,passed,failed,other:cases.length-passed-failed,passRate:passed+failed?Math.round(passed/(passed+failed)*100):null,
    groups:groups.length,regressions:groups.filter(g=>g.change==='regression').length,recoveries:groups.filter(g=>g.change==='recovery').length,flakyCandidates:groups.filter(g=>g.flakyCandidate).length,
    unresolvedBugs:bugCounts.filter(b=>['open','in_progress'].includes(b.status)).reduce((n,b)=>n+b.count,0)},groups,cases,bugCounts};
}
