import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const shared = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
const inputs = { paths: [
  scripts+'24-*', 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py', shared+'41-*',shared+'40-program.lisp',
  'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-sbcl.lisp',
  'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  for (const mode of ['check','reference']) {
    const name = 'cl/boundary-' + mode;
    const what = 'Isolate Lisp service requests, frame publication and pair allocation (' + mode + ')';
    g.suite({
      name, what, cwd:'.', argv:['python3','-B',scripts+'24-boundary.py',mode], report:'exit',
      // Same workers and bounds as PERF-04. No calibration in the probes.
      arch:mode === 'check' ? ['x64','arm64'] : ['x64'], jobs:1, minutes:1, timeout:20,
      workspaces, inputs, expect:{ok:at(1)}, tiers:ALL,
    });
    for (const event of ['test','checkpoint'])
      g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'24-timing.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
