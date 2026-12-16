import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
export default (g:GateConfig) => {
  const name='cl/proof-lineage', what='Compare historical reused job identities with the script edits between their Git trees';
  const dir='ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs', script=dir+'/scripts/01-lineage.mjs';
  const paths=[script,dir+'/sources/01-jobs.json',dir+'/sources/01-diagnostics.ts','.gate.d/lib.ts','.gate.d/50-campaigns.ts',
    ...['13','14','15'].map(d=>'ttmp/2026/12/'+d+'/*/gate/**')];
  g.suite({name,what,cwd:'.',report:'exit',argv:[...NODE,script],
    arch:['x64'],jobs:1,minutes:1,timeout:5,workspaces:['tools/gate'],
    inputs:{paths,tools:['node']},expect:{ok:at(1)},tiers:ALL});
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
