import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { workspaces, sourceInputs } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

export const prior = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
export const ticket = 'ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/';
export const scripts = ticket+'scripts/';
export const inputs = {
  paths:[...sourceInputs,system+'01-systems.json',prior+'22-revisions.py','ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-*',
    'apps/common-lisp/examples/event-report/*',scripts+'05-*',ticket+'sources/05-projection.tsv',
    'tools/uu/timed.sh','tools/uu/calib.c'],
  tools:NATIVE_TOOLS,npm:true,
};
export default (g:GateConfig) => {
  const graph = {...inputs,paths:[...inputs.paths,scripts+'02-*',scripts+'03-read.py',scripts+'06-*',
    ticket+'sources/00-modules.json',ticket+'sources/02-answers.json']};
  const name = 'cl/impact-packages';
  const what = 'Compare full graph answers across both packaged releases of Common Lisp';
  // The first sweep took one minute for three workers. Add the earlier
  // deployment and both isolated installations. SBCL is checked in cl/impact-sbcl.
  g.suite({name,what,cwd:'.',report:'exit',arch:['x64','arm64'],jobs:1,minutes:3,timeout:20,
    argv:['bash','-ec','TK_CHECKS=1 "$@"','graph','python3','-B',scripts+'06-impact.py','check','forward'],
    workspaces,inputs:graph,expect:{ok:at(1)},tiers:ALL});
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed',t=>({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs:graph,
    // The pilot required 57s with one deployment. Use both deployments
    // in each of six balanced orders, plus stage, verify and install.
    minutes:14,needs:['timing'],
    argv:['bash',scripts+'05-time.sh','{label}','{commit}',scripts+'06-impact.py','measure','{args}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:ticket+'sources'},
  }));
};
