const html=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const row=values=>'<tr>'+values.map(v=>'<td>'+html(v)+'</td>').join('')+'</tr>';
const table=(head,rows)=>'<table><thead><tr>'+head.map(v=>'<th>'+html(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
export function renderReport(project,insights,generated=new Date().toISOString()){
  const {summary:s,groups,cases,bugCounts}=insights;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Testigo quality report</title><style>
@page{size:A4;margin:15mm}*{box-sizing:border-box}body{font:13px/1.55 system-ui,sans-serif;color:#23382c;max-width:1000px;padding:28px;margin:auto}h1{font-size:29px;margin:0}h2{font-size:18px;margin:26px 0 9px}small,p{color:#4a5d51}table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:12px}td,th{padding:8px;border:1px solid #dbe5dc;text-align:left;overflow-wrap:anywhere}th{background:#edf4ee}tr{break-inside:avoid}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:20px}.metric{border:1px solid #cdded0;border-radius:7px;padding:10px}.metric b{display:block;font-size:21px}.brand{font-size:15px;font-weight:750;color:#246c4b;letter-spacing:.5px}@media print{body{padding:0}thead{display:table-header-group}} </style></head><body>
<div class="brand">testigo.</div><h1>Quality report</h1><p>${html(project.name)} · Generated ${html(generated)} UTC</p>
<div class="summary">${[['Latest cases',s.cases],['Passed',s.passed],['Failed',s.failed],['Other / not run',s.other],['Pass rate',s.passRate===null?'—':s.passRate+'%'],['Unresolved bugs',s.unresolvedBugs],['Regressions',s.regressions],['Recoveries',s.recoveries],['Flaky candidates',s.flakyCandidates]].map(([label,value])=>`<div class="metric"><small>${html(label)}</small><b>${html(value)}</b></div>`).join('')}</div>
<h2>Regression comparisons</h2><p>Latest two passed/failed runs of the same current case revision and environment, ignoring skipped, blocked, cancelled and active runs. Flaky candidates have at least four outcomes, both pass and fail, and at least two transitions in the last ten outcomes. These signals are not proof of root cause.</p>
${groups.length?table(['Case','Environment','Recent outcomes','Change','Flaky candidate','p95 change (ms)'],groups.slice(0,100).map(g=>row([`${g.title} · v${g.revision}`,g.environment,`${g.passes} pass / ${g.failures} fail`,g.change,g.flakyCandidate?'Review':'—',g.p95DeltaMs]))):'<p>No comparable execution history.</p>'}
<p>Showing ${Math.min(100,groups.length)} of ${groups.length} case/environment groups, sorted by regression and review priority.</p>
<h2>Latest case outcomes</h2>${cases.length?table(['Case','Suite','Type','Latest result'],cases.slice(0,100).map(c=>row([`${c.title} · v${c.revision}`,c.suite,c.kind,c.status||'not run']))):'<p>No cases.</p>'}<p>Showing ${Math.min(100,cases.length)} of ${cases.length} current cases.</p>
<h2>Bug status</h2>${bugCounts.length?table(['Status','Count'],bugCounts.map(b=>row([b.status,b.count]))):'<p>No bug reports.</p>'}
<p>Report contains summary evidence only. Raw logs, automation configuration, credentials and response bodies are excluded. Pass rate = passed / (passed + failed) among latest case outcomes. Manual and automated results are recorded evidence, not AI decisions.</p></body></html>`;
}
let rendering=false;
export async function renderPdf(report){
  if(rendering){const error=new Error('A PDF report is already being generated.');error.status=409;throw error;}
  rendering=true;let browser,timer;
  try{
    const {chromium}=await import('playwright');
    browser=await chromium.launch({headless:true,timeout:15000});
    timer=setTimeout(()=>browser?.close().catch(()=>{}),20000);
    const page=await browser.newPage({javaScriptEnabled:false});
    await page.route('**/*',route=>route.abort());
    await page.setContent(report,{waitUntil:'domcontentloaded',timeout:5000});
    return await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  }catch(error){if(error.status)throw error;const e=new Error('PDF rendering failed. Install Chromium with npm run setup:browsers, or export HTML and print to PDF.');e.status=503;throw e;}
  finally{clearTimeout(timer);try{await browser?.close();}catch{}rendering=false;}
}
