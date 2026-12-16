import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/';
const shared = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
const inputs = { paths: [
  scripts+'07-*','ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py',shared+'41-*',shared+'40-program.lisp',
  'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-sbcl.lisp',
  'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  const name = 'cl/call-paired', what = 'Check stack call counts, handoffs and results against VM, machine and SBCL';
  g.suite({
    name,what,cwd:'.',argv:['python3',scripts+'07-calls.py'],report:'exit',
    arch:['x64'],jobs:1,minutes:1,timeout:20,workspaces,inputs,expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'07-timed.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
