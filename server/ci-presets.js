import {requireValue,headerReferences,localOrigin} from './validation.js';

// Manual dispatch only. No untrusted pull request execution on self-hosted
// machines and no arbitrary user text in shell commands or workflow names.
function workflow({demo,planId,bindings=[]}){
  const out=(demo?'data/ci-demo':'data/ci-plan-'+planId)+'-${{ github.run_id }}-${{ github.run_attempt }}';
  const manifest=demo?'examples/demo-plan.json':'qa/testigo-plan-'+planId+'.json';
  const name=demo?'Testigo synthetic demo':'Testigo plan '+planId;
  const lines=[
    'name: '+name,'on:','  workflow_dispatch:','permissions:','  contents: read','jobs:','  testigo:',
    "    if: github.ref == format('refs/heads/{0}', github.event.repository.default_branch)",
    '    runs-on: '+(demo?'ubuntu-latest':'[self-hosted, testigo-qa]'),
    '    timeout-minutes: 25','    steps:','      - uses: actions/checkout@v4','        with:','          persist-credentials: false',
    '      - uses: actions/setup-node@v4','        with:',"          node-version: '24'",'      - run: npm install'
  ];
  if(!demo)lines.push('      # Install browser support; provision OS dependencies on the isolated runner first.','      - run: npx playwright install chromium','      # The authorized application must already be running at the pinned loopback origin.');
  lines.push('      - name: Execute QA plan','        run: npm run test:plan -- --'+(demo?'demo':'authorized')+' --manifest '+manifest+' --out '+out);
  if(bindings.length){
    lines.push('        env:');
    for(const {name,ref,origin} of bindings){
      const prefix='TESTIGO_HEADER_'+ref;
      lines.push('          '+prefix+': \x24{{ secrets.'+prefix+' }}','          '+prefix+'_ORIGIN: '+JSON.stringify(origin),'          '+prefix+'_NAME: '+JSON.stringify(name));
    }
  }
  lines.push('      - uses: actions/upload-artifact@v4','        if: always()','        with:','          name: '+(demo?'testigo-demo-report':'testigo-plan-'+planId+'-report'),'          path: |','            '+out+'/**/report.json','            '+out+'/**/junit.xml','          if-no-files-found: warn','          retention-days: 7');
  return lines.join('\n')+'\n';
}
export function demoPreset(){return workflow({demo:true});}
export function planPreset(planId,manifest){
  requireValue(Number.isSafeInteger(planId)&&planId>0,'Invalid plan ID.');
  const refs=new Map();
  for(const c of manifest.cases){
    for(const h of headerReferences(c.automation?.headers)){
      requireValue(manifest.origin,'A header reference requires a pinned local origin.');
      const previous=refs.get(h.ref);
      requireValue(!previous||previous.name===h.name,'A header reference is used for multiple header names; revise the plan.',409);
      refs.set(h.ref,{...h,origin:localOrigin(manifest.origin)});
    }
  }
  return workflow({demo:false,planId,bindings:[...refs.values()].sort((a,b)=>a.ref.localeCompare(b.ref))});
}
