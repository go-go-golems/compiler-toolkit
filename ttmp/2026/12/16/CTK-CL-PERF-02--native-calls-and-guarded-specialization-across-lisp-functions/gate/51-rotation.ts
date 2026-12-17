import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-helpers.ts';

const paired = 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/';
const workers = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
const inputs = { paths: [
  scripts+'03-*', paired+'03-paired.py', paired+'03-workload.lisp', workers+'41-*', workers+'40-program.lisp',
  'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-sbcl.lisp',
  'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  const name = 'cl/helper-paired', what = 'Verify a matched scalar workload with helper substitution enabled and disabled';
  g.suite({
    name,what,cwd:'.',argv:['python3',scripts+'03-paired.py'],report:'exit',
    arch:['x64'],jobs:1,minutes:1,timeout:20,workspaces,inputs,expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'03-timing.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
