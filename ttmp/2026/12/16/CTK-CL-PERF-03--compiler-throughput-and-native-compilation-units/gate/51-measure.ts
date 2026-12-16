import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-policy.ts';

const inputs = { paths: [scripts+'04-*', 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp',
  'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true };

export default (g: GateConfig) => {
  const name = 'cl/installation-trace', what = 'Check every deployment and the replayed edit on a saved scalar application';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['python3', scripts+'04-drive.py'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces, inputs,
    expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    argv:['bash',scripts+'04-time.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
