import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
export default (g:GateConfig) => {
  const name = 'cl/proof-identity', what = 'Compare copied paths, planned suites and reusable evidence on same-length edits';
  const script = 'ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/scripts/00-probe.mjs';
  g.suite({name,what,cwd:'.',report:'exit',argv:[...NODE,script,'--check'],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:5,workspaces:['tools/gate'],
    inputs:{paths:[script],tools:['node']},expect:{ok:at(1)},tiers:ALL});
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
